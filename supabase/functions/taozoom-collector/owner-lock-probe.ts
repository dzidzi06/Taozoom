// Read-only live probe for the owner lock health collector.
// Usage: deno run --allow-net owner-lock-probe.ts [netuid]
import { ApiPromise, WsProvider } from "npm:@polkadot/api@17.0.2";

const netuid = Number(Deno.args[0] ?? "46");
if (!Number.isInteger(netuid) || netuid < 1 || netuid > 999) {
  throw new Error("Provide a valid non-root netuid");
}

const provider = new WsProvider("wss://entrypoint-finney.opentensor.ai:443");
let api: any;
try {
  api = await ApiPromise.create({ provider, noInitWarn: true });
  const q: any = api.query?.subtensorModule;
  for (const key of ["subnetOwner", "ownerCutAutoLockEnabled", "decayingLock", "lock"]) {
    if (!q?.[key]) throw new Error("Runtime storage missing: " + key);
  }

  const [ownerCodec, autoCodec, header] = await Promise.all([
    q.subnetOwner(netuid),
    q.ownerCutAutoLockEnabled(netuid),
    api.rpc.chain.getHeader()
  ]);
  const ownerColdkey = ownerCodec.toString();
  if (!/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerColdkey) || /^0x0{64}$/i.test(ownerCodec.toHex())) {
    throw new Error("SubnetOwner is empty or invalid");
  }

  const [decayingCodec, lockEntries] = await Promise.all([
    q.decayingLock(ownerColdkey, netuid),
    q.lock.entries(ownerColdkey, netuid)
  ]);
  const autoLock = autoCodec.toJSON() === true;
  const decaying = decayingCodec.isSome ? decayingCodec.unwrap().toJSON() !== false : true;
  const lockStateSamples = lockEntries.slice(0, 3).map(([, state]: any) => state.toJSON());
  let lockedRao = 0n;
  for (const [, state] of lockEntries) {
    const decoded = state?.toJSON?.() ?? {};
    const mass = state?.lockedMass ?? decoded?.lockedMass ?? decoded?.locked_mass;
    const raw = mass?.toString?.() ?? String(mass ?? "");
    if (mass === undefined || mass === null || !/^[0-9]+$/.test(raw)) {
      console.log(JSON.stringify({ probe: "lock-state-shape", netuid, lockStateSamples }, null, 2));
      throw new Error("LockState mass field not identified; see lock-state-shape output");
    }
    lockedRao += BigInt(raw);
  }

  const holderUrl = "https://api.taomarketcap.com/public/v1/accounts/subnet-holders/" +
    netuid + "/?coldkey=" + encodeURIComponent(ownerColdkey) +
    "&limit=1&offset=0&order_by=total_alpha&sort=desc";
  const holderResponse = await fetch(holderUrl);
  if (!holderResponse.ok) throw new Error("TaoMarketCap holders HTTP " + holderResponse.status);
  const holderPayload = await holderResponse.json();
  const rows = Array.isArray(holderPayload?.results) ? holderPayload.results
    : Array.isArray(holderPayload?.data?.results) ? holderPayload.data.results
    : [];
  if (rows.length !== 1 || String(rows[0]?.coldkey ?? "").toLowerCase() !== ownerColdkey.toLowerCase()) {
    throw new Error("TaoMarketCap did not return the exact on-chain owner coldkey");
  }
  const totalAlphaRao = rows[0].total_alpha_rao ?? rows[0].total_alpha;
  if (totalAlphaRao === undefined || totalAlphaRao === null || !/^[0-9]+$/.test(String(totalAlphaRao))) {
    console.log(JSON.stringify({ probe: "holder-row-shape", keys: Object.keys(rows[0]), row: rows[0] }, null, 2));
    throw new Error("TaoMarketCap total_alpha RAO field is missing or invalid");
  }
  const ownerTotalAlpha = Number(BigInt(String(totalAlphaRao))) / 1e9;
  const lockedAlpha = Number(lockedRao) / 1e9;
  const ratioPct = ownerTotalAlpha > 0 ? lockedAlpha / ownerTotalAlpha * 100 : null;
  const status = decaying && lockedRao > 0n ? "red"
    : autoLock ? "green"
    : ratioPct === null ? "unknown"
    : ratioPct > 50 ? "green"
    : ratioPct < 10 ? "red" : "yellow";

  console.log(JSON.stringify({
    probe: "owner-lock-read-only",
    netuid,
    block: header.number.toString(),
    ownerColdkeyPrefix: ownerColdkey.slice(0, 8) + "…",
    autoLock,
    decaying,
    lockEntries: lockEntries.length,
    lockedAlpha,
    ownerTotalAlpha,
    ownerTotalAlphaRao: String(totalAlphaRao),
    ratioPct,
    status,
    holderApi: "TaoMarketCap public subnet-holders",
    chain: "Finney Subtensor RPC"
  }, null, 2));
} finally {
  if (api) await api.disconnect().catch(() => {});
  else await provider.disconnect().catch(() => {});
}
