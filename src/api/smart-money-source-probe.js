const ADDRESS = "5G3yZbXKoFmvsvY82H4T71Jy12gZrmKNtFSQVKfTELcCNp2R";
const BACKPROP_BASE = "https://api.backprop.finance/api";
const TAO_BASE = "https://api.tao.com/data/v1";

async function readJson(url, headers = {}) {
  const response = await fetch(url, {
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(8000),
  });
  const raw = await response.text();
  let body = null;
  try { body = JSON.parse(raw); } catch {}
  return {
    status: response.status,
    contentType: response.headers.get("content-type"),
    headers: {
      limit: response.headers.get("x-ratelimit-limit"),
      remaining: response.headers.get("x-ratelimit-remaining"),
      reset: response.headers.get("x-ratelimit-reset"),
      retryAfter: response.headers.get("retry-after"),
    },
    body,
    raw: raw.slice(0, 500),
  };
}
function brief(result) {
  const b = result.body;
  return { status: result.status, contentType: result.contentType, headers: result.headers, keys: b && typeof b === "object" ? Object.keys(b) : [], error: b?.detail || b?.error || null };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const kind = String(req.query?.kind || "all");
  if (!["all", "backprop", "tao"].includes(kind)) return res.status(400).json({ error: "Invalid kind" });
  const output = { checkedAt: new Date().toISOString(), candidateAddress: ADDRESS };

  if (kind === "all" || kind === "backprop") {
    const key = process.env.BACKPROP_API_KEY || "";
    const auth = key ? { Authorization: "Bearer " + key, "X-API-Key": key } : {};
    const names = ["pnl_all", "pnl_history_all", "positions", "transactions", "global_trades", "top_purchases_64", "top_purchases_92", "top_purchases_100", "account"];
    const urls = {
      pnl_all: BACKPROP_BASE + "/wallets/" + ADDRESS + "/pnl?window=all",
      pnl_history_all: BACKPROP_BASE + "/wallets/" + ADDRESS + "/pnl/history?window=all&limit=5",
      positions: BACKPROP_BASE + "/wallets/" + ADDRESS + "/positions",
      transactions: BACKPROP_BASE + "/wallets/" + ADDRESS + "/transactions?limit=10",
      global_trades: BACKPROP_BASE + "/subnets/trades?limit=100&kind=trade",
      top_purchases_64: BACKPROP_BASE + "/subnets/64/statistics/top-purchases?timeRange=7d",
      top_purchases_92: BACKPROP_BASE + "/subnets/92/statistics/top-purchases?timeRange=7d",
      top_purchases_100: BACKPROP_BASE + "/subnets/100/statistics/top-purchases?timeRange=7d",
      account: BACKPROP_BASE + "/accounts/" + ADDRESS,
    };
    const bp = {};
    for (const name of names) {
      try {
        const r = await readJson(urls[name], auth);
        const b = r.body || {};
        bp[name] = brief(r);
        if (name === "pnl_all" || name === "pnl_history_all" || name === "account") bp[name].data = b;
        if (name === "positions") {
          const rows = Array.isArray(b) ? b : Array.isArray(b.items) ? b.items : Array.isArray(b.positions) ? b.positions : [];
          const active = rows.filter(x => Number(x.netuid) > 0 && Number(x.alpha_held) > 0);
          bp[name].count = rows.length;
          bp[name].activeNetuids = [...new Set(active.map(x => Number(x.netuid)))];
          bp[name].estimatedTaoValue = active.reduce((sum, x) => sum + (Number(x.alpha_held) || 0) * (Number(x.price) || 0), 0);
          bp[name].sample = active.slice(0, 4);
        }
        if (name === "transactions" || name === "global_trades" || name.startsWith("top_purchases_")) {
          const rows = Array.isArray(b) ? b : Array.isArray(b.items) ? b.items : Array.isArray(b.trades) ? b.trades : Array.isArray(b.topBuyTrades) ? b.topBuyTrades : Array.isArray(b.body?.topBuyTrades) ? b.body.topBuyTrades : [];
          bp[name].count = rows.length;
          bp[name].next = b.next ?? b.pagination?.next ?? b.pagination?.next_cursor ?? null;
          bp[name].sample = rows.slice(0, 5);
        }
      } catch (error) { bp[name] = { error: error?.name || "fetch_error" }; }
    }

    try {
      const page = await fetch("https://backprop.finance/leaderboard", { headers: { Accept: "text/html" }, signal: AbortSignal.timeout(8000) });
      const html = await page.text();
      const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]).slice(0, 30);
      const profileLinks = [...html.matchAll(/href="([^"]*\/dtao\/profile\/[^"]+)"/g)].map(m => m[1]).slice(0, 100);
      output.backpropLeaderboard = { status: page.status, htmlLength: html.length, scriptCount: scripts.length, scripts, profileLinkCount: profileLinks.length, profileLinks };
    } catch (error) { output.backpropLeaderboard = { error: error?.name || "fetch_error" }; }

    output.backprop = { keyConfigured: Boolean(key), results: bp };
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
        const r = await readJson(TAO_BASE + path);
        const b = r.body || {};
        results[name] = brief(r);
        if (name === "transactions") {
          const rows = Object.values(b?._embedded || {}).find(Array.isArray) || [];
          results[name].recentRows = rows.slice(0, 4).map(row => ({ timestamp: row.timestamp, type: row.type, netuid: row.netuid }));
        }
        if (name === "balance") {
          const positions = Array.isArray(b.stake_positions) ? b.stake_positions : [];
          results[name].positionCount = positions.length;
          results[name].netuids = [...new Set(positions.map(p => Number(p.netuid)).filter(Number.isInteger))];
          results[name].totalBalanceRao = b.total_balance_rao ?? null;
          results[name].totalStakedRao = b.total_staked_rao ?? null;
        }
      } catch (error) { results[name] = { error: error?.name || "fetch_error" }; }
    }
    output.tao = results;
  }
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json(output);
};
