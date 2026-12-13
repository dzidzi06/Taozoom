# TaoZoom — Restore & deployment runbook

Last verified: 2026-12-13 (UTC)

## Source of truth
- GitHub repository: https://github.com/dzidzi06/Taozoom
- Working branch: `smart-money-probe`
- Verified source commit: `7e0efc1161b38c79f078bcf72c2f951f3937f1db`
- Vercel project: `taozoom`
- Vercel project ID: `prj_O44FN55dfGS58Hcxh2e0qFE39qM3`
- Vercel team ID: `team_qHib07ZyM6ddsfMh1lws7DRg`
- Vercel Root Directory: `src`
- Supabase project ref: `pathzbfbsgztwgdhkvxp`

## Restore the website on Vercel
1. Connect the GitHub repository `dzidzi06/Taozoom` to a Vercel project.
2. Set Root Directory to `src`; preserve the project’s existing Node/runtime settings.
3. Configure the required environment variables from the secure Vercel project settings. Never copy secrets into Git:
   - Supabase URL and publishable key (see `.env.example` for variable names).
   - Supabase server-side secret key(s), only in server environment variables.
   - `BACKPROP_API_KEY` for Smart Money discovery.
   - `SMART_MONEY_WRITE_TOKEN` and `CRON_SECRET` for the Smart Money scheduled cache endpoint where configured.
4. Deploy the `smart-money-probe` branch to Preview first; test the dashboard, Holder pagination, Smart Money cache read, and API routes.
5. Promote/deploy to Production only after explicit validation.

## Restore Supabase
1. Use project ref `pathzbfbsgztwgdhkvxp`.
2. Apply the ordered SQL migrations in `supabase/migrations/` using the Supabase migration workflow. Do not replay migrations blindly over an existing live database.
3. Deploy the Edge Functions in `supabase/functions/` and restore their secrets from the secure source. Secret values are intentionally not stored in GitHub.
4. Recreate/verify scheduled jobs using `supabase/operations/cron-schedules.sql` plus the current active jobs documented in the live database. The Smart Money job is named `taozoom-smart-money-audit` and runs every 3 hours; its Vault secret is `taozoom_smart_money_write_token`.
5. Verify the Vault secrets, RLS policies, RPC `public.smart_money_write_cache`, Edge Functions, and Cron jobs before enabling production traffic.

## Backup and recovery material
- Schema/configuration source: `supabase/migrations/`, `supabase/config.toml`, `supabase/operations/`, `supabase/schema/`.
- Data checkpoints and export manifests: `supabase/backup/`.
- Operational docs: `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`, `docs/OPERATIONS.md`, `docs/BACKUP_STATUS.md`.
- `.env.example` contains placeholders only. It is not a secrets backup.
- GitHub preserves source, migrations, and committed checkpoint files; it does not contain a complete live database snapshot or secret values. Keep secure exports of current Vault secrets and any required live data outside GitHub.

## Retention and safe cleanup
- Health history retention: 7 days.
- Chain snapshots retention: 7 days (Cron job `taozoom-chain-snapshot-retention`).
- Cron execution log retention: 7 days.
- Do not truncate Smart Money cache/state, current health, market snapshots, Root Basket history, collector cursors, or Vault secrets as routine cleanup.
- Keep the latest READY Preview and at least one known-good deployment for rollback. Production is managed separately.

## Latest verification
- Holder API for subnet 1 returned 50 rows for offsets 0, 50 and 100; total reported by the API: 2,360.
- Latest Holder pagination UI commit: `7e0efc1161b38c79f078bcf72c2f951f3937f1db`.
- Latest Preview: https://taozoom-fueaphf31-belgasmiramzi-1400.vercel.app/
- Production was not changed during this audit.
