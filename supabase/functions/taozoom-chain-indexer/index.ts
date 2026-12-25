const JSON_HEADERS = { "Content-Type": "application/json" };
const PROVIDERS = [
  { name: "opentensor", url: "https://entrypoint-finney.opentensor.ai" },
  { name: "blockmachine", url: "https://rpc.blockmachine.io" },
  { name: "onfinality", url: "https://bittensor-finney.api.onfinality.io/public" },
  { name: "opentensor-archive", url: "https://archive.chain.opentensor.ai" },
  { name: "kusanagi-archive", url: "https://archive.kusanagi.ventures" },
];
const RPC_GAP_MS = 1100;
const RPC_TIMEOUT_MS = 6500;
const U64_MAX = (1n << 64n) - 1n;
const lastRequestAt = new Map();
let rpcId = 1000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function rpc(provider: any, method: string, params: unknown[] = []) {
  const previous = lastRequestAt.get(provider.name) || 0;
  const gap = RPC_GAP_MS - (Date.now() - previous);
  if (gap > 0) await wait(gap);
  lastRequestAt.set(provider.name, Date.now());
  const response = await fetch(provider.url, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(provider.name + " HTTP " + response.status);
  const body = await response.json();
  if (body?.error) throw new Error(provider.name + " RPC " + body.error.code + ": " + String(body.error.message || "unknown").slice(0, 140));
  if (!Object.prototype.hasOwnProperty.call(body, "result")) throw new Error(provider.name + " returned no result");
  return body.result;
}

function normalizePrices(value: any) {
  if (!Array.isArray(value)) throw new Error("Alpha price RPC did not return an array");
  const rows = value.map((row: any) => ({
    netuid: Number(row?.netuid),
    price_rao: String(row?.price),
  })).filter((row: any) => Number.isInteger(row.netuid) && row.netuid >= 0 && /^\d+$/.test(row.price_rao))
    .sort((a: any, b: any) => a.netuid - b.netuid);
  const unique = new Set(rows.map((row: any) => row.netuid));
  if (rows.length < 100 || unique.size !== rows.length) throw new Error("Incomplete or duplicated Alpha price set");
  if (!rows.some((row: any) => row.netuid === 51)) throw new Error("Alpha price set is missing SN51");
  return rows;
}

function majority<T>(items: { provider: string; value: T; key: string }[]) {
  const groups = new Map<string, { value: T; providers: string[] }>();
  for (const item of items) {
    const group = groups.get(item.key) || { value: item.value, providers: [] };
    group.providers.push(item.provider);
    groups.set(item.key, group);
  }
  return [...groups.values()].sort((a, b) => b.providers.length - a.providers.length)[0] || null;
}

function hexBytes(hex: string): Uint8Array {
  if (typeof hex !== "string" || !/^0x(?:[0-9a-f]{2})*$/i.test(hex)) throw new Error("Invalid SCALE hex");
  const out = new Uint8Array((hex.length - 2) / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 + i * 2, 4 + i * 2), 16);
  return out;
}

class ScaleReader {
  bytes: Uint8Array;
  offset = 0;
  constructor(hex: string) { this.bytes = hexBytes(hex); }
  byte() {
    if (this.offset >= this.bytes.length) throw new Error("SCALE data ended unexpectedly");
    return this.bytes[this.offset++];
  }
  take(length: number) {
    if (!Number.isInteger(length) || length < 0 || this.offset + length > this.bytes.length) throw new Error("Invalid SCALE field length");
    const out = this.bytes.slice(this.offset, this.offset + length);
    this.offset += length;
    return out;
  }
  compact(): bigint {
    const first = this.byte();
    const mode = first & 3;
    if (mode === 0) return BigInt(first >> 2);
    if (mode === 1) {
      const second = this.byte();
      return BigInt((first | (second << 8)) >>> 2);
    }
    if (mode === 2) {
      const rest = this.take(3);
      const n = BigInt(first) | (BigInt(rest[0]) << 8n) | (BigInt(rest[1]) << 16n) | (BigInt(rest[2]) << 24n);
      return n >> 2n;
    }
    const length = (first >> 2) + 4;
    if (length > 16) throw new Error("SCALE compact integer exceeds u128");
    const raw = this.take(length);
    let value = 0n;
    for (let i = raw.length - 1; i >= 0; i--) value = (value << 8n) | BigInt(raw[i]);
    return value;
  }
  vecCompactBytes() {
    const length = Number(this.compact());
    if (length > 256) throw new Error("SCALE text field is too long");
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      const value = this.compact();
      if (value > 255n) throw new Error("Invalid compact byte");
      out[i] = Number(value);
    }
    return new TextDecoder().decode(out);
  }
  vecBytes() {
    const length = Number(this.compact());
    if (length > 8192) throw new Error("SCALE identity field is too long");
    return new TextDecoder().decode(this.take(length));
  }
  fixedHex(length: number) {
    return "0x" + Array.from(this.take(length)).map((v) => v.toString(16).padStart(2, "0")).join("");
  }
  fixedUnsigned(length: number) {
    const raw = this.take(length);
    let value = 0n;
    for (let i = raw.length - 1; i >= 0; i--) value = (value << 8n) | BigInt(raw[i]);
    return value;
  }
  finish() {
    if (this.offset !== this.bytes.length) throw new Error("Unexpected trailing SCALE bytes: " + (this.bytes.length - this.offset));
  }
}

function parseDynamicInfoReader(r: ScaleReader) {
  const exists = r.byte();
  if (exists === 0) return null;
  if (exists !== 1) throw new Error("Invalid DynamicInfo option");
  const netuid = Number(r.compact());
  const owner_hotkey = r.fixedHex(32);
  const owner_coldkey = r.fixedHex(32);
  const subnet_name = r.vecCompactBytes();
  const token_symbol = r.vecCompactBytes();
  const tempo = Number(r.compact());
  const last_step = r.compact().toString();
  const blocks_since_last_step = r.compact().toString();
  const emission_rao = r.compact().toString();
  const alpha_in_rao = r.compact().toString();
  const alpha_out_rao = r.compact().toString();
  const tao_in_rao = r.compact().toString();
  const alpha_out_emission_rao = r.compact().toString();
  const alpha_in_emission_rao = r.compact().toString();
  const tao_in_emission_rao = r.compact().toString();
  const pending_alpha_emission_rao = r.compact().toString();
  const pending_root_emission_rao = r.compact().toString();
  const subnet_volume_rao = r.compact().toString();
  const network_registered_at = r.compact().toString();
  const hasIdentity = r.byte();
  let subnet_identity: any = null;
  if (hasIdentity === 1) {
    subnet_identity = {
      subnet_name: r.vecBytes(),
      github_repo: r.vecBytes(),
      subnet_contact: r.vecBytes(),
      subnet_url: r.vecBytes(),
      discord: r.vecBytes(),
      description: r.vecBytes(),
      logo_url: r.vecBytes(),
      additional: r.vecBytes(),
    };
  } else if (hasIdentity !== 0) throw new Error("Invalid subnet identity option");
  const moving_price_q64 = r.fixedHex(16);
  return {
    netuid, owner_hotkey, owner_coldkey, subnet_name, token_symbol, tempo,
    last_step, blocks_since_last_step, emission_rao, alpha_in_rao, alpha_out_rao,
    tao_in_rao, alpha_out_emission_rao, alpha_in_emission_rao, tao_in_emission_rao,
    pending_alpha_emission_rao, pending_root_emission_rao, subnet_volume_rao,
    network_registered_at, subnet_identity, moving_price_q64,
  };
}

function parseDynamicInfo(hex: string) {
  const r = new ScaleReader(hex);
  const value = parseDynamicInfoReader(r);
  r.finish();
  return value;
}

function parseAllDynamicInfo(hex: string) {
  const r = new ScaleReader(hex);
  const count = Number(r.compact());
  if (count < 100 || count > 512) throw new Error("Unexpected dynamic info subnet count: " + count);
  const rows: any[] = [];
  for (let i = 0; i < count; i++) {
    const row = parseDynamicInfoReader(r);
    if (row) rows.push(row);
  }
  r.finish();
  if (rows.length < 100) throw new Error("Incomplete dynamic info snapshot");
  const unique = new Set(rows.map((row) => row.netuid));
  if (unique.size !== rows.length) throw new Error("Duplicate subnet in dynamic info snapshot");
  return rows.sort((a, b) => a.netuid - b.netuid);
}

function parseEmissionWeights(hex: string) {
  const r = new ScaleReader(hex);
  const exists = r.byte();
  if (exists === 0) return null;
  if (exists !== 1) throw new Error("Invalid emission weights option");
  const netuid = Number(r.compact());
  const length = Number(r.compact());
  if (length !== 5) throw new Error("Unexpected emission weight vector length");
  const weights_q64 = Array.from({ length }, () => r.compact());
  const burn_q64 = r.compact();
  const recycle_q64 = r.compact();
  const owner_q64 = r.compact();
  const validator_q64 = r.compact();
  const miner_q64 = r.compact();
  const root_baseline_share_q64 = r.compact();
  const root_share_q64 = r.compact();
  const created_via_lease = r.byte();
  if (created_via_lease !== 0 && created_via_lease !== 1) throw new Error("Invalid lease flag");
  r.finish();
  const pct = (v: bigint) => Number(v) / Number(U64_MAX) * 100;
  const shares_percent = {
    burn: pct(burn_q64), recycle: pct(recycle_q64), owner: pct(owner_q64),
    validator: pct(validator_q64), miner: pct(miner_q64),
  };
  const total = Object.values(shares_percent).reduce((sum, v) => sum + v, 0);
  if (!Number.isFinite(total) || total < 90 || total > 100.5) throw new Error("Emission shares are outside the protocol range");
  return {
    netuid, weights_q64: weights_q64.map(String), reported_total_percent: total,
    unallocated_percent: Math.max(0, 100 - total), burn_q64: burn_q64.toString(),
    recycle_q64: recycle_q64.toString(), owner_q64: owner_q64.toString(),
    validator_q64: validator_q64.toString(), miner_q64: miner_q64.toString(),
    root_baseline_share_q64: root_baseline_share_q64.toString(),
    root_share_q64: root_share_q64.toString(), created_via_lease: !!created_via_lease,
    shares_percent,
  };
}

function parseBlockEmission(hex: string) {
  const r = new ScaleReader(hex);
  const raw = r.take(8);
  r.finish();
  let value = 0n;
  for (let i = raw.length - 1; i >= 0; i--) value = (value << 8n) | BigInt(raw[i]);
  return value;
}
function xxhash64(input: number[], seed = 0n) {
  const mask = (1n << 64n) - 1n;
  const P1 = 11400714785074694791n, P2 = 14029467366897019727n, P3 = 1609587929392839161n;
  const P4 = 9650029242287828579n, P5 = 2870177450012600261n;
  const rot = (x: bigint, n: number) => ((x << BigInt(n)) | (x >> BigInt(64 - n))) & mask;
  const read64 = (i: number) => {
    let value = 0n;
    for (let j = 7; j >= 0; j--) value = (value << 8n) | BigInt(input[i + j]);
    return value;
  };
  let i = 0, hash = (seed + P5 + BigInt(input.length)) & mask;
  while (i + 8 <= input.length) {
    let lane = (read64(i) * P2) & mask;
    lane = rot(lane, 31); lane = (lane * P1) & mask;
    hash ^= lane; hash = (rot(hash, 27) * P1 + P4) & mask; i += 8;
  }
  if (i + 4 <= input.length) {
    const lane = BigInt(input[i]) | (BigInt(input[i + 1]) << 8n) | (BigInt(input[i + 2]) << 16n) | (BigInt(input[i + 3]) << 24n);
    hash ^= (lane * P1) & mask; hash = (rot(hash, 23) * P2 + P3) & mask; i += 4;
  }
  while (i < input.length) { hash ^= (BigInt(input[i]) * P5) & mask; hash = (rot(hash, 11) * P1) & mask; i++; }
  hash ^= hash >> 33n; hash = (hash * P2) & mask; hash ^= hash >> 29n; hash = (hash * P3) & mask; hash ^= hash >> 32n;
  return hash & mask;
}
function twox128(value: string) {
  const bytes = Array.from(value).map((char) => char.charCodeAt(0));
  return [0n, 1n].map((seed) => {
    const hash = xxhash64(bytes, seed);
    return Array.from({ length: 8 }, (_, i) => Number((hash >> BigInt(i * 8)) & 255n).toString(16).padStart(2, "0")).join("");
  }).join("");
}
function taoUsdStorageKey() {
  return "0x" + twox128("SubtensorModule") + twox128("TaoUsdPrice");
}
function parseTaoUsdPrice(hex: string, currentBlock: number) {
  const r = new ScaleReader(hex);
  const accepted = r.fixedUnsigned(8), feed = r.fixedUnsigned(8), fedAt = r.fixedUnsigned(8);
  r.finish();
  const fedAtBlock = Number(fedAt), ageBlocks = Math.max(0, currentBlock - fedAtBlock);
  return {
    accepted_rao_per_usd: accepted.toString(), feed_rao_per_usd: feed.toString(),
    accepted_price_usd: Number(accepted) / 1e9, feed_price_usd: Number(feed) / 1e9,
    fed_at_block: fedAtBlock, age_blocks: ageBlocks, fresh: ageBlocks <= 300 && accepted > 0n,
  };
}
function parseBasketSummaries(hex: string) {
  const r = new ScaleReader(hex);
  const count = Number(r.compact());
  if (count > 512) throw new Error("Unexpectedly large validator basket list");
  const validators: any[] = [];
  const aggregates = new Map<number, any>();
  for (let i = 0; i < count; i++) {
    const hotkey = r.fixedHex(32);
    const nav = r.fixedUnsigned(8);
    const spotNav = r.fixedUnsigned(8);
    const shares = r.fixedUnsigned(8);
    const deposited = r.fixedUnsigned(8);
    const redeemed = r.fixedUnsigned(8);
    const holdingCount = Number(r.compact());
    if (holdingCount > 256) throw new Error("Unexpectedly many basket holdings");
    const holdings: any[] = [];
    for (let j = 0; j < holdingCount; j++) {
      const netuid = Number(r.fixedUnsigned(2));
      const alpha = r.fixedUnsigned(8);
      const spot = r.fixedUnsigned(8);
      const realizable = r.fixedUnsigned(8);
      holdings.push({
        netuid, alpha_rao: alpha.toString(), spot_tao_rao: spot.toString(),
        realizable_tao_rao: realizable.toString(),
        alpha: Number(alpha) / 1e9, spot_tao: Number(spot) / 1e9,
        realizable_tao: Number(realizable) / 1e9,
      });
      const row = aggregates.get(netuid) || { netuid, alpha_rao: 0n, spot_tao_rao: 0n, realizable_tao_rao: 0n, validators_count: 0 };
      row.alpha_rao += alpha; row.spot_tao_rao += spot; row.realizable_tao_rao += realizable; row.validators_count++;
      aggregates.set(netuid, row);
    }
    validators.push({
      hotkey, nav_tao_rao: nav.toString(), spot_nav_tao_rao: spotNav.toString(),
      shares: shares.toString(), deposited_tao_rao: deposited.toString(), redeemed_tao_rao: redeemed.toString(),
      nav_tao: Number(nav) / 1e9, spot_nav_tao: Number(spotNav) / 1e9,
      deposited_tao: Number(deposited) / 1e9, redeemed_tao: Number(redeemed) / 1e9,
      holdings,
    });
  }
  r.finish();
  const subnet_aggregates = [...aggregates.values()].map((row) => ({
    netuid: row.netuid, alpha_rao: row.alpha_rao.toString(),
    spot_tao_rao: row.spot_tao_rao.toString(), realizable_tao_rao: row.realizable_tao_rao.toString(),
    alpha: Number(row.alpha_rao) / 1e9, spot_tao: Number(row.spot_tao_rao) / 1e9,
    realizable_tao: Number(row.realizable_tao_rao) / 1e9, validators_count: row.validators_count,
  })).sort((a, b) => b.spot_tao - a.spot_tao);
  return {
    validators, subnet_aggregates, validator_count: validators.length,
    total_spot_nav_tao: validators.reduce((sum, row) => sum + row.spot_nav_tao, 0),
    total_realizable_nav_tao: validators.reduce((sum, row) => sum + row.nav_tao, 0),
  };
}


function encodeNetuid(netuid: number) {
  return "0x" + (netuid & 255).toString(16).padStart(2, "0") + ((netuid >> 8) & 255).toString(16).padStart(2, "0");
}

async function saveSnapshot(supabaseUrl: string, serviceKey: string, row: any) {
  const response = await fetch(supabaseUrl + "/rest/v1/taozoom_chain_snapshots?on_conflict=dataset,netuid,block_hash", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      ...JSON_HEADERS,
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(row),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("Snapshot DB HTTP " + response.status + ": " + (await response.text()).slice(0, 160));
}

async function saveSnapshots(supabaseUrl: string, serviceKey: string, rows: any[]) {
  if (!rows.length) return;
  const response = await fetch(supabaseUrl + "/rest/v1/taozoom_chain_snapshots?on_conflict=dataset,netuid,block_hash", {
    method: "POST",
    headers: { apikey: serviceKey, ...JSON_HEADERS, Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Bulk snapshot DB HTTP " + response.status + ": " + (await response.text()).slice(0, 180));
}

async function readLastNetuid(supabaseUrl: string, serviceKey: string) {
  const query = new URLSearchParams({
    select: "netuid,id", dataset: "eq.emission_weights", order: "id.desc", limit: "1",
  });
  const response = await fetch(supabaseUrl + "/rest/v1/taozoom_chain_snapshots?" + query, {
    headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const rows = await response.json();
  return Array.isArray(rows) && rows.length ? Number(rows[0].netuid) : null;
}

async function getConsensusPrices(blockHash: string) {
  const results = await Promise.all(PROVIDERS.map(async (provider) => {
    try {
      const raw = await rpc(provider, "swap_currentAlphaPriceAll", [blockHash]);
      const rows = normalizePrices(raw);
      return { provider: provider.name, rows, key: JSON.stringify(rows), ok: true };
    } catch (error) {
      return { provider: provider.name, rows: null, key: "", ok: false, error: String(error).slice(0, 180) };
    }
  }));
  const accepted = results.filter((r: any) => r.ok);
  const winner = majority(accepted.map((r: any) => ({ provider: r.provider, value: r.rows, key: r.key })));
  if (!winner || winner.providers.length < 2) throw new Error("No 2-of-5 RPC agreement for Alpha prices");
  return { rows: winner.value, providers: winner.providers, health: results.map((r: any) => ({ provider: r.provider, ok: r.ok, error: r.error || null })) };
}

async function collectSubnet(provider: any, netuid: number, blockHash: string) {
  const data = encodeNetuid(netuid);
  const weightsHex = await rpc(provider, "state_call", ["SubnetInfoRuntimeApi_get_subnet_emission_weights", data, blockHash]);
  if (typeof weightsHex !== "string") throw new Error("Runtime API returned a non-hex emission weight value");
  return { weightsHex: weightsHex.toLowerCase() };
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

async function shouldCaptureRootBasketHistory(supabaseUrl: string, serviceKey: string): Promise<boolean> {
  const query = new URLSearchParams({
    select: "captured_at",
    dataset: "eq.root_basket_history",
    netuid: "eq.-1",
    order: "captured_at.desc",
    limit: "1",
  });
  const response = await fetch(supabaseUrl + "/rest/v1/taozoom_chain_snapshots?" + query, {
    headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Root Basket history check HTTP " + response.status);
  const rows = await response.json();
  const last = Array.isArray(rows) && rows[0]?.captured_at ? Date.parse(rows[0].captured_at) : NaN;
  // The indexer runs every 15 minutes. A 15-minute grace window makes a missed
  // scheduled tick self-heal on the next run without waiting another 4-hour cycle.
  return !Number.isFinite(last) || Date.now() - last >= (4 * 60 * 60 * 1000 - 15 * 60 * 1000);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const started = Date.now();
  let stage = "start";
  try {
    stage = "parse request";
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!supabaseUrl || !serviceKey || token.length < 32) {
      return Response.json({ error: "Chain indexer authentication unavailable" }, { status: 503 });
    }
    stage = "authenticate";
    if (!(await isValidCollectorToken(token))) return Response.json({ error: "Unauthorized" }, { status: 401 });

    stage = "read finalized heads";
    const health = await Promise.all(PROVIDERS.map(async (provider) => {
      try {
        const head = await rpc(provider, "chain_getFinalizedHead", []);
        if (typeof head !== "string" || !/^0x[0-9a-f]{64}$/i.test(head)) throw new Error("Invalid finalized head");
        return { provider: provider.name, head: head.toLowerCase(), ok: true };
      } catch (error) {
        return { provider: provider.name, head: null, ok: false, error: String(error).slice(0, 180) };
      }
    }));
    const headGroups = new Map<string, string[]>();
    for (const row of health) if (row.ok && row.head) {
      const group = headGroups.get(row.head) || [];
      group.push(row.provider);
      headGroups.set(row.head, group);
    }
    const candidates = [...headGroups.entries()].sort((a, b) => b[1].length - a[1].length);
    if (!candidates.length) throw new Error("No reachable finalized Subtensor RPC");
    let blockHash = "";
    let priceResult: any = null;
    const candidateErrors: string[] = [];
    stage = "find 2-of-5 price consensus";
    for (const [candidate] of candidates) {
      try {
        const prices = await getConsensusPrices(candidate);
        blockHash = candidate;
        priceResult = prices;
        break;
      } catch (error) {
        candidateErrors.push(String(error).slice(0, 160));
      }
    }
    if (!blockHash || !priceResult) throw new Error("No finalized block with 2-of-5 price agreement: " + candidateErrors.join(" | "));
    stage = "read finalized block header";
    const headerProvider = PROVIDERS.find((p) => priceResult.providers.includes(p.name)) || PROVIDERS[0];
    const header = await rpc(headerProvider, "chain_getHeader", [blockHash]);
    const blockNumber = Number.parseInt(String(header?.number || "0x0"), 16);
    if (!Number.isSafeInteger(blockNumber) || blockNumber <= 0) throw new Error("Could not verify finalized block number");

    stage = "save alpha prices";
    const now = new Date().toISOString();
    const saved: any[] = [];
    const errors: string[] = [];
    await saveSnapshot(supabaseUrl, serviceKey, {
      dataset: "alpha_prices", netuid: -1, block_number: blockNumber, block_hash: blockHash,
      captured_at: now, providers: priceResult.providers, provider_count: priceResult.providers.length,
      payload: { unit: "rao_per_alpha", decimals: 9, prices: priceResult.rows },
    });
    saved.push({ dataset: "alpha_prices", rows: priceResult.rows.length, providers: priceResult.providers });

    stage = "read TAO/USD chain oracle";
    const taoUsdResults = await Promise.all(PROVIDERS.map(async (provider) => {
      try {
        const hex = await rpc(provider, "state_getStorage", [taoUsdStorageKey(), blockHash]);
        return { provider: provider.name, hex: typeof hex === "string" ? hex.toLowerCase() : null, ok: typeof hex === "string" };
      } catch (error) {
        return { provider: provider.name, ok: false, error: String(error).slice(0, 160) };
      }
    }));
    const taoUsdWinner = majority(taoUsdResults.filter((r: any) => r.ok && r.hex).map((r: any) => ({ provider: r.provider, value: r.hex, key: r.hex })));
    if (taoUsdWinner && taoUsdWinner.providers.length >= 2) {
      try {
        const payload = parseTaoUsdPrice(taoUsdWinner.value, blockNumber);
        if (payload) {
          await saveSnapshot(supabaseUrl, serviceKey, {
            dataset: "tao_usd_price", netuid: -1, block_number: blockNumber, block_hash: blockHash,
            captured_at: now, providers: taoUsdWinner.providers, provider_count: taoUsdWinner.providers.length, payload,
          });
          saved.push({ dataset: "tao_usd_price", providers: taoUsdWinner.providers, price_usd: payload.accepted_price_usd, fresh: payload.fresh });
        } else errors.push("tao_usd_price: oracle value is not set");
      } catch (error) { errors.push("tao_usd_price decode: " + String(error).slice(0, 160)); }
    } else errors.push("tao_usd_price: no 2-of-5 RPC agreement");

    stage = "read block emission";
    const blockEmissionResults = await Promise.all(PROVIDERS.map(async (provider) => {
      try {
        const hex = await rpc(provider, "state_call", ["SubnetInfoRuntimeApi_get_block_emission", "0x", blockHash]);
        return { provider: provider.name, hex: String(hex).toLowerCase(), ok: true };
      } catch (error) {
        return { provider: provider.name, ok: false, error: String(error).slice(0, 160) };
      }
    }));
    const blockEmissionWinner = majority(blockEmissionResults.filter((r: any) => r.ok).map((r: any) => ({ provider: r.provider, value: r.hex, key: r.hex })));
    if (blockEmissionWinner && blockEmissionWinner.providers.length >= 2) {
      const emissionRao = parseBlockEmission(blockEmissionWinner.value);
      await saveSnapshot(supabaseUrl, serviceKey, {
        dataset: "block_emission", netuid: -1, block_number: blockNumber, block_hash: blockHash,
        captured_at: now, providers: blockEmissionWinner.providers, provider_count: blockEmissionWinner.providers.length,
        payload: { emission_rao_per_block: emissionRao.toString(), emission_tao_per_block: Number(emissionRao) / 1e9, assumed_block_seconds: 12, estimated_emission_tao_per_day: Number(emissionRao) / 1e9 * 7200 },
      });
      saved.push({ dataset: "block_emission", providers: blockEmissionWinner.providers });
    } else errors.push("block_emission: no 2-of-5 RPC agreement");

    stage = "read on-chain Root Basket";
    const basketResults = await Promise.all(PROVIDERS.map(async (provider) => {
      try {
        const basketsHex = String(await rpc(provider, "state_call", ["BetaBasketRuntimeApi_get_all_validator_baskets", "0x", blockHash])).toLowerCase();
        const totalNavHex = String(await rpc(provider, "state_call", ["BetaBasketRuntimeApi_get_root_basket_total_nav", "0x", blockHash])).toLowerCase();
        return { provider: provider.name, basketsHex, totalNavHex, ok: true };
      } catch (error) {
        return { provider: provider.name, ok: false, error: String(error).slice(0, 180) };
      }
    }));
    const basketWinner = majority(basketResults.filter((r: any) => r.ok).map((r: any) => ({
      provider: r.provider, value: { basketsHex: r.basketsHex, totalNavHex: r.totalNavHex },
      key: r.basketsHex + "|" + r.totalNavHex,
    })));
    if (basketWinner && basketWinner.providers.length >= 2) {
      try {
        const baskets = parseBasketSummaries(basketWinner.value.basketsHex);
        const totalNav = parseBlockEmission(basketWinner.value.totalNavHex);
        const source = { source_block_hash: blockHash, source_block_number: blockNumber };
        let taoswapReference: any = { status: "unavailable", source: "TaoSwap API · /v1/beta-baskets/subnets/" };
        try {
          // TaoSwap publishes the same network-wide beta-basket composition,
          // synced independently. Keep the 2-of-5 runtime consensus as source
          // of truth and record this as an independent cross-check only.
          const response = await fetch("https://api.taoswap.org/v1/beta-baskets/subnets/", {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(12000),
          });
          if (!response.ok) throw new Error("HTTP " + response.status +
            (response.headers.get("Retry-After") ? " Retry-After " + response.headers.get("Retry-After") : ""));
          const reference = await response.json();
          const referenceRows = Array.isArray(reference?.results) ? reference.results : [];
          if (!referenceRows.length) throw new Error("Réponse sans composition par subnet");
          const localByNetuid = new Map(baskets.subnet_aggregates.map((row: any) => [Number(row.netuid), Number(row.realizable_tao)]));
          const diffs: number[] = [];
          let matched = 0;
          for (const row of referenceRows) {
            const id = Number(row?.netuid);
            const value = Number(row?.realizable_tao);
            if (!Number.isInteger(id) || !Number.isFinite(value) || !localByNetuid.has(id)) continue;
            matched++;
            diffs.push(Math.abs(Number(localByNetuid.get(id)) - value));
          }
          taoswapReference = {
            status: "checked",
            source: "TaoSwap API · /v1/beta-baskets/subnets/",
            checked_at: new Date().toISOString(),
            as_of_block: reference?.meta?.as_of_block ?? null,
            total_nav_tao: reference?.meta?.total_nav_tao ?? null,
            reference_subnets: referenceRows.length,
            matched_subnets: matched,
            max_abs_difference_tao: diffs.length ? Math.max(...diffs) : null,
            comparison: "independent delayed index; informational, not used to overwrite 2-of-5 runtime values"
          };
        } catch (referenceError) {
          taoswapReference = {
            status: "unavailable",
            source: "TaoSwap API · /v1/beta-baskets/subnets/",
            error: String(referenceError).slice(0, 160)
          };
        }
        const rootPayload = {
          ...baskets, ...source, runtime_total_nav_rao: totalNav.toString(),
          runtime_total_nav_tao: Number(totalNav) / 1e9,
          nav_difference_tao: Number(totalNav) / 1e9 - baskets.total_realizable_nav_tao,
          taoswap_reference: taoswapReference,
        };
        await saveSnapshot(supabaseUrl, serviceKey, {
          dataset: "root_baskets", netuid: -1, block_number: blockNumber, block_hash: "latest",
          captured_at: now, providers: basketWinner.providers, provider_count: basketWinner.providers.length,
          payload: rootPayload,
        });
        const hotkeys = [...new Set(baskets.validators.map((validator: any) => validator.hotkey))];
        const hotkeyIndex = new Map(hotkeys.map((hotkey, index) => [hotkey, index]));
        const alpha_positions = baskets.validators.flatMap((validator: any) =>
          validator.holdings.map((holding: any) => [holding.netuid, hotkeyIndex.get(validator.hotkey), holding.alpha_rao])
        );
        const flowPayload = {
          ...source, hotkeys, alpha_positions, subnet_aggregates: baskets.subnet_aggregates,
          validator_count: baskets.validator_count, total_realizable_nav_tao: baskets.total_realizable_nav_tao,
        };
        await saveSnapshot(supabaseUrl, serviceKey, {
          dataset: "root_basket_flows", netuid: -1, block_number: blockNumber, block_hash: "latest",
          captured_at: now, providers: basketWinner.providers, provider_count: basketWinner.providers.length,
          payload: flowPayload,
        });
        try {
          if (await shouldCaptureRootBasketHistory(supabaseUrl, serviceKey)) {
            await saveSnapshot(supabaseUrl, serviceKey, {
              dataset: "root_basket_history", netuid: -1, block_number: blockNumber, block_hash: blockHash,
              captured_at: now, providers: basketWinner.providers, provider_count: basketWinner.providers.length,
              payload: flowPayload,
            });
            saved.push({ dataset: "root_basket_history", validators: baskets.validator_count, subnets: baskets.subnet_aggregates.length, providers: basketWinner.providers });
          }
        } catch (historyError) {
          errors.push("root_basket_history schedule: " + String(historyError).slice(0, 180));
        }
        saved.push({ dataset: "root_baskets", validators: baskets.validator_count, subnets: baskets.subnet_aggregates.length, alpha_positions: alpha_positions.length, providers: basketWinner.providers });
      } catch (error) { errors.push("root_baskets decode: " + String(error).slice(0, 180)); }
    } else errors.push("root_baskets: no 2-of-5 RPC agreement: " + JSON.stringify(basketResults.map((r: any) => ({ provider: r.provider, ok: r.ok, error: r.error || null, baskets_len: r.basketsHex?.length || 0, nav_len: r.totalNavHex?.length || 0, baskets_prefix: r.basketsHex?.slice(0, 40) || null, nav_prefix: r.totalNavHex?.slice(0, 40) || null }))));

    stage = "select subnet batch";
    const allNetuids = priceResult.rows.map((r: any) => r.netuid).filter((n: number) => n > 0);
    const testMode = body?.mode === "test";
    let selected: number[];
    if (testMode) selected = [51];
    else {
      const lastNetuid = await readLastNetuid(supabaseUrl, serviceKey);
      const lastIndex = lastNetuid === null ? -1 : allNetuids.indexOf(lastNetuid);
      const start = lastIndex < 0 ? 0 : (lastIndex + 1) % allNetuids.length;
      selected = Array.from({ length: Math.min(9, allNetuids.length) }, (_, i) => allNetuids[(start + i) % allNetuids.length]);
    }

    if (testMode || new Date().getUTCMinutes() < 15) {
      stage = "read all on-chain subnet dynamic info";
      const dynamicResults = await Promise.all(PROVIDERS.map(async (provider) => {
        try {
          const hex = String(await rpc(provider, "state_call", ["SubnetInfoRuntimeApi_get_all_dynamic_info", "0x", blockHash])).toLowerCase();
          return { provider: provider.name, hex, ok: true };
        } catch (error) {
          return { provider: provider.name, ok: false, error: String(error).slice(0, 180) };
        }
      }));
      const dynamicWinner = majority(dynamicResults.filter((r: any) => r.ok).map((r: any) => ({ provider: r.provider, value: r.hex, key: r.hex })));
      if (dynamicWinner && dynamicWinner.providers.length >= 2) {
        try {
          const dynamicRows = parseAllDynamicInfo(dynamicWinner.value);
          const rows = dynamicRows.map((payload) => ({
            dataset: "dynamic_info", netuid: payload.netuid, block_number: blockNumber, block_hash: "latest",
            captured_at: now, providers: dynamicWinner.providers, provider_count: dynamicWinner.providers.length,
            payload: { ...payload, source_block_hash: blockHash, source_block_number: blockNumber },
          }));
          await saveSnapshots(supabaseUrl, serviceKey, rows);
          saved.push({ dataset: "dynamic_info", rows: rows.length, providers: dynamicWinner.providers });
        } catch (error) { errors.push("dynamic_info all-subnets decode: " + String(error).slice(0, 180)); }
      } else errors.push("dynamic_info all-subnets: no 2-of-5 RPC agreement");
    }

    stage = "collect subnet emission weights";
    const providerRows = await Promise.all(PROVIDERS.map(async (provider) => {
      const rows = new Map<number, any>();
      for (const netuid of selected) {
        try {
          const value = await collectSubnet(provider, netuid, blockHash);
          rows.set(netuid, { provider: provider.name, ...value });
        } catch (error) {
          rows.set(netuid, { provider: provider.name, error: String(error).slice(0, 180) });
        }
      }
      return rows;
    }));
    const weightSnapshots: any[] = [];
    for (const netuid of selected) {
      const subnetRows = providerRows.map((rows) => rows.get(netuid)).filter((row) => row && !row.error);
      const weightsWinner = majority(subnetRows.filter((r) => r.weightsHex).map((r) => ({ provider: r.provider, value: r.weightsHex, key: r.weightsHex })));
      if (weightsWinner && weightsWinner.providers.length >= 2) {
        try {
          const payload = parseEmissionWeights(weightsWinner.value);
          if (payload && payload.netuid === netuid) {
            weightSnapshots.push({
              dataset: "emission_weights", netuid, block_number: blockNumber, block_hash: blockHash,
              captured_at: now, providers: weightsWinner.providers, provider_count: weightsWinner.providers.length, payload,
            });
            saved.push({ dataset: "emission_weights", netuid, providers: weightsWinner.providers, shares_percent: payload.shares_percent });
          }
        } catch (error) { errors.push("emission_weights SN" + netuid + ": " + String(error).slice(0, 150)); }
      } else errors.push("emission_weights SN" + netuid + ": no 2-of-5 RPC agreement");
    }
    await saveSnapshots(supabaseUrl, serviceKey, weightSnapshots);

    stage = "save RPC health";
    await saveSnapshot(supabaseUrl, serviceKey, {
      dataset: "rpc_health", netuid: -1, block_number: blockNumber, block_hash: blockHash,
      captured_at: now, providers: priceResult.providers, provider_count: priceResult.providers.length,
      payload: {
        providers: health.map((row: any) => ({ provider: row.provider, reachable: row.ok, head: row.head, error: row.error || null })),
        price_consensus: priceResult.health,
        selected_netuids: selected,
        saved_rows: saved.length,
        errors,
      },
    });

    return Response.json({
      ok: saved.some((row) => row.dataset === "alpha_prices"),
      captured_at: now, block_number: blockNumber, block_hash: blockHash,
      selected_netuids: selected, saved, errors, duration_ms: Date.now() - started,
    }, { status: saved.some((row) => row.dataset === "alpha_prices") ? 200 : 502 });
  } catch (error) {
    console.error("chain-indexer stage", stage, error);
    return Response.json({ error: "Chain indexer failed", stage, detail: String((error as any)?.stack || error).slice(0, 900), duration_ms: Date.now() - started }, { status: 502 });
  }
});
