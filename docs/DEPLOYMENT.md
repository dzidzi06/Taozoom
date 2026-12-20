# Deployment and recovery

## Vercel

1. Connect the GitHub repository `dzidzi06/Taozoom`.
2. Set **Root Directory = `src`**. This directory directly contains `index.html`, `assets/`, `api/` and `vercel.json`.
3. Keep production deployment separate from preview until a preview build and browser test pass.
4. Configure required environment variables in Vercel. No production values belong in this repository.

The active API handlers are in `src/api/`. With the Vercel project rooted at `src`, these files are deployed as same-origin routes such as `/api/data`, `/api/health`, `/api/health-fast`, `/api/economics`, `/api/root-basket`, `/api/chain-snapshot`, `/api/subnet-detail`, `/api/taodaily` and `/api/taooutsider`.

`src/vercel.json` currently defines security headers and an empty rewrite list. It does **not** proxy all API requests to another TaoZoom deployment. Do not add a blanket API rewrite without first validating every same-origin handler and its consumers.

The nested `src/src/` directory is a redundant legacy copy from an earlier export. It contains older API handlers and an obsolete Vercel rewrite to a historical deployment. It is not the deployment root and must not be used as the source of active routes. Preserve it until its history and any recovery dependencies have been archived and checked.

## API architecture

- `src/api/data.js` proxies an explicit allowlist of Bittensor.ai, TaoMarketCap, TaoSwap and tao.com routes. It includes provider-key rotation for Bittensor.ai and Supabase snapshot-first fallbacks for selected market datasets.
- `src/api/health.js` reads live subnet-health data and can fall back to repository health snapshots.
- `src/api/economics.js` assembles subnet economics from verified Supabase chain snapshots and health indicators.
- Other handlers under `src/api/` provide Root Basket, chain snapshots, owner events, subnet details, TaoDaily and Tao Outsider data.

The source tree contains the active frontend and API handler files, but a full portability check still requires a clean Vercel Preview build, endpoint tests, and a browser test from the configured `src` root. A source file existing in GitHub is not proof that its production route is healthy.

## Supabase

1. Install the Supabase CLI and authenticate.
2. Link project ref `pathzbfbsgztwgdhkvxp`.
3. Review `supabase/config.toml` and the migration history before applying migrations.
4. Deploy Edge Functions from `supabase/functions/<function-name>/` with the matching secrets configured in Supabase.
5. The migration files are an export of the database's recorded migration statements. Review them before replaying on another database; do not reapply them to the live production project.

## Secret configuration

Required names observed in deployed Edge Function source:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEYS`
- `SUPABASE_SECRET_KEYS`
- `SUPABASE_SERVICE_ROLE_KEY` (legacy fallback used by some functions)
- `TAO_APP_API_KEY`
- `BITTENSOR_AI_API_KEY` (Supabase Vault secret used by the database RPC)

Use placeholders in `.env.example`. Never export secret values into GitHub.

## Backup scope and limitations

This repository stores source code, SQL migration history, configuration templates, database catalog snapshots and exported application-table snapshots. It does not contain Supabase Vault contents, Vercel secret values, OAuth credentials, or external provider account data. Those require separate secure backups.

A complete recovery drill must additionally export and validate database data, preserve Auth users using a supported Supabase backup procedure, inventory secrets by name without exposing values, and restore into a separate Supabase/Vercel project. Do not call the repository snapshots a complete database backup.
