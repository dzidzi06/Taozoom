# Neon + Cloudflare setup — TaoZoom preview

This setup is for the isolated `cloudflare-neon-migration` branch only. Do not connect Vercel/Supabase production and do not change the official domain.

## 1. Create a Neon free project

1. Open https://console.neon.tech/signup and create a project.
2. Select PostgreSQL and a nearby region (Europe if available).
3. Keep the default database and owner role for initial schema setup.
4. Do not paste the connection string into GitHub, source files, issues, or ChatGPT.

## 2. Create the preview schema

1. In Neon Console, open SQL Editor for the new empty preview database.
2. Open `cloudflare/neon/0001_initial_schema.sql` from this branch.
3. Copy the complete SQL file into the Neon SQL Editor and run it once.
4. Confirm the transaction completed successfully.
5. The script creates the reviewed TaoZoom tables, final chain dataset/provider constraints, indexes, latest-snapshot views, Root Basket summary functions and owner-chain event query. It does not create Supabase Vault, pg_cron, net.http, or any production collector.

The schema is a preview foundation, not a production data import. The live schema still needs a fresh catalog/export comparison before migration of data.

## 3. Create two login roles in Neon SQL Editor

The schema script creates two NOLOGIN permission groups:
- `taozoom_reader`: SELECT only.
- `taozoom_writer`: SELECT/INSERT/UPDATE/DELETE and sequence usage.

Create separate login roles and grant group membership. Replace the password placeholders locally in Neon SQL Editor; never send the passwords to ChatGPT or commit them:

```sql
CREATE ROLE taozoom_reader_login LOGIN PASSWORD 'SET_A_LONG_UNIQUE_PASSWORD';
GRANT taozoom_reader TO taozoom_reader_login;

CREATE ROLE taozoom_writer_login LOGIN PASSWORD 'SET_ANOTHER_LONG_UNIQUE_PASSWORD';
GRANT taozoom_writer TO taozoom_writer_login;
```

Use the reader login for API requests and the writer login only for collector jobs. Do not use the Neon owner role in the Worker.

## 4. Connect Cloudflare Hyperdrive

Cloudflare documents Hyperdrive as included on Workers Free with 100,000 database statements per day. Each SELECT, INSERT, UPDATE, DELETE and schema statement counts. See https://developers.cloudflare.com/hyperdrive/platform/pricing/.

From a trusted local terminal with Wrangler installed, create two Hyperdrive configurations using the matching Neon connection strings:

```bash
npx wrangler hyperdrive create taozoom-neon-read --connection-string="postgresql://taozoom_reader_login:...@.../neondb?sslmode=require"
npx wrangler hyperdrive create taozoom-neon-write --connection-string="postgresql://taozoom_writer_login:...@.../neondb?sslmode=require"
```

Keep these commands and connection strings local. Wrangler returns a Hyperdrive ID for each configuration. Add the IDs to `cloudflare/wrangler.jsonc` as bindings named `NEON_READ` and `NEON_WRITE`:

```jsonc
"hyperdrive": [
  { "binding": "NEON_READ", "id": "READ_HYPERDRIVE_ID" },
  { "binding": "NEON_WRITE", "id": "WRITE_HYPERDRIVE_ID" }
]
```

The Worker uses `NEON_READ` for its database connectivity check. Future read API routes must use that binding; collector routes must use `NEON_WRITE`. Do not deploy until the IDs are real and the preview-only environment is selected.

## 5. Validate the connection

After the Hyperdrive IDs are added and the preview Worker is deployed:

- `/api/healthz` should report the isolated preview mode.
- `/api/db-health` should return `database: connected`.
- An unconfigured or unavailable Neon database must return HTTP 503 without leaking credentials.
- `/api/data` and all other not-yet-migrated API routes must continue returning HTTP 503.

## 6. Free-tier capacity warning

The current planning estimate for TaoZoom's existing database is around 717 MB, including roughly 512 MB of chain history. Neon Free provides 1 GB storage, 100 compute-hours per month and 5 GB public data transfer. Therefore, do not import the entire history blindly. First import the operational tables and recent snapshots, then archive cold historical payloads to Cloudflare R2 and compare row counts/checksums.

Cloudflare Workers Free includes 100,000 requests/day, 10 ms CPU per invocation and 5 Cron Triggers per account. Hyperdrive Free includes 100,000 database statements/day. These are hard limits: on overage, further operations can fail rather than automatically upgrade. Keep caching and batched reads/writes, and monitor quotas.

Official references:
- Neon plan: https://neon.com/pricing
- Cloudflare Hyperdrive + Neon: https://developers.cloudflare.com/workers/databases/third-party-integrations/neon/
- Cloudflare Hyperdrive pricing: https://developers.cloudflare.com/hyperdrive/platform/pricing/
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/


## 7. Deploy the isolated Cloudflare preview

The repository includes a manual GitHub Actions workflow:
`.github/workflows/cloudflare-preview-deploy.yml`.

Before running it:

1. In Cloudflare, create an API token with permission to edit Workers Scripts for this account. Do not use the global API key.
2. In GitHub, open **Settings → Secrets and variables → Actions** for this repository.
3. Add repository secrets named `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. In GitHub Actions, select **Deploy TaoZoom Cloudflare preview** and choose **Run workflow** on branch `cloudflare-neon-migration`.

The workflow runs the Worker test suite before deploying. It deploys only the Worker named `taozoom-migration-preview` on its `workers.dev` preview address. It does not configure a custom domain, change the Vercel project, or connect to the production Supabase database.

Until the two Hyperdrive bindings are configured, database-backed API routes intentionally return HTTP 503. The deployment is therefore a static/isolated preview, not yet a complete live TaoZoom migration. Add the real Hyperdrive IDs and required provider API secrets only after validating the preview configuration, then redeploy.
