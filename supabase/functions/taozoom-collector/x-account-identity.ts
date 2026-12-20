export function trustedOnChainXHandle(input: {
  source: unknown;
  capturedAt: unknown;
  xId: unknown;
  nowMs?: number;
}): string | null {
  if (String(input.source ?? "").trim().toLowerCase() !== "api.taoswap.org-direct") return null;

  const nowMs = input.nowMs ?? Date.now();
  const capturedAt = Date.parse(String(input.capturedAt ?? ""));
  if (!Number.isFinite(capturedAt) || capturedAt > nowMs + 5 * 60 * 1000 ||
      nowMs - capturedAt > 24 * 60 * 60 * 1000) return null;

  let handle = String(input.xId ?? "").trim();
  const urlMatch = handle.match(/(?:https?:\/\/)?(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})/i);
  if (urlMatch) handle = urlMatch[1];
  handle = handle.replace(/^@/, "").trim();
  return /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : null;
}
