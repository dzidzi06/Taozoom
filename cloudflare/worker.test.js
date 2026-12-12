import test from "node:test";
import assert from "node:assert/strict";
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
