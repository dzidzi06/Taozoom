export type XApiCooldown = { statusCode: 402 | 429; retryAfter: string };

/** Global provider cooldown: exhausted credits or rate limiting should not be retried per subnet. */
export function getXApiCooldown(message: string, nowMs = Date.now()): XApiCooldown | null {
  if (/HTTP 402\\b/i.test(message)) {
    return { statusCode: 402, retryAfter: new Date(nowMs + 6 * 60 * 60 * 1000).toISOString() };
  }
  if (/HTTP 429\\b/i.test(message)) {
    return { statusCode: 429, retryAfter: new Date(nowMs + 30 * 60 * 1000).toISOString() };
  }
  return null;
}
