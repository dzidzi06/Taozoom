const ADDRESS = "5G3yZbXKoFmvsvY82H4T71Jy12gZrmKNtFSQVKfTELcCNp2R";
const SAMPLE_WALLETS = [
  "5GFASTQftoZcMXRuaML9brsMMZQJMqyTViMnYHQsN5mTi1hN",
  "5G2BVGassQvsBR1Ar7gxgeUPz4pycLfV7LCwwwmHNERR4gi1",
];
const BACKPROP_BASE = "https://api.backprop.finance/api";

async function readJson(url, headers = {}) {
  const response = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(8000) });
  const raw = await response.text();
  let body = null;
  try { body = JSON.parse(raw); } catch {}
  return { status: response.status, headers: { limit: response.headers.get("x-ratelimit-limit"), remaining: response.headers.get("x-ratelimit-remaining"), reset: response.headers.get("x-ratelimit-reset") }, body, raw: raw.slice(0, 400) };
}
async function readHtml(url) {
  const response = await fetch(url, { headers: { Accept: "text/html" }, signal: AbortSignal.timeout(8000) });
  return { status: response.status, html: await response.text() };
}
function brief(r) { return { status: r.status, headers: r.headers, keys: r.body && typeof r.body === "object" ? Object.keys(r.body) : [], error: r.body?.detail || r.body?.error || null }; }

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.BACKPROP_API_KEY || "";
  const auth = key ? { Authorization: "Bearer " + key, "X-API-Key": key } : {};
  const output = { checkedAt: new Date().toISOString(), keyConfigured: Boolean(key) };

  const wallets = {};
  for (const address of SAMPLE_WALLETS) {
    const row = {};
    for (const [name, path] of [
      ["positions", "/wallets/" + address + "/positions"],
      ["transactions", "/wallets/" + address + "/transactions?limit=10"],
      ["pnl", "/wallets/" + address + "/pnl?window=7d"],
    ]) {
      try {
        const r = await readJson(BACKPROP_BASE + path, auth);
        row[name] = brief(r);
        const b = r.body || {};
        const items = Array.isArray(b) ? b : Array.isArray(b.items) ? b.items : [];
        if (name === "positions") {
          const active = items.filter(x => Number(x.netuid) > 0 && Number(x.alpha_held) > 0);
          row[name].netuids = [...new Set(active.map(x => Number(x.netuid)))];
          row[name].valueTao = active.reduce((s,x) => s + (Number(x.alpha_held)||0)*(Number(x.price)||0),0);
          row[name].realizedPnlTao = active.reduce((s,x) => s + (Number(x.realized_pnl_tao)||0),0);
          row[name].costEstimated = active.some(x => x.cost_estimated === true);
        }
        if (name === "transactions") {
          row[name].first = items.slice(0,3).map(x => ({time:x.time,kind:x.kind,netuid:x.netuid}));
          row[name].next = b.next || null;
        }
        if (name === "pnl") row[name].data = b;
      } catch (e) { row[name] = { error: e?.name || "fetch_error" }; }
    }
    try {
      const p = await readHtml("https://backprop.finance/dtao/profile/" + address);
      const html = p.html;
      const text = html.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<[^>]+>/g," ").replace(/\s+/g," ");
      const snippets = ["Realized PnL","Current Balance","Allocation","Transactions"].map(term => {
        const i = text.indexOf(term);
        return {term,context:i>=0?text.slice(Math.max(0,i-100),i+260):null};
      });
      row.profilePage = {status:p.status,htmlLength:html.length,snippets};
    } catch (e) { row.profilePage = {error:e?.name || "fetch_error"}; }
    wallets[address] = row;
  }
  output.wallets = wallets;

  try {
    const r = await readJson(BACKPROP_BASE + "/subnets");
    const b = r.body || {};
    const items = Array.isArray(b) ? b : Array.isArray(b.items) ? b.items : Array.isArray(b.subnets) ? b.subnets : [];
    output.subnets = { ...brief(r), count:items.length, sample:items.slice(0,5) };
  } catch (e) { output.subnets = {error:e?.name || "fetch_error"}; }

  try {
    const page = await readHtml("https://backprop.finance/leaderboard");
    const html = page.html;
    const addresses = [...new Set(html.match(/5[1-9A-HJ-NP-Za-km-z]{47}/g) || [])];
    const profilePaths = [...new Set([...html.matchAll(/(?:https?:\/\/backprop\.finance)?(\/dtao\/profile\/[A-Za-z0-9]+)/g)].map(m=>m[1]))];
    const contexts = ["Realized PnL","5GZJzCoZ","Traders"].map(term => {
      const i=html.indexOf(term);
      return {term,context:i>=0?html.slice(Math.max(0,i-180),i+450):null};
    });
    const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]);
    output.leaderboard = {status:page.status,htmlLength:html.length,addresses:addresses.slice(0,30),addressCount:addresses.length,profilePaths:profilePaths.slice(0,30),scriptCount:scripts.length,contexts};
  } catch (e) { output.leaderboard = {error:e?.name || "fetch_error"}; }

  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json(output);
};
