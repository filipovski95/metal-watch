# 🥇 Metal Watch — Gold, Silver & Dollar tracker with phone alerts

Runs free on GitHub. Every 15 minutes it checks **gold**, **silver** and the **US dollar**, keeps the history, and pushes an alert to your phone when:

| Asset | Alert when | Repeats |
|---|---|---|
| 🥇 Gold | drops **2%** (over 24 h or 7 days) | at every further 2% (−4%, −6%…) |
| 🥈 Silver | drops **2%** (over 24 h or 7 days) | at every further 2% |
| 💵 US Dollar Index (DXY) | rises **2%** (24 h, 7 d or 30 d) | at every further 2% |

Plus one ☀️ **daily report** every morning.

The **📰 News** tab shows why prices are moving, which upcoming US reports could move them next, and the latest headlines for gold, silver and the dollar.

## 📲 Install on Android
1. **App:** open the [latest release](../../releases/latest) → download **MetalWatch.apk** → open it → allow *Install unknown apps* if asked.  
   *Or* open the web app (`https://<your-username>.github.io/metal-watch/`) in Chrome → **⋮ → Install app**.
2. **Alerts:** install **ntfy** from [Google Play](https://play.google.com/store/apps/details?id=io.heckel.ntfy), then in Metal Watch go to **Alerts → Subscribe to my alerts** and **Send a test alert**.

## ⚙️ Change the rules
Edit [`config.json`](config.json) (the pencil icon on GitHub works from a phone):
- `dollarMeasure`: `DXY` (US Dollar Index) or `LOCAL` (dollar vs. your `localCurrency`)
- `localCurrency`: currency for showing prices and your holdings (`MKD`, `EUR`…)
- `stepPercent`: the alert size (2 = every 2%)
- `windows`: time frames to compare (`24h`, `7d`, `30d`)
- `dailySummaryHour` + `timezone`: when the morning report arrives

## How it works
- `scripts/track.mjs`: fetches prices (gold-api.com, with fawazahmed0 currency-api and open.er-api.com as backups), saves `docs/data/*.json` and sends ntfy alerts.
- `scripts/news.mjs`: collects headlines (Yahoo Finance and Google News RSS) and matches each one to a known price driver with word rules. Saved in `docs/data/news.json`.
- `docs/data/events.json`: dates of US rate decisions, inflation and jobs reports for 2027 (from federalreserve.gov, bls.gov and bea.gov). Add new dates once a year.
- `.github/workflows/track.yml`: runs it every 15 min.
- `.github/workflows/pages.yml`: publishes the web app (`docs/`) to GitHub Pages.
- `.github/workflows/android.yml`: builds the Android APK with Capacitor and attaches it to a Release.

Prices are for information only, not financial advice. Charts by [TradingView Lightweight Charts](https://www.tradingview.com/lightweight-charts/).
