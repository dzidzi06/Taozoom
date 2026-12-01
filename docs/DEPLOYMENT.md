# Deployment and recovery

## Vercel
1. Connect the GitHub repository `dzidzi06/Taozoom`.
2. Check the Vercel project's Root Directory before deploying. The deployed source inventory has used a nested `src/src/` path; compare the deployed tree with the GitHub tree and set the root directory to the directory containing the active `index.html`, `assets/`, `api/` and `vercel.json`.
3. Keep production deployment separate from preview until a preview build and browser test pass.
4. Configure any required environment variables in Vercel's Environment Variables UI. No production values belong in this repository.

## Supabase
1. Install the Supabase CLI and authenticate.
2. Link project ref `pathzbfbsgztwgdhkvxp`.
3. Review `supabase/config.toml` and the migration history before applying migrations.
4. Deploy Edge Functions from `supabase/functions/<function-name>/` with the matching secrets configured in Supabase.
5. The migration files in this repository are an export of the database's recorded migration statements. Review them before replaying on another database; they are not a command to reapply them to the live production project.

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
This repository stores source code, SQL migration history, configuration templates and a current database catalog snapshot. It does not contain production database rows, Supabase Vault contents, Vercel secret values, OAuth credentials, or external provider account data. Those require separate secure backups.
