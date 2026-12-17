const PROVIDERS = [
  { name: "opentensor", url: "https://entrypoint-finney.opentensor.ai" },
  { name: "blockmachine", url: "https://rpc.blockmachine.io" },
  { name: "onfinality", url: "https://bittensor-finney.api.onfinality.io/public" },
  { name: "opentensor-archive", url: "https://archive.chain.opentensor.ai" },
  { name: "kusanagi-archive", url: "https://archive.kusanagi.ventures" },
];
const MAX_BLOCKS_PER_RUN = 18; // Stay close to the 3-minute schedule and cap per-invocation RPC/DB work.
const JSON_HEADERS = { "Content-Type": "application/json" };
const EVENTS_KEY = "0x" + twox128("System") + twox128("Events");
const TIMESTAMP_KEY = "0x" + twox128("Timestamp") + twox128("Now");
let chainEventsCursorCache: { value: { blockNumber: number | null; specVersion: number | null; metadataKnown: boolean }; expiresAt: number } | null = null;
let chainEventsTokenCache: { value: string; expiresAt: number } | null = null;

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
function rpcHexNumber(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value;
  if (typeof value === "string" && /^0x[0-9a-f]+$/i.test(value)) return Number.parseInt(value.slice(2), 16);
  if (typeof value === "string" && /^\\d+$/.test(value)) return Number(value);
  throw new Error("Invalid RPC integer: " + String(value).slice(0, 40));
}
async function rpc(provider: any, method: string, params: unknown[] = []) {
  const response = await fetch(provider.url, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) throw new Error(provider.name + " HTTP " + response.status);
  const body = await response.json();
  if (body?.error) throw new Error(provider.name + " " + method + ": " + String(body.error.message || body.error.code));
  return body.result;
}
async function rpcBatch(provider: any, requests: any[]) {
  const response = await fetch(provider.url, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(requests),
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw new Error(provider.name + " batch HTTP " + response.status);
  const body = await response.json();
  if (!Array.isArray(body)) throw new Error(provider.name + " does not support JSON-RPC batches");
  const byId = new Map(body.map((item: any) => [item.id, item]));
  return requests.map((request) => {
    const item: any = byId.get(request.id);
    if (!item) throw new Error(provider.name + " batch omitted request " + request.id);
    if (item.error) throw new Error(provider.name + " " + request.method + ": " + String(item.error.message || item.error.code));
    return item.result;
  });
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

async function readCursor(url: string, serviceKey: string) {
  if (chainEventsCursorCache && chainEventsCursorCache.expiresAt > Date.now()) return chainEventsCursorCache.value;
  // Read the cursor and the latest runtime metadata status together.
  // This removes the separate 50-row metadata-version scan on every run.
  const query = new URLSearchParams({
    select: "block_number,spec_version:payload->spec_version,metadata_confidence:payload->metadata_confidence",
    // Decoder cleanup removes old raw rows after persisting compact activity.
    // Include that durable activity cursor so cleanup cannot make the collector
    // rewind and repeatedly re-ingest already-decoded blocks.
    dataset: "in.(chain_events,chain_activity)",
    order: "block_number.desc,captured_at.desc",
    limit: "1",
  });
  const response = await fetch(url + "/rest/v1/taozoom_chain_snapshots?" + query, {
    headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("Cursor read HTTP " + response.status);
  const rows = await response.json();
  const row = Array.isArray(rows) && rows.length ? rows[0] : null;
  const confidence = String(row?.metadata_confidence || "");
  const value = {
    blockNumber: row ? Number(row.block_number) : null,
    specVersion: row ? Number(row.spec_version) : null,
    metadataKnown: ["2-of-5", "single-archive-fallback", "known-version-cache"].includes(confidence),
  };
  if (!Number.isInteger(value.blockNumber)) value.blockNumber = null;
  if (!Number.isInteger(value.specVersion)) value.specVersion = null;
  chainEventsCursorCache = { value, expiresAt: Date.now() + 180_000 };
  return value;
}
async function readKnownMetadataVersions(url: string, serviceKey: string): Promise<Set<number>> {
  // Confirm metadata is still persisted; never trust a warm isolate cache after retention.
  const query = new URLSearchParams({
    select: "spec_version:payload->spec_version",
    dataset: "eq.chain_events",
    "payload->>metadata_hex": "not.is.null",
    order: "block_number.desc",
    limit: "1",
  });
  const response = await fetch(url + "/rest/v1/taozoom_chain_snapshots?" + query, {
    headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("Metadata version lookup HTTP " + response.status);
  const rows = await response.json();
  const versions = new Set<number>();
  for (const row of Array.isArray(rows) ? rows : []) {
    const version = Number(row?.spec_version);
    if (Number.isInteger(version)) versions.add(version);
  }
  return versions;
}
async function saveBlocks(url: string, serviceKey: string, rows: any[]) {
  if (!rows.length) return;
  const response = await fetch(url + "/rest/v1/taozoom_chain_snapshots?on_conflict=dataset,netuid,block_hash", {
    method: "POST",
    headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, ...JSON_HEADERS, Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Snapshot batch write HTTP " + response.status + ": " + (await response.text()).slice(0, 180));
}
function majority(values: { provider: string; value: any; key: string }[]) {
  const groups = new Map<string, { value: any; providers: string[] }>();
  for (const item of values) {
    const group = groups.get(item.key) || { value: item.value, providers: [] };
    group.providers.push(item.provider);
    groups.set(item.key, group);
  }
  return [...groups.values()].sort((a, b) => b.providers.length - a.providers.length)[0] || null;
}
function blockDataKey(data: any) {
  return JSON.stringify({ events: data.events, extrinsics: data.extrinsics, spec_version: data.spec_version, timestamp_hex: data.timestamp_hex });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const started = Date.now();
  const body = await req.json().catch(() => ({}));
  const token = typeof body?.token === "string" ? body.token : "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const serviceKey = secrets.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey || token.length < 32) return Response.json({ error: "Collector authentication unavailable" }, { status: 503 });

  try {
    if (!(await isValidCollectorToken(token))) return Response.json({ error: "Unauthorized" }, { status: 401 });

    const headResults = await Promise.all(PROVIDERS.map(async (provider) => {
      try {
        const hash = await rpc(provider, "chain_getFinalizedHead");
        const header = await rpc(provider, "chain_getHeader", [hash]);
        return { provider, hash: String(hash).toLowerCase(), height: rpcHexNumber(header.number), ok: true };
      } catch (error) {
        return { provider, hash: null, height: 0, ok: false, error: String(error).slice(0, 150) };
      }
    }));
    const liveHeads = headResults.filter((item: any) => item.ok);
    if (liveHeads.length < 2) throw new Error("Fewer than two finalized RPC heads available");
    // Use the second-highest finalized head: at least two independent RPCs
    // must have finalized a block before it becomes the indexing target. A single
    // lagging provider must not freeze the historical cursor for the whole network.
    const sortedFinalizedHeads = liveHeads.map((item: any) => item.height).sort((a: number, b: number) => b - a);
    const targetHead = sortedFinalizedHeads[1];
    const providerFinalizedHeads = new Map<string, number>(headResults.filter((item: any) => item.ok).map((item: any): [string, number] => [item.provider.name, item.height]));
    const chainState = await readCursor(supabaseUrl, serviceKey);
    const cursor = chainState.blockNumber;
    // The latest stored block records whether its runtime already has verified metadata.
    // A runtime upgrade triggers the existing multi-provider metadata quorum below.
    const knownMetadataVersions = await readKnownMetadataVersions(supabaseUrl, serviceKey);
    let latestProcessedSpecVersion = chainState.specVersion;
    let latestProcessedMetadataKnown = Number.isInteger(chainState.specVersion) &&
      knownMetadataVersions.has(chainState.specVersion as number);
    const start = cursor === null ? Math.max(1, targetHead - MAX_BLOCKS_PER_RUN + 1) : cursor + 1;
    const end = Math.min(targetHead, start + MAX_BLOCKS_PER_RUN - 1);
    if (start > end) {
      return Response.json({ ok: true, status: "caught_up", finalized_head: targetHead, cursor, blocks_saved: 0, duration_ms: Date.now() - started });
    }

    const range = Array.from({ length: end - start + 1 }, (_, index) => start + index);
    const hashResponses = await Promise.all(PROVIDERS.map(async (provider) => {
      try {
        const eligibleHeights = range.filter((height) => (providerFinalizedHeads.get(provider.name) ?? 0) >= height);
        const hashesByHeight = new Map<number, string>();
        // Do not let a provider vote on a block above its own finalized head.
        // Keep JSON-RPC batches small for public nodes.
        for (let offset = 0; offset < eligibleHeights.length; offset += 12) {
          const chunk = eligibleHeights.slice(offset, offset + 12);
          const requests = chunk.map((height, index) => ({ jsonrpc: "2.0", id: index + 1, method: "chain_getBlockHash", params: [height] }));
          const hashes = await rpcBatch(provider, requests);
          chunk.forEach((height, index) => hashesByHeight.set(height, String(hashes[index]).toLowerCase()));
        }
        return { provider, hashes: hashesByHeight, ok: true };
      } catch (error) {
        return { provider, hashes: new Map<number, string>(), ok: false, error: String(error).slice(0, 160) };
      }
    }));

    const saved: any[] = [];
    const pendingRows: any[] = [];
    const pendingHeights: number[] = [];
    const failures: string[] = [];
    for (let i = 0; i < range.length; i++) {
      const height = range[i];
      const hashConsensus = majority(hashResponses.filter((r: any) => r.ok && r.hashes.has(height)).map((r: any) => ({
        provider: r.provider.name, value: r.hashes.get(height), key: r.hashes.get(height),
      })).filter((r: any) => typeof r.key === "string" && /^0x[0-9a-f]{64}$/.test(r.key)));
      if (!hashConsensus || hashConsensus.providers.length < 2) {
        failures.push("No 2-of-5 finalized block-hash agreement at " + height + ": " + JSON.stringify(hashResponses.map((r: any) => ({ provider: r.provider.name, finalized_head: providerFinalizedHeads.get(r.provider.name) ?? null, ok: r.ok, hash: r.hashes?.get(height) ?? null, error: r.error || null }))));
        break;
      }
      const blockHash = hashConsensus.value;
      const reads = await Promise.all(PROVIDERS.map(async (provider) => {
        try {
          const requests = [
            { jsonrpc: "2.0", id: 1, method: "state_getStorage", params: [EVENTS_KEY, blockHash] },
            { jsonrpc: "2.0", id: 2, method: "chain_getBlock", params: [blockHash] },
            { jsonrpc: "2.0", id: 3, method: "state_getRuntimeVersion", params: [blockHash] },
            { jsonrpc: "2.0", id: 4, method: "state_getStorage", params: [TIMESTAMP_KEY, blockHash] },
          ];
          const [events, block, runtime, timestamp] = await rpcBatch(provider, requests);
          if (typeof events !== "string" || !block?.block || !Array.isArray(block.block.extrinsics) || !runtime?.specVersion) throw new Error("Incomplete block event payload");
          const value = {
            events: events.toLowerCase(),
            extrinsics: block.block.extrinsics.map((ext: string) => String(ext).toLowerCase()),
            spec_version: rpcHexNumber(runtime.specVersion),
            timestamp_hex: typeof timestamp === "string" ? timestamp.toLowerCase() : null,
          };
          return { provider: provider.name, value, key: blockDataKey(value), ok: true };
        } catch (error) {
          return { provider: provider.name, ok: false, error: String(error).slice(0, 160) };
        }
      }));
      let winner = majority(reads.filter((r: any) => r.ok).map((r: any) => ({ provider: r.provider, value: r.value, key: r.key })));
      let eventDataConfidence = "2-of-5";
      if (!winner || winner.providers.length < 2) {
        const successfulReads = reads.filter((r: any) => r.ok);
        const prunedReads = reads.filter((r: any) => !r.ok && /UnknownBlock|State already discarded|pruned|HTTP 429/i.test(String(r.error || "")));
        // Preserve 2-of-5 block-hash consensus. For historical state only, allow
        // one explicit archive source when the other providers are pruned/rate-limited.
        if (successfulReads.length === 1 &&
            ["onfinality", "opentensor-archive", "kusanagi-archive"].includes(successfulReads[0].provider) &&
            prunedReads.length >= 2) {
          winner = { value: successfulReads[0].value, providers: [successfulReads[0].provider] };
          eventDataConfidence = "single-archive-fallback";
        }
      }
      if (!winner || (winner.providers.length < 2 && eventDataConfidence !== "single-archive-fallback")) {
        failures.push("No 2-of-5 event-data agreement at block " + height + ": " + JSON.stringify(reads.map((r: any) => ({
          provider: r.provider, ok: r.ok, error: r.error || null,
          events_chars: r.value?.events?.length ?? null,
          extrinsics_count: r.value?.extrinsics?.length ?? null,
          spec_version: r.value?.spec_version ?? null,
          timestamp_hex: r.value?.timestamp_hex ?? null,
          key_prefix: r.key?.slice(0, 100) ?? null
        }))));
        break;
      }
      let metadataHex: string | null = null;
      let metadataProviders: string[] = [];
      let metadataConfidence = knownMetadataVersions.has(winner.value.spec_version) ? "known-version-cache" : "unavailable";
      if (!knownMetadataVersions.has(winner.value.spec_version)) {
        const metadataReads = await Promise.all(PROVIDERS.map(async (provider) => {
          try {
            const value = await rpc(provider, "state_getMetadata", [blockHash]);
            if (typeof value !== "string" || !/^0x[0-9a-f]+$/i.test(value)) throw new Error("Invalid metadata response");
            return { provider: provider.name, value: value.toLowerCase(), key: value.toLowerCase(), ok: true };
          } catch (error) {
            return { provider: provider.name, ok: false, error: String(error).slice(0, 160) };
          }
        }));
        const metadataCandidates = metadataReads.filter((r: any) => r.ok) as { provider: string; value: string; key: string; ok: boolean }[];
        const metadataWinner = majority(metadataCandidates);
        if (metadataWinner && metadataWinner.providers.length >= 2) {
          metadataHex = metadataWinner.value;
          metadataProviders = metadataWinner.providers;
          metadataConfidence = "2-of-5";
        } else {
          const prunedMetadataReads = metadataReads.filter((r: any) => !r.ok && /UnknownBlock|State already discarded|pruned|HTTP 429/i.test(String(r.error || "")));
          if (metadataCandidates.length === 1 &&
              ["onfinality", "opentensor-archive", "kusanagi-archive"].includes(metadataCandidates[0].provider) &&
              prunedMetadataReads.length >= 2) {
            metadataHex = metadataCandidates[0].value;
            metadataProviders = [metadataCandidates[0].provider];
            metadataConfidence = "single-archive-fallback";
          }
        }
        if (metadataHex) {
          knownMetadataVersions.add(winner.value.spec_version);
        }
      }
      latestProcessedSpecVersion = winner.value.spec_version;
      latestProcessedMetadataKnown = knownMetadataVersions.has(winner.value.spec_version);
      pendingRows.push({
        dataset: "chain_events",
        netuid: -1,
        block_number: height,
        block_hash: blockHash,
        captured_at: new Date().toISOString(),
        providers: winner.providers,
        provider_count: winner.providers.length,
        payload: {
          block_number: height,
          block_hash: blockHash,
          spec_version: winner.value.spec_version,
          timestamp_hex: winner.value.timestamp_hex,
          events_hex: winner.value.events,
          extrinsics_hex: winner.value.extrinsics,
          metadata_hex: metadataHex,
          metadata_providers: metadataProviders,
          data_confidence: eventDataConfidence,
          metadata_confidence: metadataConfidence,
          event_encoding: "SCALE System.Events; decode with metadata_hex for spec_version",
        },
      });
      pendingHeights.push(height);
      if (pendingRows.length >= 5) {
        await saveBlocks(supabaseUrl, serviceKey, pendingRows);
        saved.push(...pendingHeights);
        pendingRows.length = 0;
        pendingHeights.length = 0;
      }
    }

    if (pendingRows.length) {
      await saveBlocks(supabaseUrl, serviceKey, pendingRows);
      saved.push(...pendingHeights);
    }

    if (saved.length) {
      chainEventsCursorCache = {
        value: {
          blockNumber: saved[saved.length - 1],
          specVersion: latestProcessedSpecVersion,
          metadataKnown: latestProcessedMetadataKnown,
        },
        expiresAt: Date.now() + 180_000,
      };
    }

    return Response.json({
      ok: saved.length > 0,
      status: saved.length === range.length ? "complete" : saved.length ? "partial" : "failed",
      finalized_head: targetHead,
      finalized_head_quorum: "2-of-5 (second-highest reachable finalized head)",
      previous_cursor: cursor,
      first_block: saved[0] ?? null,
      last_block: saved[saved.length - 1] ?? null,
      blocks_saved: saved.length,
      consensus: "2-of-5 finalized block hashes and raw event/extrinsic data",
      failures,
      provider_heads: headResults.map((item: any) => ({ provider: item.provider.name, height: item.height, reachable: item.ok })),
      duration_ms: Date.now() - started,
    }, { status: saved.length ? 200 : 502 });
  } catch (error) {
    console.error("chain-events collector failed", error);
    return Response.json({ error: "Chain events collection failed", detail: String(error).slice(0, 600), duration_ms: Date.now() - started }, { status: 502 });
  }
});
