# TaoZoom — Restore & deployment runbook

Last verified: 2026-12-13 (UTC)

## Source of truth
- GitHub repository: https://github.com/dzidzi06/Taozoom
- Working branch: `smart-money-probe`
- Vercel project: `taozoom`
- Vercel project ID: `prj_O44FN55dfGS58Hcxh2e0qFE39qM3`
- Vercel team ID: `team_qHib07ZyM6ddsfMh1lws7DRg`
- Vercel Root Directory: `src`
- Supabase project ref: `pathzbfbsgztwgdhkvxp`

## Restore the website on Vercel
1. Connect the GitHub repository `dzidzi06/Taozoom` to a Vercel project.
2. Set Root Directory to `src`; preserve the project’s existing Node/runtime settings.
3. Configure required environment variables from the secure Vercel project settings. Never copy secrets into Git.
4. Deploy to Preview first; test the dashboard, Holder pagination, and API routes.
5. Promote/deploy to Production only after explicit validation.

## Restore Supabase
1. Use project ref `pathzbfbsgztwgdhkvxp`.
2. Apply the ordered SQL migrations in `supabase/migrations/` using the Supabase migration workflow. Do not replay migrations blindly over an existing live database.
3. Deploy the Edge Functions in `supabase/functions/` and restore their secrets from the secure source. Secret values are intentionally not stored in GitHub.
4. Recreate/verify scheduled jobs using `supabase/operations/cron-schedules.sql` plus the current active jobs documented in the live database.
5. Verify Vault secrets, RLS policies, Edge Functions, and Cron jobs before enabling production traffic.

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
- Do not truncate current health, market snapshots, Root Basket history, or collector cursors as routine cleanup.
- Keep the latest READY Preview and at least one known-good deployment for rollback. Production is managed separately.

## Latest verification
- Holder pagination was verified on subnet 1 with 50 rows per page and offsets 0, 50 and 100.
- Production is not changed by Preview-only work.
