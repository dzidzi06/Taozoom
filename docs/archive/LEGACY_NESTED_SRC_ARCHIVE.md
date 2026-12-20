# Archive note — legacy nested frontend copy

Removed from the current `main` working tree on 2026-12-20 after confirming the Vercel Root Directory is `src` and the active `src/index.html` loads assets from `/assets/... `, not from `/src/...`.

The nested `src/src/` tree was a stale export from an earlier application version. Its `vercel.json` rewrote all `/api/*` requests to an old TaoZoom deployment, while the active `src/vercel.json` has no such rewrite and the active API handlers live in `src/api/`.

The nested copy is not lost: its exact files remain recoverable from Git history before this cleanup commit. This note intentionally does not copy the obsolete code into a second archive directory, which would reintroduce duplicate sources.

Files removed from the current tree:
- `src/src/index.html`
- `src/src/vercel.json`
- `src/src/api/data.js`
- `src/src/api/economics.js`
- `src/src/api/health.js`
- `src/src/api/taoswap-summary.js`
- `src/src/assets/css/taozoom.css`
- `src/src/assets/js/01-app.js`
- `src/src/assets/js/03-taozoom-investor-health-script.js`
- `src/src/assets/js/04-taozoom-owner-flow-chart-script.js`
- `src/src/assets/js/05-tz-owner-flow-svg-js.js`
- `src/src/assets/js/06-tz-subnet-tabs-js.js`
- `src/src/assets/js/07-tz-tabs-recovery-js.js`
- `src/src/assets/js/08-app.js`
- `src/src/assets/js/09-tz-rootbasket-detail-js.js`
- `src/src/assets/js/10-taoswap-metrics.js`

No active route, current asset, database object, Supabase function, branch, Vercel deployment, or domain was removed by this cleanup.
