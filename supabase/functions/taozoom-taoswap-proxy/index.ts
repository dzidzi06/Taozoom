import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const UPSTREAM = "https://api.taoswap.org";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Max-Age": "86400"
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return Response.json({ error: true, message: "Method not allowed" }, { status: 405, headers: cors });

  const incoming = new URL(req.url);
  const path = incoming.searchParams.get("path") ?? "";
  const allowed = new Set(["network-metrics/", "network-metrics/history/"]);
  if (!allowed.has(path)) {
    return Response.json({ error: true, message: "Endpoint not allowed" }, { status: 400, headers: cors });
  }

  const upstream = new URL(UPSTREAM + "/" + path);
  if (path === "network-metrics/history/") {
    const from = incoming.searchParams.get("date_from") ?? "";
    const to = incoming.searchParams.get("date_to") ?? "";
    const resolution = incoming.searchParams.get("resolution") ?? "day";
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    if (!datePattern.test(from) || !datePattern.test(to) || !["hour", "4h", "day"].includes(resolution)) {
      return Response.json({ error: true, message: "Invalid history parameters" }, { status: 400, headers: cors });
    }
    const start = Date.parse(from + "T00:00:00Z");
    const end = Date.parse(to + "T23:59:59Z");
    const span = (end - start) / 86400000;
    if (!Number.isFinite(span) || span < 0 || span > 370) {
      return Response.json({ error: true, message: "Date range must be between 1 and 370 days" }, { status: 400, headers: cors });
    }
    if (resolution === "hour" && span >= 90) {
      return Response.json({ error: true, message: "Hourly history is limited to 90 days" }, { status: 400, headers: cors });
    }
    upstream.searchParams.set("date_from", from);
    upstream.searchParams.set("date_to", to);
    upstream.searchParams.set("resolution", resolution);
  }

  try {
    const response = await fetch(upstream.toString(), {
      headers: { "Accept": "application/json" },
      signal: AbortSignal.timeout(20000)
    });
    const body = await response.text();
    return new Response(body, {
      status: response.status,
      headers: {
        ...cors,
        "Content-Type": response.headers.get("content-type") ?? "application/json",
        "Cache-Control": "public, s-maxage=180, stale-while-revalidate=600"
      }
    });
  } catch (error) {
    return Response.json(
      { error: true, message: "Taoswap upstream unavailable", detail: String(error) },
      { status: 502, headers: cors }
    );
  }
});