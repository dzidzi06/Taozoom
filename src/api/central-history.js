const SUPABASE_URL = (process.env.SUPABASE_URL || "https://pathzbfbsgztwgdhkvxp.supabase.co").replace(/\/$/, "");
const PUBLIC_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";
const PERIODS = { "24h": 86400, "7d": 7 * 86400, "30d": 30 * 86400, "90d": 90 * 86400 };

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function compactHistoryRow(row, dataset, netuid) {
  const payload = row.payload || {};
  if (dataset === "tao_price") {
    return { ...row, payload: { price_usd: payload.price_usd ?? null } };
  }
  const key = dataset === "subnet_pools" ? "subnet_pools" : "subnet_emissions";
  const source = Array.isArray(payload?._embedded?.[key]) ? payload._embedded[key] : [];
  if (netuid !== "all") {
    const item = source.find(x => Number(x.netuid) === Number(netuid));
    const compact = item ? (dataset === "subnet_pools"
      ? { netuid: Number(item.netuid), tao_in_tao: item.tao_in_tao ?? null }
      : { netuid: Number(item.netuid), emissions_per_day_tao: item.emissions_per_day_tao ?? null, owner_emissions_per_day_tao: item.owner_emissions_per_day_tao ?? null }) : null;
    return { ...row, payload: { _embedded: { [key]: compact ? [compact] : [] } } };
  }
  if (dataset === "subnet_pools") {
    let root = null, total = 0, hasTotal = false;
    for (const item of source) {
      const value = numberOrNull(item.tao_in_tao);
      if (value === null) continue;
      if (Number(item.netuid) === 0) root = value;
      else { total += value; hasTotal = true; }
    }
    const compact = [];
    if (root !== null) compact.push({ netuid: 0, tao_in_tao: root });
    if (hasTotal) compact.push({ netuid: 1, tao_in_tao: total });
    return { ...row, payload: { _embedded: { [key]: compact } } };
  }
  let total = 0, owner = 0, valid = false;
  for (const item of source) {
    if (Number(item.netuid) === 0) continue;
    const emission = numberOrNull(item.emissions_per_day_tao);
    const ownerEmission = numberOrNull(item.owner_emissions_per_day_tao);
    if (emission !== null) { total += emission; valid = true; }
    if (ownerEmission !== null) owner += ownerEmission;
  }
  return { ...row, payload: { _embedded: { [key]: [{ netuid: 1, emissions_per_day_tao: valid ? total : null, owner_emissions_per_day_tao: owner }] } } };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const dataset = String(req.query?.dataset || "");
  if (!["subnet_metrics", "tao_price", "subnet_pools", "subnet_emissions"].includes(dataset)) {
    return res.status(400).json({ error: "Invalid dataset" });
  }
  if (dataset === "subnet_metrics") {
    try {
      const query = new URLSearchParams({ select: "payload,snapshot_slot,captured_at", dataset: "eq.subnet_metrics", order: "snapshot_slot.desc", limit: "1" });
      const response = await fetch(SUPABASE_URL + "/rest/v1/taozoom_market_snapshots?" + query, {
        headers: { apikey: PUBLIC_KEY, Authorization: "Bearer " + PUBLIC_KEY, Accept: "application/json" },
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw new Error("Supabase HTTP " + response.status);
      const rows = await response.json();
      const source = rows?.[0]?.payload?._embedded?.subnets;
      const subnets = Array.isArray(source) ? source
        .filter(x => Number.isInteger(Number(x.netuid)) && Number(x.netuid) > 0)
        .map(x => ({ netuid: Number(x.netuid), name: String(x.name || ("Subnet " + x.netuid)) }))
        .sort((a, b) => a.netuid - b.netuid) : [];
      res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=3600, stale-if-error=86400");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.status(200).json({ subnets, snapshot_at: rows?.[0]?.snapshot_slot || rows?.[0]?.captured_at || null });
    } catch (error) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(503).json({ error: "Central subnet snapshot unavailable" });
    }
  }

  const period = String(req.query?.period || "7d");
  const netuid = String(req.query?.netuid || "all");
  if (!Object.prototype.hasOwnProperty.call(PERIODS, period)) return res.status(400).json({ error: "Invalid period" });
  if (netuid !== "all" && (!/^\d{1,3}$/.test(netuid) || Number(netuid) < 1)) return res.status(400).json({ error: "Invalid netuid" });

  try {
    const from = new Date(Date.now() - PERIODS[period] * 1000).toISOString();
    const query = new URLSearchParams({
      select: "dataset,snapshot_slot,captured_at,payload",
      dataset: "eq." + dataset,
      snapshot_slot: "gte." + from,
      order: "snapshot_slot.desc",
      limit: "1000"
    });
    const response = await fetch(SUPABASE_URL + "/rest/v1/taozoom_market_snapshots?" + query, {
      headers: { apikey: PUBLIC_KEY, Authorization: "Bearer " + PUBLIC_KEY, Accept: "application/json" },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("Supabase HTTP " + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Invalid snapshot response");
    const records = rows.map(row => compactHistoryRow(row, dataset, netuid)).reverse();
    const ttl = dataset === "tao_price" ? 900 : 3600;
    res.setHeader("Cache-Control", "public, s-maxage=" + ttl + ", stale-while-revalidate=1800, stale-if-error=86400");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-TaoZoom-History-Records", String(records.length));
    return res.status(200).json({ records });
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Central history temporarily unavailable" });
  }
};
