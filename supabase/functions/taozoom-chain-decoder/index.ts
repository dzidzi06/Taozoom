// Deno type-checked by .github/workflows/chain-activity.yml
import { Metadata, TypeRegistry } from "npm:@polkadot/types@17.0.2";

const JSON_HEADERS = { "Content-Type": "application/json" };
const MAX_BLOCKS_PER_RUN = 40; // Smaller batches reduce Edge compute pressure while preserving 20 blocks/minute throughput.
let activityCursorCache: { value: number | null; expiresAt: number } | null = null;
let chainDecoderTokenCache: { value: string; expiresAt: number } | null = null;
// Runtime metadata is immutable for a spec_version. Keep it in the warm
// Edge isolate so scheduled decoder runs do not repeatedly call a paid/blocked
// Vercel route or transfer the same large metadata blob from PostgREST.
const runtimeMetadataCache = new Map<number, { value: string; expiresAt: number }>();
const RUNTIME_METADATA_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function category(section: string, method: string) {
  const name = section + "." + method;
  if (name === "balances.Transfer") return "tao_transfer";
  if (name === "balances.Burned") return "tao_burn";
  if (name === "transactionPayment.TransactionFeePaid") return "transaction_fee";
  if (section === "swap") return "swap";
  if (section !== "subtensorModule") return "other";
  if (method === "StakeAdded") return "stake_buy";
  if (method === "AutoStakeAdded") return "emission_auto_stake";
  if (method === "StakeRemoved") return "stake_sell";
  if (method === "GammaSpent") return "gamma_spend";
  if (/Basket/.test(method)) return "root_basket";
  if (/SubnetOwner|NetworkAdded|NetworkRemoved|SubnetIdentity/.test(method)) return "subnet_owner_or_identity";
  if (/Burn|Emission/.test(method)) return "emission_or_burn";
  if (/Stake|Swap/.test(method)) return "stake_or_swap";
  return "other";
}

function isRelevant(section: string, method: string) {
  if (section === "balances" && ["Transfer", "Burned"].includes(method)) return true;
  if (section === "transactionPayment" && method === "TransactionFeePaid") return true;
  if (section === "swap") return true;
  if (section !== "subtensorModule") return false;
  return /StakeAdded|StakeRemoved|AutoStakeAdded|StakeMoved|StakeTransferred|GammaSpent|Basket|SubnetOwner|NetworkAdded|NetworkRemoved|SubnetIdentity|AlphaSwapped|Burn|Emission|LeaseDividend/.test(method);
}

function phaseExtrinsicIndex(phase: any): number | null {
  try { return phase?.isApplyExtrinsic ? phase.asApplyExtrinsic.toNumber() : null; }
  catch { return null; }
}

function timestampMs(hex: string | null) {
  if (!hex || !/^0x[0-9a-f]{16}$/i.test(hex)) return null;
  const bytes = hexBytes(hex);
  let value = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) value = (value << 8n) | BigInt(bytes[i]);
  return Number(value);
}

function hexBytes(hex: string) {
  if (!/^0x(?:[0-9a-f]{2})*$/i.test(hex)) throw new Error("Invalid SCALE hex");
  return Array.from({ length: (hex.length - 2) / 2 }, (_, i) => parseInt(hex.slice(2 + i * 2, 4 + i * 2), 16));
}

function netuidFromArgs(args: any, typeDef: any[], argsList: any[]) {
  if (args && typeof args === "object") {
    for (const key of ["netuid", "subnet_id", "origin_netuid", "destination_netuid"]) {
      const value = Number(args[key]);
      if (args[key] !== undefined && Number.isInteger(value) && value >= 0 && value <= 65535) return value;
    }
    if (args.netuid_index !== undefined) {
      const value = Number(args.netuid_index);
      if (Number.isInteger(value) && value >= 0) return value % 4096;
    }
  }
  for (let i = 0; i < (typeDef || []).length; i++) {
    const root = String(typeDef[i]?.lookupNameRoot || "");
    if (/NetUidStorageIndex/.test(root)) {
      const value = Number(argsList[i]);
      if (Number.isInteger(value) && value >= 0) return value % 4096;
    }
    if (/NetUid$/.test(root)) {
      const value = Number(argsList[i]);
      if (Number.isInteger(value) && value >= 0 && value <= 65535) return value;
    }
  }
  return null;
}
function typedAmount(argsList: any[], typeDef: any[], pattern: RegExp) {
  const index = (typeDef || []).findIndex((field: any) => pattern.test(String(field?.lookupNameRoot || "") + " " + String(field?.typeName || "")));
  return index >= 0 ? argsList[index] ?? null : null;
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

async function readCursor(url: string, key: string): Promise<number | null> {
  if (activityCursorCache && activityCursorCache.expiresAt > Date.now()) return activityCursorCache.value;
  const q = new URLSearchParams({ select: "block_number", dataset: "eq.chain_activity", order: "block_number.desc", limit: "1" });
  const response = await fetch(url + "/rest/v1/taozoom_chain_snapshots?" + q, {
    headers: { apikey: key, Authorization: "Bearer " + key }, signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) throw new Error("Activity cursor read HTTP " + response.status);
  const rows = await response.json();
  const value = Array.isArray(rows) && rows.length ? Number(rows[0].block_number) : null;
  activityCursorCache = { value, expiresAt: Date.now() + 180_000 };
  return value;
}

async function readPending(url: string, key: string, cursor: number | null) {
  const q = new URLSearchParams({ select: "block_number,block_hash,provider_count,providers,spec_version:payload->>spec_version,events_hex:payload->>events_hex,timestamp_hex:payload->>timestamp_hex,metadata_hex:payload->>metadata_hex,event_metadata_hex:payload->>event_metadata_hex", dataset: "eq.chain_events", order: "block_number.asc", limit: String(MAX_BLOCKS_PER_RUN) });
  if (cursor !== null) q.set("block_number", "gt." + cursor);
  const response = await fetch(url + "/rest/v1/taozoom_chain_snapshots?" + q, {
    headers: { apikey: key, Authorization: "Bearer " + key }, signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) throw new Error("Pending raw blocks read HTTP " + response.status);
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}

async function readMetadata(url: string, key: string, versions: number[]) {
  const map = new Map<number, string>();
  const missing = [...new Set(versions)].filter((version) => {
    const cached = runtimeMetadataCache.get(version);
    if (cached && cached.expiresAt > Date.now()) {
      map.set(version, cached.value);
      return false;
    }
    if (cached) runtimeMetadataCache.delete(version);
    return true;
  });

  // Supabase remains the source of truth. Avoid the Vercel API route here:
  // production logs showed repeated HTTP 402 responses from that route, which
  // only added a failed request before the exact same PostgREST fallback.
  await Promise.all(missing.map(async (version) => {
    const q = new URLSearchParams({
      select: "metadata_hex:payload->>metadata_hex",
      dataset: "eq.chain_events",
      "payload->>spec_version": "eq." + String(version),
      "payload->>metadata_hex": "not.is.null",
      order: "block_number.desc",
      limit: "1",
    });
    const response = await fetch(url + "/rest/v1/taozoom_chain_snapshots?" + q, {
      headers: { apikey: key, Authorization: "Bearer " + key },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error("Runtime metadata lookup HTTP " + response.status + " for spec version " + version);
    const rows = await response.json();
    const hex = Array.isArray(rows) && rows.length ? rows[0]?.metadata_hex : null;
    if (typeof hex !== "string" || !/^0x[0-9a-f]+$/i.test(hex)) {
      throw new Error("Runtime metadata missing or invalid for spec version " + version);
    }
    runtimeMetadataCache.set(version, { value: hex, expiresAt: Date.now() + RUNTIME_METADATA_CACHE_TTL_MS });
    map.set(version, hex);
  }));
  return map;
}

async function saveActivities(url: string, key: string, rows: any[]) {
  if (!rows.length) return;
  const response = await fetch(url + "/rest/v1/taozoom_chain_snapshots?on_conflict=dataset,netuid,block_hash", {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, ...JSON_HEADERS, Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Activity batch write HTTP " + response.status + ": " + (await response.text()).slice(0, 180));
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const started = Date.now();
  const body = await req.json().catch(() => ({}));
  const token = typeof body?.token === "string" ? body.token : "";
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const key = secrets.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key || token.length < 32) return Response.json({ error: "Collector authentication unavailable" }, { status: 503 });

  try {
    if (!(await isValidCollectorToken(token))) return Response.json({ error: "Unauthorized" }, { status: 401 });
    let cursor: number | null;
    try { cursor = await readCursor(url, key); }
    catch (error) { throw new Error("readCursor: " + String(error)); }
    let blocks: any[];
    try { blocks = await readPending(url, key, cursor); }
    catch (error) { throw new Error("readPending: " + String(error)); }
    const embeddedMetadata = new Map<number, string>();
    for (const row of blocks) {
      const version = Number(row?.spec_version);
      const hex = row?.metadata_hex;
      if (Number.isInteger(version) && typeof hex === "string" && hex.startsWith("0x")) {
        embeddedMetadata.set(version, hex);
      }
    }
    const versionsNeedingMetadata = [...new Set(blocks
      .map((row: any) => Number(row?.spec_version))
      .filter((version: number) => Number.isInteger(version) && !embeddedMetadata.has(version)))];
    const metadataByVersion = await readMetadata(url, key, versionsNeedingMetadata);
    for (const [version, hex] of embeddedMetadata) metadataByVersion.set(version, hex);

    if (!blocks.length) return Response.json({ ok: true, status: "caught_up", cursor, blocks_decoded: 0, duration_ms: Date.now() - started });

    const registries = new Map<number, TypeRegistry>();
    const decodedBlocks: number[] = [];
    const pendingRows: any[] = [];
    const pendingBlocks: number[] = [];
    const failures: string[] = [];
    let totalRelevantEvents = 0;

    for (const row of blocks) {
      const payload = row;
      const version = Number(payload?.spec_version);
      let metadataHex = typeof payload?.event_metadata_hex === "string" ? payload.event_metadata_hex : typeof payload?.metadata_hex === "string" ? payload.metadata_hex : metadataByVersion.get(version) || null;
      if (!metadataHex) {
        failures.push("Missing runtime metadata for spec version " + version + " at block " + row.block_number);
        break;
      }
      let registry = registries.get(version);
      if (!registry) {
        registry = new TypeRegistry();
        const metadata = new Metadata(registry, metadataHex);
        registry.setMetadata(metadata);
        registries.set(version, registry);
      }

      try {
        const rawEvents = registry.createType("Vec<FrameSystemEventRecord>", payload.events_hex);
        // Store only compact aggregates. Full event arguments and extrinsics are intentionally not persisted or read by
        // TaoZoom's UI; owner history uses the block coverage and timestamp retained below.
        const counts: Record<string, number> = {};
        let relevantEventCount = 0;
        for (let index = 0; index < rawEvents.length; index++) {
          const record: any = rawEvents[index];
          const event = record.event;
          const section = String(event.section);
          const method = String(event.method);
          if (!isRelevant(section, method)) continue;
          const kind = category(section, method);
          counts[kind] = (counts[kind] || 0) + 1;
          relevantEventCount++;
        }

        totalRelevantEvents += relevantEventCount;
        pendingRows.push({
          dataset: "chain_activity",
          netuid: -1,
          block_number: Number(row.block_number),
          block_hash: row.block_hash,
          captured_at: new Date().toISOString(),
          providers: row.providers || [],
          provider_count: row.provider_count || 0,
          payload: {
            block_number: Number(row.block_number),
            block_hash: row.block_hash,
            spec_version: version,
            timestamp_ms: timestampMs(payload.timestamp_hex),
            total_event_count: rawEvents.length,
            relevant_event_count: relevantEventCount,
            counts,
          },
        });
        pendingBlocks.push(Number(row.block_number));
        if (pendingRows.length >= 10) {
          await saveActivities(url, key, pendingRows);
          decodedBlocks.push(...pendingBlocks);
          pendingRows.length = 0;
          pendingBlocks.length = 0;
        }
      } catch (error) {
        // A failed batch write must escape to the outer handler; retrying it below
        // would duplicate a costly database request after a statement timeout.
        if (pendingRows.length >= 10) throw error;
        failures.push("Decode block " + row.block_number + ": " + String(error).slice(0, 700));
        break;
      }
    }

    if (pendingRows.length) {
      await saveActivities(url, key, pendingRows);
      decodedBlocks.push(...pendingBlocks);
    }

    if (decodedBlocks.length) {
      activityCursorCache = { value: decodedBlocks[decodedBlocks.length - 1], expiresAt: Date.now() + 180_000 };
      // Delete already-decoded raw rows only after forward progress. The partial
      // chain-events block index keeps this bounded; idle decoder ticks do no writes.
      const safeThroughBlock = Math.max(0, decodedBlocks[decodedBlocks.length - 1] - 5);
      const cleanupEvents = await fetch(
        url + "/rest/v1/taozoom_chain_snapshots?dataset=eq.chain_events&block_number=lte." + safeThroughBlock + "&payload->>metadata_hex=is.null",
        { method: "DELETE", headers: { apikey: key, Authorization: "Bearer " + key, Prefer: "return=minimal" }, signal: AbortSignal.timeout(8000) },
      );
      if (!cleanupEvents.ok) failures.push("Raw event cleanup HTTP " + cleanupEvents.status);
    }

    return Response.json({
      ok: decodedBlocks.length > 0,
      status: decodedBlocks.length === blocks.length ? "complete" : decodedBlocks.length ? "partial" : "failed",
      previous_cursor: cursor,
      first_block: decodedBlocks[0] ?? null,
      last_block: decodedBlocks[decodedBlocks.length - 1] ?? null,
      blocks_decoded: decodedBlocks.length,
      relevant_events: totalRelevantEvents,
      failures,
      duration_ms: Date.now() - started,
    }, { status: decodedBlocks.length ? 200 : 502 });
  } catch (error) {
    console.error("chain activity decoder failed", error);
    return Response.json({ error: "Chain activity decoding failed", detail: String(error).slice(0, 700), duration_ms: Date.now() - started }, { status: 502 });
  }
});
