# Chambers Wicks Charts — website

- `site/` — the app itself (what you see on preeminent-scone-907fbb.netlify.app)
- `netlify/functions/` — the little robots that run on Netlify:
  - `sync.mjs` keeps your phone and computer the same
  - `alerts.mjs` is where the app tells the robot your alerts and watchlist
  - `alerts-cron.mjs` wakes up every minute to check prices and Cipher B divergences and buzz your phone

Netlify publishes this folder automatically whenever it changes on GitHub (settings are in `netlify.toml` at the top of the repository).
