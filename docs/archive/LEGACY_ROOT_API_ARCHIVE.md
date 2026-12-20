# Archive note — obsolete repository-root API handlers

Removed from the current `main` tree on 2026-12-20.

Vercel's configured Root Directory is `src`; therefore the active serverless handlers are under `src/api/`. The repository-root `api/` directory was a second, older set of handlers outside the deployment root. Comparing the same route names showed that the root copies were older and did not include all current routing and provider functionality present in `src/api/`.

The exact old files remain recoverable in Git history before this cleanup commit. Do not configure Vercel Root Directory to the repository root unless the deployment architecture is deliberately redesigned.

Removed:
- `api/data.js`
- `api/taodaily.js`
- `api/taooutsider.js`
