const ADDRESS = "5G3yZbXKoFmvsvY82H4T71Jy12gZrmKNtFSQVKfTELcCNp2R";
const BACKPROP_BASE = "https://api.backprop.finance";
const TAO_BASE = "https://api.tao.com/data/v1";

async function readJson(url, headers = {}) {
  const response = await fetch(url, {
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(8000),
  });
  const raw = await response.text();
  let body = null;
  try { body = JSON.parse(raw); } catch {}
  return { status: response.status, contentType: response.headers.get("content-type"), body, raw: raw.slice(0, 1200) };
}

function shape(result) {
  const body = result.body;
  const embedded = body?._embedded || {};
  const collections = Object.fromEntries(Object.entries(embedded).map(([k, v]) => [k, Array.isArray(v) ? { count: v.length, firstKeys: Object.keys(v[0] || {}) } : typeof v]));
  return {
    status: result.status,
    contentType: result.contentType,
    keys: body && typeof body === "object" ? Object.keys(body) : [],
    collections,
    pagination: body?.pagination || null,
    freshness: body?.freshness || null,
    error: body?.error || null,
    preview: body ? null : result.raw,
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const kind = String(req.query?.kind || "all");
  if (!["all", "backprop", "tao"].includes(kind)) return res.status(400).json({ error: "Invalid kind" });

  const output = { checkedAt: new Date().toISOString(), candidateAddress: ADDRESS };
  if (kind === "all" || kind === "backprop") {
    const key = process.env.BACKPROP_API_KEY || "";
    const paths = ["/", "/openapi.json", "/swagger.json", "/docs", "/v1/openapi.json", "/api/openapi.json"];
    const results = [];
    for (const path of paths) {
      try {
        const result = await readJson(BACKPROP_BASE + path, key ? {
          Authorization: "Bearer " + key,
          "X-API-Key": key,
        } : {});
        const body = result.body;
        results.push({
          path,
          status: result.status,
          contentType: result.contentType,
          jsonKeys: body && typeof body === "object" ? Object.keys(body) : [],
          openApiPaths: body?.paths && typeof body.paths === "object" ? Object.keys(body.paths).slice(0, 100) : [],
          title: body?.info?.title || body?.title || null,
          version: body?.info?.version || body?.openapi || null,
          preview: body ? null : result.raw.slice(0, 240),
        });
        if (body?.paths && Object.keys(body.paths).length) break;
      } catch (error) {
        results.push({ path, error: error?.name || "fetch_error" });
      }
    }
    output.backprop = { keyConfigured: Boolean(key), results };
  }
  if (kind === "all" || kind === "tao") {
    const endpoints = [
      ["balance", "/accounts/" + ADDRESS + "/balance/latest"],
      ["performance", "/accounts/" + ADDRESS + "/performance?timeframe=7d"],
      ["transactions", "/accounts/" + ADDRESS + "/transactions?limit=10"],
    ];
    const results = {};
    for (const [name, path] of endpoints) {
      try {
        const result = await readJson(TAO_BASE + path);
        results[name] = shape(result);
        if (name === "transactions" && result.body) {
          const rows = Object.values(result.body?._embedded || {}).find(Array.isArray) || [];
          results[name].recentRows = rows.slice(0, 5).map(row => ({
            timestamp: row.timestamp || row.created_at || row.time || null,
            type: row.type || row.action || row.event_type || null,
            netuid: row.netuid ?? row.subnet_id ?? null,
            keys: Object.keys(row || {}),
          }));
        }
        if (name === "balance" && result.body) {
          const b = result.body;
          const rows = Object.values(b?._embedded || {}).find(Array.isArray) || [];
          results[name].sample = rows[0] ? Object.fromEntries(Object.entries(rows[0]).slice(0, 20)) : Object.fromEntries(Object.entries(b).filter(([k]) => !k.startsWith("_")));
        }
      } catch (error) {
        results[name] = { error: error?.name || "fetch_error" };
      }
    }
    output.tao = results;
  }
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json(output);
};
