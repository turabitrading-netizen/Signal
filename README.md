# FNO Signal Engine (Capacitor 6+ Android APK)

A ready-to-push GitHub repository that automatically builds an Android Debug APK (`app-debug.apk`) using **GitHub Actions** — no local Android Studio required.

> **Disclaimer / અસ્વીકરણ:** All signals (`BUY` / `SELL` / `HOLD`) are strictly for **educational and backtesting purposes only**. There is no live broker connection or auto-order execution. Trading Futures & Options involves substantial financial risk.

---

## Features / સુવિધાઓ

- **Automated APK Build:** Pushing to `main` runs `.github/workflows/build-apk.yml` (Node 20, Java 17, Android SDK, Capacitor sync, Gradle `assembleDebug`) and uploads `fno-signal-apk` artifact. Tagging `v*` also creates a GitHub Release with the APK attached.
- **Manual Indicator Settings (`localStorage`):** Timeframe (`1m`, `5m`, `15m`), EMA Fast/Slow periods, RSI period, RSI Buy/Sell thresholds, RSI filter toggle, and **Only on Closed Candle** anti-repaint toggle, plus **Reset to Defaults**.
- **Offline & File Import:** Loads bundled `www/candles.json` and supports importing CSV or JSON OHLCV files directly on the phone.
- **Live Tick Aggregation:** Includes `CandleBuilder` class in `www/app.js` with IST (`Asia/Kolkata`) bucket alignment and stale-feed warning.
- **Charts with Offline Fallback:** Uses Lightweight Charts (`lightweight-charts`) with EMA overlays and BUY/SELL markers, plus an automatic HTML table fallback when offline.

---

## How to Push & Build APK / GitHub પર Push અને APK ડાઉનલોડ કરવાની રીત

```bash
git init
git add .
git commit -m "Initial commit: FNO Signal Engine Capacitor app"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo-name>.git
git push -u origin main
```

### Download APK (APK ડાઉનલોડ કરો)
1. Go to your GitHub repository → **Actions** tab.
2. Open the latest **Build Android Debug APK** workflow run.
3. Scroll down to **Artifacts** and download **`fno-signal-apk`**.
4. Unzip it and install `app-debug.apk` on your Android phone.

### ગુજરાતીમાં ટૂંકી માહિતી
- આ રિપોઝિટરી GitHub પર `main` બ્રાંચમાં push કરતાં જ GitHub Actions આપમેળે `app-debug.apk` બિલ્ડ કરીને **Artifacts** માં ઉપલબ્ધ કરશે.
- `v1.0.0` જેવો tag push કરશો તો GitHub **Releases** માં પણ APK સીધો attach થઈ જશે.
- કોઈપણ Android Studio ઇન્સ્ટોલ કરવાની જરૂર નથી.
