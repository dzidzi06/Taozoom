const BACKPROP_WEB = "https://backprop.finance/api";
const BACKPROP_API = "https://api.backprop.finance/api";
const PAGE_SIZE = 30;
const MAX_PAGE = 334;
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
    signal: AbortSignal.timeout(5000),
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

function detectFastProfitableRoundTrips(items) {
  const tradeEvents = (Array.isArray(items) ? items : [])
    .filter(event => Number(event.netuid) > 0 &&
      ["buy", "sell"].includes(String(event.kind || "").toLowerCase()) &&
      Number.isFinite(Date.parse(event.time || "")));
  const complete = tradeEvents.every(event =>
    number(event.tao_amount) > 0 && number(event.alpha_amount) > 0
  );
  const events = tradeEvents
    .filter(event => number(event.tao_amount) > 0 && number(event.alpha_amount) > 0)
    .slice()
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));

  const buysBySubnet = new Map();
  for (const event of events) {
    const netuid = Number(event.netuid);
    const kind = String(event.kind || "").toLowerCase();
    const time = Date.parse(event.time);
    if (!buysBySubnet.has(netuid)) buysBySubnet.set(netuid, []);
    const buys = buysBySubnet.get(netuid);

    if (kind === "buy") {
      buys.push({
        time,
        taoPerAlpha: number(event.tao_amount) / number(event.alpha_amount),
        remainingAlpha: number(event.alpha_amount),
      });
      continue;
    }

    let remainingToMatch = number(event.alpha_amount);
    let matchedCostTao = 0;
    let matchedAlpha = 0;
    const matchedBuys = [];
    // Calculer d'abord l'appariement sans modifier les lots : une vente
    // partiellement couverte peut contenir de l'inventaire plus ancien.
    for (const buy of buys) {
      if (remainingToMatch <= 1e-12) break;
      if (buy.remainingAlpha <= 1e-12) continue;
      const elapsed = time - buy.time;
      if (elapsed < 0 || elapsed > 5 * 60 * 1000) continue;
      const quantity = Math.min(remainingToMatch, buy.remainingAlpha);
      matchedAlpha += quantity;
      matchedCostTao += quantity * buy.taoPerAlpha;
      remainingToMatch -= quantity;
      matchedBuys.push({ buy, quantity });
    }

    // Ne classer que si toute la quantité revendue est couverte par des achats
    // du même subnet effectués dans les cinq minutes précédentes.
    if (remainingToMatch <= 1e-9 && matchedAlpha > 0) {
      const sellProceedsTao = number(event.tao_amount);
      if (sellProceedsTao > matchedCostTao * 1.000001) {
        // Consommer les lots uniquement après un appariement intégral valide.
        for (const match of matchedBuys) {
          match.buy.remainingAlpha -= match.quantity;
        }
        const earliestMatchedBuyTime = Math.min(...matchedBuys.map(match => match.buy.time));
        const latestMatchedBuyTime = Math.max(...matchedBuys.map(match => match.buy.time));
        return {
          detected: true,
          netuid,
          buyTime: new Date(earliestMatchedBuyTime).toISOString(),
          sellTime: new Date(time).toISOString(),
          delaySeconds: Math.round((time - latestMatchedBuyTime) / 1000),
          buyCostTao: matchedCostTao,
          sellProceedsTao,
          matchedAlpha,
          profitTao: sellProceedsTao - matchedCostTao,
        };
      }
    }
  }
  return { detected: false, complete };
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

async function fetchRecentTradeHistory(address, headers, now) {
  const cutoff7d = now - ACTIVE_DAYS * 86400000;
  const items = [];
  const seen = new Set();
  let cursor = null;
  let complete = false;
  let pagesFetched = 0;
  const maxPages = 10;

  // Backprop permet de filtrer côté serveur sur kind=trade (buy + sell).
  // On parcourt les pages jusqu'à couvrir 7 jours, sans gaspiller les lignes
  // sur les frais, transferts et opérations sans rapport avec le trading Alpha.
  while (pagesFetched < maxPages) {
    const query = "limit=100&kind=trade" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
    const response = await getJson(
      BACKPROP_API + "/wallets/" + address + "/transactions?" + query,
      headers
    );
    if (response.status !== 200 || !Array.isArray(response.body?.items)) {
      return { ok: false, items, next: cursor, pagesFetched, errorStatus: response.status };
    }

    const pageItems = response.body.items;
    for (const event of pageItems) {
      const key = event.id || [
        event.block, event.kind, event.netuid, event.tao_amount,
        event.alpha_amount, event.time
      ].join(":");
      if (!seen.has(key)) {
        seen.add(key);
        items.push(event);
      }
    }
    pagesFetched += 1;

    const times = pageItems.map(event => Date.parse(event.time || "")).filter(Number.isFinite);
    const oldestTime = times.length ? Math.min(...times) : NaN;
    const next = response.body.next ?? null;
    if (!next || (Number.isFinite(oldestTime) && oldestTime < cutoff7d)) {
      complete = true;
      cursor = null;
      break;
    }
    cursor = String(next);
  }

  return {
    ok: true,
    items,
    next: complete ? null : cursor,
    pagesFetched,
    complete,
  };
}

async function inspectWallet(wallet, headers, now) {
  const address = String(wallet?.address || "");
  if (!/^5[1-9A-HJ-NP-Za-km-z]{47}$/.test(address)) {
    return { verified: false, address: "", reason: "Adresse invalide" };
  }

  // Première étape peu coûteuse : une seule lecture des positions par trader.
  // Les transactions ne sont chargées que si PnL, capital et diversification
  // peuvent satisfaire les seuils de qualification.
  const positionsResponse = await getJson(BACKPROP_API + "/wallets/" + address + "/positions", headers);
  const positionsPayload = positionsResponse.body;
  const positions = Array.isArray(positionsPayload) ? positionsPayload
    : positionsPayload?.positions ?? positionsPayload?.data?.positions ?? positionsPayload?.data ?? positionsPayload?.body?.positions;
  const sourceDiagnostics = {
    leaderboardKeys: Object.keys(wallet || {}),
    leaderboardRealizedPnl: wallet?.realizedPnl ?? null,
    leaderboardRealizedPnlUsd: wallet?.realizedPnlUsd ?? null,
    leaderboardUnrealizedPnl: wallet?.unrealizedPnl ?? null,
    leaderboardUnrealizedPnlUsd: wallet?.unrealizedPnlUsd ?? null,
    leaderboardAlphaBalance: wallet?.alphaBalance ?? wallet?.alpha_balance ?? null,
    positionsPayloadKeys: positionsPayload && typeof positionsPayload === "object" && !Array.isArray(positionsPayload) ? Object.keys(positionsPayload) : [],
    positionsTotals: positionsPayload?.totals ?? positionsPayload?.data?.totals ?? null,
    positionSamples: Array.isArray(positions) ? positions.slice(0, 3).map(position => ({
      keys: Object.keys(position || {}),
      netuid: position?.netuid ?? null,
      alpha_held: position?.alpha_held ?? null,
      price: position?.price ?? null,
      realized_pnl_tao: position?.realized_pnl_tao ?? null,
      realized_pnl: position?.realized_pnl ?? null,
      value_tao: position?.value_tao ?? null,
    })) : [],
  };
  if (positionsResponse.status !== 200 || !Array.isArray(positions)) {
    return {
      verified: false,
      address,
      reason: "Données de positions indisponibles",
      apiStatus: { positions: positionsResponse.status },
    };
  }

  // Le classement Backprop peut laisser realizedPnl vide ("-") alors que
  // /positions fournit le PnL réalisé détaillé par subnet. Le sommer ici évite
  // d'écarter prématurément des traders dont le PnL existe bien sur la chaîne.
  const realizedPnlRows = positions.filter(position =>
    Number(position.netuid) > 0 &&
    position.realized_pnl_tao != null &&
    Number.isFinite(Number(position.realized_pnl_tao))
  );
  const positionsRealizedPnlTao = realizedPnlRows.length
    ? realizedPnlRows.reduce((sum, position) => sum + Number(position.realized_pnl_tao), 0)
    : NaN;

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
  // Ne jamais convertir implicitement le PnL du classement en TAO :
  // son unité n'est pas documentée et les valeurs brutes observées divergent
  // fortement du PnL TAO des positions. Seul realized_pnl_tao est accepté.
  const realizedPnlTao = positionsRealizedPnlTao;
  const pnlSourceVerified = realizedPnlRows.length > 0 && Number.isFinite(realizedPnlTao);
  const verified = pnlSourceVerified && missingPriceNetuids.length === 0;
  const preliminaryCriteria = {
    realizedPnl: realizedPnlTao >= MIN_REALIZED_PNL,
    alphaCapital: alphaCapitalTao >= MIN_ALPHA_TAO,
    subnetCount: pricedPositions.length >= MIN_SUBNETS,
  };

  // Écarter tôt les candidats qui ne peuvent pas être qualifiés : cela évite
  // un second appel API pour leurs transactions et permet d'examiner davantage
  // d'adresses dans le quota gratuit.
  if (!verified || !Object.values(preliminaryCriteria).every(Boolean)) {
    return {
      verified,
      address,
      rank: wallet.realizedPnlRank == null ? null : number(wallet.realizedPnlRank),
      realizedPnlTao,
      alphaCapitalTao,
      subnetCount: pricedPositions.length,
      eligible: false,
      criteria: { ...preliminaryCriteria, recentActivity: false, notMevBot: false },
      missingPriceNetuids,
      sourceDiagnostics,
      reason: !verified ? "PnL ou prix de position non vérifiable" : "Seuil PnL, capital Alpha ou nombre de subnets non atteint",
    };
  }

  const tradeHistory = await fetchRecentTradeHistory(address, headers, now);
  if (!tradeHistory.ok) {
    return {
      verified: false,
      address,
      reason: "Historique d'achats et ventes indisponible",
      apiStatus: { positions: positionsResponse.status, transactions: tradeHistory.errorStatus },
    };
  }
  const tx = summarizeTransactions({
    items: tradeHistory.items,
    next: tradeHistory.next,
  }, now);
  const mevCheck = detectFastProfitableRoundTrips(tx.items);

  const criteria = {
    ...preliminaryCriteria,
    recentActivity: tx.activityCount7d > 0,
    notMevBot: !mevCheck.detected && mevCheck.complete && tx.coverage7dComplete,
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
    mevBot: mevCheck.detected,
    mevCheckComplete: mevCheck.complete && tx.coverage7dComplete,
    mevReviewPending: (!mevCheck.complete || !tx.coverage7dComplete) && !mevCheck.detected,
    mevEvidence: mevCheck.detected ? mevCheck : null,
    eligible: verified && Object.values(criteria).every(Boolean),
    missingPriceNetuids,
    txHasMore: Boolean(tx.next),
    tradeHistoryPages: tradeHistory.pagesFetched,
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


module.exports = async function handler(req, res) {
  if ((req.method === "GET" && !req.query?.page) || (req.method === "POST" && req.query?.mode === "scheduled")) {
    return require("../lib/smart-money-cache")(req, res);
  }
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const page = Math.floor(Number(req.query?.page || 1));
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    return res.status(400).json({ error: "Page invalide. Les 10 000 premiers portefeuilles sont répartis sur 334 pages." });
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
    const candidates = leaderboardResponse.body?.body?.leaderboards
      ?? leaderboardResponse.body?.leaderboards
      ?? leaderboardResponse.body?.data?.leaderboards
      ?? leaderboardResponse.body?.body?.data?.leaderboards;
    if (leaderboardResponse.status !== 200 || !Array.isArray(candidates)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Classement PnL réalisé indisponible.", upstreamStatus: leaderboardResponse.status });
    }

    // Le classement peut contenir des traders sans PnL réalisé renseigné.
    // Les écarter avant les appels individuels évite de consommer inutilement le quota API.
    // Ne pas se limiter au champ realizedPnl du classement : il est parfois
    // absent. Chaque trader est vérifié via son PnL réalisé par subnet dans
    // /positions, puis seuls les candidats prometteurs déclenchent /transactions.
    const pnlQualifiedCandidates = candidates;
    const pnlRejectedCount = 0;
    const screened = await mapLimit(pnlQualifiedCandidates, 4, wallet => inspectWallet(wallet, headers, now));
    const eligibleWallets = screened.filter(wallet => wallet?.eligible);
    const mevBotCount = screened.filter(wallet => wallet?.mevBot).length;
    const mevReviewPendingCount = screened.filter(wallet => wallet?.mevReviewPending).length;
    const rejectedCount = screened.filter(wallet => wallet?.verified && !wallet?.eligible).length;
    const unverifiedCount = screened.filter(wallet => !wallet?.verified).length;
    // Rendre visibles les motifs de rejet sans exposer les adresses des candidats.
    const rejectionBreakdown = {
      pnlBelow200: screened.filter(wallet => wallet?.verified && wallet?.criteria?.realizedPnl === false).length,
      capitalBelow50: screened.filter(wallet => wallet?.verified && wallet?.criteria?.alphaCapital === false).length,
      fewerThan2Subnets: screened.filter(wallet => wallet?.verified && wallet?.criteria?.subnetCount === false).length,
      preliminaryThresholdsFailed: screened.filter(wallet => wallet?.verified && wallet?.tradeHistoryPages == null && wallet?.eligible === false).length,
      recentActivityMissing: screened.filter(wallet => wallet?.tradeHistoryPages != null && wallet?.criteria?.recentActivity === false).length,
      mevOrHistoryIncomplete: screened.filter(wallet => wallet?.tradeHistoryPages != null && wallet?.criteria?.notMevBot === false).length,
      historyUnavailable: screened.filter(wallet => wallet?.reason === "Historique d'achats et ventes indisponible").length,
      unverified: unverifiedCount,
    };
    const screeningSample = screened.slice(0, 5).map(wallet => ({
      rank: wallet?.rank ?? null,
      realizedPnlTao: Number.isFinite(wallet?.realizedPnlTao) ? wallet.realizedPnlTao : null,
      alphaCapitalTao: Number.isFinite(wallet?.alphaCapitalTao) ? wallet.alphaCapitalTao : null,
      subnetCount: Number.isFinite(wallet?.subnetCount) ? wallet.subnetCount : null,
      criteria: wallet?.criteria || null,
      reason: wallet?.reason || null,
      missingPriceNetuids: wallet?.missingPriceNetuids || [],
      sourceDiagnostics: wallet?.sourceDiagnostics || null,
      apiStatus: wallet?.apiStatus || null,
    }));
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
      mevBotCount,
      mevReviewPendingCount,
      unverifiedCount,
      rejectionBreakdown,
      screeningSample,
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
        mevBotRule: "Achat puis revente du même subnet dans les 5 minutes avec bénéfice TAO calculé sur quantité Alpha appariée. Les adresses dont les transactions ou la couverture 7 jours sont incomplètes restent non qualifiées.",
      },
      note: "PnL réalisé TAO validé uniquement depuis positions.realized_pnl_tao ; le PnL brut du classement Backprop n’est pas converti. Capital Alpha au prix spot, Root exclu. Flux affichés uniquement avec une couverture de transactions complète.",
    };

    res.setHeader("Cache-Control", req.query?.refresh === "1" ? "no-store" : "public, s-maxage=21600, stale-while-revalidate=86400, stale-if-error=604800");
    res.setHeader("Vary", "Accept-Encoding");
    return res.status(200).json(result);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "Analyse Smart Money temporairement indisponible.", detail: error?.name || "fetch_error" });
  }
};

module.exports.inspectWallet = inspectWallet;
