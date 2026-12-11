// Public runtime metadata cache for the chain decoder.
// Runtime metadata is immutable for a given spec_version, so Vercel's CDN
// serves it for one day instead of transferring it from PostgREST every 5 minutes.
const SUPABASE_URL = "https://pathzbfbsgztwgdhkvxp.supabase.co";
const SUPABASE_PUBLIC_KEY = "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rawValue = Array.isArray(req.query?.spec_version)
    ? req.query.spec_version[0]
    : req.query?.spec_version;
  const rawVersion = rawValue === undefined || rawValue === null ? "" : String(rawValue);
  if (!/^\\d{1,6}$/.test(rawVersion)) {
    return res.status(400).json({ error: "Invalid spec_version" });
  }

  const version = Number(rawVersion);
  if (!Number.isSafeInteger(version) || version < 1 || version > 999999) {
    return res.status(400).json({ error: "Invalid spec_version" });
  }

  const query = new URLSearchParams({
    select: "metadata_hex:payload->>metadata_hex",
    dataset: "eq.chain_events",
    "payload->>spec_version": "eq." + version,
    "payload->>metadata_hex": "not.is.null",
    order: "block_number.desc",
    limit: "1",
  });

  try {
    const response = await fetch(
      SUPABASE_URL + "/rest/v1/taozoom_chain_snapshots?" + query.toString(),
      {
        headers: {
          apikey: SUPABASE_PUBLIC_KEY,
          Authorization: "Bearer " + SUPABASE_PUBLIC_KEY,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(12000),
      },
    );

    if (!response.ok) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(503).json({ error: "Runtime metadata source unavailable" });
    }

    const rows = await response.json();
    const metadataHex = Array.isArray(rows) ? rows[0]?.metadata_hex : null;
    if (typeof metadataHex !== "string" || !/^0x[0-9a-f]+$/i.test(metadataHex)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).json({ error: "Runtime metadata not found" });
    }

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=86400, stale-while-revalidate=604800, stale-if-error=604800",
    );
    res.setHeader("X-TaoZoom-Metadata-Version", String(version));
    return res.status(200).json({ spec_version: version, metadata_hex: metadataHex });
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({
      error: "Runtime metadata fetch failed",
      detail: error instanceof Error ? error.name : "upstream error",
    });
  }
};
