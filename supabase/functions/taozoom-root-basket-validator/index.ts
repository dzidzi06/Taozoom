import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};
const json = (body: unknown, status = 200, extra: Record<string,string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", ...extra } });
const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
let snapshotCache: any = null;
let snapshotExpiresAt = 0;
let snapshotPromise: Promise<any> | null = null;

function normalizeHotkey(value: string) {
  const address = String(value || "").trim();
  const hex = address.toLowerCase();
  if (/^0x[0-9a-f]{64}$/.test(hex)) return hex.slice(2);
  if (/^[0-9a-f]{64}$/.test(hex)) return hex;
  // Base58 is case-sensitive: preserve the original SS58 string.
  if (address.length < 40 || address.length > 60) return null;
  let number = 0n;
  for (const char of address) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) return null;
    number = number * 58n + BigInt(digit);
  }
  const bytes: number[] = [];
  while (number > 0n) {
    bytes.unshift(Number(number & 255n));
    number >>= 8n;
  }
  for (let i = 0; i < address.length && address[i] === "1"; i++) bytes.unshift(0);
  if (bytes.length !== 35 || bytes[0] !== 42) return null;
  return bytes.slice(1, 33).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function latestSnapshot(baseUrl: string, serviceKey: string) {
  if (snapshotCache && snapshotExpiresAt > Date.now()) return snapshotCache;
  if (snapshotPromise) return await snapshotPromise;
  snapshotPromise = (async () => {
    const q = new URLSearchParams({
      select: "payload,captured_at,block_number,provider_count",
      dataset: "eq.root_baskets",
      netuid: "eq.-1",
      order: "block_number.desc",
      limit: "1",
    });
    const response = await fetch(baseUrl + "/rest/v1/taozoom_chain_snapshots?" + q, {
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("snapshot_http_" + response.status);
    const rows = await response.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || Number(row.provider_count) < 2 || !Array.isArray(row.payload?.validators)) {
      throw new Error("verified_root_basket_snapshot_unavailable");
    }
    snapshotCache = row;
    snapshotExpiresAt = Date.now() + 30_000;
    return row;
  })();
  try {
    return await snapshotPromise;
  } finally {
    snapshotPromise = null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const publicKey = keys.default;
    if (!publicKey || req.headers.get("apikey") !== publicKey) return json({ error: "unauthorized" }, 401);
    const rawHotkey = new URL(req.url).searchParams.get("hotkey") || "";
    const target = normalizeHotkey(rawHotkey);
    if (!target) return json({ error: "invalid_bittensor_hotkey" }, 400);
    const baseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!baseUrl || !serviceKey) return json({ error: "root_basket_storage_unavailable" }, 503);
    const snapshot = await latestSnapshot(baseUrl, serviceKey);
    const validator = snapshot.payload.validators.find((item: any) => normalizeHotkey(item?.hotkey || "") === target);
    if (!validator) {
      return json({ ok: false, error: "validator_not_in_latest_snapshot", block_number: snapshot.block_number, provider_count: snapshot.provider_count }, 404);
    }
    const holdings = Array.isArray(validator.holdings) ? validator.holdings : [];
    return json({
      ok: true,
      hotkey: validator.hotkey,
      block_number: snapshot.block_number,
      captured_at: snapshot.captured_at,
      provider_count: snapshot.provider_count,
      holding_count: holdings.length,
      holdings,
    }, 200, { "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=60" });
  } catch (error) {
    console.error("root basket validator lookup failed", error);
    return json({ error: "root_basket_lookup_failed", detail: String(error).slice(0, 180) }, 503);
  }
});
