const json = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Liveness endpoint: confirms the preview Worker is running without touching
    // Neon, Supabase, production APIs, or any collector.
    if (url.pathname === "/api/healthz") {
      return json({
        ok: true,
        service: "taozoom-migration-preview",
        mode: "static-shell-only",
        database: "not-connected",
        collectors: "disabled",
      });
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

    return env.ASSETS.fetch(request);
  },
};
