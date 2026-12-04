import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

const json = (body: unknown, status = 200, extra: Record<string,string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, ...extra } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const netuid = Number(new URL(req.url).searchParams.get("netuid"));
  if (!Number.isInteger(netuid) || netuid < 1 || netuid > 131) {
    return json({ error: "netuid must be an integer between 1 and 131" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey) return json({ error: "Cache service unavailable" }, 503);

  const db = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(supabaseUrl + "/rest/v1/" + path, {
      ...init,
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey,
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(10000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error("Database " + response.status + ": " + text.slice(0, 160));
    return text ? JSON.parse(text) : null;
  };

  let cached: any = null;
  try {
    const rows = await db("taozoom_root_funds_cache?netuid=eq." + netuid + "&select=netuid,payload,source,captured_at,expires_at,last_error");
    cached = Array.isArray(rows) ? rows[0] : null;
    if (cached && Date.parse(cached.expires_at) > Date.now()) {
      return json({ ...cached.payload, _cache: { hit: true, captured_at: cached.captured_at, expires_at: cached.expires_at } }, 200, {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      });
    }
  } catch (error) {
    return json({ error: "Central cache read failed", detail: String(error).slice(0, 160) }, 503);
  }

  try {
    const keys = await db("rpc/taozoom_get_bittensor_api_keys", { method: "POST", body: "{}" });
    const apiKeys = Array.isArray(keys) ? keys.filter((key: unknown) => typeof key === "string" && key.length >= 20) as string[] : [];
    if (!apiKeys.length) throw new Error("No Bittensor.ai API key is available in Supabase Vault");

    let upstream: Response | null = null;
    let lastFailure = "Bittensor.ai unavailable";
    for (const key of apiKeys) {
      try {
        const response = await fetch("https://api.bittensor.ai/api/v2/subnets/" + netuid + "/funds", {
          headers: { Accept: "application/json", Authorization: "Bearer " + key },
          signal: AbortSignal.timeout(12000),
        });
        if (response.ok) {
          upstream = response;
          break;
        }
        lastFailure = "Bittensor.ai HTTP " + response.status;
        if (![401, 403, 429, 500, 502, 503, 504].includes(response.status)) break;
      } catch (error) {
        lastFailure = error instanceof Error ? error.message : "Upstream timeout";
      }
    }

    if (!upstream) throw new Error(lastFailure);
    const payload = await upstream.json();
    const capturedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    await db("taozoom_root_funds_cache?on_conflict=netuid", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        netuid,
        payload,
        source: "bittensor.ai",
        captured_at: capturedAt,
        expires_at: expiresAt,
        last_error: null,
        updated_at: capturedAt,
      }),
    });
    return json({ ...payload, _cache: { hit: false, captured_at: capturedAt, expires_at: expiresAt } }, 200, {
      "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
    });
  } catch (error) {
    if (cached?.payload) {
      return json({ ...cached.payload, _cache: { hit: false, stale: true, captured_at: cached.captured_at, error: String(error).slice(0, 160) } }, 200, {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
        "X-TaoZoom-Cache": "stale-fallback",
      });
    }
    return json({ error: "Upstream API unavailable and no cached snapshot exists", detail: String(error).slice(0, 160) }, 502);
  }
});
