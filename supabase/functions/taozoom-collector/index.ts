import { classifyOwnerLockHealth } from "./owner-lock-health.ts";
import { getBittensorApiCooldown } from "./bittensor-api-cooldown.ts";
import { parseTaoSwapRetryAfterSeconds, taoSwapRequestWaitMs } from "./taoswap-rate-limit.ts";
import { blake2b } from "npm:@noble/hashes@2.4.0/blake2.js";
const jsonHeaders = { "Content-Type": "application/json" };
let collectorTokenCache: { value: string; expiresAt: number } | null = null;
let bittensorApiKeysCache: { value: string[]; expiresAt: number } | null = null;
let bittensorApiCooldownUntilMs = 0;
let bittensorApiKeyCursor = 0;
const bittensorApiKeyCooldowns = new Map<number, number>();

function rowsFrom(payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  for (const key of ["data", "results", "items", "entries", "news", "posts", "tweets", "neurons", "subnets"]) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  if (payload.data && typeof payload.data === "object") {
    const nested = rowsFrom(payload.data);
    if (nested.length) return nested;
  }
  if (payload._embedded && typeof payload._embedded === "object") {
    for (const value of Object.values(payload._embedded)) {
      if (Array.isArray(value)) return value as any[];
    }
  }
  return [];
}

function deepValue(obj: any, keys: string[], depth = 0): any {
  if (!obj || typeof obj !== "object" || depth > 5) return null;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null) return obj[key];
  }
  for (const value of Object.values(obj)) {
    if (value && typeof value === "object") {
      const found = deepValue(value, keys, depth + 1);
      if (found !== null) return found;
    }
  }
  return null;
}


function normalizeProjectWebsite(value: any): string {
  const candidate = typeof value === "string" ? value : value && typeof value === "object"
    ? String(value.url || value.href || value.website || value.homepage || "") : "";
  if (!candidate.trim()) return "";
  const raw = /^https?:\/\//i.test(candidate.trim()) ? candidate.trim() : "https://" + candidate.trim();
  try {
    const parsed = new URL(raw);
    if (!["http:", "https:"].includes(parsed.protocol)) return "";
    const host = parsed.hostname.toLowerCase();
    if (["discord.com", "discord.gg", "t.me", "telegram.me"].includes(host)) return "";
    return parsed.toString().replace(/\/$/, "");
  } catch (_) { return ""; }
}


function extractOfficialWebsite(readme: string): string {
  if (!readme) return "";
  const markdown = readme.match(/\[(?:official\s+)?(?:project\s+)?website\]\(\s*(https?:\/\/[^)\s]+)\s*\)/i)?.[1];
  const plain = readme.match(/(?:^|\n)\s*(?:[-*]\s*)?(?:\*\*)?(?:official\s+)?(?:project\s+)?website(?:\*\*)?\s*:\s*(https?:\/\/[^\s<)]+)/i)?.[1];
  const html = readme.match(/<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>\s*(?:<[^>]+>\s*)*(?:official\s+)?(?:project\s+)?website(?:\s*<[^>]+>)*\s*<\/a>/i)?.[1];
  return markdown || plain || html || "";
}

async function collectTaoDailyEvidence(netuid: number, subnetName: string): Promise<any> {
  const name = String(subnetName || "").trim().slice(0, 80);
  const terms = [...new Set(["SN" + netuid, "subnet " + netuid, ...(name.length >= 3 ? [name] : [])])];
  const settled = await Promise.allSettled(terms.map(async (term) => {
    const endpoint = "https://taodaily.io/wp-json/wp/v2/posts?search=" + encodeURIComponent(term) +
      "&per_page=50&orderby=date&order=desc&_fields=id,date,link,title,excerpt,content";
    const response = await fetch(endpoint, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("TAO Daily HTTP " + response.status + " · " + term);
    const payload = await response.json();
    if (!Array.isArray(payload)) throw new Error("TAO Daily réponse invalide · " + term);
    return { term, posts: payload };
  }));
  const successes = settled.filter((item) => item.status === "fulfilled").length;
  if (successes !== terms.length) {
    const errors = settled.filter((item: any) => item.status === "rejected")
      .map((item: any) => String(item.reason || "recherche indisponible").slice(0, 120));
    return { complete: false, search_successes: successes, search_total: terms.length, error: errors.join(" · ") };
  }
  const now = Date.now(), cutoff = now - 90 * 86400000;
  const byUrl = new Map<string, any>();
  const normalizedName = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const numericPattern = new RegExp("\\b(?:SN|subnet|netuid)\\s*#?\\s*" + netuid + "\\b|\\bSN[-_ ]" + netuid + "\\b", "i");
  for (const result of settled as PromiseFulfilledResult<any>[]) {
    for (const post of result.value.posts) {
      const title = String(post?.title?.rendered || post?.title || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
      const excerpt = String(post?.excerpt?.rendered || post?.excerpt || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
      const content = String(post?.content?.rendered || post?.content || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
      const focused = (title + " " + excerpt).toLowerCase();
      const fullText = (title + " " + excerpt + " " + content).toLowerCase();
      const term = result.value.term;
      const isNumericTerm = /^SN\d+$/i.test(term) || /^subnet\s+\d+$/i.test(term);
      const matched = isNumericTerm ? numericPattern.test(focused) :
        normalizedName.length >= 3 && fullText.replace(/[^a-z0-9]+/g, " ").includes(normalizedName);
      if (!matched) continue;
      const date = Date.parse(String(post?.date || ""));
      if (!Number.isFinite(date) || date > now || date < cutoff) continue;
      const link = String(post?.link || "");
      let parsed: URL;
      try { parsed = new URL(link); } catch (_) { continue; }
      if (parsed.protocol !== "https:" || !(parsed.hostname === "taodaily.io" || parsed.hostname.endsWith(".taodaily.io"))) continue;
      const key = link.replace(/\/$/, "").toLowerCase();
      if (!byUrl.has(key)) byUrl.set(key, { title, excerpt, link, date });
    }
  }
  let launches = 0, partnerships = 0;
  for (const item of byUrl.values()) {
    const text = (item.title + " " + item.excerpt).toLowerCase();
    const partnership = /parten|partner|alliance|joint venture|collaboration/.test(text);
    const launch = /launch|lancement|launched|mainnet|mise à jour|update|version|release|déploie|déploiement/.test(text);
    if (partnership) partnerships++;
    else if (launch) launches++;
  }
  const points = launches + partnerships * 2;
  const score = Math.max(0, Math.min(100, Math.min(6, points) / 6 * 100));
  const status = score >= 60 ? "green" : score > 0 ? "yellow" : "red";
  return {
    complete: true, search_successes: successes, search_total: terms.length,
    publications: byUrl.size, launches, partnerships, points, score, status,
    window_days: 90, verified_at: new Date(now).toISOString(),
    detail: launches + " développement(s)/lancement(s) et " + partnerships + " partenariat(s) TAO Daily vérifiés sur 90 jours"
  };
}


function deepNumber(obj: any, keys: string[]): number | null {
  const value = deepValue(obj, keys);
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}



function ownerAlphaFromHolder(row: any): number | null {
  if (!row || typeof row !== "object") return null;
  // TaoMarketCap's total_alpha field is returned in Alpha RAO (1e9 RAO = 1 Alpha).
  const totalRao = row.total_alpha_rao ?? row.total_alpha;
  if (totalRao !== null && totalRao !== undefined && totalRao !== "") {
    try {
      const raw = String(totalRao);
      if (/^[0-9]+$/.test(raw)) return Number(BigInt(raw)) / 1e9;
    } catch (_) {}
    return null;
  }
  // Compatibility fallback for older responses exposing decimal Alpha balance and stake separately.
  const balance = Number(row.balance);
  const stake = Number(row.stake);
  if (row.balance !== undefined && row.balance !== null && row.stake !== undefined && row.stake !== null &&
      Number.isFinite(balance) && balance >= 0 && Number.isFinite(stake) && stake >= 0) {
    return balance + stake;
  }
  return null;
}



async function readOwnerConcentrationMetagraphed(netuid: number, ownerColdkey: string): Promise<any> {
  const response = await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/holders?limit=100", 15000);
  const envelope = response.data && typeof response.data === "object" ? response.data : {};
  const data = envelope.data && typeof envelope.data === "object" ? envelope.data : envelope;
  if (envelope.ok === false || data.ok === false) throw new Error("Réponse Metagraphed non valide");
  const degraded = data.degraded ?? envelope.degraded ?? null;
  if (degraded) {
    const reason = typeof degraded === "object" ? String(degraded.reason || "couverture incomplète") : String(degraded);
    throw new Error("Classement Metagraphed suspendu : " + reason);
  }
  const holders = Array.isArray(data.holders) ? data.holders : [];
  const holderCount = Number(data.holder_count);
  const totalAlpha = Number(data.total_alpha);
  const observedBlock = Number(data.observed_block);
  const capturedAt = Date.parse(String(data.captured_at || ""));
  const positionsCapturedAt = Date.parse(String(data.positions_captured_at || ""));
  const freshnessLimit = 24 * 60 * 60 * 1000;
  if (!Number.isInteger(holderCount) || holderCount < 1 || !Number.isFinite(totalAlpha) || totalAlpha <= 0) {
    throw new Error("Agrégats holder_count / total_alpha absents ou invalides");
  }
  if (!Number.isSafeInteger(observedBlock) || observedBlock <= 0) throw new Error("Bloc observé Metagraphed absent");
  if (!Number.isFinite(capturedAt) || !Number.isFinite(positionsCapturedAt) ||
      Date.now() - capturedAt < -5 * 60 * 1000 || Date.now() - positionsCapturedAt < -5 * 60 * 1000 ||
      Date.now() - capturedAt > freshnessLimit || Date.now() - positionsCapturedAt > freshnessLimit) {
    throw new Error("Snapshot holders Metagraphed absent ou trop ancien (24 h maximum)");
  }
  if (holders.length < Math.min(20, holderCount)) {
    throw new Error("Classement Metagraphed incomplet · lignes=" + holders.length + " · détenteurs=" + holderCount);
  }
  const parsed = holders.map((row: any, index: number) => {
    const coldkey = String(row?.coldkey || "");
    if (!/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(coldkey)) throw new Error("Coldkey holder invalide au rang " + (index + 1));
    const alpha = Number(row?.alpha);
    const rawShare = row?.share_of_total;
    const share = rawShare === null || rawShare === undefined ? Number.NaN : Number(rawShare);
    if (!Number.isFinite(alpha) || alpha < 0 || !Number.isFinite(share) || share < 0 || share > 1.000001) {
      throw new Error("Solde ou part Alpha holder invalide au rang " + (index + 1));
    }
    return { coldkey, alpha, pct: share * 100, rank: index + 1 };
  });
  const unique = new Set(parsed.map((row: any) => row.coldkey.toLowerCase()));
  if (unique.size !== parsed.length) throw new Error("Coldkeys dupliquées dans le classement Metagraphed");
  for (let i = 1; i < parsed.length; i++) {
    if (parsed[i].alpha > parsed[i - 1].alpha + 1e-8) throw new Error("Classement Alpha Metagraphed non décroissant");
  }
  const owner = parsed.find((row: any) => row.coldkey.toLowerCase() === ownerColdkey.toLowerCase());
  if (!owner) throw new Error("Owner absent du Top 100 Metagraphed · part exacte non déductible");
  const concentration = data.concentration && typeof data.concentration === "object" ? data.concentration : {};
  const topShare = (key: string, rank: number) => {
    const raw = concentration[key];
    if ((raw === null || raw === undefined) && holderCount < rank && holders.length === holderCount) {
      return parsed.slice(0, holderCount).reduce((sum: number, row: any) => sum + row.pct, 0);
    }
    const ratio = raw === null || raw === undefined ? Number.NaN : Number(raw);
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1.000001) {
      throw new Error("Agrégat " + key + " absent ou invalide");
    }
    return ratio * 100;
  };
  const top5 = topShare("top5_share", 5);
  const top10 = topShare("top10_share", 10);
  const top20 = topShare("top20_share", 20);
  if (top5 > top10 + 0.01 || top10 > top20 + 0.01 || top20 > 100.01) {
    throw new Error("Agrégats de concentration incohérents");
  }
  return {
    ownerColdkey, ownerPct: owner.pct, ownerAlpha: owner.alpha, totalAlpha,
    ownerRank: owner.rank, holderCount,
    top5, top10, top20,
    observedBlock, capturedAt: new Date(capturedAt).toISOString(),
    positionsCapturedAt: new Date(positionsCapturedAt).toISOString(),
    provider: "Metagraphed · holders chain-direct"
  };
}

async function readOwnerConcentrationBittensor(netuid: number, apiKeys: string[]): Promise<any> {
  const fetchBittensor = (target: string, timeout = 15000) =>
    fetchBittensorWithKeyRotation(target, apiKeys, timeout);
  const dailyResponse = await fetchBittensor(
    "https://api.bittensor.ai/api/v2/subnets/" + netuid + "/holders/daily?days=7"
  );
  const dailyRows = dailyResponse.data?.data;
  if (!Array.isArray(dailyRows)) throw new Error("Historique holders journalier absent");
  const subnetRow = dailyRows.find((row: any) => Number(row?.netuid) === netuid) || dailyRows[0];
  const days = Array.isArray(subnetRow?.days) ? subnetRow.days : [];
  const day = days[days.length - 1];
  if (!day) throw new Error("Aucun jour holder clôturé disponible pour ce subnet");
  if (Number(subnetRow?.netuid) !== netuid) throw new Error("Netuid du snapshot holders incohérent");
  const height = Number(day.height ?? day.day_end_height);
  const totalRao = String(day.total_alpha_rao ?? "");
  if (!Number.isSafeInteger(height) || height <= 0) {
    throw new Error("Hauteur du snapshot holders invalide");
  }
  if (!/^[0-9]+$/.test(totalRao) || BigInt(totalRao) <= 0n) {
    throw new Error("Total Alpha journalier absent ou nul");
  }
  const subnetResponse = await fetchBittensor(
    "https://api.bittensor.ai/api/v2/subnets/" + netuid + "?at=" + height + "&include=state"
  );
  const owner = subnetResponse.data?.data?.state?.owner;
  const subnetBlock = Number(subnetResponse.data?.meta?.at?.height);
  const ownerColdkey = String(owner?.coldkey || "");
  if (subnetBlock !== height || !/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerColdkey)) {
    throw new Error("Coldkey owner non confirmée au bloc du snapshot holders");
  }
  const positionsResponse = await fetchBittensor(
    "https://api.bittensor.ai/api/v2/accounts/" + encodeURIComponent(ownerColdkey) +
      "/positions?at=" + height
  );
  const positions = positionsResponse.data?.data;
  const positionsBlock = Number(positionsResponse.data?.meta?.at?.height);
  if (!Array.isArray(positions) || positionsBlock !== height) {
    throw new Error("Positions owner non alignées au bloc holders");
  }
  let ownerRao = 0n;
  for (const position of positions) {
    if (Number(position?.netuid) !== netuid) continue;
    const raw = String(position?.alpha_rao ?? "");
    if (!/^[0-9]+$/.test(raw)) throw new Error("Position Alpha owner invalide");
    ownerRao += BigInt(raw);
  }
  const total = BigInt(totalRao);
  if (ownerRao > total) throw new Error("Alpha owner supérieure à la supply holders");
  const ownerPct = Number(ownerRao) / Number(total) * 100;
  return {
    ownerColdkey, ownerPct, ownerAlpha: Number(ownerRao) / 1e9,
    totalAlpha: Number(total) / 1e9, height, day: String(day.day || "")
  };
}

const FINNEY_RPC = "https://entrypoint-finney.opentensor.ai";
const U64_MASK = (1n << 64n) - 1n;
const XX_P1 = 11400714785074694791n;
const XX_P2 = 14029467366897019727n;
const XX_P3 = 1609587929392839161n;
const XX_P4 = 9650029242287828579n;
const XX_P5 = 2870177450012600261n;

function rotl64(value: bigint, bits: bigint): bigint {
  return ((value << bits) | (value >> (64n - bits))) & U64_MASK;
}
function readU64LE(bytes: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let i = 7; i >= 0; i--) value = (value << 8n) | BigInt(bytes[offset + i] || 0);
  return value;
}
function readU32LE(bytes: Uint8Array, offset: number): bigint {
  const value = ((bytes[offset] || 0) | ((bytes[offset + 1] || 0) << 8) |
    ((bytes[offset + 2] || 0) << 16) | ((bytes[offset + 3] || 0) << 24)) >>> 0;
  return BigInt(value);
}
function xxRound(acc: bigint, input: bigint): bigint {
  acc = (acc + input * XX_P2) & U64_MASK;
  acc = rotl64(acc, 31n);
  return (acc * XX_P1) & U64_MASK;
}
function xxMerge(acc: bigint, value: bigint): bigint {
  acc ^= xxRound(0n, value);
  return (acc * XX_P1 + XX_P4) & U64_MASK;
}
function xxhash64(bytes: Uint8Array, seed: bigint): bigint {
  let offset = 0;
  let hash: bigint;
  if (bytes.length >= 32) {
    let v1 = (seed + XX_P1 + XX_P2) & U64_MASK;
    let v2 = (seed + XX_P2) & U64_MASK;
    let v3 = seed;
    let v4 = (seed - XX_P1) & U64_MASK;
    const limit = bytes.length - 32;
    while (offset <= limit) {
      v1 = xxRound(v1, readU64LE(bytes, offset)); offset += 8;
      v2 = xxRound(v2, readU64LE(bytes, offset)); offset += 8;
      v3 = xxRound(v3, readU64LE(bytes, offset)); offset += 8;
      v4 = xxRound(v4, readU64LE(bytes, offset)); offset += 8;
    }
    hash = (rotl64(v1, 1n) + rotl64(v2, 7n) + rotl64(v3, 12n) + rotl64(v4, 18n)) & U64_MASK;
    hash = xxMerge(hash, v1); hash = xxMerge(hash, v2); hash = xxMerge(hash, v3); hash = xxMerge(hash, v4);
  } else hash = (seed + XX_P5) & U64_MASK;
  hash = (hash + BigInt(bytes.length)) & U64_MASK;
  while (offset + 8 <= bytes.length) {
    const k = xxRound(0n, readU64LE(bytes, offset));
    hash ^= k; hash = (rotl64(hash, 27n) * XX_P1 + XX_P4) & U64_MASK; offset += 8;
  }
  if (offset + 4 <= bytes.length) {
    hash ^= readU32LE(bytes, offset) * XX_P1;
    hash &= U64_MASK;
    hash = (rotl64(hash, 23n) * XX_P2 + XX_P3) & U64_MASK; offset += 4;
  }
  while (offset < bytes.length) {
    hash ^= BigInt(bytes[offset]) * XX_P5;
    hash &= U64_MASK;
    hash = (rotl64(hash, 11n) * XX_P1) & U64_MASK; offset++;
  }
  hash ^= hash >> 33n; hash = (hash * XX_P2) & U64_MASK;
  hash ^= hash >> 29n; hash = (hash * XX_P3) & U64_MASK;
  hash ^= hash >> 32n;
  return hash & U64_MASK;
}
function u64LE(value: bigint): Uint8Array {
  const out = new Uint8Array(8);
  let v = value;
  for (let i = 0; i < 8; i++) { out[i] = Number(v & 255n); v >>= 8n; }
  return out;
}
function twox128(value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value);
  return concatBytes(u64LE(xxhash64(bytes, 0n)), u64LE(xxhash64(bytes, 1n)));
}
function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let offset = 0;
  for (const array of arrays) { out.set(array, offset); offset += array.length; }
  return out;
}
function hexOf(bytes: Uint8Array): string {
  return "0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function bytesOfHex(value: string): Uint8Array {
  if (!/^0x(?:[0-9a-f]{2})*$/i.test(value)) throw new Error("Hex RPC invalide");
  const out = new Uint8Array((value.length - 2) / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(value.slice(2 + i * 2, 4 + i * 2), 16);
  return out;
}
function subnetStorageKey(item: string, netuid: number): string {
  const prefix = concatBytes(twox128("SubtensorModule"), twox128(item));
  const key = new Uint8Array([netuid & 255, (netuid >> 8) & 255]);
  return hexOf(concatBytes(prefix, key)); // These NetUid maps use Identity.
}
function hotkeyLockStorageKey(item: string, netuid: number, hotkey: Uint8Array): string {
  const prefix = concatBytes(twox128("SubtensorModule"), twox128(item));
  const netuidBytes = new Uint8Array([netuid & 255, (netuid >> 8) & 255]);
  const hashedHotkey = blake2b(hotkey, { dkLen: 16 });
  // Current runtime: StorageDoubleMap<Identity, NetUid, Blake2_128Concat, AccountId>.
  return hexOf(concatBytes(prefix, netuidBytes, hashedHotkey, hotkey));
}
function totalHotkeyAlphaStorageKey(hotkey: Uint8Array, netuid: number): string {
  const prefix = concatBytes(twox128("SubtensorModule"), twox128("TotalHotkeyAlpha"));
  const hashedHotkey = blake2b(hotkey, { dkLen: 16 });
  const netuidBytes = new Uint8Array([netuid & 255, (netuid >> 8) & 255]);
  return hexOf(concatBytes(prefix, hashedHotkey, hotkey, netuidBytes));
}
async function rpcPost(payload: any): Promise<any> {
  const response = await fetch(FINNEY_RPC, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error("Finney RPC HTTP " + response.status);
  const body = await response.json();
  if (body?.error) throw new Error("Finney RPC " + String(body.error.message || "error").slice(0, 140));
  return body;
}
async function rpcStorageBatch(keys: string[], blockHash: string): Promise<(string | null)[]> {
  // Substrate's state_queryStorageAt returns all requested keys in one RPC call.
  // This is much lighter than hundreds of individual state_getStorage requests.
  try {
    const response = await rpcPost({
      jsonrpc: "2.0", id: 9, method: "state_queryStorageAt", params: [keys, blockHash]
    });
    const sets = Array.isArray(response.result) ? response.result : [];
    const values = new Map<string, string | null>();
    for (const set of sets) {
      for (const change of (Array.isArray(set?.changes) ? set.changes : [])) {
        if (typeof change?.[0] === "string") {
          values.set(change[0].toLowerCase(), typeof change[1] === "string" ? change[1] : null);
        }
      }
    }
    return keys.map((key) => values.get(key.toLowerCase()) ?? null);
  } catch (queryError) {
    // Compatibility fallback for gateways that disable state_queryStorageAt.
    const requests = keys.map((key, index) => ({
      jsonrpc: "2.0", id: index + 10, method: "state_getStorage", params: [key, blockHash]
    }));
    const response = await fetch(FINNEY_RPC, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(requests),
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error("Finney storage RPC HTTP " + response.status + " · " + String(queryError).slice(0, 100));
    const body = await response.json();
    if (Array.isArray(body)) {
      const byId = new Map(body.map((row: any) => [Number(row.id), row]));
      return requests.map((request) => {
        const row: any = byId.get(request.id);
        if (!row || row.error) throw new Error("Finney state_getStorage batch incomplete");
        return typeof row.result === "string" ? row.result : null;
      });
    }
    throw new Error("Finney RPC ne supporte ni state_queryStorageAt ni le batch state_getStorage");
  }
}
async function rpcStorageBatchChunked(keys: string[], blockHash: string, chunkSize = 500): Promise<(string | null)[]> {
  const values: (string | null)[] = [];
  for (let i = 0; i < keys.length; i += chunkSize) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, 1100));
    values.push(...await rpcStorageBatch(keys.slice(i, i + chunkSize), blockHash));
  }
  return values;
}

function decodeAccountId(value: string | null, label: string): Uint8Array {
  if (!value) throw new Error(label + " absent sur Finney");
  const bytes = bytesOfHex(value);
  if (bytes.length !== 32) throw new Error(label + " invalide (" + bytes.length + " octets)");
  return bytes;
}
function decodeOptionLock(value: string | null, label: string, currentBlock: bigint): { mass: bigint; lastUpdate: bigint } {
  // OptionQuery affects the query result only: the SCALE value stored on-chain
  // is the LockState itself (32 bytes), without an Option discriminant byte.
  if (!value) return { mass: 0n, lastUpdate: currentBlock };
  const bytes = bytesOfHex(value);
  if (bytes.length < 32) throw new Error(label + " LockState SCALE invalide · len=" + bytes.length);
  return { mass: readU64LE(bytes, 0), lastUpdate: readU64LE(bytes, 24) };
}

async function readOwnerPositionsSnapshot(ownerColdkey: string, apiKeys: string[], cache?: Map<string, Promise<any>>): Promise<any> {
  const cacheKey = ownerColdkey.toLowerCase();
  let pending = cache?.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      const base = "https://api.bittensor.ai/api/v2/accounts/" + encodeURIComponent(ownerColdkey) + "/positions";
      let cursor: string | null = null;
      let firstMeta: any = null;
      let locks: any[] | null = null;
      let locksKnown: boolean | null = null;
      let positions: any[] = [];
      let pageCount = 0;
      let expectedHeight: number | null = null;
      do {
        const query = new URLSearchParams({ limit: "100" });
        if (cursor) {
          query.set("cursor", cursor);
          if (expectedHeight !== null) query.set("at", String(expectedHeight));
        }
        const { data: payload } = await fetchBittensorWithKeyRotation(base + "?" + query.toString(), apiKeys, 20000);
        const root = payload && typeof payload === "object" ? payload : {};
        const pageRows = Array.isArray(root.data) ? root.data : Array.isArray(root.positions) ? root.positions : [];
        const meta = root.meta && typeof root.meta === "object" ? root.meta : {};
        if (!firstMeta) {
          firstMeta = meta;
          expectedHeight = Number(meta.at?.height ?? meta.locks_as_of_height);
          if (!Number.isSafeInteger(expectedHeight) || expectedHeight <= 0) expectedHeight = null;
          const lockRows = meta.subnet_locks ?? root.subnet_locks ?? root.data?.subnet_locks;
          locks = Array.isArray(lockRows) ? lockRows : null;
          const known = meta.locks_known ?? root.locks_known ?? root.data?.locks_known;
          locksKnown = typeof known === "boolean" ? known : null;
        } else if (expectedHeight !== null && Number(meta.at?.height ?? expectedHeight) !== expectedHeight) {
          throw new Error("Pages positions owner non alignées au même bloc");
        }
        positions.push(...pageRows);
        const section = meta.sections?.positions ?? meta.sections?.data ?? {};
        const next = section.page?.next_cursor ?? section.next_cursor ?? meta.page?.next_cursor ?? root.next_cursor ?? null;
        const truncated = section.truncated === true || Boolean(next);
        cursor = typeof next === "string" && next.length ? next : null;
        pageCount++;
        if (truncated && !cursor) throw new Error("Pagination positions owner tronquée sans curseur");
        if (pageCount > 20) throw new Error("Pagination positions owner anormalement longue");
      } while (cursor);
      if (locksKnown !== true || !Array.isArray(locks)) {
        throw new Error("Bittensor.ai ne confirme pas la couverture complète des locks owner");
      }
      return { positions, locks, locksKnown, meta: firstMeta, pageCount };
    })();
    cache?.set(cacheKey, pending);
  }
  return await pending;
}

function ownerLockStateFromAccount(netuid: number, ownerColdkey: string, ownerHotkey: string, autoLock: boolean, account: any, apiBlock: any, chainBlock: bigint): any {
  if (account?.error) throw new Error("Compte owner non vérifié par Bittensor.ai: " + String(account.error).slice(0, 100));
  const locksKnown = account?.locks_known ?? account?.locksKnown;
  const locks = account?.subnet_locks ?? account?.locks;
  const positions = Array.isArray(account?.positions) ? account.positions : [];
  if (locksKnown !== true || !Array.isArray(locks)) {
    throw new Error("Bittensor.ai ne confirme pas la couverture complète des locks owner");
  }
  const lock = locks.find((row: any) => Number(row?.netuid) === netuid) || null;
  let ownerTotalRao = 0n;
  let lockedRao = 0n;
  let decaying: boolean | null = null;
  let lockHotkey: string | null = null;
  if (lock) {
    const totalRaw = String(lock.subnet_alpha_rao ?? "");
    const lockedRaw = String(lock.locked_alpha_rao ?? "");
    if (!/^[0-9]+$/.test(totalRaw) || !/^[0-9]+$/.test(lockedRaw) || typeof lock.perpetual !== "boolean") {
      throw new Error("Lock owner ou solde Alpha owner incomplet");
    }
    ownerTotalRao = BigInt(totalRaw);
    lockedRao = BigInt(lockedRaw);
    decaying = !lock.perpetual;
    lockHotkey = typeof lock.hotkey === "string" ? lock.hotkey : null;
  } else {
    // No lock is a verified 0 only when the provider confirms locks_known.
    for (const position of positions) {
      if (Number(position?.netuid) !== netuid) continue;
      const raw = String(position?.alpha_rao ?? "");
      if (!/^[0-9]+$/.test(raw)) throw new Error("Position Alpha owner invalide");
      ownerTotalRao += BigInt(raw);
    }
  }
  if (lockedRao > ownerTotalRao) throw new Error("Lock owner supérieur au total Alpha du coldkey");
  if (apiBlock === null || apiBlock === undefined || !Number.isFinite(Number(apiBlock))) {
    throw new Error("Bloc de vérification des locks absent");
  }
  return {
    ownerColdkey,
    ownerHotkey,
    autoLock,
    decaying,
    lockedAlpha: Number(lockedRao) / 1e9,
    lockedAlphaRao: lockedRao.toString(),
    perpetualLockedAlphaRao: lock?.perpetual ? lockedRao.toString() : "0",
    decayingLockedAlphaRao: lock?.perpetual ? "0" : lockedRao.toString(),
    ownerTotalAlpha: Number(ownerTotalRao) / 1e9,
    ownerTotalAlphaRao: ownerTotalRao.toString(),
    ownerTotalAlphaBasis: "Total Alpha du coldkey owner sur le subnet, toutes positions/hotkeys confondues",
    lockHotkey,
    hotkeyBlock: String(apiBlock),
    blockDelta: Number(chainBlock) - Number(apiBlock),
    lockEntries: lock ? 1 : 0,
    block: String(apiBlock),
    locksKnown: true
  };
}

async function readOwnerPositionsSnapshotsBatch(ownerColdkeys: string[], apiKeys: string[]): Promise<any> {
  const unique = [...new Set(ownerColdkeys.map((value) => value.toLowerCase()))];
  const accounts = new Map<string, any>();
  let snapshotMeta: any = null;
  let atHeight: number | null = null;
  const failures: string[] = [];
  for (let offset = 0; offset < unique.length; offset += 30) {
    const chunk = unique.slice(offset, offset + 30);
    const query = new URLSearchParams({ address: chunk.join(",") });
    if (atHeight !== null) query.set("at", String(atHeight));
    try {
      const { data: payload } = await fetchBittensorWithKeyRotation(
        "https://api.bittensor.ai/api/v2/accounts/positions?" + query.toString(),
        apiKeys,
        25000
      );
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      const meta = payload?.meta && typeof payload.meta === "object" ? payload.meta : {};
      if (!snapshotMeta) {
        snapshotMeta = meta;
        const height = Number(meta.at?.height ?? meta.locks_as_of_height);
        atHeight = Number.isSafeInteger(height) && height > 0 ? height : null;
        if (atHeight === null) throw new Error("Bloc commun du batch positions absent");
      }
      if (rows.length !== chunk.length) throw new Error("Batch positions incomplet: " + rows.length + "/" + chunk.length);
      for (const row of rows) {
        const address = String(row?.address?.hex || row?.address?.ss58 || "").toLowerCase();
        if (address) accounts.set(address, row);
      }
    } catch (error) {
      failures.push("Batch owner " + (offset + 1) + "-" + (offset + chunk.length) + ": " + String(error).slice(0, 100));
    }
    if (offset + 30 < unique.length) await new Promise((resolve) => setTimeout(resolve, 1100));
  }
  return { accounts, meta: snapshotMeta, failures, atHeight };
}

async function readOwnerLockChainState(netuid: number, apiKeys: string[] = [], ownerCache?: Map<string, Promise<any>>): Promise<any> {
  const head = await rpcPost({ jsonrpc: "2.0", id: 1, method: "chain_getBlockHash", params: [] });
  const blockHash = String(head.result || "");
  if (!/^0x[0-9a-f]{64}$/i.test(blockHash)) throw new Error("Finney block hash absent");
  const headerResponse = await rpcPost({ jsonrpc: "2.0", id: 2, method: "chain_getHeader", params: [blockHash] });
  const block = BigInt(String(headerResponse.result?.number || "0x0"));
  if (block <= 0n) throw new Error("Finney block number invalide");

  const [hotkeyHex, coldkeyHex, autoLockHex] = await rpcStorageBatch([
    subnetStorageKey("SubnetOwnerHotkey", netuid),
    subnetStorageKey("SubnetOwner", netuid),
    subnetStorageKey("OwnerCutAutoLockEnabled", netuid)
  ], blockHash);
  const hotkeyBytes = decodeAccountId(hotkeyHex, "SubnetOwnerHotkey");
  const coldkeyBytes = decodeAccountId(coldkeyHex, "SubnetOwner");
  const ownerColdkey = hexOf(coldkeyBytes);
  const ownerHotkey = hexOf(hotkeyBytes);
  const autoLock = autoLockHex ? bytesOfHex(autoLockHex)[0] === 1 : false;
  const snapshot = await readOwnerPositionsSnapshot(ownerColdkey, apiKeys, ownerCache);
  return ownerLockStateFromAccount(
    netuid, ownerColdkey, ownerHotkey, autoLock,
    { positions: snapshot.positions, subnet_locks: snapshot.locks, locks_known: snapshot.locksKnown },
    snapshot.meta?.locks_as_of_height ?? snapshot.meta?.at?.height ?? null,
    block
  );
}

function ownerLockMetricRow(netuid: number, chain: any, nowIso: string): any {
  const classified = classifyOwnerLockHealth({
    autoLock: chain.autoLock,
    decaying: chain.decaying,
    lockedAlpha: chain.lockedAlpha,
    ownerTotalAlpha: chain.ownerTotalAlpha
  });
  const detail = classified.detail +
    (classified.ratioPct === null ? "" : " · " + chain.lockedAlpha.toFixed(4) + " / " + chain.ownerTotalAlpha.toFixed(4) + " α") +
    " · auto-lock " + (chain.autoLock ? "activé" : "désactivé") +
    " · mode " + (chain.decaying === null ? "aucun lock" : chain.decaying ? "décroissant" : "perpétuel");
  return {
    netuid, indicator: "lock", status: classified.status,
    value: {
      detail,
      owner_coldkey: chain.ownerColdkey,
      owner_hotkey: chain.ownerHotkey,
      owner_lock_hotkey: chain.lockHotkey,
      owner_cut_auto_lock_enabled: chain.autoLock,
      owner_lock_decaying: chain.decaying,
      owner_locked_alpha: chain.lockedAlpha,
      owner_locked_alpha_rao: chain.lockedAlphaRao,
      owner_perpetual_locked_alpha_rao: chain.perpetualLockedAlphaRao,
      owner_decaying_locked_alpha_rao: chain.decayingLockedAlphaRao,
      owner_total_alpha: chain.ownerTotalAlpha,
      owner_locked_ratio_pct: classified.ratioPct,
      lock_entries: chain.lockEntries,
      as_of_block: chain.block,
      ratio_basis: "Lock(coldkey owner, netuid) / Alpha totale du même coldkey sur le subnet, toutes positions/hotkeys confondues",
      thresholds: { red_below_pct: 10, yellow_min_pct: 10, yellow_max_pct: 50, green_above_pct: 50 },
      decay_has_priority: true,
      locks_known: true
    },
    source: (chain.lockAmountSource || "Bittensor.ai · lock coldkey + positions Alpha") + " · bloc " + chain.block,
    observed_at: nowIso, verified_at: nowIso, updated_at: nowIso
  };
}

async function backfillAllOwnerLocks(db: (path: string, init?: RequestInit) => Promise<any>, subnets: any[], nowIso: string, apiKeys: string[]): Promise<any> {
  const validNetuids = subnets.map((row: any) => Number(row.netuid))
    .filter((netuid: number) => Number.isInteger(netuid) && netuid >= 1 && netuid <= 65535);
  if (!validNetuids.length) throw new Error("Aucun netuid valide pour le backfill owner lock");

  // Read every subnet owner at one Finney block, then resolve up to 30 coldkeys
  // per Bittensor.ai request instead of issuing one request per subnet.
  const head = await rpcPost({ jsonrpc: "2.0", id: 1, method: "chain_getBlockHash", params: [] });
  const blockHash = String(head.result || "");
  if (!/^0x[0-9a-f]{64}$/i.test(blockHash)) throw new Error("Finney block hash absent pendant le backfill");
  const headerResponse = await rpcPost({ jsonrpc: "2.0", id: 2, method: "chain_getHeader", params: [blockHash] });
  const block = BigInt(String(headerResponse.result?.number || "0x0"));
  if (block <= 0n) throw new Error("Finney block invalide pendant le backfill");

  const firstKeys: string[] = [];
  for (const id of validNetuids) {
    firstKeys.push(
      subnetStorageKey("SubnetOwnerHotkey", id),
      subnetStorageKey("SubnetOwner", id),
      subnetStorageKey("OwnerCutAutoLockEnabled", id)
    );
  }
  const firstValues = await rpcStorageBatchChunked(firstKeys, blockHash, 500);
  const candidates: any[] = [];
  const failures: string[] = [];
  for (let i = 0; i < validNetuids.length; i++) {
    try {
      const offset = i * 3;
      const hotkeyBytes = decodeAccountId(firstValues[offset], "SubnetOwnerHotkey SN" + validNetuids[i]);
      const coldkeyBytes = decodeAccountId(firstValues[offset + 1], "SubnetOwner SN" + validNetuids[i]);
      const autoLock = firstValues[offset + 2] ? bytesOfHex(firstValues[offset + 2]!)[0] === 1 : false;
      candidates.push({
        netuid: validNetuids[i],
        ownerHotkey: hexOf(hotkeyBytes),
        ownerColdkey: hexOf(coldkeyBytes),
        autoLock
      });
    } catch (error) {
      failures.push("SN " + validNetuids[i] + ": " + String(error).slice(0, 100));
    }
  }

  const batch = await readOwnerPositionsSnapshotsBatch(candidates.map((row) => row.ownerColdkey), apiKeys);
  failures.push(...batch.failures);
  const currentRows: any[] = [];
  for (const candidate of candidates) {
    const account = batch.accounts.get(candidate.ownerColdkey.toLowerCase());
    if (!account) {
      failures.push("SN " + candidate.netuid + ": coldkey owner absente du batch positions");
      continue;
    }
    try {
      const chain = ownerLockStateFromAccount(
        candidate.netuid, candidate.ownerColdkey, candidate.ownerHotkey, candidate.autoLock,
        account, batch.meta?.locks_as_of_height ?? batch.meta?.at?.height ?? null, block
      );
      // Match the normal per-subnet collector: when TaoSwap verifies that its King
      // is the protocol owner, use the actual King lock amount, but keep the owner
      // coldkey's total Alpha from the positions batch as the denominator.
      const subnet = subnets.find((row: any) => Number(row.netuid) === candidate.netuid);
      const conviction = subnet?.conviction && typeof subnet.conviction === "object" ? subnet.conviction : null;
      const kingLocked = Number(conviction?.king_locked);
      const kingDecaying = Number(conviction?.king_locked_decaying);
      const kingLockFitsOwnerBalance = Number.isFinite(kingLocked) &&
        kingLocked >= 0 && kingLocked <= chain.ownerTotalAlpha;
      const useTaoSwapKingLock = conviction?.king_is_owner === true && kingLockFitsOwnerBalance;
      const ownerLock = useTaoSwapKingLock ? {
        ...chain,
        lockedAlpha: kingLocked,
        lockedAlphaRao: String(Math.round(kingLocked * 1e9)),
        decayingLockedAlphaRao: Number.isFinite(kingDecaying)
          ? String(Math.round(kingDecaying * 1e9)) : chain.decayingLockedAlphaRao,
        decaying: Number.isFinite(kingDecaying) ? kingDecaying > 0 : chain.decaying,
        lockAmountSource: "TaoSwap king_locked + Bittensor.ai positions Alpha"
      } : (conviction?.king_is_owner === true && Number.isFinite(kingLocked) ? {
        ...chain,
        lockAmountSource: "Bittensor.ai owner locks + positions Alpha · king_locked TaoSwap écarté (montant supérieur au solde owner)"
      } : chain);
      currentRows.push(ownerLockMetricRow(candidate.netuid, ownerLock, nowIso));
    } catch (error) {
      failures.push("SN " + candidate.netuid + ": " + String(error).slice(0, 100));
    }
  }
  if (!currentRows.length) {
    throw new Error("Backfill locks coldkey : aucune mesure vérifiée · " + failures.slice(0, 5).join(" | "));
  }

  const oldRows = await db("taozoom_health_current?indicator=eq.lock&select=netuid,status,value,source&limit=200");
  const oldByNetuid = new Map((oldRows || []).map((row: any) => [Number(row.netuid), row]));
  const historyRows = currentRows.filter((row: any) => {
    const old: any = oldByNetuid.get(row.netuid);
    return !old || old.status !== row.status || JSON.stringify(old.value) !== JSON.stringify(row.value) || old.source !== row.source;
  }).map((row: any) => ({
    netuid: row.netuid, indicator: row.indicator, status: row.status,
    value: row.value, source: row.source, observed_at: nowIso
  }));
  await db("taozoom_health_current?on_conflict=netuid,indicator", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(currentRows)
  });
  if (historyRows.length) {
    await db("taozoom_health_history", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(historyRows)
    });
  }
  return {
    count: currentRows.length,
    expected: validNetuids.length,
    failed: failures.length,
    failure_samples: failures.slice(0, 8),
    block: String(batch.meta?.locks_as_of_height ?? batch.meta?.at?.height ?? "")
  };
}

type BurnScanProgress = {
  version: 1; scan_at: string; cutoff_block: number; latest_block: number; latest_time: string;
  first_blocks: Record<string, number>; active_netuid_ids: number[]; lifetime_alpha: Record<string, number>;
  method_index: number; window_from: number; page: number; counts: Record<string, number>;
  seen_operations: string[]; events: number; pages: number;
};

async function fetchBurnEventCounts30d(nowIso: string, savedProgress?: BurnScanProgress | null): Promise<{
  counts: Map<number, number>; lifetimeAlpha: Map<number, number>; complete: boolean;
  events: number; pages: number; at: string | null; cutoffBlock: number; latestBlock: number;
  progress: BurnScanProgress | null; error: string | null;
}> {
  const base = "https://api.taoswap.org";
  let lastRequestAt = 0;
  async function getJson(path: string): Promise<any> {
    const waitMs = taoSwapRequestWaitMs(lastRequestAt, Date.now(), 700);
    if (waitMs > 0) await new Promise(resolve => setTimeout(resolve, waitMs));
    lastRequestAt = Date.now();
    const response = await fetch(base + path, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(9000) });
    if (response.status === 429) {
      let retry = parseTaoSwapRetryAfterSeconds(response.headers.get("retry-after"));
      if (!retry) {
        try { const body = await response.json(); retry = Number(body?.detail?.retry_after || body?.retry_after || 0); } catch (_) {}
      }
      throw new Error("TaoSwap Retry-After " + Math.max(1, retry || 1));
    }
    if (!response.ok) throw new Error("TaoSwap HTTP " + response.status + " · " + path.split("?")[0]);
    return await response.json();
  }

  let progress: BurnScanProgress;
  const reusable = savedProgress?.version === 1 &&
    Date.now() - Date.parse(savedProgress.scan_at) < 48 * 60 * 60 * 1000 &&
    Number.isSafeInteger(savedProgress.cutoff_block) && Number.isSafeInteger(savedProgress.latest_block) &&
    savedProgress.first_blocks && savedProgress.counts && Array.isArray(savedProgress.seen_operations);
  if (reusable) {
    progress = savedProgress as BurnScanProgress;
  } else {
    const cutoffMs = Date.parse(nowIso) - 30 * 86400000;
    if (!Number.isFinite(cutoffMs)) throw new Error("Burn 30j: date de référence invalide");
    const directory = await getJson("/v2/subnets/");
    const subnetRows = Array.isArray(directory?.results) ? directory.results : null;
    if (!subnetRows || subnetRows.length < 100) throw new Error("TaoSwap directory incomplete for burn life checks");
    const firstBlocks: Record<string, number> = {}, lifetimeAlpha: Record<string, number> = {};
    const activeNetuidIds: number[] = [];
    for (const row of subnetRows) {
      const netuid = Number(row?.id);
      if (!Number.isInteger(netuid) || netuid <= 0) continue;
      const firstBlock = Number(row?.first_block);
      if (!Number.isSafeInteger(firstBlock) || firstBlock <= 0) throw new Error("TaoSwap directory: first_block missing for current subnet " + netuid);
      firstBlocks[String(netuid)] = firstBlock; activeNetuidIds.push(netuid);
      const lifetimeRaw = row?.alpha_burned_all_time;
      if (lifetimeRaw !== null && lifetimeRaw !== undefined && /^\d+$/.test(String(lifetimeRaw))) {
        lifetimeAlpha[String(netuid)] = Number(BigInt(String(lifetimeRaw))) / 1e9;
      }
    }
    const headPayload = await getJson("/blocks/?page=1&page_size=1");
    const headResults = headPayload?.results;
    const headRows = Array.isArray(headResults) ? headResults : headResults && typeof headResults === "object" ? Object.values(headResults) : [];
    const head = headRows[0] as any;
    const headBlock = Number(head?.id ?? (headResults && typeof headResults === "object" && !Array.isArray(headResults) ? Object.keys(headResults)[0] : NaN));
    if (!Number.isSafeInteger(headBlock) || headBlock < 6) throw new Error("TaoSwap latest block missing");
    const latestBlock = headBlock - 5;
    const blockTimeCache = new Map<number, number>();
    async function blockTime(block: number): Promise<number> {
      const cached = blockTimeCache.get(block);
      if (cached !== undefined) return cached;
      const payload = await getJson("/blocks/" + block + "/");
      const row = payload?.data && typeof payload.data === "object" ? payload.data : payload;
      const value = Date.parse(String(row?.timestamp || ""));
      if (!Number.isFinite(value)) throw new Error("TaoSwap block timestamp unavailable at " + block);
      blockTimeCache.set(block, value); return value;
    }
    const safeHeadPayload = await getJson("/blocks/" + latestBlock + "/");
    const safeHead = safeHeadPayload?.data && typeof safeHeadPayload.data === "object" ? safeHeadPayload.data : safeHeadPayload;
    if (safeHead?.is_final !== true || safeHead?.is_indexed !== true || safeHead?.has_decode_error === true) {
      throw new Error("TaoSwap safe head is not final, indexed and fully decoded");
    }
    const latestTime = Date.parse(String(safeHead.timestamp || ""));
    if (!Number.isFinite(latestTime) || latestTime < cutoffMs) throw new Error("TaoSwap finalized head does not cover the 30-day window");
    blockTimeCache.set(latestBlock, latestTime);
    let low = Math.max(1, latestBlock - 260000), lowTime = await blockTime(low);
    for (let widen = 0; lowTime >= cutoffMs && low > 1 && widen < 6; widen++) {
      low = Math.max(1, low - 100000); lowTime = await blockTime(low);
    }
    if (lowTime >= cutoffMs) throw new Error("TaoSwap block history does not bracket the 30-day window");
    let high = latestBlock;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (await blockTime(middle) >= cutoffMs) high = middle; else low = middle;
    }
    progress = {
      version: 1, scan_at: nowIso, cutoff_block: high, latest_block: latestBlock,
      latest_time: new Date(latestTime).toISOString(), first_blocks: firstBlocks,
      active_netuid_ids: activeNetuidIds, lifetime_alpha: lifetimeAlpha,
      method_index: 0, window_from: high, page: 1, counts: {}, seen_operations: [], events: 0, pages: 0,
    };
    return {
      counts: new Map(), lifetimeAlpha: new Map(Object.entries(lifetimeAlpha).map(([k,v])=>[Number(k),v])),
      complete: false, events: 0, pages: 0, at: progress.latest_time,
      cutoffBlock: progress.cutoff_block, latestBlock: progress.latest_block, progress, error: null,
    };
  }

  const methods = ["AlphaBurned", "AddStakeBurn"], blockWindow = 7200, maxPagesThisRun = 12;
  const seen = new Set(progress.seen_operations);
  let processedPages = 0;
  try {
    while (progress.method_index < methods.length && processedPages < maxPagesThisRun) {
      const method = methods[progress.method_index];
      const windowTo = Math.min(progress.latest_block, progress.window_from + blockWindow - 1);
      const query = new URLSearchParams({
        section: "SubtensorModule", method, from_block: String(progress.window_from),
        to_block: String(windowTo), page: String(progress.page), page_size: "100",
      });
      const payload = await getJson("/events/?" + query.toString());
      const rows = Array.isArray(payload?.results) ? payload.results : null;
      if (!rows) throw new Error("TaoSwap events: réponse results invalide pour " + method);
      for (const event of rows) {
        const block = Number(event?.block), index = Number(event?.idx);
        if (!Number.isSafeInteger(block) || !Number.isInteger(index)) throw new Error("TaoSwap events: block/index absent pour " + method);
        if (block < progress.cutoff_block || block > progress.latest_block) continue;
        let decoded: any;
        try { decoded = typeof event?.data === "string" ? JSON.parse(event.data) : event?.data; }
        catch (_) { throw new Error("TaoSwap events: arguments JSON invalides pour " + method); }
        const values = Array.isArray(decoded?.values) ? decoded.values : Array.isArray(decoded) ? decoded : [];
        const namedNetuid = decoded?.netuid ?? decoded?.netuid_index ?? decoded?.netuidIndex;
        const rawNetuid = namedNetuid ?? (method === "AlphaBurned" ? values[3] : values[0]);
        const netuid = Number(rawNetuid);
        if (!Number.isInteger(netuid) || netuid < 0 || netuid > 65535) throw new Error("TaoSwap events: netuid absent pour " + method + " au bloc " + block);
        if (netuid === 0) continue;
        const firstBlock = progress.first_blocks[String(netuid)];
        if (firstBlock === undefined) {
          if (progress.active_netuid_ids.includes(netuid)) throw new Error("TaoSwap directory: current-life start missing for subnet " + netuid);
          continue;
        }
        if (block < firstBlock) continue;
        const extrinsicIndex = Number(event?.extrinsic_idx);
        const operation = Number.isInteger(extrinsicIndex) && extrinsicIndex >= 0 ? block + "-" + extrinsicIndex : block + "-" + index;
        const key = netuid + ":" + operation;
        if (!seen.has(key)) { seen.add(key); progress.counts[String(netuid)] = (progress.counts[String(netuid)] || 0) + 1; }
        progress.events++;
      }
      progress.pages++; processedPages++;
      if (payload?.pagination?.has_next === true) progress.page++;
      else {
        progress.page = 1; progress.window_from += blockWindow;
        if (progress.window_from > progress.latest_block) {
          progress.method_index++; progress.window_from = progress.cutoff_block;
        }
      }
    }
  } catch (error) {
    progress.seen_operations = [...seen];
    return {
      counts: new Map(Object.entries(progress.counts).map(([k,v])=>[Number(k),v])),
      lifetimeAlpha: new Map(Object.entries(progress.lifetime_alpha).map(([k,v])=>[Number(k),v])),
      complete: false, events: progress.events, pages: progress.pages, at: progress.latest_time,
      cutoffBlock: progress.cutoff_block, latestBlock: progress.latest_block, progress,
      error: String(error).slice(0,180),
    };
  }
  progress.seen_operations = [...seen];
  const complete = progress.method_index >= methods.length;
  return {
    counts: new Map(Object.entries(progress.counts).map(([k,v])=>[Number(k),v])),
    lifetimeAlpha: new Map(Object.entries(progress.lifetime_alpha).map(([k,v])=>[Number(k),v])),
    complete, events: progress.events, pages: progress.pages, at: progress.latest_time,
    cutoffBlock: progress.cutoff_block, latestBlock: progress.latest_block,
    progress: complete ? null : progress, error: null,
  };
}

function taoswapBackoffMs(error: unknown): number {
  const message = String(error || "").toLowerCase();
  const retryMatch = message.match(/retry-after\s+(\d+)/i);
  if (retryMatch) return Math.max(60, Number(retryMatch[1]) * 2) * 1000;
  if (/connection refused|error sending request|dns|timed? out|timeout|connect error/.test(message)) {
    return 60 * 60 * 1000;
  }
  if (/http 5\d\d/.test(message)) return 15 * 60 * 1000;
  return 15 * 60 * 1000;
}

function isTaoSwapTransportError(error: unknown): boolean {
  const message = String(error || "").toLowerCase();
  return /connection refused|error sending request|dns|timed? out|timeout|connect error|retry-after|http 429|http 5\d\d/.test(message);
}

async function fetchSubnetMarketActivity30d(netuid: number, nowIso: string): Promise<{
  buy: number; sell: number; total: number; buyers: number; sellers: number; trades: number;
  complete: true; window_days: 30; source: string;
}> {
  const endMs = Date.parse(nowIso);
  if (!Number.isFinite(endMs) || !Number.isInteger(netuid) || netuid < 1) {
    throw new Error("TaoSwap market: paramètres de fenêtre ou netuid invalides");
  }
  const dateFrom = new Date(endMs - 30 * 86400000).toISOString();
  const buyColdkeys = new Set<string>();
  const sellColdkeys = new Set<string>();
  let buyRao = 0n;
  let sellRao = 0n;
  let trades = 0;
  let pages = 0;
  let page = 1;
  let before: string | null = null;

  while (true) {
    if (pages >= 100) {
      throw new Error("TaoSwap market: pagination 30 jours incomplète après 100 pages");
    }
    const query = new URLSearchParams({
      netuid: String(netuid),
      date_from: dateFrom,
      date_to: nowIso,
      success: "true",
      page_size: "200",
    });
    if (before) query.set("before", before);
    else query.set("page", String(page));

    const response = await fetch("https://api.taoswap.org/trades/?" + query.toString(), {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 429) {
      const retry = Number(response.headers.get("retry-after"));
      throw new Error("TaoSwap market Retry-After " + (Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : 900));
    }
    if (!response.ok) throw new Error("TaoSwap market HTTP " + response.status);
    const payload = await response.json();
    if (!Array.isArray(payload?.results)) throw new Error("TaoSwap market: réponse results invalide");

    for (const trade of payload.results) {
      if (trade?.success === false) continue;
      const side = String(trade?.side || "").toLowerCase();
      if (side !== "buy" && side !== "sell") continue;
      const amountRaw = String(trade?.tao_rao ?? "");
      if (!/^\d+$/.test(amountRaw)) throw new Error("TaoSwap market: montant TAO invalide");
      const coldkey = String(trade?.coldkey || "").trim();
      if (!coldkey) throw new Error("TaoSwap market: coldkey absent, participants non vérifiables");
      const amount = BigInt(amountRaw);
      if (side === "buy") {
        buyRao += amount;
        buyColdkeys.add(coldkey);
      } else {
        sellRao += amount;
        sellColdkeys.add(coldkey);
      }
      trades++;
    }

    pages++;
    const nextBefore = payload?.pagination?.next_before ?? payload?.next_before ?? null;
    if (!nextBefore) {
      if (payload?.pagination?.has_next === true) {
        throw new Error("TaoSwap market: pagination annoncée sans curseur next_before");
      }
      break;
    }
    before = String(nextBefore);
    page++;
  }

  const buy = Number(buyRao) / 1e9;
  const sell = Number(sellRao) / 1e9;
  if (!Number.isFinite(buy) || !Number.isFinite(sell)) throw new Error("TaoSwap market: conversion TAO hors plage");
  return {
    buy, sell, total: buy + sell,
    buyers: buyColdkeys.size, sellers: sellColdkeys.size, trades,
    complete: true, window_days: 30, source: "TaoSwap API · /trades/ · fenêtre glissante 30 jours",
  };
}

async function refreshAllBurnMetrics(
  db: (path: string, init?: RequestInit) => Promise<any>,
  apiKeys: string[],
  subnets: any[],
  nowIso: string,
  burnEventsOverride?: any
): Promise<{
  count: number; complete: number; partial: number; identity_enriched: number;
  identity_error: string | null; dataBlock: string | null; dataTime: string | null;
  burn_events: { complete: boolean; events: number; pages: number; by_subnet: number; cutoff_block: number | null; latest_block: number | null; error: string | null };
}> {
  // The on-chain operation count is the primary Burn health signal. It must
  // still update if Bittensor.ai's optional economic bulk snapshot is down.
  const [bulkResult, eventResult] = await Promise.allSettled([
    fetchBittensorWithKeyRotation(
      "https://api.bittensor.ai/api/v2/subnets?include=buyback,meta",
      apiKeys,
      8000
    ),
    burnEventsOverride ? Promise.resolve(burnEventsOverride) : fetchBurnEventCounts30d(nowIso),
  ]);

  const payload = bulkResult.status === "fulfilled" ? bulkResult.value?.data : null;
  let bulkError = bulkResult.status === "rejected" ? String(bulkResult.reason).slice(0, 180) : null;
  const burnEvents = eventResult.status === "fulfilled" ? eventResult.value : null;
  const burnEventError = eventResult.status === "rejected" ? String(eventResult.reason).slice(0, 180) : null;
  const dataRows = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
  const allowed = new Set(subnets.map((row: any) => Number(row.netuid)).filter((n: number) => Number.isInteger(n) && n > 0));
  if (allowed.size < 100) throw new Error("Liste active des subnets incomplète pour le Burn : " + allowed.size);

  const bulkByNetuid = new Map<number, any>();
  for (const row of dataRows) {
    const netuid = Number(row?.netuid);
    if (Number.isInteger(netuid) && allowed.has(netuid)) bulkByNetuid.set(netuid, row);
  }
  if (bulkByNetuid.size < Math.min(allowed.size, 100)) {
    bulkError = bulkError || "Réponse Bittensor.ai bulk incomplète : " + bulkByNetuid.size + "/" + allowed.size + " subnets";
  }

  // The collector's shared subnet directory remains the source of truth for
  // the rows to publish. Optional Bittensor fields enrich it when available.
  const subnetByNetuid = new Map(subnets.map((item: any) => [Number(item.netuid), item]));
  const activeRows = [...allowed].map((netuid) => ({
    ...(subnetByNetuid.get(netuid) || {}),
    ...(bulkByNetuid.get(netuid) || {}),
    netuid,
  }));

  let identityEnriched = 0;
  for (const row of bulkByNetuid.values()) {
    const target: any = subnetByNetuid.get(Number(row.netuid));
    if (!target) continue;
    const subnetMeta = row?.meta && typeof row.meta === "object" ? row.meta : {};
    const links = subnetMeta?.links && typeof subnetMeta.links === "object" ? subnetMeta.links : {};
    const identity = row?.identity && typeof row.identity === "object" ? row.identity : {};
    const repoCandidate = subnetMeta.repo_url || row?.repo_url || identity.github || identity.github_repo || "";
    const repoSource = String(subnetMeta.repo_source || (identity.github || identity.github_repo ? "chain_identity" : "")).toLowerCase();
    const repoUrl = typeof repoCandidate === "string" ? repoCandidate :
      String(repoCandidate?.url || repoCandidate?.html_url || repoCandidate?.href || "");
    if (!target.repo && /^https?:\/\/github\.com\/[^/]+\/[^/#?]+/i.test(repoUrl) &&
        ["owner_claim", "chain_identity", "registry"].includes(repoSource)) {
      target.repo = repoUrl;
      target.bittensor_repo_source = repoSource;
    }
    const websiteCandidate = links.website || row?.website || identity.url || "";
    const websiteSource = String(links.website_source || (identity.url ? "chain" : "")).toLowerCase();
    const websiteUrl = normalizeProjectWebsite(websiteCandidate);
    if (!target.website && websiteUrl && ["admin", "chain", "github"].includes(websiteSource)) {
      target.website = websiteUrl;
      target.bittensor_website_source = websiteSource;
    }
    target.bittensor_identity_checked_at = nowIso;
    identityEnriched++;
  }

  const toUnits = (raw: any): number | null => {
    if (raw === null || raw === undefined || raw === "") return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value / 1e9 : null;
  };
  const meta = payload?.meta || {};
  const dataBlock = meta?.at?.height == null
    ? (burnEvents?.latestBlock == null ? null : String(burnEvents.latestBlock))
    : String(meta.at.height);
  const dataTime = typeof meta?.at?.time === "string" ? meta.at.time : burnEvents?.at || null;
  const dataVersion = typeof meta?.data_version === "string" ? meta.data_version : null;

  const currentRows = activeRows.map((row: any) => {
    const burnAlpha = toUnits(row.alpha_burned_30d_rao);
    const buybackTao = toUnits(row.owner_buyback_burn_30d_tao_rao);
    const buybackAlpha = toUnits(row.owner_buyback_burn_30d_alpha_rao);
    const ownerPoolBuysTao = toUnits(row.owner_pool_buys_30d_tao_rao);
    const ownerPoolBuysAlpha = toUnits(row.owner_pool_buys_30d_alpha_rao);
    const burnEvents30d = burnEvents?.complete ? (burnEvents.counts.get(Number(row.netuid)) || 0) : null;
    const burnLifetime = burnEvents?.complete
      ? (burnEvents.lifetimeAlpha.get(Number(row.netuid)) ?? toUnits(row.alpha_burned_rao))
      : toUnits(row.alpha_burned_rao);
    const fieldCoverage = {
      alpha_burn_30d: burnAlpha !== null,
      buyback_tao_30d: buybackTao !== null,
      buyback_alpha_30d: buybackAlpha !== null,
      owner_pool_buys_tao_30d: ownerPoolBuysTao !== null,
      owner_pool_buys_alpha_30d: ownerPoolBuysAlpha !== null,
      burn_events_30d: burnEvents30d !== null,
    };
    const missingFields = Object.entries(fieldCoverage).filter(([, available]) => !available).map(([field]) => field);
    const eventsVerified = burnEvents30d !== null;
    const status = !eventsVerified ? "unknown" :
      burnEvents30d > 2 ? "green" : burnEvents30d > 0 ? "yellow" : "red";
    const source = eventsVerified
      ? (bulkError ? "TaoSwap API /events/ · économie Bittensor.ai indisponible" : "TaoSwap API /events/ · volumes économiques Bittensor.ai")
      : "TaoSwap event scan incomplete · economics Bittensor.ai";
    return {
      netuid: Number(row.netuid),
      indicator: "burn",
      status,
      value: {
        detail: "TaoSwap · " + (burnEvents30d === null ? "nombre d'opérations non vérifié" : burnEvents30d + " opération(s) de burn confirmée(s) sur 30 jours") +
          " · burn Alpha : " + (burnAlpha === null ? "non publié" : burnAlpha + " α") +
          " · buyback owner : " + (buybackTao === null ? "non publié" : buybackTao + " τ"),
        burn_events_30d: burnEvents30d,
        event_count_30d: burnEvents30d,
        burn_events_source: "TaoSwap API · /events/ · SubtensorModule.AlphaBurned + AddStakeBurn",
        burn_events_window_start: new Date(Date.parse(nowIso) - 30 * 86400000).toISOString(),
        burn_events_cutoff_block: burnEvents?.cutoffBlock ?? null,
        burn_events_latest_block: burnEvents?.latestBlock ?? null,
        burn_events_complete: eventsVerified,
        burn_events_verified_at: eventsVerified ? nowIso : null,
        burn_events_pages: burnEvents?.pages ?? 0,
        burn_events_error: burnEventError,
        alpha_burn_24h: toUnits(row.alpha_burned_24h_rao),
        alpha_burn_7d: toUnits(row.alpha_burned_7d_rao),
        alpha_burn_30d: burnAlpha,
        alpha_burn_lifetime: burnLifetime,
        alpha_recycled_24h: toUnits(row.alpha_recycled_24h_rao),
        alpha_recycled_7d: toUnits(row.alpha_recycled_7d_rao),
        alpha_recycled_30d: toUnits(row.alpha_recycled_30d_rao),
        buybacks_30d: buybackTao,
        buyback_alpha_30d: buybackAlpha,
        owner_pool_buys_tao_30d: ownerPoolBuysTao,
        owner_pool_buys_alpha_30d: ownerPoolBuysAlpha,
        alpha_burn_30d_rao: row.alpha_burned_30d_rao ?? null,
        buyback_tao_30d_rao: row.owner_buyback_burn_30d_tao_rao ?? null,
        buyback_alpha_30d_rao: row.owner_buyback_burn_30d_alpha_rao ?? null,
        owner_pool_buys_tao_30d_rao: row.owner_pool_buys_30d_tao_rao ?? null,
        owner_pool_buys_alpha_30d_rao: row.owner_pool_buys_30d_alpha_rao ?? null,
        coverage: eventsVerified ? "complete" : "partial",
        economic_coverage: missingFields.length === 0 ? "complete" : "partial",
        field_coverage: fieldCoverage,
        missing_fields: missingFields,
        zero_is_measured: eventsVerified,
        stale: !eventsVerified,
        economic_error: bulkError,
        generation: row.generation ?? null,
        is_current_life: row.is_current_life ?? null,
        data_block: dataBlock,
        data_time: dataTime,
        data_version: dataVersion,
        source_fields: [
          "TaoSwap /events/ · SubtensorModule.AlphaBurned",
          "TaoSwap /events/ · SubtensorModule.AddStakeBurn",
          "TaoSwap /v2/subnets/ · alpha_burned_all_time",
          "alpha_burned_24h_rao",
          "alpha_burned_7d_rao",
          "alpha_burned_30d_rao",
          "alpha_recycled_24h_rao",
          "alpha_recycled_7d_rao",
          "alpha_recycled_30d_rao",
          "owner_buyback_burn_30d_tao_rao",
          "owner_buyback_burn_30d_alpha_rao",
          "owner_pool_buys_30d_tao_rao",
          "owner_pool_buys_30d_alpha_rao",
        ],
      },
      source,
      observed_at: nowIso,
      verified_at: eventsVerified ? nowIso : null,
      updated_at: nowIso,
    };
  });

  const oldRows = await db("taozoom_health_current?indicator=eq.burn&select=netuid,status,value,source,verified_at,observed_at&limit=200");
  const oldByNetuid = new Map((oldRows || []).map((row: any) => [Number(row.netuid), row]));
  // A failed/limited refresh is not a new zero and must not erase the last
  // complete event count. Keep the last measured count for audit/display,
  // but leave this row unverified so the UI renders it grey, never green/red.
  const rowsToSave = currentRows.map((row: any) => {
    if (row.value?.burn_events_complete === true) return row;
    const previous: any = oldByNetuid.get(Number(row.netuid));
    const previousValue = previous?.value && typeof previous.value === "object" ? previous.value : {};
    const previousCount = Number(previousValue.event_count_30d ?? previousValue.burn_events_30d);
    if (previousValue.burn_events_complete !== true || !Number.isFinite(previousCount) || previousCount < 0) return row;
    const previousVerifiedAt = previousValue.burn_events_verified_at || previous.verified_at || null;
    return {
      ...row,
      source: String(row.source || "TaoSwap") + " · dernière mesure complète conservée",
      verified_at: previousVerifiedAt,
      value: {
        ...row.value,
        event_count_30d: previousCount,
        burn_events_30d: previousCount,
        last_good_event_count_30d: previousCount,
        last_good_verified_at: previousVerifiedAt,
        detail: String(row.value?.detail || "Burn non vérifié") +
          " · dernière mesure complète conservée : " + previousCount +
          " opération(s) au " + String(previousVerifiedAt || "date inconnue"),
        burn_events_complete: false,
        zero_is_measured: false,
        stale: true,
      },
    };
  });
  const historyRows = rowsToSave.filter((row: any) => {
    const old: any = oldByNetuid.get(row.netuid);
    return !old || old.status !== row.status || JSON.stringify(old.value) !== JSON.stringify(row.value) || old.source !== row.source;
  }).map((row: any) => ({
    netuid: row.netuid, indicator: row.indicator, status: row.status,
    value: row.value, source: row.source, observed_at: nowIso,
  }));

  await db("taozoom_health_current?on_conflict=netuid,indicator", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rowsToSave),
  });
  if (historyRows.length) {
    await db("taozoom_health_history", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(historyRows),
    });
  }
  return {
    count: currentRows.length,
    complete: rowsToSave.filter((row: any) => row.value.burn_events_complete === true).length,
    partial: rowsToSave.filter((row: any) => row.value.burn_events_complete !== true).length,
    burn_events: {
      complete: burnEvents?.complete === true,
      events: burnEvents?.events ?? 0,
      pages: burnEvents?.pages ?? 0,
      by_subnet: burnEvents?.counts.size ?? 0,
      cutoff_block: burnEvents?.cutoffBlock ?? null,
      latest_block: burnEvents?.latestBlock ?? null,
      error: burnEventError,
    },
    identity_enriched: identityEnriched,
    identity_error: bulkError,
    dataBlock,
    dataTime,
  };
}

function unknownMetric(source: string, detail: string) {
  return { indicator: "", status: "unknown", value: { detail }, source, verified_at: null };
}

const COLLECTOR_TOKEN_SHA256 = "0151eddbcaf3b64ca1d220499476c17086587b1cab2a78be8c1b5bc7cb317c42";
async function isValidCollectorToken(candidate: string): Promise<boolean> {
  if (typeof candidate !== "string" || candidate.length !== 64) return false;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(candidate)));
  let difference = 0;
  for (let i = 0; i < digest.length; i++) {
    const byte = digest[i].toString(16).padStart(2, "0");
    difference |= byte.charCodeAt(0) ^ COLLECTOR_TOKEN_SHA256.charCodeAt(i * 2);
    difference |= byte.charCodeAt(1) ^ COLLECTOR_TOKEN_SHA256.charCodeAt(i * 2 + 1);
  }
  return difference === 0;
}

async function fetchJson(url: string, timeout = 9000, extraHeaders: Record<string,string> = {}): Promise<{data:any,response:Response}> {
  // Retry only transient upstream failures. A 429 may mean the daily budget is exhausted.
  const retryStatuses = new Set([408, 425, 500, 502, 503, 504]);
  let lastError: any = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json", "User-Agent": "TaoZoom-health-collector/1.0", ...extraHeaders },
        signal: AbortSignal.timeout(timeout),
      });
      if (response.ok) return { data: await response.json(), response };
      const responseText = await response.text().catch(() => "");
      const safeResponseText = responseText
        .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
        .replace(/(api[_-]?key|token|secret)\s*[:=]\s*["']?[^,\s"']+/gi, "$1=[redacted]")
        .replace(/\s+/g, " ")
        .slice(0, 180);
      const responseDetail = [400, 404, 422, 429].includes(response.status) && safeResponseText
        ? " · " + safeResponseText
        : "";
      let retryAfter = response.headers.get("Retry-After");
      if (!retryAfter && response.status === 429) {
        try {
          const parsedError = JSON.parse(responseText);
          const retryAfterSeconds = Number(parsedError?.retry_after_s);
          if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
            retryAfter = String(Math.ceil(retryAfterSeconds));
          }
        } catch (_) {}
      }
      const detail = response.status === 429
        ? "HTTP 429 (Retry-After " + (retryAfter || "unknown") + ")" + responseDetail
        : "HTTP " + response.status + responseDetail;
      if (!retryStatuses.has(response.status) || attempt === 2) throw new Error(detail);
      lastError = new Error(detail);
    } catch (e) {
      lastError = e;
      const message = String(e);
      const permanentHttp = /^Error: HTTP (?!408|425|500|502|503|504)\d{3}/.test(message);
      // An AbortSignal timeout is a hard latency budget, not an upstream HTTP
      // response. Retrying it three times can exceed the Edge Function runtime,
      // abort the collector before its retry/backoff state is persisted, and
      // make the same expensive bulk request repeat on every cron tick.
      const timedOut = /TimeoutError|AbortError|signal timed out|timed out/i.test(message);
      if (permanentHttp || timedOut || attempt === 2) throw e;
    }
    await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)));
  }
  throw lastError || new Error("Fetch failed");
}

async function fetchBittensorWithKeyRotation(
  target: string,
  apiKeys: string[],
  timeout = 15000
): Promise<{data:any,response:Response}> {
  const validKeys = apiKeys.filter((key) => typeof key === "string" && key.length >= 20);
  if (!validKeys.length) throw new Error("Aucune clé Bittensor.ai disponible");

  const now = Date.now();
  if (bittensorApiCooldownUntilMs > now) {
    throw new Error("Bittensor API global cooldown until " + new Date(bittensorApiCooldownUntilMs).toISOString());
  }

  // Start at the next key after the last successful request. A key that returns
  // 429 is cooled down individually; the other owner-provided keys are tried
  // before the whole provider is paused.
  const startIndex = bittensorApiKeyCursor % validKeys.length;
  let lastError: any = null;
  let earliestRetryAt = Number.POSITIVE_INFINITY;
  let attempted = 0;

  for (let offset = 0; offset < validKeys.length; offset++) {
    const keyIndex = (startIndex + offset) % validKeys.length;
    const retryAt = bittensorApiKeyCooldowns.get(keyIndex) || 0;
    if (retryAt > Date.now()) {
      earliestRetryAt = Math.min(earliestRetryAt, retryAt);
      continue;
    }
    attempted++;
    try {
      const result = await fetchJson(target, timeout, {
        Authorization: "Bearer " + validKeys[keyIndex]
      });
      bittensorApiKeyCursor = (keyIndex + 1) % validKeys.length;
      bittensorApiKeyCooldowns.delete(keyIndex);
      bittensorApiCooldownUntilMs = 0;
      return result;
    } catch (error) {
      lastError = error;
      const message = String(error);
      if (!message.includes("HTTP 429")) throw error;

      const cooldown = getBittensorApiCooldown(message);
      const keyRetryAt = cooldown ? Date.parse(cooldown.retryAfter) : Date.now() + 60 * 1000;
      bittensorApiKeyCooldowns.set(keyIndex, keyRetryAt);
      earliestRetryAt = Math.min(earliestRetryAt, keyRetryAt);
    }
  }

  if (attempted === 0 && Number.isFinite(earliestRetryAt)) {
    bittensorApiCooldownUntilMs = earliestRetryAt;
    throw new Error("Toutes les clés Bittensor.ai sont temporairement en cooldown jusqu’au " +
      new Date(earliestRetryAt).toISOString());
  }
  if (lastError && String(lastError).includes("HTTP 429")) {
    bittensorApiCooldownUntilMs = Number.isFinite(earliestRetryAt)
      ? earliestRetryAt
      : Date.now() + 60 * 1000;
    throw new Error("Toutes les clés Bittensor.ai ont été limitées · prochain essai après " +
      new Date(bittensorApiCooldownUntilMs).toISOString() + " · " + String(lastError));
  }
  throw lastError || new Error("Aucune clé Bittensor.ai disponible pour cette requête");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  let runId: number | null = null;
  const errors: string[] = [];
  let recordsSaved = 0;
  let netuid: number | null = null;

  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const secretKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !secretKey || token.length < 32) {
      return Response.json({ error: "Collector authentication unavailable" }, { status: 503 });
    }

    if (!(await isValidCollectorToken(token))) return Response.json({ error: "Unauthorized" }, { status: 401 });

    const db = async (path: string, init: RequestInit = {}) => {
      const response = await fetch(url + "/rest/v1/" + path, {
        ...init,
        headers: {
          apikey: secretKey,
          "Content-Type": "application/json",
          ...(init.headers || {}),
        },
        signal: init.signal || AbortSignal.timeout(10000),
      });
      const text = await response.text();
      if (!response.ok) throw new Error("Database " + response.status + ": " + text.slice(0, 180));
      return text ? JSON.parse(text) : null;
    };

    let validBittensorApiKeys = bittensorApiKeysCache && bittensorApiKeysCache.expiresAt > Date.now()
      ? bittensorApiKeysCache.value
      : [];
    if (!validBittensorApiKeys.length) {
      const fetchedKeys = await db("rpc/taozoom_get_bittensor_api_keys", { method: "POST", body: "{}" });
      validBittensorApiKeys = Array.isArray(fetchedKeys) ? fetchedKeys.filter((key: any) => typeof key === "string" && key.length >= 20) : [];
      if (validBittensorApiKeys.length) bittensorApiKeysCache = { value: validBittensorApiKeys, expiresAt: Date.now() + 10 * 60 * 1000 };
    }
    if (!validBittensorApiKeys.length) throw new Error("Aucune clé Bittensor.ai disponible dans Supabase Vault");
    const bittensorApiKey = validBittensorApiKeys[0];

    if (body?.mode === "lock_test") {
      const testNetuid = Number(body?.netuid);
      if (!Number.isInteger(testNetuid) || testNetuid < 1 || testNetuid > 65535) throw new Error("Netuid test invalide");
      const chain = await readOwnerLockChainState(testNetuid, validBittensorApiKeys);
      const ratio = chain.ownerTotalAlpha > 0 ? chain.lockedAlpha / chain.ownerTotalAlpha * 100 : null;
      return Response.json({
        ok: true, netuid: testNetuid, block: chain.block, locked_alpha: chain.lockedAlpha,
        total_owner_alpha: chain.ownerTotalAlpha, ratio_pct: ratio, auto_lock: chain.autoLock,
        decaying: chain.decaying, lock_entries: chain.lockEntries,
        ratio_basis: "coldkey owner locked Alpha / coldkey owner total Alpha on this subnet"
      });
    }

    // Authenticated one-shot mode used to refresh all lock indicators without
    // waiting for the normal one-subnet-per-cycle collector.
    if (body?.mode === "lock_backfill") {
      const stateRows = await db("taozoom_collector_state?key=eq.subnet_cursor&select=value&limit=1");
      const state = stateRows?.[0]?.value && typeof stateRows[0].value === "object" ? stateRows[0].value : {};
      const storedBittensorCooldown = Date.parse(String(state.bittensor_api_retry_after_at || ""));
      bittensorApiCooldownUntilMs = Number.isFinite(storedBittensorCooldown) && storedBittensorCooldown > Date.now()
        ? storedBittensorCooldown : 0;
      const subnets = Array.isArray(state.subnets) ? state.subnets.filter((row: any) => Number(row?.netuid) >= 1) : [];
      if (!subnets.length) throw new Error("Liste des subnets absente pour le backfill owner lock");
      const refreshed = await backfillAllOwnerLocks(db, subnets, new Date().toISOString(), validBittensorApiKeys);
      state.lock_bulk_backfill_v2_done = refreshed.count === refreshed.expected;
      state.lock_bulk_backfill_v2_at = new Date().toISOString();
      state.lock_bulk_backfill_v2_count = refreshed.count;
      state.lock_bulk_backfill_v2_expected = refreshed.expected;
      state.lock_bulk_backfill_v2_failed = refreshed.failed;
      state.lock_bulk_backfill_v2_errors = refreshed.failure_samples;
      await db("taozoom_collector_state?on_conflict=key", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ key: "subnet_cursor", value: state, updated_at: new Date().toISOString() })
      });
      return Response.json({ ok: true, mode: "lock_backfill", ...refreshed, complete: state.lock_bulk_backfill_v2_done, source: "Bittensor.ai coldkey locks + Alpha positions" });
    }

    if (body?.mode === "market_backfill") {
      const stateRows = await db("taozoom_collector_state?key=eq.subnet_cursor&select=value&limit=1");
      const state = stateRows?.[0]?.value && typeof stateRows[0].value === "object" ? stateRows[0].value : {};
      const subnets = Array.isArray(state.subnets) ? state.subnets.filter((row: any) => Number(row?.netuid) >= 1) : [];
      if (!subnets.length) throw new Error("Liste des subnets absente pour le market backfill");
      const cooldownAt = Date.parse(String(state.taoswap_api_retry_after_at || ""));
      if (Number.isFinite(cooldownAt) && Date.now() < cooldownAt) {
        return Response.json({ ok: true, mode: "market_backfill", paused: true, retry_after_at: state.taoswap_api_retry_after_at });
      }
      const offset = Math.max(0, Math.min(subnets.length, Math.floor(Number(body.offset) || 0)));
      const limit = Math.max(1, Math.min(20, Math.floor(Number(body.limit) || 20)));
      const batch = subnets.slice(offset, offset + limit);
      const oldRows = await db("taozoom_health_current?indicator=eq.market&select=netuid,status,value,source,observed_at,verified_at&limit=200");
      const oldByNetuid = new Map((oldRows || []).map((row: any) => [Number(row.netuid), row]));
      const currentRows: any[] = [];
      const failures: string[] = [];
      for (const subnet of batch) {
        const id = Number(subnet.netuid);
        try {
          const at = new Date().toISOString();
          const market = await fetchSubnetMarketActivity30d(id, at);
          const netFlow = market.buy - market.sell;
          const participantScore = Math.min(20, market.buyers / 10 * 20) + Math.min(20, market.sellers / 10 * 20);
          const score = Math.max(0, Math.min(100, Math.min(market.total < 10 ? 79 : 100, (netFlow > 0 ? 60 : 0) + participantScore)));
          const green = netFlow > 0 && market.total >= 10 && market.buyers >= 5 && market.sellers >= 5;
          const status = netFlow > 0 ? (green ? "green" : "yellow") : "red";
          currentRows.push({
            netuid: id, indicator: "market", status,
            value: { ...market, score, net: netFlow, complete: true, stale: false,
              detail: "Flux net " + netFlow.toFixed(2) + " τ · achats " + market.buy.toFixed(2) +
                " τ · ventes " + market.sell.toFixed(2) + " τ · volume brut " + market.total.toFixed(2) +
                " τ · " + market.buyers + " acheteurs / " + market.sellers + " vendeurs distincts sur 30 jours" },
            source: market.source, observed_at: at, verified_at: at, updated_at: at
          });
        } catch (error) {
          const message = String(error);
          failures.push("SN " + id + ": " + message.slice(0, 150));
          if (isTaoSwapTransportError(message)) {
            state.taoswap_api_retry_after_at = new Date(Date.now() + taoswapBackoffMs(message)).toISOString();
            state.taoswap_api_last_error = message.slice(0, 180);
            break;
          }
        }
      }
      if (state.taoswap_api_retry_after_at) {
        await db("taozoom_collector_state?on_conflict=key", {
          method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({ key: "subnet_cursor", value: state, updated_at: new Date().toISOString() })
        });
      }
      if (currentRows.length) {
        const historyRows = currentRows.filter((row: any) => {
          const old: any = oldByNetuid.get(row.netuid);
          return !old || old.status !== row.status || JSON.stringify(old.value) !== JSON.stringify(row.value) || old.source !== row.source;
        }).map((row: any) => ({
          netuid: row.netuid, indicator: row.indicator, status: row.status,
          value: row.value, source: row.source, observed_at: row.observed_at
        }));
        await db("taozoom_health_current?on_conflict=netuid,indicator", {
          method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(currentRows)
        });
        if (historyRows.length) {
          await db("taozoom_health_history", {
            method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(historyRows)
          });
        }
      }
      return Response.json({
        ok: true, mode: "market_backfill", offset, processed: batch.length, count: currentRows.length,
        expected: subnets.length, failed: failures.length, failure_samples: failures.slice(0, 12)
      });
    }

    if (body?.mode === "burn_backfill") {
      const stateRows = await db("taozoom_collector_state?key=eq.subnet_cursor&select=value&limit=1");
      const state = stateRows?.[0]?.value && typeof stateRows[0].value === "object" ? stateRows[0].value : {};
      const subnets = Array.isArray(state.subnets) ? state.subnets.filter((row: any) => Number(row?.netuid) >= 1) : [];
      if (subnets.length < 100) throw new Error("Liste des subnets absente ou incomplète pour le Burn bulk");
      const burnAttemptAt = new Date().toISOString();
      const scan = await fetchBurnEventCounts30d(burnAttemptAt, state.burn_scan_progress || null);
      state.burn_bulk_last_attempt_at = burnAttemptAt;
      state.burn_scan_progress = scan.progress;
      state.burn_scan_progress_at = burnAttemptAt;
      let refreshed: any = null;
      if (scan.complete) {
        refreshed = await refreshAllBurnMetrics(db, validBittensorApiKeys, subnets, burnAttemptAt, scan);
        state.burn_bulk_refresh_at = burnAttemptAt;
        state.burn_bulk_refresh_count = refreshed.count;
        state.burn_bulk_refresh_block = refreshed.dataBlock;
        state.burn_bulk_last_error = null;
        state.burn_bulk_retry_after_at = null;
        delete state.burn_scan_progress;
        delete state.burn_scan_progress_at;
      } else {
        state.burn_bulk_last_error = scan.error || ("Scan en cours · " + scan.pages + " pages · " + scan.events + " événements");
        if (scan.error && isTaoSwapTransportError(scan.error)) {
          const retryAt = new Date(Date.now() + taoswapBackoffMs(scan.error)).toISOString();
          state.burn_bulk_retry_after_at = retryAt;
          state.taoswap_api_retry_after_at = retryAt;
          state.taoswap_api_last_error = scan.error;
        }
      }
      await db("taozoom_collector_state?on_conflict=key", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ key: "subnet_cursor", value: state, updated_at: new Date().toISOString() })
      });
      return Response.json({
        ok: true, mode: "burn_backfill", complete: scan.complete,
        pages_total: scan.pages, events_total: scan.events, error: scan.error,
        progress: scan.progress ? {
          method_index: scan.progress.method_index, window_from: scan.progress.window_from,
          page: scan.progress.page, cutoff_block: scan.progress.cutoff_block,
          latest_block: scan.progress.latest_block
        } : null,
        refreshed
      });
    }

    const started = await db("taozoom_collector_runs", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "running" }),
    });
    runId = Array.isArray(started) && started[0]?.id ? Number(started[0].id) : null;

    const stateRows = await db("taozoom_collector_state?key=eq.subnet_cursor&select=value&limit=1");
    let state = stateRows?.[0]?.value && typeof stateRows[0].value === "object" ? stateRows[0].value : {};
    const storedBittensorCooldown = Date.parse(String(state.bittensor_api_retry_after_at || ""));
    bittensorApiCooldownUntilMs = Number.isFinite(storedBittensorCooldown) && storedBittensorCooldown > Date.now()
      ? storedBittensorCooldown : 0;
    let subnets = Array.isArray(state.subnets) ? state.subnets.filter((row: any) => Number(row?.netuid) >= 1) : [];
    const staleList = !state.subnets_refreshed_at || Date.now() - Date.parse(state.subnets_refreshed_at) > 30 * 60 * 1000;

    if (!subnets.length || staleList) {
      let subnetPayload: any = null;
      let subnetProvider = "TaoSwap API · /v2/subnets/";
      try {
        const response = await fetchJson("https://api.taoswap.org/v2/subnets/", 15000);
        subnetPayload = response.data;
      } catch (taoswapDirectoryError) {
        // Keep collection resilient if TaoSwap is temporarily unavailable.
        // The fallback is used only for the subnet directory, not as the preferred data source.
        const fallback = await fetchJson("https://api.tao.com/data/v1/subnets/latest", 12000);
        subnetPayload = fallback.data;
        subnetProvider = "Tao.com fallback · TaoSwap indisponible";
        errors.push("TaoSwap subnet directory: " + String(taoswapDirectoryError).slice(0, 120));
      }
      const previousByNetuid = new Map(subnets.map((row: any) => [Number(row.netuid), row]));
      const fresh = rowsFrom(subnetPayload).map((row: any) => {
        const netuid = Number(row.netuid ?? row.subnet_id ?? row.id);
        const previous: any = previousByNetuid.get(netuid) || {};
        const identity = row.identity && typeof row.identity === "object" ? row.identity : {};
        return {
          netuid,
          name: String(row.name ?? row.subnet_name ?? identity.name ?? previous.name ?? ("Subnet " + (row.netuid ?? row.id))),
          symbol: row.symbol ?? previous.symbol ?? null,
          image: row.image ?? previous.image ?? null,
          image_thumb: row.image_thumb ?? previous.image_thumb ?? null,
          repo: String(row.github ?? identity.github ?? row.repo_url ?? row.github_repo ?? row.github_url ?? previous.repo ?? ""),
          website: normalizeProjectWebsite(row.website ?? identity.url ?? row.website_url ?? row.homepage ?? row.site_url ?? row.project_url ?? "") || previous.website || "",
          discord: row.discord ?? previous.discord ?? null,
          x_id: row.x_id ?? previous.x_id ?? null,
          owner: row.owner ?? previous.owner ?? null,
          registration_date: String(row.registered_at ?? row.registration_date ?? row.created_at ?? row.creation_date ?? previous.registration_date ?? ""),
          first_block: row.first_block ?? previous.first_block ?? null,
          tao_price: row.price ?? previous.tao_price ?? null,
          market_cap_tao: row.market_cap ?? previous.market_cap_tao ?? null,
          emission_tao_per_block: row.emission_value ?? previous.emission_tao_per_block ?? null,
          emission_percent: row.emission_percent ?? previous.emission_percent ?? null,
          emission_weights: row.emission_weights ?? previous.emission_weights ?? null,
          root_in_pool: row.root_in_pool ?? previous.root_in_pool ?? null,
          alpha_in_pool: row.alpha_in_pool ?? previous.alpha_in_pool ?? null,
          alpha_stake: row.alpha_stake ?? previous.alpha_stake ?? null,
          alpha_burned_all_time_rao: row.alpha_burned_all_time ?? previous.alpha_burned_all_time_rao ?? null,
          active_miners: row.active_miners ?? previous.active_miners ?? null,
          holders_count: row.holder_count ?? row.holders_count ?? previous.holders_count ?? null,
          conviction: row.conviction ?? previous.conviction ?? null,
          total_locked: row.conviction?.total_locked ?? previous.total_locked ?? null,
          total_locked_perpetual: row.conviction?.total_locked_perpetual ?? previous.total_locked_perpetual ?? null,
          total_locked_decaying: row.conviction?.total_locked_decaying ?? previous.total_locked_decaying ?? null,
          owner_conviction_pct: row.conviction?.owner_conviction_pct ?? previous.owner_conviction_pct ?? null,
          owner_conviction_pct_supply: row.conviction?.owner_conviction_pct_supply ?? previous.owner_conviction_pct_supply ?? null,
          king_is_owner: row.conviction?.king_is_owner ?? previous.king_is_owner ?? null,
          king_locked_pct_supply: row.conviction?.king_locked_pct_supply ?? previous.king_locked_pct_supply ?? null,
          total_locked_pct_supply: row.conviction?.total_locked_pct_supply ?? previous.total_locked_pct_supply ?? null,
          conviction_as_of_block: row.conviction?.as_of_block ?? previous.conviction_as_of_block ?? null,
          dereg: row.dereg ?? previous.dereg ?? null,
          volume_24h_tao: row.volume_24h ?? previous.volume_24h_tao ?? null,
          data_provider: subnetProvider,
          bittensor_identity_checked_at: previous.bittensor_identity_checked_at || null,
          bittensor_repo_source: previous.bittensor_repo_source || null,
          bittensor_website_source: previous.bittensor_website_source || null
        };
      }).filter((row: any) => Number.isInteger(row.netuid) && row.netuid >= 1 && row.netuid <= 999);
      if (fresh.length >= 100) {
        subnets = fresh.sort((a: any, b: any) => a.netuid - b.netuid);
        state.subnets = subnets;
        state.subnets_refreshed_at = new Date().toISOString();
        state.subnets_provider = subnetProvider;
      } else if (!subnets.length) {
        throw new Error("TaoSwap subnet directory incomplete · " + fresh.length + " subnets");
      }
    }
    if (!subnets.length) throw new Error("Subnet list unavailable");

    // One network-wide Burn/Buyback snapshot replaces per-subnet API calls.
    // The verified event count comes from TaoSwap and must not be blocked by
    // a Bittensor.ai cooldown on the optional economic enrichment.
    // Cache the full 30-day scan for 8 hours; only honor Retry-After for TaoSwap failures.
    const burnLastAt = state.burn_bulk_refresh_at ? Date.parse(state.burn_bulk_refresh_at) : 0;
    const burnRetryAt = state.burn_bulk_retry_after_at ? Date.parse(state.burn_bulk_retry_after_at) : 0;
    const burnRetryIsTaoSwap = String(state.burn_bulk_last_error || "").toLowerCase().includes("taoswap");
    const taoswapRetryAt = Date.parse(String(state.taoswap_api_retry_after_at || ""));
    const taoswapCoolingDown = Number.isFinite(taoswapRetryAt) && Date.now() < taoswapRetryAt;
    const burnCacheStale = !Number.isFinite(burnLastAt) || Date.now() - burnLastAt >= 8 * 60 * 60 * 1000;
    // Resume a bounded 30-day scan. Four event pages are processed per 3-minute
    // collector tick; the cursor and dedupe keys are saved before this run continues.
    if (burnCacheStale && !taoswapCoolingDown &&
        (!burnRetryIsTaoSwap || !Number.isFinite(burnRetryAt) || Date.now() >= burnRetryAt)) {
      const burnAttemptAt = new Date().toISOString();
      let scan: any = null;
      try {
        scan = await fetchBurnEventCounts30d(burnAttemptAt, state.burn_scan_progress || null);
      } catch (error) {
        const message = String(error).slice(0, 180);
        state.burn_bulk_last_error = message;
        if (isTaoSwapTransportError(message)) {
          const retryAt = new Date(Date.now() + taoswapBackoffMs(message)).toISOString();
          state.burn_bulk_retry_after_at = retryAt;
          state.taoswap_api_retry_after_at = retryAt;
          state.taoswap_api_last_error = message;
        }
        errors.push("Burn TaoSwap: " + message.slice(0, 150));
      }
      if (scan) {
        state.burn_bulk_last_attempt_at = burnAttemptAt;
        state.burn_scan_progress = scan.progress;
        state.burn_scan_progress_at = burnAttemptAt;
        if (scan.complete) {
          const refreshed = await refreshAllBurnMetrics(db, validBittensorApiKeys, subnets, burnAttemptAt, scan);
          state.burn_bulk_refresh_count = refreshed.count;
          state.burn_bulk_refresh_block = refreshed.dataBlock;
          state.burn_bulk_refresh_at = burnAttemptAt;
          state.burn_bulk_retry_after_at = null;
          state.burn_bulk_last_error = null;
          delete state.burn_scan_progress;
          delete state.burn_scan_progress_at;
          delete state.taoswap_api_retry_after_at;
          delete state.taoswap_api_last_error;
          if (refreshed.identity_error) errors.push("Économie complémentaire Bittensor.ai (facultative): " + refreshed.identity_error);
        } else if (scan.error) {
          const message = scan.error;
          state.burn_bulk_last_error = message.slice(0, 180);
          if (isTaoSwapTransportError(message)) {
            const retryAt = new Date(Date.now() + taoswapBackoffMs(message)).toISOString();
            state.burn_bulk_retry_after_at = retryAt;
            state.taoswap_api_retry_after_at = retryAt;
            state.taoswap_api_last_error = message.slice(0, 180);
          }
          errors.push("Burn TaoSwap: " + message.slice(0, 150));
        } else {
          state.burn_bulk_last_error = "Scan TaoSwap en cours · " + scan.pages + " pages · " + scan.events + " événements";
          state.burn_bulk_retry_after_at = null;
        }
      }
      await db("taozoom_collector_state?on_conflict=key", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ key: "subnet_cursor", value: state, updated_at: new Date().toISOString() })
      });
    }
    // Refresh the complete official logo directory in one request; retain the last good snapshot on errors.
    const logosStale = !state.subnet_logos_refreshed_at || Date.now() - Date.parse(state.subnet_logos_refreshed_at) > 30 * 60 * 1000;
    if (logosStale) {
      try {
        const { data: logoPayload } = await fetchBittensorWithKeyRotation(
          "https://api.bittensor.ai/api/v2/subnets/names", validBittensorApiKeys, 12000
        );
        const logoRows = rowsFrom(logoPayload).map((row: any) => ({
          netuid: Number(row.netuid),
          name: row.name == null ? null : String(row.name),
          symbol: row.symbol == null ? null : String(row.symbol),
          logo_url: typeof row.logo_url === "string" && /^https:\/\//i.test(row.logo_url) ? row.logo_url : null,
          logo_url_unavailable_reason: row.logo_url_unavailable_reason == null ? null : String(row.logo_url_unavailable_reason)
        })).filter((row: any) => Number.isInteger(row.netuid) && row.netuid >= 0 && row.netuid <= 999);
        if (logoRows.length) { state.subnet_logos = logoRows; state.subnet_logos_refreshed_at = new Date().toISOString(); }
      } catch (_) { /* Keep the last successful directory snapshot. */ }
    }

    // One-time full owner-lock refresh: read every subnet from one Finney block,
    // in batched RPC calls, so old unknown rows do not wait through a 4-hour cursor cycle.
    const lockBackfillRetryAt = state.lock_bulk_backfill_v2_retry_after_at
      ? Date.parse(state.lock_bulk_backfill_v2_retry_after_at) : 0;
    if (state.lock_bulk_backfill_v2_done !== true &&
        (!Number.isFinite(lockBackfillRetryAt) || Date.now() >= lockBackfillRetryAt)) {
      try {
        const refreshed = await backfillAllOwnerLocks(db, subnets, new Date().toISOString(), validBittensorApiKeys);
        state.lock_bulk_backfill_v2_done = true;
        state.lock_bulk_backfill_v2_at = new Date().toISOString();
        state.lock_bulk_backfill_v2_count = refreshed;
        state.lock_bulk_backfill_v2_retry_after_at = null;
      } catch (error) {
        // Do not repeat a network-wide RPC backfill on every 3-minute collector tick.
        // Preserve the last verified health rows and retry after a 6-hour cooldown.
        state.lock_bulk_backfill_v2_retry_after_at = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
        state.lock_bulk_backfill_v2_last_error = String(error).slice(0, 180);
        errors.push("Owner lock bulk backfill (retry différé 6h): " + String(error).slice(0, 150));
        try {
          await db("taozoom_collector_state?on_conflict=key", {
            method: "POST",
            headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify({ key: "subnet_cursor", value: state, updated_at: new Date().toISOString() })
          });
        } catch (_) {
          // The regular end-of-run state write remains the secondary persistence attempt.
        }
      }
    }

    const cursor = Number.isInteger(Number(state.cursor)) ? Number(state.cursor) : 0;
    const index = ((cursor % subnets.length) + subnets.length) % subnets.length;
    const subnet = subnets[index];
    netuid = subnet.netuid;
    const now = new Date();
    const nowIso = now.toISOString();

    // Keep the lock indicator dedicated to the coldkey owner's actual locked/total Alpha ratio.
    // TaoSwap's owner_conviction_pct is the King's share of subnet conviction, not owner lock ratio.
    const metrics: any[] = [];
    let subnetDetail: any = null;
    let metagraphProfile: any = null;
    let taoMarketDetail: any = null;
    // Count successful independent public identity lookups. A missing social link is
    // only a confirmed absence when the registries themselves were reachable.
    let identityRegistryChecks = 0;
    let bittensorIdentityLinksChecked = false;
    let bittensorHasGithubLink = false;
    let bittensorHasWebsiteLink = false;
    const bittensorIdentityCheckedAt = Date.parse(String(subnet.bittensor_identity_checked_at || ""));
    if (Number.isFinite(bittensorIdentityCheckedAt) &&
        bittensorIdentityCheckedAt <= now.getTime() + 5 * 60 * 1000 &&
        now.getTime() - bittensorIdentityCheckedAt <= 4 * 60 * 60 * 1000) {
      identityRegistryChecks++;
    }

    // Resolve the official repository from the public subnet detail identity when available.
    try {
      const { data: detail } = await fetchJson("https://api.tao.com/data/v1/bittensor/subnets/" + netuid);
      subnetDetail = detail;
      identityRegistryChecks++;
      const candidate = deepValue(detail, ["github_repo", "repo_url", "github_url", "github"]);
      const repoUrl = typeof candidate === "string"
        ? candidate
        : candidate && typeof candidate === "object"
          ? String(candidate.url || candidate.html_url || candidate.href || "")
          : "";
      if (/^https?:\/\/github\.com\/[^/]+\/[^/#?]+/i.test(repoUrl)) {
        subnet.repo = repoUrl;
        if (Array.isArray(state.subnets) && state.subnets[index]) state.subnets[index].repo = repoUrl;
      }
    } catch (_) {}

    // TaoMarketCap public subnet identity includes owner-declared GitHub links.
    try {
      const { data: tmcDetail } = await fetchJson("https://api.taomarketcap.com/public/v1/subnets/" + netuid + "/");
      taoMarketDetail = tmcDetail;
      identityRegistryChecks++;
      const tmcRepo = deepValue(tmcDetail, ["githubRepo", "github_repo", "repo_url"]);
      const tmcRepoUrl = typeof tmcRepo === "string" ? tmcRepo : tmcRepo && typeof tmcRepo === "object" ? String(tmcRepo.url || tmcRepo.href || "") : "";
      if (!subnet.repo && tmcRepoUrl.startsWith("https://github.com/") && tmcRepoUrl.split("/").length >= 5) {
        subnet.repo = tmcRepoUrl;
        if (Array.isArray(state.subnets) && state.subnets[index]) state.subnets[index].repo = tmcRepoUrl;
      }
    } catch (e) {
      errors.push("SN " + netuid + " TaoMarketCap identity: " + String(e).slice(0, 90));
    }

    // Metagraphed profile is a second public registry for canonical repo, website, docs and declared socials.
    try {
      const { data: profile } = await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/profile");
      metagraphProfile = profile;
      identityRegistryChecks++;
      const repoCandidate = deepValue(profile, ["repository", "source_repo", "repo_url", "github_repo"]);
      const profileRepo = typeof repoCandidate === "string" ? repoCandidate :
        repoCandidate && typeof repoCandidate === "object" ? String(repoCandidate.url || repoCandidate.html_url || repoCandidate.href || "") : "";
      if (!subnet.repo && /^https?:\/\/github\.com\/[^/]+\/[^/#?]+/i.test(profileRepo)) {
        subnet.repo = profileRepo;
        if (Array.isArray(state.subnets) && state.subnets[index]) state.subnets[index].repo = profileRepo;
      }
      const profileOwner = deepValue(profile, ["owner_coldkey", "ownerColdkey"]);
      if (profileOwner && subnetDetail && typeof subnetDetail === "object") {
        subnetDetail.subnet_data = subnetDetail.subnet_data || {};
        subnetDetail.subnet_data.owner_coldkey = subnetDetail.subnet_data.owner_coldkey || String(profileOwner);
      }
    } catch (e) {
      errors.push("SN " + netuid + " Metagraphed profile: " + String(e).slice(0, 100));
    }

    // Bittensor.ai on-chain identity is a fourth, independent fallback.
    // Use only links whose target is explicitly verified for this subnet life.
    // The existing API key rotation and provider cache/rate limits are respected.
    let bittensorVerifiedWebsite = "";
    let bittensorVerifiedRepo = "";
    try {
        const { data: identityLinks } = await fetchBittensorWithKeyRotation(
          "https://api.bittensor.ai/api/v2/subnets/" + netuid + "/links",
          validBittensorApiKeys,
          12000
        );
        // A successful Bittensor.ai links response is an independent identity-registry check,
        // even when it contains no verified links for this subnet.
        identityRegistryChecks++;
        bittensorIdentityLinksChecked = true;
        const linkRows = Array.isArray(identityLinks?.data) ? identityLinks.data :
          Array.isArray(identityLinks) ? identityLinks : [];
        for (const linkRow of linkRows) {
          if (linkRow?.link_status !== "verified" || typeof linkRow.url !== "string") continue;
          const safeUrl = linkRow.url.trim();
          const field = String(linkRow.field || "").toLowerCase();
          if (field === "github_repo" && /^https:\/\/github\.com\/[^/]+\/[^/#?]+/i.test(safeUrl)) bittensorHasGithubLink = true;
          if (["subnet_url", "website", "website_url", "site_url"].includes(field) && normalizeProjectWebsite(safeUrl)) bittensorHasWebsiteLink = true;
          if (!/^https:\/\/[^/]+/i.test(safeUrl)) continue;
          if (linkRow.field === "github_repo" && !subnet.repo &&
              /^https:\/\/github\.com\/[^/]+\/[^/#?]+/i.test(safeUrl)) {
            bittensorVerifiedRepo = safeUrl;
            subnet.repo = safeUrl;
          }
          if (linkRow.field === "subnet_url" && !subnet.website) {
            const normalized = normalizeProjectWebsite(safeUrl);
            if (normalized) {
              bittensorVerifiedWebsite = normalized;
              subnet.website = normalized;
            }
          }
        }
        if (Array.isArray(state.subnets) && state.subnets[index]) {
          if (bittensorVerifiedRepo) state.subnets[index].repo = bittensorVerifiedRepo;
          if (bittensorVerifiedWebsite) state.subnets[index].website = bittensorVerifiedWebsite;
        }
      } catch (e) {
        errors.push("SN " + netuid + " Bittensor.ai verified identity: " + String(e).slice(0, 100));
    }

    // Verified repositories: only projects whose own README explicitly identifies the subnet.
    const verifiedRepoMap: Record<number, string> = {
      2: "https://github.com/DaniLabsAI/subnet",
      51: "https://github.com/Datura-ai/lium-io",
      100: "https://github.com/CortexLM/cortex"
    };
    if (netuid !== null && !subnet.repo && verifiedRepoMap[netuid]) {
      subnet.repo = verifiedRepoMap[netuid];
      if (Array.isArray(state.subnets) && state.subnets[index]) state.subnets[index].repo = subnet.repo;
    }

    // Subnet maturity is based on the authoritative registration date, not first-seen time.
    const registrationCandidates = [
      subnet.registration_date,
      state.subnets?.[index]?.registration_date,
      deepValue(taoMarketDetail, ["registration_date", "created_at", "creation_date", "registered_at", "createdAt"]),
      deepValue(subnetDetail, ["registration_date", "created_at", "creation_date", "registered_at", "createdAt"]),
      deepValue(metagraphProfile, ["registration_date", "created_at", "creation_date", "registered_at", "createdAt"])
    ];
    // Use the first parseable creation timestamp; an empty/invalid field from one registry
    // must not hide a valid registration date published by another registry.
    const registrationRaw = registrationCandidates.find((candidate) => {
      if (candidate === null || candidate === undefined || candidate === "") return false;
      const parsed = Date.parse(String(candidate));
      return Number.isFinite(parsed) && parsed > 0 && parsed <= now.getTime() + 5 * 60 * 1000;
    }) || "";
    const registrationMs = registrationRaw ? Date.parse(String(registrationRaw)) : Number.NaN;
    const subnetAgeDays = Number.isFinite(registrationMs) && registrationMs > 0
      ? Math.floor((now.getTime() - registrationMs) / 86400000)
      : null;
    const subnetOver30Days = subnetAgeDays !== null && subnetAgeDays >= 30;
    // TAO Daily evidence is collected once per normal subnet cursor tick.
    // The verified snapshot is kept in collector state, avoiding a schema change
    // and avoiding 142 parallel requests from the browser.
    const deliveryByNetuid = state.delivery_by_netuid && typeof state.delivery_by_netuid === "object"
      ? state.delivery_by_netuid : {};
    try {
      if (netuid === null) throw new Error("Netuid non résolu pour TAO Daily");
      const delivery = await collectTaoDailyEvidence(netuid, String(subnet.name || ""));
      const previous = deliveryByNetuid[String(netuid)] || {};
      if (delivery.complete === true) {
        deliveryByNetuid[String(netuid)] = {
          ...delivery, complete: true, verified_at: nowIso, last_attempt_at: nowIso,
          last_error: null, source: "TAO Daily · recherches subnet vérifiées"
        };
      } else {
        deliveryByNetuid[String(netuid)] = {
          ...previous, complete: previous.complete === true,
          last_attempt_at: nowIso, last_error: delivery.error || "Recherche TAO Daily incomplète",
          last_search_successes: delivery.search_successes, last_search_total: delivery.search_total
        };
        errors.push("SN " + netuid + " TAO Daily: recherche incomplète · " + String(delivery.error || "source indisponible").slice(0, 140));
      }
      state.delivery_by_netuid = deliveryByNetuid;
    } catch (deliveryError) {
      const previous = deliveryByNetuid[String(netuid)] || {};
      deliveryByNetuid[String(netuid)] = {
        ...previous, complete: previous.complete === true,
        last_attempt_at: nowIso, last_error: String(deliveryError).slice(0, 180)
      };
      state.delivery_by_netuid = deliveryByNetuid;
      errors.push("SN " + netuid + " TAO Daily: " + String(deliveryError).slice(0, 140));
    }

    const bittensorIdentityAbsenceEligible = subnetOver30Days && bittensorIdentityLinksChecked && identityRegistryChecks >= 3;

    // Reuse the official repository README already fetched for project metadata.
    // An explicitly labelled Website link is an additional verified website source.
    let officialReadme = "";
    const repoMatch = String(subnet.repo || "").match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)/i);
    if (repoMatch) {
      try {
        const rawUrl = "https://raw.githubusercontent.com/" + repoMatch[1] + "/" + repoMatch[2] + "/HEAD/README.md";
        const readmeResponse = await fetch(rawUrl, { headers: { "User-Agent": "TaoZoom-health-collector/1.0" }, signal: AbortSignal.timeout(9000) });
        if (readmeResponse.ok) officialReadme = await readmeResponse.text();
      } catch (_) {}
    }
    const registeredWebsite = [
      deepValue(metagraphProfile, ["website_url", "website", "homepage_url", "homepage", "project_website", "project_url", "site_url", "web_url", "frontend_url"]),
      deepValue(taoMarketDetail, ["website_url", "website", "homepage_url", "homepage", "project_website", "project_url", "site_url", "web_url", "frontend_url"]),
      deepValue(subnetDetail, ["website_url", "website", "homepage_url", "homepage", "project_website", "project_url", "site_url", "web_url", "frontend_url"]),
      subnet.website
    ].map(normalizeProjectWebsite).find(Boolean) || "";
    const readmeWebsite = normalizeProjectWebsite(extractOfficialWebsite(officialReadme));
    const projectWebsite = registeredWebsite || readmeWebsite;
    const projectWebsiteSource = registeredWebsite
      ? (bittensorVerifiedWebsite && registeredWebsite === bittensorVerifiedWebsite
        ? "Bittensor.ai · identité on-chain vérifiée"
        : "Répertoires d'identité officiels")
      : readmeWebsite ? "README du dépôt GitHub officiel" : null;

    // Public surface health: independently probed by Metagraphed every 15 minutes.
    // This measures reachable subnet APIs/docs, not product quality or social activity.
    try {
      const { data: healthPayload } = await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/health?limit=1000");
      const findSurfaceRows = (node: any, depth = 0): any[] => {
        if (!node || depth > 7) return [];
        if (Array.isArray(node)) {
          if (node.some((row: any) => row && typeof row === "object" && typeof row.status === "string")) return node;
          for (const item of node) { const found = findSurfaceRows(item, depth + 1); if (found.length) return found; }
          return [];
        }
        if (typeof node === "object") {
          for (const key of ["data", "surfaces", "results", "items", "health", "records", "_embedded"]) {
            if (node[key] !== undefined) { const found = findSurfaceRows(node[key], depth + 1); if (found.length) return found; }
          }
          for (const value of Object.values(node)) { const found = findSurfaceRows(value, depth + 1); if (found.length) return found; }
        }
        return [];
      };
      const surfaces = findSurfaceRows(healthPayload);
      const known = surfaces.filter((row: any) => ["ok", "degraded", "failed"].includes(String(row?.status || "").toLowerCase()));
      const okCount = known.filter((row: any) => String(row.status).toLowerCase() === "ok").length;
      const degradedCount = known.filter((row: any) => String(row.status).toLowerCase() === "degraded").length;
      const failedCount = known.filter((row: any) => String(row.status).toLowerCase() === "failed").length;
      const kinds = [...new Set(surfaces.map((row: any) => String(row?.kind || "surface inconnue")))];
      const noPublicSurface = surfaces.length === 0;
      // Both the project website and at least one public API/interface must be declared after day 31.
      // Confirm absence only when all three independent identity registries responded successfully.
      const missingPublicItems = [
        !projectWebsite ? "site officiel" : "",
        noPublicSurface ? "API/interface publique" : ""
      ].filter(Boolean);
      const apiAbsenceCandidate = !projectWebsite && !bittensorHasWebsiteLink && noPublicSurface &&
        bittensorIdentityAbsenceEligible;
      const apiAbsenceConfirmed = false; // Confirmation is applied below after two distinct successful collector checks.
      const status = missingPublicItems.length ? "unknown" : !known.length ? "unknown" : failedCount === known.length ? "red" : (degradedCount || failedCount) ? "yellow" : "green";
      const surfaceDetail = apiAbsenceCandidate
        ? "Aucun site/API déclaré dans les registres consultés · seconde vérification indépendante requise"
        : missingPublicItems.length
          ? "Élément(s) non communiqué(s) : " + missingPublicItems.join(" et ") + " · absence non confirmée"
          : !known.length ? "Interfaces déclarées mais état non vérifiable"
          : okCount + " interface(s) OK · " + degradedCount + " dégradée(s) · " + failedCount + " en échec";
      metrics.push({
        indicator: "api",
        status,
        value: {
          detail: surfaceDetail,
          absence_candidate: apiAbsenceCandidate,
          absence_confirmed: false,
          absence_check_at: apiAbsenceCandidate ? nowIso : null,
          website_declared: Boolean(projectWebsite),
          website_url: projectWebsite || null,
          website_source: projectWebsiteSource,
          subnet_age_days: subnetAgeDays,
          identity_registry_checks: identityRegistryChecks,
          bittensor_identity_checked: bittensorIdentityLinksChecked,
          bittensor_has_github_link: bittensorHasGithubLink,
          bittensor_has_website_link: bittensorHasWebsiteLink,
          surfaces_total: surfaces.length,
          surfaces_verified: known.length,
          surfaces_ok: okCount,
          surfaces_degraded: degradedCount,
          surfaces_failed: failedCount,
          kinds,
          probe_source: "Metagraphed · sondes publiques toutes les 15 minutes",
          measured_as: "availability_only"
        },
        source: "Metagraphed public health API + répertoires d'identité officiels",
        verified_at: nowIso
      });
    } catch (e) {
      errors.push("SN " + netuid + " public surface health: " + String(e).slice(0, 120));
      metrics.push({ indicator: "api", status: "unknown", value: { detail: "Registre de disponibilité temporairement inaccessible" }, source: "Metagraphed public health API", verified_at: null });
    }

    // Exact GitHub commit counts from the pagination Link header (per_page=1).
    try {
      const match = String(subnet.repo || "").match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)/i);
      if (!match) {
        // A missing repository link is confirmed only after all three independent
        // public identity registries responded successfully. Young/undated subnets
        // remain unknown when registry coverage is incomplete.
        const githubAbsenceCandidate = bittensorIdentityAbsenceEligible && !bittensorHasGithubLink;
        metrics.push({ indicator: "github", status: "unknown", value: { detail: githubAbsenceCandidate
          ? "Aucun dépôt GitHub déclaré dans les registres consultés · seconde vérification indépendante requise"
          : "Dépôt GitHub officiel non communiqué ou pas encore identifié · vérification des répertoires incomplète",
          absence_candidate: githubAbsenceCandidate, absence_confirmed: false, absence_check_at: githubAbsenceCandidate ? nowIso : null,
          identity_registry_checks: identityRegistryChecks,
          bittensor_identity_checked: bittensorIdentityLinksChecked, bittensor_has_github_link: bittensorHasGithubLink,
          subnet_age_days: subnetAgeDays, registration_date: registrationRaw || null },
          source: "Bittensor.ai · TaoMarketCap · Metagraphed · identité GitHub",
          verified_at: githubAbsenceCandidate ? nowIso : null });
      } else {
        const countCommits = async (days: number): Promise<number> => {
          const since = new Date(now.getTime() - days * 86400000).toISOString();
          const url = "https://api.github.com/repos/" + encodeURIComponent(match[1]) + "/" + encodeURIComponent(match[2]) +
            "/commits?since=" + encodeURIComponent(since) + "&until=" + encodeURIComponent(nowIso) + "&per_page=1";
          const response = await fetch(url, {
            headers: { accept: "application/vnd.github+json", "User-Agent": "TaoZoom-health-collector/1.0" },
            signal: AbortSignal.timeout(9000),
          });
          if (!response.ok) throw new Error("GitHub HTTP " + response.status);
          const rows = await response.json();
          if (!Array.isArray(rows)) throw new Error("GitHub response invalid");
          if (!rows.length) return 0;
          const link = response.headers.get("Link") || "";
          const last = link.match(/<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="last"/i);
          if (last) return Number(last[1]);
          const next = link.match(/<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="next"/i);
          if (next) return Number(next[1]) - 1;
          return rows.length;
        };
        const [d7, d30] = await Promise.all([countCommits(7), countCommits(30)]);
        const inactivityEligible = subnetAgeDays !== null && subnetAgeDays >= 30;
        const status = d30 === 0 ? (inactivityEligible ? "red" : "unknown") : d30 <= 10 ? "yellow" : "green";
        metrics.push({
          indicator: "github",
          status,
          value: {
            detail: d7 + " commit(s) sur 7 jours · " + d30 + " sur 30 jours · " + (d30 === 0 && !inactivityEligible ? "seuil d’inactivité de 30 jours non atteint ou âge inconnu" : "seuils: rouge 0 / jaune 1–10 / vert >10"),
            commits_7d: d7, commits_30d: d30, exact: true, repository: subnet.repo,
            subnet_age_days: subnetAgeDays, registration_date: registrationRaw || null,
            thresholds: { red: 0, yellow_min: 1, yellow_max: 10, green_min_exclusive: 10 }
          },
          source: "GitHub API · " + subnet.repo,
          verified_at: d30 === 0 && !inactivityEligible ? null : nowIso
        });
      }
    } catch (e) {
      const githubError = String(e);
      const repositoryMissing = githubError.includes("GitHub HTTP 404");
      const githubAbsenceConfirmed = repositoryMissing && bittensorIdentityAbsenceEligible && !bittensorHasGithubLink;
      if (!repositoryMissing) errors.push("SN " + netuid + " GitHub: " + githubError.slice(0, 120));
      metrics.push({
        indicator: "github",
        status: githubAbsenceConfirmed ? "red" : "unknown",
        value: {
          detail: repositoryMissing
            ? (githubAbsenceConfirmed
              ? "Dépôt GitHub introuvable après " + subnetAgeDays + " jours · trois registres officiels vérifiés"
              : "Dépôt GitHub référencé introuvable ou déplacé · absence non confirmée (30 jours et trois registres requis)")
            : "Comptage GitHub temporairement indisponible",
          absence_confirmed: githubAbsenceConfirmed,
          identity_registry_checks: identityRegistryChecks,
          bittensor_identity_checked: bittensorIdentityLinksChecked,
          bittensor_has_github_link: bittensorHasGithubLink,
          subnet_age_days: subnetAgeDays,
          registration_date: registrationRaw || null
        },
        source: "GitHub API",
        verified_at: githubAbsenceConfirmed ? nowIso : null
      });
    }

    // TaoSwap daily miner rewards: one network-wide sealed-day response,
    // cached in collector state so the 140-subnet sweep does not repeat the same request.
    // A successful snapshot with no row for this subnet is an EMPTY observation,
    // not a transport failure. Count only distinct successful TaoSwap snapshots.
    let minerSnapshotSucceeded = false;
    let minerSnapshotFetchedAt: string | null = null;
    let minerSnapshotEmpty = false;
    let minerSecondEmptyConfirmed = false;
    let minerSecondFetchAt: string | null = null;
    try {
      const cache = state.taoswap_miner_rewards_daily && typeof state.taoswap_miner_rewards_daily === "object"
        ? state.taoswap_miner_rewards_daily : null;
      const cacheAt = Date.parse(String(cache?.fetched_at || ""));
      let dailyPayload = cache?.payload && Array.isArray(cache.payload.subnets) &&
        Number.isFinite(cacheAt) && Date.now() - cacheAt < 8 * 60 * 60 * 1000
        ? cache.payload : null;
      let fetchedAt = Number.isFinite(cacheAt) ? new Date(cacheAt).toISOString() : null;
      if (!dailyPayload) {
        const response = await fetchJson("https://api.taoswap.org/v1/miner-rewards/", 15000);
        const candidate = response?.data ?? response;
        if (!candidate || !Array.isArray(candidate.subnets) || !candidate.date) {
          throw new Error("TaoSwap miner rewards: réponse journalière incomplète");
        }
        dailyPayload = candidate;
        fetchedAt = new Date().toISOString();
        state.taoswap_miner_rewards_daily = { fetched_at: fetchedAt, payload: dailyPayload };
      }
      minerSnapshotSucceeded = true;
      minerSnapshotFetchedAt = fetchedAt || null;
      let rewardRow = dailyPayload.subnets.find((row: any) => Number(row?.netuid) === netuid);
      let countRaw = rewardRow?.accounts_paid;
      minerSnapshotEmpty = !rewardRow || countRaw === null || countRaw === undefined;

      // For a subnet older than 30 days, a missing row triggers one immediate,
      // uncached TaoSwap retry. Only a second successful, structurally valid
      // response with the same absence can confirm zero; failures stay unknown.
      if (minerSnapshotEmpty && subnetAgeDays !== null && subnetAgeDays >= 30) {
        const retryResponse = await fetchJson("https://api.taoswap.org/v1/miner-rewards/", 15000);
        const retryPayload = retryResponse?.data ?? retryResponse;
        if (!retryPayload || !Array.isArray(retryPayload.subnets) || !retryPayload.date) {
          throw new Error("TaoSwap miner rewards: seconde réponse incomplète");
        }
        minerSecondFetchAt = new Date().toISOString();
        rewardRow = retryPayload.subnets.find((row: any) => Number(row?.netuid) === netuid);
        countRaw = rewardRow?.accounts_paid;
        const secondEmpty = !rewardRow || countRaw === null || countRaw === undefined;
        if (secondEmpty) {
          minerSecondEmptyConfirmed = true;
          minerSnapshotFetchedAt = minerSecondFetchAt;
          state.taoswap_miner_rewards_daily = { fetched_at: minerSecondFetchAt, payload: retryPayload };
          throw new Error("TaoSwap: absence de donnée mineur confirmée par deux réponses valides");
        }
        dailyPayload = retryPayload;
        fetchedAt = minerSecondFetchAt;
        minerSnapshotEmpty = false;
        state.taoswap_miner_rewards_daily = { fetched_at: fetchedAt, payload: dailyPayload };
      }

      const count = countRaw === null || countRaw === undefined ? null : Number(countRaw);
      if (count === null || !Number.isInteger(count) || count < 0) {
        throw new Error("TaoSwap miner rewards: accounts_paid absent pour SN " + netuid);
      }
      const status = count > 100 ? "green" : count >= 20 ? "yellow" : "red";
      metrics.push({
        indicator: "miners",
        status,
        value: {
          detail: count + " compte(s) distinct(s) rémunéré(s) sur la dernière journée clôturée · rouge <20 / jaune 20–100 / vert >100",
          miners: count,
          distinct_rewarded_coldkeys: count,
          entries_paid: Number.isFinite(Number(rewardRow?.entries_paid)) ? Number(rewardRow.entries_paid) : null,
          rewards_alpha: rewardRow?.rewards_alpha ?? null,
          rewards_tao: rewardRow?.rewards_tao ?? null,
          tao_price: rewardRow?.price_tao ?? null,
          reward_date: dailyPayload.date,
          reward_block: dailyPayload.block ?? null,
          snapshot_fetched_at: fetchedAt,
          complete: true,
          thresholds: { red_max_exclusive: 20, yellow_min: 20, yellow_max: 100, green_min_exclusive: 100 }
        },
        source: "TaoSwap API · /v1/miner-rewards/ · comptes rémunérés",
        verified_at: fetchedAt || nowIso
      });
    } catch (e) {
      errors.push("SN " + netuid + " miners: " + String(e).slice(0, 150));
      metrics.push({
        indicator: "miners",
        status: "unknown",
        value: {
          detail: minerSnapshotEmpty
            ? "Réponse TaoSwap valide mais aucune donnée mineur pour ce subnet · deuxième vérification distincte requise après 30 jours"
            : "Récompenses mineurs TaoSwap indisponibles ou journée non clôturée; aucune valeur zéro supposée",
          taoswap_response_success: minerSnapshotSucceeded,
          taoswap_data_present: !minerSnapshotEmpty,
          taoswap_empty_response: minerSnapshotSucceeded && minerSnapshotEmpty,
          taoswap_empty_attempts: minerSecondEmptyConfirmed ? 2 : (minerSnapshotSucceeded && minerSnapshotEmpty ? 1 : 0),
          taoswap_absence_confirmed: minerSecondEmptyConfirmed,
          taoswap_second_fetch_at: minerSecondFetchAt,
          subnet_age_days: subnetAgeDays,
          taoswap_snapshot_fetched_at: minerSnapshotFetchedAt
        },
        source: "TaoSwap API · /v1/miner-rewards/",
        verified_at: minerSnapshotSucceeded ? minerSnapshotFetchedAt : null
      });
    }

    // TaoSwap validator roster and yield snapshot: one subnet per collector tick.
    // The endpoint is paginated; request up to 500 validators and preserve the
    // provider's total_count so the UI can distinguish a full roster from a page.
    try {
      const validatorUrl = "https://api.taoswap.org/v2/subnets/" + netuid + "/validators/?page=1&page_size=500&sort_by=stake&sort_dir=desc";
      const { data: validatorPayload } = await fetchJson(validatorUrl, 15000);
      const validatorRows = Array.isArray(validatorPayload?.results) ? validatorPayload.results : [];
      const pagination = validatorPayload?.pagination || {};
      const totalCount = Number(pagination.total_count ?? validatorRows.length);
      const yieldsAsOf = validatorPayload?.yields_as_of || null;
      if (!Number.isFinite(totalCount) || totalCount < validatorRows.length || !validatorRows.length && totalCount > 0) {
        throw new Error("TaoSwap validators: pagination ou liste incohérente");
      }
      const topValidators = validatorRows.slice(0, 10).map((validator: any) => ({
        hotkey: validator.hotkey || null,
        coldkey: validator.coldkey || null,
        uid: validator.uid ?? null,
        name: validator.identity?.name || null,
        url: validator.identity?.url || null,
        image: validator.identity?.image_thumb || validator.identity?.image || null,
        stake: validator.stake ?? null,
        stake_weight_tao: validator.stake_weight_tao ?? null,
        apy_7d: validator.apy_7d ?? null,
        apy_30d: validator.apy_30d ?? null,
        apy_90d: validator.apy_90d ?? null,
        nominator_return_7d_tao: validator.nominator_return_7d_tao ?? null,
        validator_return_7d_tao: validator.validator_return_7d_tao ?? null,
        take: validator.take ?? null,
        vtrust: validator.vtrust ?? null,
        dividends: validator.dividends ?? null,
        last_update_block: validator.last_update_block ?? null,
      }));
      const totalStake = validatorRows.reduce((sum: number, row: any) => {
        const value = Number(row?.stake_weight_tao ?? row?.stake);
        return sum + (Number.isFinite(value) ? value : 0);
      }, 0);
      const complete = pagination.has_next !== true && validatorRows.length >= totalCount;
      metrics.push({
        indicator: "validators",
        status: "unknown",
        value: {
          validator_count: totalCount,
          returned_count: validatorRows.length,
          complete,
          has_next: pagination.has_next === true,
          yields_as_of: yieldsAsOf,
          total_stake_tao: totalStake,
          top_validators: topValidators,
          detail: totalCount + " validateurs recensés · " + topValidators.length + " principaux affichés" +
            (yieldsAsOf ? " · rendements au " + yieldsAsOf : " · rendements non datés"),
        },
        source: "TaoSwap API · /v2/subnets/{netuid}/validators/",
        verified_at: nowIso
      });
    } catch (validatorError) {
      errors.push("SN " + netuid + " validators TaoSwap: " + String(validatorError).slice(0, 140));
      metrics.push({
        indicator: "validators",
        status: "unknown",
        value: { detail: "Données validateurs TaoSwap indisponibles; dernière mesure vérifiée conservée." },
        source: "TaoSwap API · /v2/subnets/{netuid}/validators/",
        verified_at: null
      });
    }

    // Owner lock ratio = Alpha verrouillée par le coldkey owner / Alpha totale du même owner.
    // Lorsque TaoSwap confirme que le King est l'owner, king_locked fournit le montant
    // effectivement verrouillé en Conviction; le dénominateur vient des positions owner.
    // Sinon, on conserve le montant de lock on-chain lu directement.
    try {
      if (netuid === null) throw new Error("Netuid non résolu");
      const chain = await readOwnerLockChainState(netuid, validBittensorApiKeys);
      if (!Number.isFinite(chain.ownerTotalAlpha) || chain.ownerTotalAlpha <= 0) {
        throw new Error("Alpha totale owner invalide");
      }
      const conviction = subnet?.conviction && typeof subnet.conviction === "object" ? subnet.conviction : null;
      const kingLocked = Number(conviction?.king_locked);
      const kingDecaying = Number(conviction?.king_locked_decaying);
      // Never mix TaoSwap's King lock with the owner's Bittensor.ai Alpha
      // denominator unless both quantities are on the same scale and the lock
      // fits inside that owner's total Alpha. The bulk backfill applies this
      // same guard; the regular collector must do so as well.
      const kingLockFitsOwnerBalance = Number.isFinite(kingLocked) &&
        kingLocked >= 0 && kingLocked <= chain.ownerTotalAlpha;
      const useTaoSwapKingLock = conviction?.king_is_owner === true && kingLockFitsOwnerBalance;
      const ownerLock = useTaoSwapKingLock ? {
        ...chain,
        lockedAlpha: kingLocked,
        lockedAlphaRao: String(Math.round(kingLocked * 1e9)),
        decayingLockedAlphaRao: Number.isFinite(kingDecaying) ? String(Math.round(kingDecaying * 1e9)) : chain.decayingLockedAlphaRao,
        decaying: Number.isFinite(kingDecaying) ? kingDecaying > 0 : chain.decaying,
        lockAmountSource: "TaoSwap king_locked + Bittensor.ai positions Alpha"
      } : (conviction?.king_is_owner === true && Number.isFinite(kingLocked) ? {
        ...chain,
        lockAmountSource: "Bittensor.ai owner locks + positions Alpha · king_locked TaoSwap écarté (montant supérieur au solde owner)"
      } : chain);
      metrics.push(ownerLockMetricRow(netuid, ownerLock, nowIso));
    } catch (e) {
      errors.push("SN " + netuid + " owner lock: " + String(e).slice(0, 160));
      const cachedRows = await db("taozoom_health_current?netuid=eq." + netuid + "&indicator=eq.lock&select=status,value,source,observed_at,verified_at&limit=1");
      const cached = cachedRows?.[0] || null;
      const value = cached?.value || {};
      const source = String(cached?.source || "");
      const verifiedOwnerLock = source.includes("Bittensor.ai") &&
        value.locks_known === true &&
        typeof value.ratio_basis === "string" && value.ratio_basis.toLowerCase().includes("coldkey owner") &&
        Number.isFinite(Number(value.owner_locked_alpha)) &&
        Number.isFinite(Number(value.owner_total_alpha)) &&
        Number(value.owner_total_alpha) >= Number(value.owner_locked_alpha) &&
        Number(value.owner_total_alpha) > 0;
      if (!verifiedOwnerLock) {
        metrics.push({
          indicator: "lock",
          status: "unknown",
          value: { detail: "Verrouillage du coldkey owner indisponible · conviction globale TaoSwap conservée séparément" },
          source: "TaoZoom · owner lock non vérifié",
          verified_at: null
        });
      }
    }

    // Owner concentration: top 20 plus an exact coldkey lookup.
    // The full holder distribution is refreshed once per day per subnet to keep within public API quotas.
    try {
      const ownerState = await db("taozoom_health_current?netuid=eq." + netuid + "&indicator=eq.owner&select=value,verified_at&limit=1");
      const previousOwner = ownerState?.[0] || null;
      const ownerIsStale = !previousOwner?.verified_at || Date.now() - Date.parse(previousOwner.verified_at) > 24 * 60 * 60 * 1000;
      if (ownerIsStale && netuid !== 0) {
        if (netuid === null) throw new Error("Netuid non résolu pour la concentration Owner");
        let ownerColdkey = String(subnetDetail?.subnet_data?.owner_coldkey || deepValue(metagraphProfile, ["owner_coldkey"]) || "");
        if (!/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerColdkey)) {
          // Current protocol owner fallback from the dedicated on-chain owner-capture endpoint.
          // Do not substitute the persistent cache here: it is historical when the live source fails.
          try {
            const captureResponse = await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/owner-capture", 10000);
            const capturePayload = captureResponse.data?.data ?? captureResponse.data;
            const capturedOwner = capturePayload?.owner_coldkey ?? capturePayload?.owner?.coldkey ?? null;
            if (typeof capturedOwner === "string" && /^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(capturedOwner)) {
              ownerColdkey = capturedOwner;
            }
          } catch (_) {}
        }
        if (!ownerColdkey || !/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerColdkey)) {
          // A missing profile must not block a chain-aligned concentration measurement.
          // Bittensor.ai resolves the protocol owner at the same closed block as the
          // daily Alpha supply, so it can safely provide owner share without a profile.
          const concentration = await readOwnerConcentrationBittensor(netuid, validBittensorApiKeys);
          const ownerStatus = concentration.ownerPct > 20 ? "red" : concentration.ownerPct > 10 ? "yellow" : "green";
          metrics.push({
            indicator: "owner",
            status: ownerStatus,
            value: {
              detail: "Owner " + concentration.ownerPct.toFixed(2) + "% de la supply Alpha · snapshot journalier Bittensor.ai · profil subnet indisponible · rang Top 20 non publié",
              owner_pct: concentration.ownerPct,
              owner_alpha: concentration.ownerAlpha,
              total_alpha: concentration.totalAlpha,
              owner_rank: null,
              owner_coldkey: concentration.ownerColdkey,
              holders_count: null,
              top5_pct: null,
              top10_pct: null,
              top20_pct: null,
              snapshot_day: concentration.day,
              as_of_block: concentration.height,
              percentage_basis: "Alpha owner / total_alpha_rao Bittensor.ai au même bloc",
              thresholds: { green_max_inclusive: 10, yellow_min_exclusive: 10, yellow_max_inclusive: 20, red_min_exclusive: 20 },
              threshold_defined: true
            },
            source: "Bittensor.ai · holders daily + owner positions",
            verified_at: nowIso
          });
        } else {
        try {
        const holdersBase = "https://api.taomarketcap.com/public/v1/accounts/subnet-holders/" + netuid + "/";
        const topResponse = await fetchJson(holdersBase + "?limit=100&offset=0&order_by=total_alpha&sort=desc");
        const topPayload = topResponse.data;
        // TaoMarketCap has returned both flat and nested response envelopes.
        // Accept only recognized row arrays; never turn a missing count into zero.
        const topRows = Array.isArray(topPayload?.results) ? topPayload.results
          : Array.isArray(topPayload?.data?.results) ? topPayload.data.results
          : Array.isArray(topPayload?.holders) ? topPayload.holders
          : Array.isArray(topPayload?.data) ? topPayload.data
          : [];
        const rawHoldersCount = topPayload?.count ?? topPayload?.data?.count ??
          topPayload?.pagination?.total ?? topPayload?.total_count ?? null;
        const holdersCount = rawHoldersCount === null ? null : Number(rawHoldersCount);
        if (holdersCount === 0) {
          if (netuid === null) throw new Error("Netuid non résolu pour le fallback owner concentration");
          const concentration = await readOwnerConcentrationBittensor(netuid, validBittensorApiKeys);
          const ownerStatus = concentration.ownerPct > 20 ? "red" : concentration.ownerPct > 10 ? "yellow" : "green";
          metrics.push({
            indicator: "owner",
            status: ownerStatus,
            value: {
              detail: "Owner " + concentration.ownerPct.toFixed(2) + "% de la supply Alpha · snapshot journalier Bittensor.ai · rang Top 20 non publié",
              owner_pct: concentration.ownerPct,
              owner_alpha: concentration.ownerAlpha,
              total_alpha: concentration.totalAlpha,
              owner_rank: null,
              owner_coldkey: concentration.ownerColdkey,
              holders_count: null,
              top5_pct: null,
              top10_pct: null,
              top20_pct: null,
              snapshot_day: concentration.day,
              as_of_block: concentration.height,
              percentage_basis: "Alpha owner / total_alpha_rao Bittensor.ai au même bloc"
            },
            source: "Bittensor.ai · holders daily + owner positions",
            verified_at: nowIso
          });
        } else if (holdersCount === null || !Number.isInteger(holdersCount) || holdersCount < 1 || topRows.length < Math.min(20, holdersCount)) {
          throw new Error("Réponse holders non exploitable · count=" + String(rawHoldersCount) + " · lignes=" + topRows.length + " · clés=" + Object.keys(topPayload || {}).join(",").slice(0, 100));
        }

        if (holdersCount !== 0) {
        const rankedTop = topRows.slice(0, Math.min(20, holdersCount));
        for (let i = 0; i < rankedTop.length; i++) {
          const rank = Number(rankedTop[i]?.rank);
          const pct = Number(rankedTop[i]?.percentage);
          if (rank !== i + 1 || !Number.isFinite(pct) || pct < 0) {
            throw new Error("Classement ou pourcentage holder invalide");
          }
        }
        const uniqueTop = new Set(rankedTop.map((row: any) => String(row?.coldkey || "").toLowerCase()));
        if (uniqueTop.size !== rankedTop.length || uniqueTop.has("")) {
          throw new Error("Doublon ou coldkey absente dans le Top 20");
        }

        const ownerUrl = holdersBase + "?coldkey=" + encodeURIComponent(ownerColdkey) + "&limit=1&offset=0&order_by=total_alpha&sort=desc";
        const ownerResponse = await fetchJson(ownerUrl);
        const ownerRows = Array.isArray(ownerResponse.data?.results) ? ownerResponse.data.results
          : Array.isArray(ownerResponse.data?.data?.results) ? ownerResponse.data.data.results
          : Array.isArray(ownerResponse.data?.data) ? ownerResponse.data.data
          : [];
        if (Number(ownerResponse.data?.count) !== 1 || ownerRows.length !== 1 ||
            String(ownerRows[0]?.coldkey || "").toLowerCase() !== ownerColdkey.toLowerCase()) {
          throw new Error("La position Alpha de l'owner n'est pas confirmée par la source");
        }

        const pctAt = (rank: number) => rankedTop.slice(0, Math.min(rank, holdersCount)).reduce((sum: number, row: any) => sum + Number(row.percentage), 0);
        const ownerPct = Number(ownerRows[0].percentage);
        const ownerRank = Number(ownerRows[0].rank);
        if (!Number.isFinite(ownerPct) || ownerPct < 0 || !Number.isInteger(ownerRank) || ownerRank < 1) {
          throw new Error("Part ou rang owner invalide");
        }
        const top5 = pctAt(5), top10 = pctAt(10), top20 = pctAt(20);
        const ownerStatus = ownerPct > 20 ? "red" : ownerPct > 10 ? "yellow" : "green";
        const detailText = "Owner " + ownerPct.toFixed(2) + "% de la supply · rang " + ownerRank + "/" + holdersCount +
          " · Top 5 " + top5.toFixed(2) + "% · Top 10 " + top10.toFixed(2) + "% · Top 20 " + top20.toFixed(2) + "%";
        metrics.push({
          indicator: "owner",
          status: ownerStatus,
          value: {
            detail: detailText,
            owner_pct: ownerPct,
            owner_rank: ownerRank,
            owner_coldkey: ownerColdkey,
            holders_count: holdersCount,
            top5_pct: top5,
            top10_pct: top10,
            top20_pct: top20,
            percentage_basis: "Pourcentage déclaré par TaoMarketCap sur la distribution des détenteurs",
            thresholds: { green_max_inclusive: 10, yellow_min_exclusive: 10, yellow_max_inclusive: 20, red_min_exclusive: 20 },
            threshold_defined: true
          },
          source: "TaoMarketCap · subnet holders",
          verified_at: nowIso
        });
        }
        } catch (taoMarketCapError) {
          if (netuid === null) throw new Error("Netuid non résolu pour le fallback owner concentration");
          try {
            const concentration = await readOwnerConcentrationMetagraphed(netuid, ownerColdkey);
            const ownerStatus = concentration.ownerPct > 20 ? "red" : concentration.ownerPct > 10 ? "yellow" : "green";
            metrics.push({
              indicator: "owner",
              status: ownerStatus,
              value: {
                detail: "Owner " + concentration.ownerPct.toFixed(2) + "% de la supply Alpha · rang " +
                  concentration.ownerRank + "/" + concentration.holderCount + " · Top 5 " +
                  concentration.top5.toFixed(2) + "% · Top 10 " + concentration.top10.toFixed(2) +
                  "% · Top 20 " + concentration.top20.toFixed(2) + "%",
                owner_pct: concentration.ownerPct,
                owner_alpha: concentration.ownerAlpha,
                total_alpha: concentration.totalAlpha,
                owner_rank: concentration.ownerRank,
                owner_coldkey: concentration.ownerColdkey,
                holders_count: concentration.holderCount,
                top5_pct: concentration.top5,
                top10_pct: concentration.top10,
                top20_pct: concentration.top20,
                percentage_basis: "Part Alpha du coldkey owner / total_alpha · classement chain-direct Metagraphed",
                thresholds: { green_max_inclusive: 10, yellow_min_exclusive: 10, yellow_max_inclusive: 20, red_min_exclusive: 20 },
                threshold_defined: true
              },
              source: concentration.provider,
              verified_at: nowIso
            });
          } catch (metagraphedError) {
            // Last-resort daily snapshot: three Bittensor.ai reads aligned to one closed block.
            // This path is used only when both TaoMarketCap and Metagraphed cannot verify the owner share.
            const concentration = await readOwnerConcentrationBittensor(netuid, validBittensorApiKeys);
            const ownerStatus = concentration.ownerPct > 20 ? "red" : concentration.ownerPct > 10 ? "yellow" : "green";
            metrics.push({
              indicator: "owner",
              status: ownerStatus,
              value: {
                detail: "Owner " + concentration.ownerPct.toFixed(2) + "% de la supply Alpha · snapshot journalier Bittensor.ai · rang Top 20 non publié",
                owner_pct: concentration.ownerPct,
                owner_alpha: concentration.ownerAlpha,
                total_alpha: concentration.totalAlpha,
                owner_rank: null,
                owner_coldkey: concentration.ownerColdkey,
                holders_count: null,
                top5_pct: null,
                top10_pct: null,
                top20_pct: null,
                snapshot_day: concentration.day,
                as_of_block: concentration.height,
                percentage_basis: "Alpha owner / total_alpha_rao Bittensor.ai au même bloc",
                thresholds: { green_max_inclusive: 10, yellow_min_exclusive: 10, yellow_max_inclusive: 20, red_min_exclusive: 20 },
                threshold_defined: true
              },
              source: "Bittensor.ai · holders daily + owner positions",
              verified_at: nowIso
            });
          }
        }
        }
      }
    } catch (e) {
      errors.push("SN " + netuid + " owner concentration: " + String(e).slice(0, 220));
      // Preserve the last verified owner snapshot; never replace it with a false zero.
    }

    // Owner economics: protocol cut (L1) and owner-held UID emission (L2).
    // This is attribution/capture, NOT proof of what the operator ultimately keeps.
    try {
      const ownerEndpoint = "owner-capture";
      const ownerRaw = (await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/owner-capture?window=30d", 15000)).data;
      const ownerPayload = ownerRaw?.data && typeof ownerRaw.data === "object" ? ownerRaw.data : ownerRaw;
      if (!ownerPayload || typeof ownerPayload !== "object") throw new Error("Owner capture payload invalid");
      const ownerPoints = Array.isArray(ownerPayload.points) ? ownerPayload.points : [];
      const ownerPointCount = Number(ownerPayload.point_count ?? ownerPoints.length);
      const ownerColdkeyRaw = typeof ownerPayload.owner_coldkey === "string" ? ownerPayload.owner_coldkey : "";
      const ownerColdkey = /^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerColdkeyRaw) ? ownerColdkeyRaw : null;
      const blindSpots = Array.isArray(ownerPayload.blind_spots) ? ownerPayload.blind_spots : [];
      const latestOwnerPoint = ownerPoints[0] ?? null;
      const completeOwnerSeries = Number.isInteger(ownerPointCount) && ownerPointCount > 0 && ownerPoints.length === ownerPointCount;
      const hasNumericField = (point: any, field: string) =>
        point?.[field] !== null && point?.[field] !== undefined &&
        Number.isFinite(Number(point[field])) && Number(point[field]) >= 0;
      // A null owner coldkey or a null daily field is NOT a measured zero.
      // Keep the indicator unknown until every daily owner-UID field is present.
      const ownerUidCoverageComplete = Boolean(ownerColdkey && completeOwnerSeries &&
        ownerPoints.every((point: any) =>
          hasNumericField(point, "owner_uid_alpha") &&
          hasNumericField(point, "owner_attributed_share")
        ));
      const ownerCutCoverageComplete = Boolean(completeOwnerSeries &&
        ownerPoints.every((point: any) => hasNumericField(point, "owner_cut_alpha")));
      const ownerUidAlpha30d = ownerUidCoverageComplete
        ? ownerPoints.reduce((sum: number, point: any) => sum + Number(point.owner_uid_alpha), 0)
        : null;
      const ownerAttributedShare30d = ownerUidCoverageComplete
        ? ownerPoints.reduce((sum: number, point: any) => sum + Number(point.owner_attributed_share), 0)
        : null;
      const ownerExtraEmissionDetected = ownerUidCoverageComplete
        ? (ownerUidAlpha30d > 1e-12 || ownerAttributedShare30d > 1e-12)
        : null;
      const ownerCutAlpha30d = ownerCutCoverageComplete
        ? ownerPoints.reduce((sum: number, point: any) => sum + Number(point.owner_cut_alpha), 0)
        : null;
      const ownerExtraEmissionText = ownerExtraEmissionDetected === null
        ? "Capture supplémentaire Owner non vérifiable : coldkey ou couverture quotidienne incomplète"
        : ownerExtraEmissionDetected
          ? "ALERTE : émission supplémentaire attribuée à des UID détenus par l'owner, en plus de son cut protocolaire"
          : "Aucune émission supplémentaire détectée sur les UID détenus par l'owner";
      metrics.push({
        indicator: "owner_economics",
        status: ownerExtraEmissionDetected === null ? "unknown" : ownerExtraEmissionDetected ? "red" : "green",
        value: {
          detail: ownerExtraEmissionText,
          health_has_measured_owner_amount: ownerUidCoverageComplete,
          owner_extra_emission_detected: ownerExtraEmissionDetected,
          owner_extra_emission_alpha_30d: ownerUidAlpha30d,
          owner_extra_emission_share_sum_30d: ownerAttributedShare30d,
          owner_protocol_cut_alpha_30d: ownerCutAlpha30d,
          owner_cut_coverage_complete: ownerCutCoverageComplete,
          owner_uid_coverage_complete: ownerUidCoverageComplete,
          window: ownerPayload.window ?? "30d",
          point_count: ownerPointCount,
          owner_coldkey: ownerColdkey,
          owner_uid_count: ownerPayload.owner_uid_count ?? null,
          owner_uids: ownerPayload.owner_uids ?? [],
          points: ownerPoints,
          latest: latestOwnerPoint,
          attribution: ownerPayload.attribution ?? [],
          attribution_vocabulary: ownerPayload.attribution_vocabulary ?? [],
          blind_spots: blindSpots,
          field_sources: ownerPayload.field_sources ?? {},
          schema_version: ownerPayload.schema_version ?? null,
          endpoint: ownerEndpoint,
          interpretation: "L1 owner cut + L2 emission vers UID détenus; ne mesure pas le montant finalement conservé par l'équipe (L3/L4)."
        },
        source: "Metagraphed · owner-capture",
        verified_at: ownerUidCoverageComplete ? nowIso : null
      });
    } catch (e) {
      errors.push("SN " + netuid + " owner economics: " + String(e).slice(0, 140));
      metrics.push({
        indicator: "owner_economics", status: "unknown",
        value: { detail: "Capture owner non disponible; aucune valeur assimilée à zéro", window: "30d" },
        source: "Metagraphed owner capture API", verified_at: null
      });
    }

    // Measured miner/validator split and reconstructed owner leg are stored separately.
    try {
      const splitRaw = (await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/emission-split/history?window=30d")).data;
      const splitPayload = splitRaw?.data && typeof splitRaw.data === "object" ? splitRaw.data : splitRaw;
      if (!splitPayload || typeof splitPayload !== "object") throw new Error("Emission split payload invalid");
      const splitPoints = Array.isArray(splitPayload.points) ? splitPayload.points : [];
      const splitCount = Number(splitPayload.point_count ?? splitPoints.length);
      metrics.push({
        indicator: "emission_split",
        status: splitCount > 0 ? "green" : "unknown",
        value: {
          detail: splitCount > 0
            ? splitCount + " journée(s) de répartition owner / validateurs / mineurs sur 30 jours"
            : "Historique de répartition des émissions non disponible",
          window: splitPayload.window ?? "30d",
          point_count: splitCount,
          points: splitPoints,
          field_sources: splitPayload.field_sources ?? {},
          miner_earnings: splitPayload.miner_earnings ?? null,
          schema_version: splitPayload.schema_version ?? null,
          interpretation: "Parts validateurs/mineurs mesurées depuis les UID; part owner et montants absolus reconstruits lorsque le champ source le précise."
        },
        source: "Metagraphed · emission-split/history",
        verified_at: nowIso
      });
    } catch (e) {
      errors.push("SN " + netuid + " emission split: " + String(e).slice(0, 140));
      metrics.push({
        indicator: "emission_split", status: "unknown",
        value: { detail: "Répartition des émissions non disponible; aucune valeur assimilée à zéro", window: "30d" },
        source: "Metagraphed emission split API", verified_at: null
      });
    }

    // Burn/Buyback is maintained by the network-wide 4-hour snapshot above.
    // No per-subnet Bittensor.ai request is made in this collector cycle.

    const oldRows = await db("taozoom_health_current?netuid=eq." + netuid + "&select=indicator,status,value,source,observed_at,verified_at");
    const oldByIndicator = new Map((oldRows || []).map((r: any) => [r.indicator, r]));

    // Generic two-check absence confirmation for criteria whose own source registries
    // responded successfully. A failed request never creates an absence candidate.
    for (const key of ["github", "api"]) {
      const metric = metrics.find((item: any) => item.indicator === key);
      if (!metric?.value?.absence_candidate || metric.verified_at !== nowIso ||
          subnetAgeDays === null || subnetAgeDays < 30) continue;
      const previous: any = oldByIndicator.get(key);
      const previousValue = previous?.value || {};
      const previousAt = String(previousValue.absence_check_at || "");
      const currentAt = String(metric.value.absence_check_at || "");
      const previousAttempts = Number(previousValue.absence_check_attempts) || 0;
      const attempts = Math.min(2, previousAttempts + (currentAt && currentAt !== previousAt ? 1 : 0));
      const confirmed = attempts >= 2;
      metric.status = confirmed ? "red" : "unknown";
      metric.value = {
        ...metric.value,
        absence_candidate: true,
        absence_attempts: attempts,
        absence_check_at: currentAt || nowIso,
        absence_confirmed: confirmed,
        detail: confirmed
          ? (key === "github" ? "Absence GitHub confirmée après deux vérifications valides des registres d’identité officiels."
            : "Absence de site/API confirmée après deux vérifications valides des registres et des sondes publiques.")
          : "Première vérification valide sans ressource déclarée · seconde vérification requise."
      };
      metric.verified_at = nowIso;
    }

    // TaoSwap-only absence rule: after 30 days, two distinct successful snapshots
    // with no miner row are enough to confirm absence. HTTP errors/timeouts never count.
    const minerMetric = metrics.find((metric: any) => metric.indicator === "miners");
    if (minerMetric?.value?.taoswap_empty_response === true && subnetAgeDays !== null && subnetAgeDays >= 30) {
      const previousMiner: any = oldByIndicator.get("miners");
      const previousValue = previousMiner?.value || {};
      const previousFetchAt = String(previousValue.taoswap_snapshot_fetched_at || "");
      const currentFetchAt = String(minerMetric.value.taoswap_snapshot_fetched_at || "");
      let emptyAttempts = Math.max(0, Number(minerMetric.value.taoswap_empty_attempts) || 0,
        Number(previousValue.taoswap_empty_attempts) || 0);
      if (!minerMetric.value.taoswap_absence_confirmed && currentFetchAt && currentFetchAt !== previousFetchAt) emptyAttempts++;
      emptyAttempts = Math.min(2, emptyAttempts);
      const confirmed = minerMetric.value.taoswap_absence_confirmed === true || emptyAttempts >= 2;
      minerMetric.status = confirmed ? "red" : "unknown";
      minerMetric.value = {
        ...minerMetric.value,
        taoswap_empty_attempts: emptyAttempts,
        taoswap_last_empty_fetch_at: currentFetchAt || null,
        taoswap_absence_confirmed: confirmed,
        subnet_age_days: subnetAgeDays,
        detail: confirmed
          ? "Aucune donnée de récompense mineur dans deux snapshots TaoSwap distincts · subnet âgé de " + subnetAgeDays + " jours · absence confirmée"
          : "Première réponse TaoSwap valide sans donnée mineur · une deuxième vérification distincte est nécessaire"
      };
    }

    // Central 30-day market measure: one subnet per collector cycle, no Bittensor.ai key.
    const previousMarket: any = oldByIndicator.get("market");
    const previousMarketAt = Date.parse(String(previousMarket?.verified_at || previousMarket?.observed_at || ""));
    const marketDue = !Number.isFinite(previousMarketAt) || now.getTime() - previousMarketAt >= 8 * 60 * 60 * 1000;
    const marketCoolingDownUntil = Date.parse(String(state.taoswap_api_retry_after_at || ""));
    const marketCoolingDown = Number.isFinite(marketCoolingDownUntil) && now.getTime() < marketCoolingDownUntil;
    if (marketDue && marketCoolingDown) {
      metrics.push({
        indicator: "market", status: "unknown",
        value: { ...(previousMarket?.value || {}), complete: false, stale: true,
          detail: "TaoSwap temporairement en pause jusqu’au " + new Date(marketCoolingDownUntil).toISOString() },
        source: previousMarket?.source || "TaoSwap API · /trades/",
        verified_at: previousMarket?.verified_at || null
      });
    } else if (marketDue) {
      try {
        const market = await fetchSubnetMarketActivity30d(Number(netuid), nowIso);
        const netFlow = market.buy - market.sell;
        const participantScore = Math.min(20, market.buyers / 10 * 20) + Math.min(20, market.sellers / 10 * 20);
        const score = Math.max(0, Math.min(100, Math.min(market.total < 10 ? 79 : 100, (netFlow > 0 ? 60 : 0) + participantScore)));
        const green = netFlow > 0 && market.total >= 10 && market.buyers >= 5 && market.sellers >= 5;
        const status = netFlow > 0 ? (green ? "green" : "yellow") : "red";
        metrics.push({
          indicator: "market", status,
          value: {
            ...market, score, net: netFlow, complete: true,
            detail: "Flux net " + netFlow.toFixed(2) + " τ · achats " + market.buy.toFixed(2) +
              " τ · ventes " + market.sell.toFixed(2) + " τ · volume brut " + market.total.toFixed(2) +
              " τ · " + market.buyers + " acheteurs / " + market.sellers + " vendeurs distincts sur 30 jours",
            stale: false
          },
          source: market.source, verified_at: nowIso
        });
      } catch (marketError) {
        const marketErrorText = String(marketError);
        if (isTaoSwapTransportError(marketErrorText)) {
          state.taoswap_api_retry_after_at = new Date(Date.now() + taoswapBackoffMs(marketErrorText)).toISOString();
          state.taoswap_api_last_error = marketErrorText.slice(0, 180);
        }
        const detail = "Flux 30 jours temporairement non vérifiable · " + marketErrorText.slice(0, 150);
        metrics.push({
          indicator: "market", status: "unknown",
          value: { ...(previousMarket?.value || {}), complete: false, stale: true, detail },
          source: previousMarket?.source || "TaoSwap API · /trades/",
          verified_at: previousMarket?.verified_at || null
        });
        errors.push("SN " + netuid + " TaoSwap market: " + String(marketError).slice(0, 140));
      }
    }

    // Keep the last measured Burn/Buyback figures when the live economics endpoint temporarily returns no values.
    // The health status remains unknown (neutral grey), while the preserved figures are explicitly marked stale.
    const burnMetric = metrics.find((m: any) => m.indicator === "burn");
    let previousBurn: any = oldByIndicator.get("burn");
    const hasMeasuredBurn = (row: any) => {
      const value = row?.value || {};
      const alpha = value.alpha_burn_30d;
      const buybacks = value.buybacks_30d;
      return (alpha !== null && alpha !== undefined && alpha !== "" && Number.isFinite(Number(alpha))) ||
        (buybacks !== null && buybacks !== undefined && buybacks !== "" && Number.isFinite(Number(buybacks)));
    };
    if (burnMetric && burnMetric.status === "unknown" && !hasMeasuredBurn(previousBurn)) {
      // The current row may already have been overwritten by an earlier collector run.
      // Recover the latest historical observation containing at least one real numeric value.
      const burnHistory = await db("taozoom_health_history?netuid=eq." + netuid + "&indicator=eq.burn&select=status,value,source,observed_at&order=observed_at.desc&limit=50");
      previousBurn = (burnHistory || []).find((row: any) => hasMeasuredBurn(row)) || previousBurn;
    }
    if (burnMetric && burnMetric.status === "unknown" && previousBurn?.value && hasMeasuredBurn(previousBurn)) {
      const previousBurnValue = previousBurn.value;
      const previousAlphaBurn = previousBurnValue.alpha_burn_30d;
      const previousBuybacks = previousBurnValue.buybacks_30d;
      const hasPreviousMeasurement =
        (previousAlphaBurn !== null && previousAlphaBurn !== undefined && Number.isFinite(Number(previousAlphaBurn))) ||
        (previousBuybacks !== null && previousBuybacks !== undefined && Number.isFinite(Number(previousBuybacks)));
      if (hasPreviousMeasurement) {
        const lastVerifiedAt = previousBurn.verified_at || previousBurn.observed_at || null;
        const lastVerifiedLabel = lastVerifiedAt ? new Date(lastVerifiedAt).toLocaleString("fr-FR", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC" : "date non disponible";
        // A preserved historical measurement is shown yellow (watch) rather than blue:
        // the value is real, but its freshness is no longer sufficient for a green/red conclusion.
        burnMetric.status = "yellow";
        burnMetric.value = {
          ...previousBurnValue,
          detail: "Dernière mesure conservée · Burn Alpha 30j : " +
            (previousAlphaBurn ?? "non publié") + " α · buybacks 30j : " +
            (previousBuybacks ?? "non publiés") + " τ · contrôle actuel sans données · mesure du " + lastVerifiedLabel,
          coverage: "stale",
          stale: true,
          last_verified_at: lastVerifiedAt,
          last_check_at: nowIso
        };
        burnMetric.source = (previousBurn.source || "TaoZoom / tao.eco") + " · dernière mesure conservée";
        burnMetric.verified_at = lastVerifiedAt;
      }
    }

    // Publish subnet age consistently on every indicator so the UI can apply the same 30-day rule.
    for (const metric of metrics) {
      if (!metric.value || typeof metric.value !== "object") metric.value = {};
      if (metric.value.subnet_age_days === undefined) metric.value.subnet_age_days = subnetAgeDays;
      if (metric.value.registration_date === undefined) metric.value.registration_date = registrationRaw || null;
    }

    const currentRows = metrics.map((m: any) => ({
      netuid,
      indicator: m.indicator,
      status: m.status,
      value: m.value,
      source: m.source,
      observed_at: nowIso,
      verified_at: m.verified_at,
      updated_at: nowIso,
    }));
    const historyRows = currentRows.filter((row: any) => {
      const old: any = oldByIndicator.get(row.indicator);
      return !old || old.status !== row.status || JSON.stringify(old.value) !== JSON.stringify(row.value);
    }).map((row: any) => ({
      netuid: row.netuid, indicator: row.indicator, status: row.status,
      value: row.value, source: row.source, observed_at: row.observed_at,
    }));

    await db("taozoom_health_current?on_conflict=netuid,indicator", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(currentRows),
    });
    if (historyRows.length) {
      await db("taozoom_health_history", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(historyRows),
      });
    }
    recordsSaved = currentRows.length;

    state.cursor = (index + 1) % subnets.length;
    state.last_netuid = netuid;
    state.last_run_at = nowIso;
    if (bittensorApiCooldownUntilMs > Date.now()) {
      state.bittensor_api_retry_after_at = new Date(bittensorApiCooldownUntilMs).toISOString();
    } else {
      delete state.bittensor_api_retry_after_at;
    }
    await db("taozoom_collector_state?on_conflict=key", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ key: "subnet_cursor", value: state, updated_at: nowIso }),
    });

    const runStatus = errors.length ? (recordsSaved ? "partial" : "failed") : "success";
    if (runId !== null) {
      await db("taozoom_collector_runs?id=eq." + runId, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ finished_at: nowIso, netuid, records_saved: recordsSaved, errors, status: runStatus }),
      });
    }
    return Response.json({ ok: true, netuid, subnet: subnet.name, records_saved: recordsSaved, history_rows: historyRows.length, status: runStatus });
  } catch (error) {
    const message = String(error).slice(0, 300);
    if (runId !== null) {
      try {
        const url = Deno.env.get("SUPABASE_URL") ?? "";
        const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
        const secretKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
        await fetch(url + "/rest/v1/taozoom_collector_runs?id=eq." + runId, {
          method: "PATCH",
          headers: { apikey: secretKey, "Content-Type": "application/json" },
          body: JSON.stringify({ finished_at: new Date().toISOString(), netuid, records_saved: recordsSaved, errors: [...errors, message], status: "failed" }),
        });
      } catch (_) {}
    }
    return Response.json({ ok: false, error: "Collector failed", detail: message }, { status: 500 });
  }
});
