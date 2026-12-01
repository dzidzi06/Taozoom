# Taozoom — architecture

## Frontend and Vercel
The canonical deployed source tree is mirrored under `src/src/`:
- `src/src/index.html`: main interface.
- `src/src/assets/`: CSS and browser JavaScript for subnets, health, owner flows, Root Basket and Taoswap metrics.
- `src/src/api/`: Vercel API handlers for data, economics, health and Taoswap summary.
- `src/src/vercel.json`: API and Taoswap rewrites.

The earlier `src/` copy is retained as a second readable backup. The Vercel project should use the folder containing the active `index.html`, `assets/`, `api/` and `vercel.json` as its Root Directory.

## Supabase
- Project reference: `pathzbfbsgztwgdhkvxp`
- Edge Functions: `supabase/functions/`
- SQL migration history: `supabase/migrations/`
- Current schema / RLS / indexes / cron inventory: `supabase/schema/current-catalog.json`
- Active Edge Functions: health, owner-events, collector, surface-health and Taoswap proxy.
- Discord Edge Function endpoints are archived but currently retired (HTTP 410).

## Database inventory captured 2026-12-01
- 10 public tables, all with RLS enabled.
- 13 recorded migrations.
- Two active cron jobs:
  - `taozoom-health-collector`: every 2 minutes.
  - `taozoom-surface-health`: every 15 minutes.

## Secrets
Real API keys, Supabase secret keys, service-role credentials and collector tokens are never stored in Git. Use Supabase Edge Function secrets, Supabase Vault and Vercel Environment Variables.
