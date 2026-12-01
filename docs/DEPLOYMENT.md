# Deployment and recovery

## Vercel
1. Connect the GitHub repository `dzidzi06/Taozoom`.
2. Set **Root Directory = `src`**. This directory directly contains `index.html`, `assets/`, `api/` and `vercel.json`.
3. Keep production deployment separate from preview until a preview build and browser test pass.
4. Configure required environment variables in Vercel. No production values belong in this repository.

The nested `src/src/` directory is a redundant legacy copy from an earlier export. Do not use it as the deployment root.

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

## API backend status

The active Vercel project root is `src/`. Executable Node handlers are stored in the repository at `src/api/`; `src/vercel.json` keeps only the Taoswap network-metrics rewrites and no longer proxies `/api/*` to production.

The `data`, `health` and `taoswap-summary` handlers were restored from the production deployment source and are local to this repository. `economics.js` is still a temporary compatibility proxy to the older deployment `taozoom-eh16rmn1p-belgasmiramzi-1400.vercel.app`. Recover or replace that scraper before claiming a fully self-contained rebuild.

Preview-only deployment from branch `backend-recovery`: https://taozoom-1wxmivz55-belgasmiramzi-1400.vercel.app/ (READY, commit `2f55eba8deae14d05b8c997a292b764f8cc6f37d`). Build success is confirmed; live HTTP smoke tests are still required. Production has not been changed.
