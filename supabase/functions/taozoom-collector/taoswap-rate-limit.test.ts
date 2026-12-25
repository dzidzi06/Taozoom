import { assertEquals } from "jsr:@std/assert@1";
import { parseTaoSwapRetryAfterSeconds, taoSwapRequestWaitMs } from "./taoswap-rate-limit.ts";

Deno.test("TaoSwap Retry-After seconds are parsed and rounded up", () => {
  assertEquals(parseTaoSwapRetryAfterSeconds("1"), 1);
  assertEquals(parseTaoSwapRetryAfterSeconds("0.2"), 1);
  assertEquals(parseTaoSwapRetryAfterSeconds("12"), 12);
  assertEquals(parseTaoSwapRetryAfterSeconds("7200"), 7200);
});

Deno.test("invalid or absent Retry-After uses a safe fallback", () => {
  assertEquals(parseTaoSwapRetryAfterSeconds(null), 900);
  assertEquals(parseTaoSwapRetryAfterSeconds("0"), 900);
  assertEquals(parseTaoSwapRetryAfterSeconds("not-a-number"), 900);
});

Deno.test("TaoSwap request pacing keeps starts at least 500ms apart", () => {
  assertEquals(taoSwapRequestWaitMs(1000, 1200, 500), 300);
  assertEquals(taoSwapRequestWaitMs(1000, 1500, 500), 0);
  assertEquals(taoSwapRequestWaitMs(1000, 1800, 500), 0);
});
