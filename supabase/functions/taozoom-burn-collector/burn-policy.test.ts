import { assertEquals } from "jsr:@std/assert@1";
import { getBurnStatus, getRetryAfterMs, uniqueBurnOperations } from "./burn-policy.ts";

Deno.test("Burn thresholds: >2 green, 1-2 yellow, 0 red only on complete coverage", () => {
  assertEquals(getBurnStatus(3, true), "green");
  assertEquals(getBurnStatus(2, true), "yellow");
  assertEquals(getBurnStatus(1, true), "yellow");
  assertEquals(getBurnStatus(0, true), "red");
  assertEquals(getBurnStatus(0, false), "unknown");
});

Deno.test("same extrinsic emitted through both event types is counted once", () => {
  const rows = [
    { id: "a", extrinsic_id: "9193382-5", event: { name: "AlphaBurned" } },
    { id: "b", extrinsic_id: "9193382-5", event: { name: "AddStakeBurn" } },
    { id: "c", extrinsic_id: "9193374-4", event: { name: "AlphaBurned" } },
  ];
  assertEquals(uniqueBurnOperations(rows).length, 2);
});

Deno.test("event rows without an operation identity are not counted", () => {
  assertEquals(uniqueBurnOperations([{ event: { name: "AlphaBurned" } }]).length, 0);
});

Deno.test("Retry-After is bounded and defaults to a conservative cooldown", () => {
  const now = Date.parse("2026-12-24T20:00:00Z");
  assertEquals(getRetryAfterMs("120", now), 120000);
  assertEquals(getRetryAfterMs(null, now), 1800000);
  assertEquals(getRetryAfterMs("999999", now), 86400000);
});
