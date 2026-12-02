import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function freshnessLimits(indicator: string) {
  // Public surface probes every 15 min. The subnet collector rotates one subnet
  // every 5 min (~11 h for 132 entries); daily chain economics stay fresh through a full sweep.
  if (indicator === "api") return { fresh: 30 * 60, aging: 2 * 60 * 60 };
  if (indicator === "owner") return { fresh: 30 * 60 * 60, aging: 48 * 60 * 60 };
  if (["burn", "owner_economics", "emission_split"].includes(indicator)) {
    return { fresh: 14 * 60 * 60, aging: 24 * 60 * 60 };
  }
  return { fresh: 6 * 60 * 60, aging: 12 * 60 * 60 };
}

function addFreshness(row: any, nowMs: number) {
  const verified = row.verified_at ? Date.parse(row.verified_at) : NaN;
  const ageSeconds = Number.isFinite(verified) ? Math.max(0, Math.floor((nowMs - verified) / 1000)) : null;
  const limits = freshnessLimits(String(row.indicator || ""));
  let freshness = "unverified";
  if (ageSeconds !== null) {
    if (ageSeconds <= limits.fresh) freshness = "fresh";
    else if (ageSeconds <= limits.aging) freshness = "aging";
    else freshness = "stale";
  }
  return { ...row, freshness, age_seconds: ageSeconds };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  try {
    const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const publicKey = publishableKeys.default;
    if (!publicKey || req.headers.get("apikey") !== publicKey) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const secretKey = secretKeys.default;
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!supabaseUrl || !secretKey) throw new Error("Server configuration unavailable");
    const url = new URL(req.url);
    const netuidParam = url.searchParams.get("netuid");
    if (netuidParam !== null && !/^\d{1,3}$/.test(netuidParam)) {
      return Response.json({ error: "Invalid netuid" }, { status: 400, headers: corsHeaders });
    }
    const supabase = createClient(supabaseUrl, secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const data: any[] = [];
    const pageSize = 1000;
    let offset = 0;
    for (let page = 0; page < 10; page++) {
      let query = supabase.from("taozoom_health_current")
        .select("netuid,indicator,status,value,source,observed_at,verified_at,updated_at")
        .order("netuid", { ascending: true }).order("indicator", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (netuidParam !== null) query = query.eq("netuid", Number(netuidParam));
      const { data: rows, error } = await query;
      if (error) throw error;
      const batch = rows ?? [];
      data.push(...batch);
      if (batch.length < pageSize) break;
      offset += pageSize;
    }
    const now = new Date();
    const enriched = data.map(row => addFreshness(row, now.getTime()));
    const freshnessSummary = enriched.reduce((acc: any, row: any) => {
      acc[row.freshness] = (acc[row.freshness] || 0) + 1;
      return acc;
    }, {});
    return Response.json({
      ok: true, count: enriched.length, generated_at: now.toISOString(),
      freshness_policy: {
        basis: "verified_at; unknown/null verification is unverified",
        api: { fresh_max_minutes: 30, aging_max_hours: 2, stale_after_hours: 2 },
        subnet_metrics: { fresh_max_hours: 6, aging_max_hours: 12, stale_after_hours: 12 },
        economics_metrics: { fresh_max_hours: 14, aging_max_hours: 24, stale_after_hours: 24 },
        owner_concentration: { refresh_target_hours: 24, fresh_max_hours: 30, aging_max_hours: 48, stale_after_hours: 48 }
      },
      freshness_summary: freshnessSummary,
      data: enriched,
    }, {
      headers: { ...corsHeaders, "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=120" },
    });
  } catch (_error) {
    return Response.json({ error: "Health data temporarily unavailable" }, { status: 500, headers: corsHeaders });
  }
});