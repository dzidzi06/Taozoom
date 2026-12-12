import { Client } from "pg";

const json = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...extraHeaders,
    },
  });

const PREVIEW_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
].join("; ");

async function servePreviewAsset(request, env) {
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if ((headers.get("content-type") || "").toLowerCase().includes("text/html")) {
    // Existing frontend modules still contain production Supabase URLs.
    // Block browser-side connections to every external API/database until
    // routes have been ported and deliberately allowlisted.
    headers.set("content-security-policy", PREVIEW_CSP);
    headers.set("cache-control", "no-store");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function databaseHealth(env) {
  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) {
    return json({
      ok: false,
      error: "database_not_configured",
      message: "Hyperdrive Neon n'est pas encore connecté.",
    }, 503);
  }

  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
    statement_timeout: 5000,
  });

  try {
    await client.connect();
    await client.query("SELECT 1");
    return json({ ok: true, database: "connected", provider: "neon-via-hyperdrive" });
  } catch {
    // Do not leak database hostnames, usernames, or connection details.
    return json({ ok: false, error: "database_unavailable" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/healthz") {
      return json({
        ok: true,
        service: "taozoom-migration-preview",
        mode: "isolated-static-preview",
        database: "not-connected",
        collectors: "disabled",
        productionAccess: "blocked-by-csp",
      });
    }

    if (url.pathname === "/api/db-health") {
      return databaseHealth(env);
    }

    // Fail closed until each API route has been ported and contract-tested.
    // Never proxy migration traffic to the live Supabase/Vercel environment.
    if (url.pathname.startsWith("/api/")) {
      return json(
        {
          ok: false,
          error: "migration_api_not_implemented",
          message: "Cette route n'est pas encore migrée. L'API de production reste séparée.",
        },
        503,
        { "retry-after": "300" },
      );
    }

    return servePreviewAsset(request, env);
  },
};
