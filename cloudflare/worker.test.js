import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import worker from "./worker.js";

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
      "insert into public.taozoom_market_snapshots (dataset,snapshot_slot,payload) values ('taoswap_network_history_30d',now(),'{}'::jsonb)"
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

test("database health fails closed until Hyperdrive is configured", async () => {
  const response = await worker.fetch(new Request("https://preview.test/api/db-health"), env);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, "database_not_configured");
});

test("unported API routes fail closed and never proxy to production", async () => {
  const response = await worker.fetch(new Request("https://preview.test/api/data"), env);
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
