import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import worker, { CHAIN_SNAPSHOT_SQL, ECONOMICS_SQL, ROOT_BASKET_HISTORY_SQL, ROOT_BASKET_SQL, SUBNET_DETAIL_SQL, compactHealthRow, normalizeBittensorHotkey, resolveProviderTarget } from "./worker.js";

const env = {
  ASSETS: {
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/") {
        return new Response("<!doctype html><title>TaoZoom preview</title>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      return new Response("asset", {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    },
  },
};

test("Neon PostgreSQL schema creates all tables, views, roles and final chain constraints", async () => {
  const sql = await readFile(new URL("./neon/0001_initial_schema.sql", import.meta.url), "utf8");
  const db = new PGlite();
  try {
    await db.exec(sql);

    const tables = await db.query(
      "select count(*)::int as count from information_schema.tables where table_schema='public' and table_type='BASE TABLE'"
    );
    assert.equal(tables.rows[0].count, 16);

    const views = await db.query(
      "select table_name from information_schema.views where table_schema='public' order by table_name"
    );
    assert.deepEqual(views.rows.map(row => row.table_name), [
      "taozoom_backup_chain_latest",
      "taozoom_market_latest",
    ]);

    await db.query(
      "insert into public.taozoom_chain_snapshots (dataset,netuid,block_number,block_hash,provider_count,payload) values ('chain_activity',64,1,'test-block',5,'{}'::jsonb)"
    );
    await db.query(
      "insert into public.taozoom_chain_snapshots (dataset,netuid,block_number,block_hash,provider_count,payload) values ('chain_events',-1,2,'metadata-block',3,'{\"spec_version\":1,\"metadata_hex\":\"0xdead\"}'::jsonb)"
    );
    const metadata = await db.query(
      "select payload->>'metadata_hex' as metadata_hex from public.taozoom_chain_snapshots where dataset='chain_events' and payload->>'spec_version'=$1 and payload->>'metadata_hex' is not null order by block_number desc limit 1",
      ["1"]
    );
    assert.equal(metadata.rows[0].metadata_hex, "0xdead");
    await db.query(
      "insert into public.taozoom_health_current (netuid,indicator,status,value) values (134,'owner','green','{\"owner_pct\":12.5}'::jsonb)"
    );
    const health = await db.query(
      "select netuid, indicator, status, value, source, observed_at, verified_at, updated_at from public.taozoom_health_current where ($1::integer is null or netuid=$1) order by netuid, indicator",
      [134]
    );
    assert.equal(health.rows[0].netuid, 134);
    assert.equal(health.rows[0].value.owner_pct, 12.5);
    await db.query(
      "insert into public.taozoom_chain_snapshots (dataset,netuid,block_number,block_hash,payload) values ('alpha_prices',-1,10,'prices-block','{}'::jsonb),('dynamic_info',64,10,'dynamic-block','{}'::jsonb),('emission_weights',64,10,'weights-block','{}'::jsonb),('block_emission',-1,10,'emission-block','{}'::jsonb),('tao_usd_price',-1,10,'usd-block','{}'::jsonb)"
    );
    const chainBundle = await db.query(CHAIN_SNAPSHOT_SQL);
    assert.equal(chainBundle.rows[0].prices.length, 1);
    assert.equal(chainBundle.rows[0].dynamic.length, 1);
    assert.equal(chainBundle.rows[0].weights.length, 1);
    assert.equal(chainBundle.rows[0].blockEmission.length, 1);
    assert.equal(chainBundle.rows[0].taoUsd.length, 1);
    await db.query(
      "insert into public.taozoom_chain_snapshots (dataset,netuid,block_number,block_hash,provider_count,payload) values ('root_baskets',-1,11,'root-basket-block',3,'{\"validators\":[{\"hotkey\":\"validator-1\"}]}'::jsonb),('root_basket_flows',-1,11,'root-flow-block',3,'{\"alpha_positions\":[{\"netuid\":134}]}'::jsonb)"
    );
    const rootBasket = await db.query(ROOT_BASKET_SQL);
    assert.equal(rootBasket.rows[0].root_basket[0].payload.validators.length, 1);
    assert.equal(rootBasket.rows[0].root_basket_flows[0].payload.alpha_positions[0].netuid, 134);
    await db.query(
      "insert into public.taozoom_chain_snapshots (dataset,netuid,block_number,block_hash,provider_count,payload) values ('root_basket_history',-1,12,'root-history-block',4,'{\"hotkeys\":[\"validator-1\"],\"alpha_positions\":[{\"netuid\":134}],\"subnet_aggregates\":[{\"netuid\":134}]}'::jsonb)"
    );
    const rootHistory = await db.query(ROOT_BASKET_HISTORY_SQL, [Date.now(), 8 * 60 * 60 * 1000]);
    assert.equal(rootHistory.rows.length, 1);
    assert.equal(rootHistory.rows[0].payload.subnet_aggregates[0].netuid, 134);
    await db.query(
      "insert into public.taozoom_subnet_details (netuid,payload,captured_at,last_success_at) values (134,'{\"name\":\"Subnet 134\"}'::jsonb,now(),now())"
    );
    const detail = await db.query(SUBNET_DETAIL_SQL, [134]);
    assert.equal(detail.rows[0].payload.name, "Subnet 134");
    assert.ok(detail.rows[0].last_success_at);
    await db.query(
      "insert into public.taozoom_chain_snapshots (dataset,netuid,block_number,block_hash,provider_count,payload) values ('dynamic_info',134,20,'economics-dynamic',3,'{\"subnet_name\":\"Subnet 134\",\"token_symbol\":\"ALPHA\"}'::jsonb),('emission_weights',134,20,'economics-weights',3,'{\"shares_percent\":{\"owner\":18,\"validator\":41,\"miner\":41}}'::jsonb),('block_emission',-1,20,'economics-emission',3,'{\"emission_tao_per_block\":0.5}'::jsonb),('tao_usd_price',-1,20,'economics-usd',3,'{\"accepted_price_usd\":300,\"fresh\":true}'::jsonb)"
    );
    await db.query(
      "insert into public.taozoom_health_current (netuid,indicator,status,value) values (134,'burn','green','{\"alpha_burn_30d\":12,\"buybacks_30d\":4}'::jsonb),(134,'owner_economics','yellow','{\"owner_extra_emission_alpha_30d\":2}'::jsonb),(134,'emission_split','green','{\"complete_windows\":2}'::jsonb)"
    );
    const economics = await db.query(ECONOMICS_SQL, [134]);
    assert.equal(economics.rows[0].dynamic[0].payload.subnet_name, "Subnet 134");
    assert.equal(economics.rows[0].weights[0].payload.shares_percent.owner, 18);
    assert.equal(economics.rows[0].health.length, 3);
    await db.query(
      "insert into public.taozoom_market_snapshots (dataset,snapshot_slot,payload) values ('taoswap_network_history_30d',now(),'{}'::jsonb)"
    );
    // Current Bittensor subnet IDs are not capped at the historical 131 range.
    await db.query(
      "insert into public.taozoom_root_cache_locks (netuid,locked_until) values (134,now()+interval '30 seconds')"
    );
    await db.query(
      "insert into public.taozoom_root_funds_history (netuid,captured_at,payload) values (134,now(),'{}'::jsonb)"
    );
    await assert.rejects(
      db.query("insert into public.taozoom_root_cache_locks (netuid,locked_until) values (65536,now())")
    );

    const roles = await db.query(
      "select rolname from pg_roles where rolname in ('taozoom_reader','taozoom_writer') order by rolname"
    );
    assert.deepEqual(roles.rows.map(row => row.rolname), ["taozoom_reader", "taozoom_writer"]);
  } finally {
    await db.close();
  }
});

test("Root cache lock is single-flight and can be released", async () => {
  const sql = await readFile(new URL("./neon/0001_initial_schema.sql", import.meta.url), "utf8");
  const db = new PGlite();
  try {
    await db.exec(sql);
    const first = await db.query("select public.taozoom_root_cache_try_lock(64,30) as acquired");
    const second = await db.query("select public.taozoom_root_cache_try_lock(64,30) as acquired");
    assert.equal(first.rows[0].acquired, true);
    assert.equal(second.rows[0].acquired, false);
    await db.query("select public.taozoom_root_cache_release_lock(64)");
    const third = await db.query("select public.taozoom_root_cache_try_lock(64,30) as acquired");
    assert.equal(third.rows[0].acquired, true);
  } finally {
    await db.close();
  }
});

test("health endpoint reports isolated preview without database or collectors", async () => {
  const response = await worker.fetch(new Request("https://preview.test/api/healthz"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.database, "not-connected");
  assert.equal(body.collectors, "disabled");
  assert.equal(body.productionAccess, "blocked-by-csp");
});

test("chain metadata API validates spec_version before attempting a database connection", async () => {
  const invalid = await worker.fetch(new Request("https://preview.test/api/chain-metadata?spec_version=0"), env);
  assert.equal(invalid.status, 400);
  const malformed = await worker.fetch(new Request("https://preview.test/api/chain-metadata?spec_version=abc"), env);
  assert.equal(malformed.status, 400);
  const method = await worker.fetch(new Request("https://preview.test/api/chain-metadata?spec_version=1", { method: "POST" }), env);
  assert.equal(method.status, 405);
});

test("chain metadata API fails closed when Neon Hyperdrive is not configured", async () => {
  const response = await worker.fetch(new Request("https://preview.test/api/chain-metadata?spec_version=1"), env);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, "database_not_configured");
});

test("economics API validates subnet IDs and fails closed without Neon", async () => {
  const invalid = await worker.fetch(new Request("https://preview.test/api/economics?netuid=0"), env);
  assert.equal(invalid.status, 400);
  const malformed = await worker.fetch(new Request("https://preview.test/api/economics?netuid=1x"), env);
  assert.equal(malformed.status, 400);
  const method = await worker.fetch(new Request("https://preview.test/api/economics?netuid=134", { method: "POST" }), env);
  assert.equal(method.status, 405);
  const unavailable = await worker.fetch(new Request("https://preview.test/api/economics?netuid=134"), env);
  const body = await unavailable.json();
  assert.equal(unavailable.status, 503);
  assert.equal(body.error, "database_not_configured");
});

test("subnet detail API validates netuid and fails closed without Neon", async () => {
  const invalid = await worker.fetch(new Request("https://preview.test/api/subnet-detail?netuid=1000"), env);
  assert.equal(invalid.status, 400);
  const malformed = await worker.fetch(new Request("https://preview.test/api/subnet-detail?netuid=1x"), env);
  assert.equal(malformed.status, 400);
  const method = await worker.fetch(new Request("https://preview.test/api/subnet-detail?netuid=134", { method: "POST" }), env);
  assert.equal(method.status, 405);
  const unavailable = await worker.fetch(new Request("https://preview.test/api/subnet-detail?netuid=134"), env);
  const body = await unavailable.json();
  assert.equal(unavailable.status, 503);
  assert.equal(body.error, "database_not_configured");
});

test("provider proxy accepts only explicit market-data routes", async () => {
  const funds = resolveProviderTarget("bittensor-ai/subnets/134/funds?sort=alpha");
  assert.equal(new URL(funds.target).hostname, "api.bittensor.ai");
  assert.equal(new URL(funds.target).pathname, "/api/v2/subnets/134/funds");
  assert.equal(funds.auth, "bittensor");

  const taoPrice = resolveProviderTarget("data/v1/tao/price/latest");
  assert.equal(new URL(taoPrice.target).hostname, "api.tao.com");
  assert.equal(new URL(taoPrice.target).pathname, "/data/v1/tao/price/latest");

  const subnetDetails = resolveProviderTarget("taoswap/v2/subnets/134?omit=conviction,hyperparameters");
  assert.equal(new URL(subnetDetails.target).hostname, "api.taoswap.org");
  assert.equal(subnetDetails.cache.includes("s-maxage=300"), true);

  assert.equal(resolveProviderTarget("https://evil.example/steal").error, "Invalid path");
  assert.equal(resolveProviderTarget("internal/../../secret").status, 404);
  assert.equal(resolveProviderTarget("bittensor-ai/subnets/134/funds?redirect=https://evil.example").status, 400);
});

test("provider data API rejects unsupported routes and methods", async () => {
  const invalid = await worker.fetch(new Request("https://preview.test/api/data?path=admin/secrets"), env);
  assert.equal(invalid.status, 404);
  const method = await worker.fetch(new Request("https://preview.test/api/data?path=taoswap/network-metrics", { method: "POST" }), env);
  assert.equal(method.status, 405);
  const missingKey = await worker.fetch(new Request("https://preview.test/api/data?path=bittensor-ai/subnets/134/funds"), env);
  assert.equal(missingKey.status, 503);
});

test("Root Basket validator API validates hotkeys and fails closed without Neon", async () => {
  assert.equal(normalizeBittensorHotkey("0x" + "a".repeat(64)), "a".repeat(64));
  assert.equal(normalizeBittensorHotkey("not-a-hotkey"), null);
  const invalid = await worker.fetch(new Request("https://preview.test/api/root-basket-validator?hotkey=bad"), env);
  assert.equal(invalid.status, 400);
  const method = await worker.fetch(new Request("https://preview.test/api/root-basket-validator?hotkey=" + "a".repeat(64), { method: "POST" }), env);
  assert.equal(method.status, 405);
  const unavailable = await worker.fetch(new Request("https://preview.test/api/root-basket-validator?hotkey=" + "a".repeat(64)), env);
  const body = await unavailable.json();
  assert.equal(unavailable.status, 503);
  assert.equal(body.error, "database_not_configured");
});

test("Root Basket history API validates its bounded time window", async () => {
  const oldTarget = Date.now() - 31 * 86400000;
  const invalid = await worker.fetch(new Request("https://preview.test/api/root-basket-history?target=" + oldTarget + "&tolerance=60000"), env);
  assert.equal(invalid.status, 400);
  const method = await worker.fetch(new Request("https://preview.test/api/root-basket-history", { method: "POST" }), env);
  assert.equal(method.status, 405);
  const target = Date.now();
  const unavailable = await worker.fetch(new Request("https://preview.test/api/root-basket-history?target=" + target + "&tolerance=60000"), env);
  const body = await unavailable.json();
  assert.equal(unavailable.status, 503);
  assert.equal(body.error, "database_not_configured");
});

test("Root Basket API fails closed when Neon Hyperdrive is missing", async () => {
  const response = await worker.fetch(new Request("https://preview.test/api/root-basket"), env);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, "database_not_configured");
  const method = await worker.fetch(new Request("https://preview.test/api/root-basket", { method: "POST" }), env);
  assert.equal(method.status, 405);
});

test("chain snapshot API fails closed when Neon Hyperdrive is missing", async () => {
  const response = await worker.fetch(new Request("https://preview.test/api/chain-snapshot"), env);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, "database_not_configured");
  const method = await worker.fetch(new Request("https://preview.test/api/chain-snapshot", { method: "POST" }), env);
  assert.equal(method.status, 405);
});

test("health API validates subnet IDs before attempting a database connection", async () => {
  const invalid = await worker.fetch(new Request("https://preview.test/api/health?netuid=1000"), env);
  assert.equal(invalid.status, 400);
  const malformed = await worker.fetch(new Request("https://preview.test/api/health?netuid=1x"), env);
  assert.equal(malformed.status, 400);
  const method = await worker.fetch(new Request("https://preview.test/api/health", { method: "POST" }), env);
  assert.equal(method.status, 405);
});

test("health API fails closed when Neon Hyperdrive is not configured", async () => {
  const response = await worker.fetch(new Request("https://preview.test/api/health?netuid=134"), env);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, "database_not_configured");
});

test("health payload compaction preserves key investor fields and measured owner economics", () => {
  const compact = compactHealthRow({
    netuid: 134,
    indicator: "owner_economics",
    status: "yellow",
    value: {
      detail: "verified",
      owner_uid_alpha: 9,
      owner_extra_emission_alpha_30d: 2,
      owner_extra_emission_share_sum_30d: 0.1,
      private_debug_blob: "must-not-leak",
    },
  });
  assert.equal(compact.value.detail, "verified");
  assert.equal(compact.value.owner_extra_emission_detected, true);
  assert.equal(compact.value.owner_extra_emission_alpha_30d, 2);
  assert.equal(Object.hasOwn(compact.value, "private_debug_blob"), false);
});

test("database health fails closed until Hyperdrive is configured", async () => {
  const response = await worker.fetch(new Request("https://preview.test/api/db-health"), env);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, "database_not_configured");
});

test("unported API routes fail closed and never proxy to production", async () => {
  const response = await worker.fetch(new Request("https://preview.test/api/owner-events?netuid=134"), env);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, "migration_api_not_implemented");
  assert.equal(response.headers.get("retry-after"), "300");
});

test("HTML preview blocks all external connections with CSP", async () => {
  const response = await worker.fetch(new Request("https://preview.test/"), env);
  assert.equal(response.status, 200);
  const csp = response.headers.get("content-security-policy");
  assert.ok(csp);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("static assets are served and receive security headers", async () => {
  const response = await worker.fetch(new Request("https://preview.test/assets/app.css"), env);
  assert.equal(await response.text(), "asset");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
});
