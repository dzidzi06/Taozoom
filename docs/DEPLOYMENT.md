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

## API backend dependency
`src/vercel.json` rewrites `/api/:path*` to the currently running Taozoom API deployment. The API handlers are not yet independently reproducible from this repository; keep that backend deployment available. The static frontend and Supabase Edge Functions are versioned here. Do not remove the rewrite until a replacement API implementation has been recovered and tested.
