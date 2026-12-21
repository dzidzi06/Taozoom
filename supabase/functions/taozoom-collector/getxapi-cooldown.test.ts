import { assertEquals } from "jsr:@std/assert@1";
import { getXApiCooldown } from "./getxapi-cooldown.ts";

const now = Date.parse("2026-12-21T20:00:00.000Z");

Deno.test("HTTP 402 applies a six-hour global credit cooldown", () => {
  assertEquals(getXApiCooldown("Error: HTTP 402", now), {
    statusCode: 402,
    retryAfter: "2026-12-22T02:00:00.000Z"
  });
});

Deno.test("HTTP 429 applies a thirty-minute global rate-limit cooldown", () => {
  assertEquals(getXApiCooldown("Error: HTTP 429 (Retry-After unknown)", now), {
    statusCode: 429,
    retryAfter: "2026-12-21T20:30:00.000Z"
  });
});

Deno.test("other provider errors do not activate a global cooldown", () => {
  assertEquals(getXApiCooldown("Error: HTTP 404", now), null);
  assertEquals(getXApiCooldown("TimeoutError: Signal timed out", now), null);
});
