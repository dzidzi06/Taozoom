export type BittensorApiCooldown = { retryAfter: string; retrySeconds: number };

/**
 * Bittensor.ai can return a daily key-budget 429. Honour the provider's
 * Retry-After/retry_after_s instead of retrying every subnet on every cron tick.
 */
export function getBittensorApiCooldown(message: string, nowMs = Date.now()): BittensorApiCooldown | null {
  if (!/HTTP 429\\b/i.test(message)) return null;

  const retryMatch = message.match(/Retry-After\\s+(\\d+)/i) ??
    message.match(/retry_after_s["']?\\s*[:=]\\s*["']?(\\d+)/i);
  const parsedSeconds = retryMatch ? Number(retryMatch[1]) : Number.NaN;
  const retrySeconds = Number.isFinite(parsedSeconds) && parsedSeconds > 0
    ? Math.min(24 * 60 * 60, Math.max(60, Math.ceil(parsedSeconds)))
    : 30 * 60;

  return {
    retrySeconds,
    retryAfter: new Date(nowMs + retrySeconds * 1000).toISOString()
  };
}
