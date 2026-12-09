import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const SUPABASE_URL = (process.env.SUPABASE_URL || "https://pathzbfbsgztwgdhkvxp.supabase.co").replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PAGE_SIZE = 1000;
const OUT = ".backup-output";

if (!SERVICE_KEY || SERVICE_KEY.length < 40) {
  throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY GitHub Actions secret.");
}

async function request(path, range) {
  const headers = {
    apikey: SERVICE_KEY,
    Authorization: "Bearer " + SERVICE_KEY,
    Accept: "application/json",
    Prefer: "count=exact",
  };
  if (range) {
    headers["Range-Unit"] = "items";
    headers.Range = range;
  }
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    headers,
    signal: AbortSignal.timeout(30000),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error("Supabase REST " + response.status + " for " + path + ": " + body.slice(0, 300));
  }
  try {
    return body ? JSON.parse(body) : [];
  } catch {
    throw new Error("Invalid JSON returned for " + path);
  }
}

async function readAll(path) {
  const all = [];
  for (let offset = 0; offset < 100000; offset += PAGE_SIZE) {
    const rows = await request(path, offset + "-" + (offset + PAGE_SIZE - 1));
    if (!Array.isArray(rows)) throw new Error("Expected an array for " + path);
    all.push(...rows);
    if (rows.length < PAGE_SIZE) return all;
  }
  throw new Error("Pagination safety limit reached for " + path);
}

async function save(name, value) {
  const content = JSON.stringify(value, null, 2) + "\n";
  await writeFile(join(OUT, name), content, "utf8");
  return { records: Array.isArray(value) ? value.length : 1, bytes: Buffer.byteLength(content) };
}

function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== "object") return value;
  const clean = {};
  for (const [key, item] of Object.entries(value)) {
    if (/secret|token|password|credential|private|api.?key|service.?role|authorization/i.test(key)) continue;
    clean[key] = sanitize(item);
  }
  return clean;
}

await mkdir(OUT, { recursive: true });

const exports = [
  ["health-current.json", () => readAll("taozoom_health_current?select=*&order=netuid.asc,indicator.asc")],
  ["health-history-recent-1000.json", () => request("taozoom_health_history?select=*&order=id.desc&limit=1000")],
  ["collector-runs-recent-100.json", () => request("taozoom_collector_runs?select=*&order=id.desc&limit=100")],
  ["owner-capture-cache.json", () => readAll("taozoom_owner_capture_cache?select=*&order=netuid.asc")],
  ["owner-identity-history.json", () => readAll("taozoom_owner_identity_history?select=*&order=id.asc")],
  ["social-account-map.json", () => readAll("taozoom_social_account_map?select=*&order=netuid.asc")],
  ["taoswap-subnet-details.json", () => readAll("taozoom_subnet_details?select=*&order=netuid.asc")],
  ["chain-snapshots-latest.json", () => readAll("taozoom_backup_chain_latest?select=*&order=dataset.asc,netuid.asc")],
];

const manifest = {
  project_ref: "pathzbfbsgztwgdhkvxp",
  generated_at: new Date().toISOString(),
  kind: "Automated recovery checkpoint; not a full database dump",
  retention_days: 30,
  recovery_windows: { market_snapshots_days: 30, chain_snapshots_days: 7 },
  files: {},
  included: {},
  excluded: [
    "Complete health history, collector run history and chain snapshot history",
    "Supabase Auth users, Storage binary contents and Vault secrets",
    "Vercel environment variable values and Edge Function secrets",
  ],
};

for (const [name, load] of exports) {
  const rows = await load();
  if (!Array.isArray(rows)) throw new Error("Backup query did not return an array: " + name);
  const stats = await save(name, rows);
  manifest.files[name] = { ...stats, verified: true };
  manifest.included[name.replace(/\.json$/, "")] = stats.records;
  process.stdout.write(name + ": " + stats.records + " lignes\n");
}

const stateRows = await request(
  "taozoom_collector_state?key=in.(subnet_cursor,market_snapshot_collector,taoswap_detail_cursor)&select=key,value,updated_at&order=key.asc",
);
const safeState = Array.isArray(stateRows)
  ? stateRows.map((row) => ({ ...row, value: sanitize(row.value) }))
  : [];
const stateStats = await save("collector-state-sanitized.json", safeState);
manifest.files["collector-state-sanitized.json"] = { ...stateStats, verified: true };
manifest.included.collector_state_sanitized = stateStats.records;

const marketCutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
const marketRows = await readAll(
  "taozoom_market_snapshots?select=*&captured_at=gte." + encodeURIComponent(marketCutoff) +
  "&order=captured_at.asc",
);
const marketDatasets = [...new Set(marketRows.map((row) => row.dataset))];
if (marketDatasets.length < 6) {
  throw new Error("Expected six market datasets in the 30-day window; only found " + marketDatasets.length);
}
const marketStats = await save("market-snapshots-30d.json", marketRows);
manifest.files["market-snapshots-30d.json"] = { ...marketStats, verified: true, datasets: marketDatasets };
manifest.included.market_snapshots_30d = marketStats.records;

const chainCutoff = new Date(Date.now() - 7 * 86400_000).toISOString();
const chainRows = await readAll(
  "taozoom_chain_snapshots?select=dataset,netuid,block_number,block_hash,captured_at,providers,provider_count,payload&captured_at=gte." +
  encodeURIComponent(chainCutoff) + "&order=captured_at.asc",
);
const chainDatasets = [...new Set(chainRows.map((row) => row.dataset))];
if (!chainRows.length || !chainDatasets.includes("chain_activity") || !chainDatasets.includes("chain_events")) {
  throw new Error("Recent chain recovery export is incomplete: " + chainDatasets.join(", "));
}
const chainStats = await save("chain-snapshots-7d.json", chainRows);
manifest.files["chain-snapshots-7d.json"] = { ...chainStats, verified: true, datasets: chainDatasets };
manifest.included.chain_snapshots_7d = chainStats.records;

manifest.generated_at = new Date().toISOString();
await save("manifest.json", manifest);
process.stdout.write("Checkpoint terminé : " + Object.values(manifest.included).reduce((a, b) => a + b, 0) + " enregistrements.\n");
