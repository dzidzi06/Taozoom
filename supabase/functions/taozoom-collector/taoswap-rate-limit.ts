export function parseTaoSwapRetryAfterSeconds(value: string | null, fallback = 900): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.min(3600, Math.max(1, Math.ceil(parsed)))
    : fallback;
}

export function taoSwapRequestWaitMs(lastRequestAt: number, nowMs: number, minimumIntervalMs = 500): number {
  if (!Number.isFinite(lastRequestAt) || !Number.isFinite(nowMs) || !Number.isFinite(minimumIntervalMs)) return minimumIntervalMs;
  return Math.max(0, lastRequestAt + Math.max(0, minimumIntervalMs) - nowMs);
}
