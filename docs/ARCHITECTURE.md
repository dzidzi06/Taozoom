# Taozoom — architecture

## Frontend
- Static web application in `src/`: `index.html`, CSS and browser JavaScript.
- Main tabs: subnet dashboard, Root Basket and Network Metrics / Taoswap.
- Chart.js is loaded from jsDelivr.
- The frontend calls same-origin `/api/*` routes and `/taoswap-api/*` rewrites.

## Vercel API
- `src/api/data.js`
- `src/api/economics.js`
- `src/api/health.js`
- `src/api/taoswap-summary.js`

## Supabase
- Project reference: `pathzbfbsgztwgdhkvxp`
- Edge Functions source: `supabase/functions/`
- SQL migration history: `supabase/migrations/`
- Current schema / RLS / indexes / cron inventory: `supabase/schema/current-catalog.json`
- Active Edge Functions: health, owner-events, collector, surface-health and Taoswap proxy.
- Discord Edge Function endpoints are archived in the repository but currently retired (HTTP 410).

## Database inventory captured 2026-12-01
- 10 public tables, with RLS enabled.
- 13 recorded migrations.
- Two active cron jobs:
  - `taozoom-health-collector`: every 2 minutes.
  - `taozoom-surface-health`: every 15 minutes.

## Secrets
Real API keys, Supabase secret keys, service-role credentials and collector tokens are never stored in Git. Use Supabase Edge Function secrets, Supabase Vault and Vercel Environment Variables.
