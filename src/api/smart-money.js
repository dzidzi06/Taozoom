const BACKPROP_WEB = "https://backprop.finance/api";
const BACKPROP_API = "https://api.backprop.finance/api";
const PAGE_SIZE = 20;
const MAX_PAGE = 500;
const MIN_REALIZED_PNL = 200;
const MIN_ALPHA_TAO = 50;
const MIN_SUBNETS = 2;
const ACTIVE_DAYS = 7;

function number(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function getJson(url, headers = {}) {
  const response = await fetch(url, {
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(8000),
  });
  const raw = await response.text();
  let body = null;
  try { body = JSON.parse(raw); } catch {}
  return { status: response.status, body };
}

async function mapLimit(items, concurrency, fn) {
  const output = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      try { output[index] = await fn(items[index], index); }
      catch (error) { output[index] = { verified: false, error: error?.name || "fetch_error" }; }
    }
  }));
  return output;
}

function summarizeTransactions(body, now) {
  const items = Array.isArray(body?.items) ? body.items : [];
  const next = body?.next ?? null;
  const cutoff7d = now - ACTIVE_DAYS * 86400000;
  const cutoff24h = now - 86400000;
  const times = items.map(event => Date.parse(event.time || "")).filter(Number.isFinite);
  const oldestTime = times.length ? Math.min(...times) : NaN;
  const coverage7dComplete = !next || (Number.isFinite(oldestTime) && oldestTime < cutoff7d);
  const coverage24hComplete = !next || (Number.isFinite(oldestTime) && oldestTime < cutoff24h);

  const alphaEvents = items.filter(event =>
    Number(event.netuid) > 0 &&
    event.time &&
    String(event.kind || "").toLowerCase() !== "fee"
  );
  // L'activité qualifiante doit correspondre à une vraie opération dTAO,
  // pas à un simple événement de portefeuille ou à un frais.
  const tradeEvents = alphaEvents.filter(event =>
    ["buy", "sell", "swap"].includes(String(event.kind || "").toLowerCase())
  );
  const recent7d = tradeEvents.filter(event => Date.parse(event.time) >= cutoff7d)
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  // Les swaps comptent comme activité, mais ne sont pas inclus dans le netflow
  // tant que leur sens TAO entrant/sortant n'est pas explicite.
  const trades = tradeEvents.filter(event => ["buy", "sell"].includes(String(event.kind || "").toLowerCase()));

  function flowSince(cutoff) {
    const bySubnet = new Map();
    for (const trade of trades) {
      const time = Date.parse(trade.time);
      if (!Number.isFinite(time) || time < cutoff) continue;
      const netuid = Number(trade.netuid);
      const kind = String(trade.kind || "").toLowerCase();
      const value = number(trade.tao_amount) * (kind === "buy" ? 1 : -1);
      const current = bySubnet.get(netuid) || { netuid, netBuy: 0, buys: 0, sells: 0, volume: 0 };
      current.netBuy += value;
      current.volume += Math.abs(number(trade.tao_amount));
      if (kind === "buy") current.buys += 1;
      else current.sells += 1;
      bySubnet.set(netuid, current);
    }
    return [...bySubnet.values()];
  }

  const recentTrades = trades.filter(event => Date.parse(event.time) >= cutoff7d);
  return {
    items,
    next,
    recent7d,
    activityCount7d: recent7d.length,
    latestActivity: recent7d.reduce((latest, event) => !latest || Date.parse(event.time) > Date.parse(latest) ? event.time : latest, null),
    activityCount7dComplete: coverage7dComplete,
    coverage24hComplete,
    coverage7dComplete,
    flows24h: coverage24hComplete ? flowSince(cutoff24h) : null,
    flows7d: coverage7dComplete ? flowSince(cutoff7d) : null,
    recentTrades7d: recentTrades,
  };
}

async function inspectWallet(wallet, headers, now) {
  const address = String(wallet?.address || "");
  if (!/^5[1-9A-HJ-NP-Za-km-z]{47}$/.test(address)) {
    return { verified: false, address: "", reason: "Adresse invalide" };
  }

  const [positionsResponse, transactionsResponse] = await Promise.all([
    getJson(BACKPROP_API + "/wallets/" + address + "/positions", headers),
    getJson(BACKPROP_API + "/wallets/" + address + "/transactions?limit=100", headers),
  ]);

  const positions = positionsResponse.body;
  const transactions = transactionsResponse.body;
  if (positionsResponse.status !== 200 || !Array.isArray(positions) ||
      transactionsResponse.status !== 200 || !Array.isArray(transactions?.items)) {
    return {
      verified: false,
      address,
      reason: "Données de positions ou transactions indisponibles",
      apiStatus: { positions: positionsResponse.status, transactions: transactionsResponse.status },
    };
  }

  const alphaPositions = positions.filter(position =>
    number(position.netuid) > 0 && number(position.alpha_held) > 0
  );
  // Consolider les éventuelles lignes multiples d'un même subnet :
  // le nombre de subnets doit compter des netuids distincts, pas des lignes API.
  const positionsBySubnet = new Map();
  for (const position of alphaPositions) {
    const netuid = Number(position.netuid);
    const alphaHeld = number(position.alpha_held);
    const price = number(position.price);
    const current = positionsBySubnet.get(netuid) || {
      netuid, alphaHeld: 0, capitalTao: 0, hasMissingPrice: false,
    };
    current.alphaHeld += alphaHeld;
    if (price > 0) current.capitalTao += alphaHeld * price;
    else current.hasMissingPrice = true;
    positionsBySubnet.set(netuid, current);
  }
  const normalizedPositions = [...positionsBySubnet.values()];
  const missingPriceNetuids = normalizedPositions
    .filter(position => position.hasMissingPrice)
    .map(position => position.netuid);
  const pricedPositions = normalizedPositions
    .filter(position => !position.hasMissingPrice && position.capitalTao > 0)
    .map(position => ({
      netuid: position.netuid,
      alpha_held: position.alphaHeld,
      price: position.capitalTao / position.alphaHeld,
      capitalTao: position.capitalTao,
    }));
  const alphaCapitalTao = pricedPositions.reduce((sum, position) => sum + position.capitalTao, 0);
  const tx = summarizeTransactions(transactions, now);
  const realizedPnlTao = wallet.realizedPnl == null ? NaN : Number(wallet.realizedPnl);
  const verified = Number.isFinite(realizedPnlTao) && missingPriceNetuids.length === 0;

  const criteria = {
    realizedPnl: realizedPnlTao >= MIN_REALIZED_PNL,
    alphaCapital: alphaCapitalTao >= MIN_ALPHA_TAO,
    subnetCount: pricedPositions.length >= MIN_SUBNETS,
    recentActivity: tx.activityCount7d > 0,
  };

  const netBuy24h = tx.coverage24hComplete && tx.flows24h
    ? tx.flows24h.reduce((sum, flow) => sum + flow.netBuy, 0) : null;
  const netBuy7d = tx.coverage7dComplete && tx.flows7d
    ? tx.flows7d.reduce((sum, flow) => sum + flow.netBuy, 0) : null;

  return {
    verified,
    address,
    rank: wallet.realizedPnlRank == null ? null : number(wallet.realizedPnlRank),
    realizedPnlTao,
    alphaCapitalTao,
    subnetCount: pricedPositions.length,
    subnets: pricedPositions.map(position => ({
      netuid: Number(position.netuid),
      capitalTao: position.capitalTao,
      alphaHeld: number(position.alpha_held),
      priceTao: number(position.price),
    })).sort((a, b) => b.capitalTao - a.capitalTao),
    lastActivity: tx.latestActivity,
    activityCount7d: tx.activityCount7d,
    activityCount7dComplete: tx.activityCount7dComplete,
    coverage24hComplete: tx.coverage24hComplete,
    coverage7dComplete: tx.coverage7dComplete,
    netBuy24h,
    netBuy7d,
    flows24h: tx.flows24h,
    flows7d: tx.flows7d,
    recentTransactions: tx.recent7d.slice(0, 10).map(event => ({
      time: event.time,
      kind: event.kind,
      netuid: Number(event.netuid),
      taoAmount: number(event.tao_amount),
      alphaAmount: event.alpha_amount == null ? null : number(event.alpha_amount),
      direction: event.direction || null,
    })),
    profileUrl: "https://backprop.finance/dtao/profile/" + address,
    criteria,
    eligible: verified && Object.values(criteria).every(Boolean),
    missingPriceNetuids,
    txHasMore: Boolean(tx.next),
  };
}

function aggregateFlows(wallets, field, coverageField) {
  const map = new Map();
  let completeWallets = 0;
  for (const wallet of wallets) {
    if (!wallet[coverageField]) continue;
    completeWallets += 1;
    for (const flow of wallet[field] || []) {
      const current = map.get(flow.netuid) || {
        netuid: flow.netuid, netBuyTao: 0, buyers: 0, sellers: 0, volumeTao: 0,
      };
      current.netBuyTao += flow.netBuy;
      current.buyers += flow.buys > 0 ? 1 : 0;
      current.sellers += flow.sells > 0 ? 1 : 0;
      current.volumeTao += flow.volume;
      map.set(flow.netuid, current);
    }
  }
  return {
    completeWallets,
    totalWallets: wallets.length,
    rows: [...map.values()].sort((a, b) => Math.abs(b.netBuyTao) - Math.abs(a.netBuyTao)),
  };
}


async function discoverOnchainWallets(req, res) {
  const keys = [process.env.BITTENSOR_AI_API_KEY, process.env.BITTENSOR_AI_API_KEY_2, process.env.BITTENSOR_AI_API_KEY_3].filter(Boolean);
  if (!keys.length) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Clé Bittensor.ai non configurée pour cet environnement." });
  }
  const cursor = String(req.query?.cursor || "");
  if (cursor.length > 200) return res.status(400).json({ error: "Curseur invalide." });
  const now = Date.now();
  const fromTime = new Date(now - 7 * 86400000).toISOString();
  const tradesUrl = new URL("https://api.bittensor.ai/api/v2/trades");
  tradesUrl.searchParams.set("limit", "1000");
  tradesUrl.searchParams.set("side", "buy,sell,swap");
  tradesUrl.searchParams.set("from_time", fromTime);
  tradesUrl.searchParams.set("order", "desc");
  if (cursor) tradesUrl.searchParams.set("cursor", cursor);

  async function requestWithKeys(url, options = {}) {
    let last = null;
    for (const key of keys) {
      try {
        const response = await fetch(url, {
          ...options,
          headers: { Accept: "application/json", Authorization: "Bearer " + key, ...(options.headers || {}) },
          signal: AbortSignal.timeout(12000),
        });
        if (response.ok) return { status: response.status, body: await response.json() };
        last = { status: response.status };
        if (![401, 403, 429, 500, 502, 503, 504].includes(response.status)) break;
      } catch (error) { last = { error: error?.name || "fetch_error" }; }
    }
    return last || { status: 502 };
  }

  const tradesResult = await requestWithKeys(tradesUrl.toString());
  if (tradesResult.status !== 200 || !Array.isArray(tradesResult.body?.data)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(tradesResult.status === 401 || tradesResult.status === 403 ? 503 : 502)
      .json({ error: "Flux de transactions Bittensor.ai indisponible.", upstreamStatus: tradesResult.status || null });
  }

  const activity = new Map();
  for (const trade of tradesResult.body.data) {
    const address = String(trade.coldkey || "");
    if (!/^5[1-9A-HJ-NP-Za-km-z]{47}$/.test(address) || trade.is_module_account) continue;
    const amount = number(trade.tao_rao) / 1e9;
    const row = activity.get(address) || { address, volumeTao: 0, tradeCount7d: 0, latestActivity: null, subnets: new Set() };
    row.volumeTao += amount;
    row.tradeCount7d += 1;
    if (trade.netuid > 0) row.subnets.add(Number(trade.netuid));
    if (trade.counterpart_netuid > 0) row.subnets.add(Number(trade.counterpart_netuid));
    if (!row.latestActivity || Date.parse(trade.time) > Date.parse(row.latestActivity)) row.latestActivity = trade.time;
    activity.set(address, row);
  }
  const candidates = [...activity.values()].sort((a, b) => b.volumeTao - a.volumeTao).slice(0, 500);
  if (!candidates.length) {
    res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=86400, stale-if-error=604800");
    return res.status(200).json({ wallets: [], scannedTrades: tradesResult.body.data.length, candidateCount: 0, nextCursor: tradesResult.body.meta?.page?.next_cursor || null, checkedAt: new Date(now).toISOString() });
  }

  // L'API positions/batch accepte au plus 100 adresses par requête.
  // Traiter jusqu'à 500 candidats par page en lots séquentiels pour limiter la pression API.
  const positionsByAddress = new Map();
  for (let offset = 0; offset < candidates.length; offset += 100) {
    const batch = candidates.slice(offset, offset + 100);
    const positionsResult = await requestWithKeys("https://api.bittensor.ai/api/v2/accounts/positions/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ addresses: batch.map(row => row.address) }),
    });
    if (positionsResult.status !== 200 || !Array.isArray(positionsResult.body?.data)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Vérification des positions on-chain indisponible.", upstreamStatus: positionsResult.status || null, batch: Math.floor(offset / 100) + 1 });
    }
    for (const row of positionsResult.body.data) {
      if (row.address?.ss58) positionsByAddress.set(row.address.ss58, row.positions || []);
    }
  }
  const wallets = candidates.map(candidate => {
    const positions = (positionsByAddress.get(candidate.address) || []).filter(position =>
      Number(position.netuid) > 0 && number(position.alpha_rao) > 0
    );
    const subnetMap = new Map();
    for (const position of positions) {
      const valueTao = number(position.value_spot_tao_rao) / 1e9;
      const current = subnetMap.get(Number(position.netuid)) || { netuid: Number(position.netuid), capitalTao: 0 };
      current.capitalTao += valueTao;
      subnetMap.set(Number(position.netuid), current);
    }
    const subnets = [...subnetMap.values()].sort((a, b) => b.capitalTao - a.capitalTao);
    const alphaCapitalTao = subnets.reduce((sum, row) => sum + row.capitalTao, 0);
    return {
      address: candidate.address,
      volumeTao7d: candidate.volumeTao,
      tradeCount7d: candidate.tradeCount7d,
      lastActivity: candidate.latestActivity,
      alphaCapitalTao,
      subnetCount: subnets.length,
      subnets,
      meetsCapital: alphaCapitalTao >= 50,
      meetsSubnets: subnets.length >= 2,
      realizedPnlStatus: "not_verified",
      profileUrl: "https://backprop.finance/dtao/profile/" + candidate.address,
    };
  }).filter(wallet => wallet.alphaCapitalTao >= 50 && wallet.subnetCount >= 2)
    .sort((a, b) => b.volumeTao7d - a.volumeTao7d);

  res.setHeader("Cache-Control", req.query?.refresh === "1" ? "no-store" : "public, s-maxage=1800, stale-while-revalidate=86400, stale-if-error=604800");
  res.setHeader("Vary", "Accept-Encoding");
  return res.status(200).json({
    wallets,
    scannedTrades: tradesResult.body.data.length,
    candidateCount: candidates.length,
    candidateLimit: 500,
    positionBatches: Math.ceil(candidates.length / 100),
    qualifiedOnchainCount: wallets.length,
    nextCursor: tradesResult.body.meta?.page?.next_cursor || null,
    checkedAt: new Date(now).toISOString(),
    note: "Découverte par transactions dTAO des 7 derniers jours, puis vérification groupée des positions on-chain. Le PnL réalisé Backprop n'est pas fourni par cette source et reste à vérifier.",
  });
}


async function discoverStakingWallets(req, res) {
  const keys = [process.env.BITTENSOR_AI_API_KEY, process.env.BITTENSOR_AI_API_KEY_2, process.env.BITTENSOR_AI_API_KEY_3].filter(Boolean);
  if (!keys.length) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Clé API réseau non configurée pour cet environnement." });
  }
  const sort = String(req.query?.sort || "stake");
  const offset = Math.floor(Number(req.query?.offset || 0));
  const limit = 500;
  if (!["stake", "rewards"].includes(sort) || !Number.isSafeInteger(offset) || offset < 0 || offset > 10000000 || offset % limit !== 0) {
    return res.status(400).json({ error: "Paramètres de classement invalides." });
  }
  const url = new URL("https://api.bittensor.ai/api/v2/leaderboard");
  url.searchParams.set("sort", sort);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("offset", String(offset));
  let result = null;
  for (const key of keys) {
    try {
      const response = await fetch(url.toString(), {
        headers: { Accept: "application/json", Authorization: "Bearer " + key },
        signal: AbortSignal.timeout(12000),
      });
      if (response.ok) {
        result = { status: response.status, body: await response.json() };
        break;
      }
      result = { status: response.status };
      if (![401, 403, 429, 500, 502, 503, 504].includes(response.status)) break;
    } catch (error) {
      result = { status: 502, error: error?.name || "fetch_error" };
    }
  }
  if (result?.status !== 200 || !Array.isArray(result.body?.data)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(result?.status === 401 || result?.status === 403 ? 503 : 502)
      .json({ error: "Classement des portefeuilles indisponible.", upstreamStatus: result?.status || null });
  }
  const rows = result.body.data.filter(row => /^5[1-9A-HJ-NP-Za-km-z]{47}$/.test(String(row.coldkey || ""))).map(row => ({
    address: row.coldkey,
    rank: number(row.rank),
    stakeTao: number(row.stake_spot_tao_rao) / 1e9,
    rewards30dTao: number(row.rewards_30d_net_tao_rao) / 1e9,
    appreciation30dTao: number(row.appreciation_30d_tao_rao) / 1e9,
    positions: number(row.positions),
    subnets: number(row.subnets),
    unpricedPositions: number(row.positions_unpriced),
    profileUrl: "https://backprop.finance/dtao/profile/" + row.coldkey,
    realizedPnlStatus: "not_verified",
  }));
  const total = number(result.body.meta?.page?.total_count);
  res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=86400, stale-if-error=604800");
  res.setHeader("Vary", "Accept-Encoding");
  return res.status(200).json({
    sort, offset, limit, total, returned: rows.length, rows,
    hasMore: offset + limit < total,
    nextOffset: offset + limit < total ? offset + limit : null,
    checkedAt: result.body.meta?.at?.time || new Date().toISOString(),
    snapshotDay: result.body.meta?.day || null,
    incomeDays: number(result.body.meta?.window?.income_days),
    note: "Adresses issues du classement des coldkeys en staking. Le PnL réalisé individuel n'est pas fourni par ce classement et reste à vérifier.",
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  if (req.query?.source === "discovery") return discoverOnchainWallets(req, res);
  if (req.query?.source === "staking") return discoverStakingWallets(req, res);
  const page = Math.floor(Number(req.query?.page || 1));
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    return res.status(400).json({ error: "Page invalide. Les 10 000 premiers portefeuilles sont répartis sur 500 pages." });
  }

  const apiKey = process.env.BACKPROP_API_KEY || "";
  if (!apiKey) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Clé API Backprop non configurée pour cet environnement." });
  }

  const headers = { Authorization: "Bearer " + apiKey, "X-API-Key": apiKey };
  const now = Date.now();
  try {
    const leaderboardResponse = await getJson(
      BACKPROP_WEB + "/leaderboards?roles=trader&sortBy=realized&limit=" + PAGE_SIZE + "&page=" + page
    );
    const candidates = leaderboardResponse.body?.body?.leaderboards;
    if (leaderboardResponse.status !== 200 || !Array.isArray(candidates)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Classement PnL réalisé indisponible.", upstreamStatus: leaderboardResponse.status });
    }

    // Le classement peut contenir des traders sans PnL réalisé renseigné.
    // Les écarter avant les appels individuels évite de consommer inutilement le quota API.
    const pnlQualifiedCandidates = candidates.filter(wallet => {
      if (wallet?.realizedPnl == null || wallet.realizedPnl === "") return false;
      const pnl = Number(wallet.realizedPnl);
      return Number.isFinite(pnl) && pnl >= MIN_REALIZED_PNL;
    });
    const pnlRejectedCount = candidates.length - pnlQualifiedCandidates.length;
    const screened = await mapLimit(pnlQualifiedCandidates, 5, wallet => inspectWallet(wallet, headers, now));
    const eligibleWallets = screened.filter(wallet => wallet?.eligible);
    const rejectedCount = screened.filter(wallet => wallet?.verified && !wallet?.eligible).length;
    const unverifiedCount = screened.filter(wallet => !wallet?.verified).length;
    const flows24h = aggregateFlows(eligibleWallets, "flows24h", "coverage24hComplete");
    const flows7d = aggregateFlows(eligibleWallets, "flows7d", "coverage7dComplete");

    const result = {
      page,
      pageSize: PAGE_SIZE,
      maxPages: MAX_PAGE,
      candidatesScanned: candidates.length,
      candidatesScannedTotal: page * PAGE_SIZE,
      pnlRejectedCount,
      pnlQualifiedCandidates: pnlQualifiedCandidates.length,
      eligibleCount: eligibleWallets.length,
      rejectedCount,
      unverifiedCount,
      eligibleWallets,
      flows24h,
      flows7d,
      hasMore: page < MAX_PAGE && candidates.length === PAGE_SIZE,
      checkedAt: new Date(now).toISOString(),
      criteria: {
        realizedPnlTao: MIN_REALIZED_PNL,
        alphaCapitalTao: MIN_ALPHA_TAO,
        minSubnets: MIN_SUBNETS,
        activeWithinDays: ACTIVE_DAYS,
      },
      note: "Capital Alpha calculé au prix spot, Root exclu. Les flux sont affichés uniquement lorsque la couverture de transactions est complète sur la période.",
    };

    res.setHeader("Cache-Control", req.query?.refresh === "1" ? "no-store" : "public, s-maxage=21600, stale-while-revalidate=86400, stale-if-error=604800");
    res.setHeader("Vary", "Accept-Encoding");
    return res.status(200).json(result);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "Analyse Smart Money temporairement indisponible.", detail: error?.name || "fetch_error" });
  }
};
