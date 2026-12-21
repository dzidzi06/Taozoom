import { assertEquals } from "jsr:@std/assert@1";
import { getBittensorApiCooldown } from "./bittensor-api-cooldown.ts";

const now = Date.parse("2026-12-21T21:00:00.000Z");

Deno.test("Bittensor daily 429 honours Retry-After seconds", () => {
  assertEquals(getBittensorApiCooldown("Error: HTTP 429 (Retry-After 10312)", now), {
    retrySeconds: 10312,
    retryAfter: "2026-12-21T23:51:52.000Z"
  });
});

Deno.test("Bittensor 429 parses retry_after_s from an error body", () => {
  assertEquals(getBittensorApiCooldown('Error: HTTP 429 · {"retry_after_s":7200}', now), {
    retrySeconds: 7200,
    retryAfter: "2026-12-21T23:00:00.000Z"
  });
});

Deno.test("Bittensor 429 uses a bounded fallback when Retry-After is absent", () => {
  assertEquals(getBittensorApiCooldown("Error: HTTP 429", now), {
    retrySeconds: 1800,
    retryAfter: "2026-12-21T21:30:00.000Z"
  });
});

Deno.test("non-rate-limit errors do not activate a Bittensor cooldown", () => {
  assertEquals(getBittensorApiCooldown("Error: HTTP 402", now), null);
  assertEquals(getBittensorApiCooldown("Error: HTTP 503", now), null);
});

Deno.test("unreasonably long Retry-After is capped at one day", () => {
  assertEquals(getBittensorApiCooldown("Error: HTTP 429 (Retry-After 999999)", now), {
    retrySeconds: 86400,
    retryAfter: "2026-12-22T21:00:00.000Z"
  });
});
