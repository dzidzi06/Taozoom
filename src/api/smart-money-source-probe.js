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
  return { status: response.status, contentType: response.headers.get("content-type"), body, raw: raw.slice(0, 1000) };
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
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const kind = String(req.query?.kind || "all");
  if (!["all", "backprop", "tao"].includes(kind)) return res.status(400).json({ error: "Invalid kind" });

  const output = { checkedAt: new Date().toISOString(), candidateAddress: ADDRESS };
  if (kind === "all" || kind === "backprop") {
    const key = process.env.BACKPROP_API_KEY || "";
    const auth = key ? { Authorization: "Bearer " + key, "X-API-Key": key } : {};
    const specResult = await readJson(BACKPROP_BASE + "/api/openapi.json", auth);
    const spec = specResult.body || {};
    const paths = spec.paths || {};
    const selectedPaths = Object.keys(paths).filter(path =>
      /wallets|accounts|leaderboard|trader|screener|subnets\/trades|top-purchases/i.test(path)
    );
    const operations = {};
    for (const path of selectedPaths) {
      const item = paths[path] || {};
      operations[path] = {};
      for (const [method, operation] of Object.entries(item)) {
        if (!["get", "post"].includes(method)) continue;
        operations[path][method] = {
          operationId: operation?.operationId || null,
          summary: operation?.summary || null,
          parameters: (operation?.parameters || []).map(p => ({
            name: p.name, in: p.in, required: Boolean(p.required), schema: p.schema || null,
          })),
          security: operation?.security || null,
          responseCodes: Object.keys(operation?.responses || {}),
        };
      }
    }
    const schemas = spec.components?.schemas || {};
    const relevantSchemas = Object.fromEntries(Object.entries(schemas).filter(([name]) =>
      /wallet|account|position|pnl|transaction|trade|leaderboard|pagination/i.test(name)
    ));
    output.backprop = {
      keyConfigured: Boolean(key),
      specStatus: specResult.status,
      specContentType: specResult.contentType,
      title: spec.info?.title || null,
      version: spec.info?.version || null,
      servers: spec.servers || [],
      securitySchemes: spec.components?.securitySchemes || {},
      operations,
      schemaNames: Object.keys(relevantSchemas),
      schemas: relevantSchemas,
    };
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
          }));
        }
        if (name === "balance" && result.body) {
          const b = result.body;
          const positions = Array.isArray(b.stake_positions) ? b.stake_positions : [];
          results[name].positionCount = positions.length;
          results[name].netuids = [...new Set(positions.map(p => Number(p.netuid)).filter(Number.isInteger))];
          results[name].totalBalanceRao = b.total_balance_rao ?? null;
          results[name].totalStakedRao = b.total_staked_rao ?? null;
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
