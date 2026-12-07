# Hamza Signals — public mirror

Live Forex + Gold research signals from the SC-06 confluence engine,
published as an installable Progressive Web App on GitHub Pages.

**RESEARCH ONLY — signal-only, never places trades.** Scores are 0–10
confluence scores, not probabilities of success. The SC-06 strategy has
**no demonstrated edge** in out-of-sample backtesting — do not trade real
money on these signals. Prices are indicative Yahoo Finance data, not
broker quotes. Nothing here is financial advice.

## How it works

- The private Python engine on the author's machine scans 8 pairs
  (EUR/USD, GBP/USD, USD/JPY, AUD/USD, USD/CAD, NZD/USD, USD/CHF, XAU/USD)
  across M1–H4 every 5 minutes.
- Every ~5 minutes the latest signals, prices, performance and backtest
  figures are written to `data.json` in this repo. The app polls that file
  every 10 seconds while open.
- This page is public: anyone with the link can see the signals. There is
  no sign-in here. Background push notifications are not available on this
  public page (no backend); in-app sound and notifications work while the
  page is open, and Telegram alerts are the backup.

## Files

- `index.html`, `app.js`, `styles.css` — the PWA (vanilla JS, no frameworks).
- `manifest.json`, `sw.js`, `icon.svg`, `icon-maskable.svg` — installable
  app shell. PNG icons (`icon-192.png`, `icon-512.png`,
  `icon-512-maskable.png`) are referenced by the manifest for the most
  reliable Android install prompt; upload them to the repo root if present.
- `data.json` — latest generated data (signals, prices, performance,
  backtest). Regenerated automatically; do not edit by hand.
