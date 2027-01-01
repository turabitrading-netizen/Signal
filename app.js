(() => {
  const STORAGE_KEY = "fno_signal_settings_v1";
  const IST_OFFSET_SEC = 5.5 * 3600; // Asia/Kolkata UTC+05:30

  const DEFAULT_SETTINGS = {
    timeframe: "5m",
    emaFast: 9,
    emaSlow: 21,
    rsiPeriod: 14,
    rsiBuy: 45,
    rsiSell: 55,
    useRsi: true,
    closedOnly: true
  };

  let settings = loadSettings();
  let rawCandles = [];
  let chart = null;
  let candleSeries = null;
  let emaFastSeries = null;
  let emaSlowSeries = null;
  let emittedSignalKeys = new Set();

  /**
   * Aggregates incoming tick data { ts, ltp, qty } into OHLCV candles
   * aligned to IST (Asia/Kolkata) buckets and tracks feed staleness.
   */
  class CandleBuilder {
    constructor(timeframeMinutes = 5, staleAfterMs = 15000) {
      this.setTimeframe(timeframeMinutes);
      this.staleAfterMs = staleAfterMs;
      this.candles = [];
      this.lastTickAtMs = 0;
    }

    setTimeframe(minutes) {
      this.tfSec = minutes * 60;
    }

    getBucketStart(tsSec) {
      const shifted = tsSec + IST_OFFSET_SEC;
      const bucketShifted = Math.floor(shifted / this.tfSec) * this.tfSec;
      return bucketShifted - IST_OFFSET_SEC;
    }

    pushTick({ ts, ltp, qty = 0 }) {
      const tsSec = ts > 1e12 ? Math.floor(ts / 1000) : Math.floor(ts);
      const bucket = this.getBucketStart(tsSec);
      this.lastTickAtMs = Date.now();

      const last = this.candles[this.candles.length - 1];
      if (!last || last.time < bucket) {
        this.candles.push({
          time: bucket,
          open: ltp,
          high: ltp,
          low: ltp,
          close: ltp,
          volume: qty,
          closed: false
        });
        if (last) last.closed = true;
      } else {
        last.high = Math.max(last.high, ltp);
        last.low = Math.min(last.low, ltp);
        last.close = ltp;
        last.volume += qty;
      }
      return this.candles;
    }

    isStale() {
      if (!this.lastTickAtMs) return false;
      return Date.now() - this.lastTickAtMs > this.staleAfterMs;
    }
  }

  const liveBuilder = new CandleBuilder(parseTfMinutes(settings.timeframe), 15000);

  function parseTfMinutes(tf) {
    return parseInt(String(tf).replace("m", ""), 10) || 5;
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings(s) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  }

  function syncSettingsToUI() {
    document.getElementById("set-timeframe").value = settings.timeframe;
    document.getElementById("set-ema-fast").value = settings.emaFast;
    document.getElementById("set-ema-slow").value = settings.emaSlow;
    document.getElementById("set-rsi-period").value = settings.rsiPeriod;
    document.getElementById("set-rsi-buy").value = settings.rsiBuy;
    document.getElementById("set-rsi-sell").value = settings.rsiSell;
    document.getElementById("set-use-rsi").checked = settings.useRsi;
    document.getElementById("set-closed-only").checked = settings.closedOnly;
    document.getElementById("active-tf-label").textContent = settings.timeframe;
  }

  function readSettingsFromUI() {
    const emaFast = Math.max(2, parseInt(document.getElementById("set-ema-fast").value, 10) || 9);
    const emaSlow = Math.max(emaFast + 1, parseInt(document.getElementById("set-ema-slow").value, 10) || 21);
    return {
      timeframe: document.getElementById("set-timeframe").value || "5m",
      emaFast,
      emaSlow,
      rsiPeriod: Math.max(2, parseInt(document.getElementById("set-rsi-period").value, 10) || 14),
      rsiBuy: Number(document.getElementById("set-rsi-buy").value) || 45,
      rsiSell: Number(document.getElementById("set-rsi-sell").value) || 55,
      useRsi: document.getElementById("set-use-rsi").checked,
      closedOnly: document.getElementById("set-closed-only").checked
    };
  }

  function formatIST(unixSec) {
    const d = new Date((unixSec + IST_OFFSET_SEC) * 1000);
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    const mon = String(d.getUTCMonth() + 1).padStart(2, "0");
    return `${day}/${mon} ${hh}:${mm}`;
  }

  function resampleCandles(baseCandles, tfMinutes) {
    const tfSec = tfMinutes * 60;
    const map = new Map();
    for (const c of baseCandles) {
      const shifted = c.time + IST_OFFSET_SEC;
      const bucket = Math.floor(shifted / tfSec) * tfSec - IST_OFFSET_SEC;
      if (!map.has(bucket)) {
        map.set(bucket, {
          time: bucket,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume || 0,
          closed: true
        });
      } else {
        const b = map.get(bucket);
        b.high = Math.max(b.high, c.high);
        b.low = Math.min(b.low, c.low);
        b.close = c.close;
        b.volume += c.volume || 0;
      }
    }
    const arr = Array.from(map.values()).sort((a, b) => a.time - b.time);
    if (arr.length > 0) arr[arr.length - 1].closed = false;
    return arr;
  }

  function computeEMA(values, period) {
    const k = 2 / (period + 1);
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    out[period - 1] = sum / period;
    for (let i = period; i < values.length; i++) {
      out[i] = values[i] * k + out[i - 1] * (1 - k);
    }
    return out;
  }

  function computeRSI(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length <= period) return out;
    let gains = 0;
    let losses = 0;
    for (let i = 1; i <= period; i++) {
      const diff = values[i] - values[i - 1];
      if (diff >= 0) gains += diff;
      else losses -= diff;
    }
    let avgGain = gains / period;
    let avgLoss = losses / period;
    out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    for (let i = period + 1; i < values.length; i++) {
      const diff = values[i] - values[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? -diff : 0;
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
    return out;
  }

  function evaluateSignals(candles, cfg) {
    const closes = candles.map((c) => c.close);
    const emaFast = computeEMA(closes, cfg.emaFast);
    const emaSlow = computeEMA(closes, cfg.emaSlow);
    const rsi = computeRSI(closes, cfg.rsiPeriod);

    emittedSignalKeys = new Set();
    const signals = [];
    const lastIndex = cfg.closedOnly ? candles.length - 2 : candles.length - 1;

    for (let i = 1; i <= lastIndex; i++) {
      const pf = emaFast[i - 1];
      const ps = emaSlow[i - 1];
      const cf = emaFast[i];
      const cs = emaSlow[i];
      const r = rsi[i];
      if (pf == null || ps == null || cf == null || cs == null) continue;
      if (cfg.useRsi && r == null) continue;

      const bullCross = pf <= ps && cf > cs;
      const bearCross = pf >= ps && cf < cs;
      const rsiBuyOk = !cfg.useRsi || r <= cfg.rsiBuy;
      const rsiSellOk = !cfg.useRsi || r >= cfg.rsiSell;

      let type = "HOLD";
      if (bullCross && rsiBuyOk) type = "BUY";
      else if (bearCross && rsiSellOk) type = "SELL";

      if (type !== "HOLD") {
        const key = `${candles[i].time}_${type}`;
        if (!emittedSignalKeys.has(key)) {
          emittedSignalKeys.add(key);
          signals.push({
            time: candles[i].time,
            type,
            price: candles[i].close,
            emaFast: cf,
            emaSlow: cs,
            rsi: r
          });
        }
      }
    }

    return { emaFast, emaSlow, rsi, signals };
  }

  function initChartIfAvailable() {
    const container = document.getElementById("chart-container");
    const fallback = document.getElementById("table-fallback");
    if (!window.LightweightCharts) {
      container.classList.add("hidden");
      fallback.classList.remove("hidden");
      return false;
    }
    container.classList.remove("hidden");
    fallback.classList.add("hidden");
    if (!chart) {
      chart = window.LightweightCharts.createChart(container, {
        layout: { background: { color: "#0b1220" }, textColor: "#cbd5e1" },
        grid: { vertLines: { color: "#1e293b" }, horzLines: { color: "#1e293b" } },
        timeScale: { timeVisible: true, secondsVisible: false },
        rightPriceScale: { borderColor: "#334155" }
      });
      candleSeries = chart.addCandlestickSeries({
        upColor: "#22c55e",
        downColor: "#ef4444",
        borderVisible: false,
        wickUpColor: "#22c55e",
        wickDownColor: "#ef4444"
      });
      emaFastSeries = chart.addLineSeries({ color: "#38bdf8", lineWidth: 2 });
      emaSlowSeries = chart.addLineSeries({ color: "#f59e0b", lineWidth: 2 });
      window.addEventListener("resize", () => {
        chart.applyOptions({ width: container.clientWidth });
      });
    }
    return true;
  }

  function render() {
    if (!rawCandles.length) return;
    const tfMinutes = parseTfMinutes(settings.timeframe);
    const candles = resampleCandles(rawCandles, tfMinutes);
    const { emaFast, emaSlow, rsi, signals } = evaluateSignals(candles, settings);

    const lastIdx = candles.length - 1;
    document.getElementById("kpi-close").textContent = candles[lastIdx].close.toFixed(2);
    document.getElementById("kpi-ema").textContent =
      `${emaFast[lastIdx] != null ? emaFast[lastIdx].toFixed(1) : "--"} / ${emaSlow[lastIdx] != null ? emaSlow[lastIdx].toFixed(1) : "--"}`;
    document.getElementById("kpi-rsi").textContent = rsi[lastIdx] != null ? rsi[lastIdx].toFixed(1) : "--";
    document.getElementById("kpi-signals").textContent = String(signals.length);

    const badge = document.getElementById("signal-badge");
    const lastSig = signals[signals.length - 1];
    const badgeType = lastSig ? lastSig.type : "HOLD";
    badge.textContent = badgeType;
    badge.className = `badge badge-${badgeType.toLowerCase()}`;

    if (initChartIfAvailable()) {
      candleSeries.setData(candles.map((c) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close
      })));
      emaFastSeries.setData(
        candles
          .map((c, i) => (emaFast[i] != null ? { time: c.time, value: Number(emaFast[i].toFixed(2)) } : null))
          .filter(Boolean)
      );
      emaSlowSeries.setData(
        candles
          .map((c, i) => (emaSlow[i] != null ? { time: c.time, value: Number(emaSlow[i].toFixed(2)) } : null))
          .filter(Boolean)
      );
      candleSeries.setMarkers(
        signals.map((s) => ({
          time: s.time,
          position: s.type === "BUY" ? "belowBar" : "aboveBar",
          color: s.type === "BUY" ? "#22c55e" : "#ef4444",
          shape: s.type === "BUY" ? "arrowUp" : "arrowDown",
          text: s.type
        }))
      );
      chart.timeScale().fitContent();
    } else {
      const tbody = document.querySelector("#fallback-table tbody");
      const sigMap = new Map(signals.map((s) => [s.time, s.type]));
      tbody.innerHTML = candles
        .slice(-40)
        .reverse()
        .map((c) => {
          const i = candles.indexOf(c);
          const s = sigMap.get(c.time) || "HOLD";
          return `<tr>
            <td>${formatIST(c.time)}</td>
            <td>${c.open.toFixed(1)}</td>
            <td>${c.high.toFixed(1)}</td>
            <td>${c.low.toFixed(1)}</td>
            <td>${c.close.toFixed(1)}</td>
            <td>${emaFast[i] ? emaFast[i].toFixed(1) : "--"} / ${emaSlow[i] ? emaSlow[i].toFixed(1) : "--"}</td>
            <td>${rsi[i] ? rsi[i].toFixed(1) : "--"}</td>
            <td class="sig-${s.toLowerCase()}">${s}</td>
          </tr>`;
        })
        .join("");
    }

    const sigBody = document.querySelector("#signals-table tbody");
    if (!signals.length) {
      sigBody.innerHTML = `<tr><td colspan="5" class="muted">No signals matched current filter settings.</td></tr>`;
    } else {
      sigBody.innerHTML = signals
        .slice()
        .reverse()
        .map(
          (s) => `<tr>
            <td>${formatIST(s.time)}</td>
            <td class="sig-${s.type.toLowerCase()}">${s.type}</td>
            <td>${s.price.toFixed(2)}</td>
            <td>${s.emaFast.toFixed(1)} / ${s.emaSlow.toFixed(1)}</td>
            <td>${s.rsi != null ? s.rsi.toFixed(1) : "--"}</td>
          </tr>`
        )
        .join("");
    }
  }

  async function loadBundledCandles() {
    const res = await fetch("candles.json");
    rawCandles = await res.json();
    document.getElementById("import-status").textContent = `Loaded ${rawCandles.length} bundled 1m candles.`;
    render();
  }

  function parseCSV(text) {
    const lines = text.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return [];
    const header = lines[0].toLowerCase().split(",").map((h) => h.trim());
    const idx = (name) => header.indexOf(name);
    const ti = idx("time") >= 0 ? idx("time") : idx("ts");
    const oi = idx("open");
    const hi = idx("high");
    const li = idx("low");
    const ci = idx("close");
    const vi = idx("volume");
    const out = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(",").map((c) => c.trim());
      const rawT = cols[ti];
      const t = Number.isFinite(Number(rawT)) ? Number(rawT) : Math.floor(Date.parse(rawT) / 1000);
      if (!t || Number.isNaN(t)) continue;
      out.push({
        time: t > 1e12 ? Math.floor(t / 1000) : Math.floor(t),
        open: Number(cols[oi]),
        high: Number(cols[hi]),
        low: Number(cols[li]),
        close: Number(cols[ci]),
        volume: vi >= 0 ? Number(cols[vi]) || 0 : 0
      });
    }
    return out.sort((a, b) => a.time - b.time);
  }

  // Event bindings
  document.getElementById("btn-apply").addEventListener("click", () => {
    settings = readSettingsFromUI();
    saveSettings(settings);
    liveBuilder.setTimeframe(parseTfMinutes(settings.timeframe));
    syncSettingsToUI();
    render();
  });

  document.getElementById("btn-reset").addEventListener("click", () => {
    settings = { ...DEFAULT_SETTINGS };
    saveSettings(settings);
    syncSettingsToUI();
    render();
  });

  document.getElementById("btn-load-sample").addEventListener("click", loadBundledCandles);

  document.getElementById("btn-sim-tick").addEventListener("click", () => {
    if (!rawCandles.length) return;
    const last = rawCandles[rawCandles.length - 1];
    const nextPrice = Number((last.close + (Math.random() - 0.5) * 18).toFixed(2));
    const nextTs = last.time + 60;
    liveBuilder.pushTick({ ts: nextTs, ltp: nextPrice, qty: 1500 });
    rawCandles.push({
      time: nextTs,
      open: last.close,
      high: Math.max(last.close, nextPrice) + 2,
      low: Math.min(last.close, nextPrice) - 2,
      close: nextPrice,
      volume: 1500
    });
    document.getElementById("stale-warning").classList.add("hidden");
    render();
  });

  document.getElementById("file-input").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    try {
      let parsed = [];
      if (file.name.toLowerCase().endsWith(".json")) {
        parsed = JSON.parse(text).map((c) => ({
          time: c.time > 1e12 ? Math.floor(c.time / 1000) : Math.floor(c.time),
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close),
          volume: Number(c.volume) || 0
        }));
      } else {
        parsed = parseCSV(text);
      }
      if (!parsed.length) throw new Error("No valid OHLCV rows found.");
      rawCandles = parsed;
      document.getElementById("import-status").textContent = `Imported ${parsed.length} candles from ${file.name}.`;
      render();
    } catch (err) {
      document.getElementById("import-status").textContent = `Import error: ${err.message}`;
    }
  });

  // Periodic stale-feed check for live WebSocket ticks
  setInterval(() => {
    const el = document.getElementById("stale-warning");
    if (liveBuilder.isStale()) el.classList.remove("hidden");
  }, 5000);

  syncSettingsToUI();
  loadBundledCandles();
})();
