const { gzipSync } = require("zlib");
const SUPABASE_URL = "https://pathzbfbsgztwgdhkvxp.supabase.co";
const SUPABASE_PUBLIC_KEY = "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";
const CACHE_TTL = 15 * 60 * 1000;
let memoryBundle = null;
let memoryBundleAt = 0;
let inFlight = null;

async function latest(dataset) {
  // Match the existing covering index exactly. Validate provider_count after
  // fetching the newest row instead of filtering it in PostgREST.
  const q = new URLSearchParams({
    select: "payload,captured_at,block_number,provider_count",
    dataset: "eq." + dataset,
    netuid: "eq.-1",
    order: "captured_at.desc",
    limit: "1"
  });
  // Read the collector-maintained latest snapshot table: it avoids scanning
  // the full historical chain_snapshots table on every cold Vercel instance.
  const r = await fetch(SUPABASE_URL + "/rest/v1/taozoom_backup_chain_latest?" + q.toString(), {
    headers: {
      apikey: SUPABASE_PUBLIC_KEY,
      Authorization: "Bearer " + SUPABASE_PUBLIC_KEY,
      Accept: "application/json"
    },
    signal: AbortSignal.timeout(20000)
  });
  if (!r.ok) throw new Error("Supabase " + dataset + " HTTP " + r.status);
  const rows = await r.json();
  const row = Array.isArray(rows) ? rows[0] || null : null;
  if (!row || Number(row.provider_count) < 2) throw new Error("verified_" + dataset + "_snapshot_unavailable");
  return row;
}

async function getBundle() {
  if (memoryBundle && Date.now() - memoryBundleAt < CACHE_TTL) return { bundle: memoryBundle, stale: false };
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      // Sequential reads reduce simultaneous pressure on the Supabase database.
      const rootBasket = await latest("root_baskets");
      const rootBasketFlows = await latest("root_basket_flows");
      if (!rootBasket.payload || !Array.isArray(rootBasket.payload.validators)) {
        throw new Error("verified_root_basket_snapshot_unavailable");
      }
      if (!rootBasketFlows.payload || !Array.isArray(rootBasketFlows.payload.alpha_positions)) {
        throw new Error("verified_root_basket_flows_unavailable");
      }
      const bundle = { rootBasket, rootBasketFlows };
      memoryBundle = bundle;
      memoryBundleAt = Date.now();
      return { bundle, stale: false };
    } catch (error) {
      // Keep the last verified data available during temporary database overload.
      if (memoryBundle) return { bundle: memoryBundle, stale: true, error };
      throw error;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const result = await getBundle();
    const body = JSON.stringify({
      rootBasket: result.bundle.rootBasket,
      rootBasketFlows: result.bundle.rootBasketFlows,
      stale: !!result.stale,
      stale_reason: result.error ? String(result.error.message || result.error).slice(0, 180) : null
    });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=1800, stale-if-error=86400");
    res.setHeader("Vary", "Accept-Encoding");
    if (/\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""))) {
      const compressed = gzipSync(body, { level: 6 });
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Content-Length", String(compressed.length));
      return res.status(200).send(compressed);
    }
    return res.status(200).send(body);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({
      error: "Root Basket snapshot unavailable",
      detail: error instanceof Error ? error.message : "upstream error"
    });
  }
};
