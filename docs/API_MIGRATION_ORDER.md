# TaoZoom API migration order — Cloudflare / Neon

Branch: cloudflare-neon-migration

## Current surface inventory

The production frontend is a static application in src/, with browser modules under src/assets/js/. The Vercel Node routes are under src/api/. The Supabase Edge Functions are under supabase/functions/.

### Existing API routes

| Route file | Current responsibility | Migration target |
|---|---|---|
| chain-metadata.js | Read chain snapshot metadata | Neon reader |
| chain-snapshot.js | Read bundled verified chain snapshots | Neon reader + shared cache |
| data.js | Validated proxy to Bittensor.ai, TaoMarketCap, TaoSwap and other providers; market snapshot persistence | Worker fetch proxy + Neon cache |
| economics.js | Chain emissions, split and health economics | Neon reader + health query |
| health.js | Subnet health indicators | Neon reader |
| owner-events.js | Owner activity history | Neon function/query |
| root-basket-history.js | Root Basket historical snapshots | Neon reader |
| root-basket-validator.js | Root validator flow summary | Neon SQL function |
| root-basket.js | Latest verified Root Basket and Alpha positions | Neon reader |
| subnet-detail.js | Latest TaoSwap subnet detail payload | Neon reader |
| taodaily.js | TaoDaily feed and French title translation | Worker fetch with strict cache |

### Existing Supabase functions

- taozoom-chain-indexer: multi-RPC chain snapshot indexing.
- taozoom-chain-events: raw chain event ingestion.
- taozoom-chain-decoder: decoded activity ingestion.
- taozoom-collector: subnet health, owner and economics collection.
- taozoom-health: public health read endpoint.
- taozoom-owner-events: owner event query.
- taozoom-root-basket-validator: validator flow computation.
- taozoom-root-cache: Root funds cache refresh.
- taozoom-snapshot-collector: market snapshots.
- taozoom-surface-health: GitHub/X/API surface health.
- taozoom-taoswap-proxy: TaoSwap proxy.

## Migration progress

- Neon preview project is provisioned in the European region; the 16-table schema, 2 views, 5 SQL functions and least-privilege NOLOGIN groups are installed and verified.
- Cloudflare Worker now contains eight read-only Neon routes: `GET /api/health`, `GET /api/chain-metadata`, `GET /api/chain-snapshot`, `GET /api/root-basket`, `GET /api/root-basket-validator`, `GET /api/root-basket-history`, `GET /api/subnet-detail` and `GET /api/economics`; it also has a strict allowlisted `GET /api/data` proxy for Bittensor.ai, TaoMarketCap, TaoSwap and TAO Data API.
- Health preserves the compact investor-facing payload fields; chain metadata validates `spec_version`; chain snapshots are returned in one bounded SQL statement to reduce Hyperdrive usage; Root Basket requires both verified snapshots (`provider_count >= 2`); validator holdings lookup validates hex/SS58 Bittensor hotkeys and uses the latest verified basket; history enforces a 30-day bounded window; subnet detail validates `netuid` and preserves the existing nullable response; economics combines verified chain snapshots and the three health indicators in one bounded SQL statement while retaining the existing response fields.
- The database routes are code-migrated but not yet live: Cloudflare Hyperdrive bindings are still required, and the health collector/data backfill has not been enabled. Until then, each database route fails closed with HTTP 503. The `/api/data` proxy is live code only; it has no durable Neon market-snapshot fallback yet and Bittensor.ai still requires its API keys as Worker secrets.
- GitHub Actions validates the Worker, PostgreSQL schema, health/metadata/snapshot/Root Basket/validator/history/subnet-detail/economics SQL contracts, provider proxy allowlists and Wrangler dry-run. No Cloudflare deployment or production cutover has occurred.

## Recommended migration order

1. Read-only API first: chain metadata, chain snapshot, health, Root Basket, Root Basket history and subnet detail. These are bounded reads and are the safest routes to validate against the current site.
2. Economics and owner history: port SQL functions and verify the response shape against production examples, including null/partial-data behavior.
3. Provider proxy: migrate data.js with its exact allowlists, query validation, upstream timeouts, cache policies, API-key rotation and stale-on-error behavior. Never make it a generic open proxy.
4. TaoDaily: migrate RSS/WordPress feed fetching and translation with bounded response sizes and caching.
5. Collectors last: indexer, chain events, decoder, health, Root Basket and market snapshot collectors. Each collector must have its own idempotency key, cursor, bounded batch, lock and error state.
6. Frontend cutover: remove production Supabase browser URLs and point browser modules only to same-origin Worker routes. Do not remove the production frontend integration until every route has a tested replacement.

## Data correctness checks

- Compare exact API response keys and types, not only HTTP status.
- Check netuid, block number, block hash, provider count, captured timestamp and snapshot freshness.
- Keep the 2-of-5 RPC consensus requirement and support provider counts through 5.
- Preserve the Root Basket validator and alpha-position payloads exactly.
- Preserve Holder / trader data semantics and never classify validators or MEV bots as normal traders.
- Keep owner transfer events scoped to subnet staking extrinsics.
- Verify SN51 and SN92 detail/chart paths, plus all existing subnet tabs.
- Compare row counts, min/max timestamps and deterministic hashes for every imported dataset.

## Safety boundary

The Cloudflare preview currently has a restrictive Content Security Policy with connect-src 'self'; its frontend cannot call the production Supabase host or third-party APIs directly. All not-yet-migrated /api/* routes return HTTP 503. The only active endpoints are the preview liveness check and the guarded Neon health check. No collectors or database writes are enabled.

Do not deploy a preview with this CSP removed until every browser data request is served by a migrated Worker route and contract tests pass.
