import { assertEquals } from "jsr:@std/assert@1";
import { classifyOwnerLockHealth } from "./owner-lock-health.ts";

Deno.test("auto-lock enabled is green even with a low ratio", () => {
  assertEquals(classifyOwnerLockHealth({ autoLock: true, decaying: false, lockedAlpha: 1, ownerTotalAlpha: 100 }).status, "green");
});

Deno.test("decaying lock with positive locked Alpha overrides auto-lock", () => {
  assertEquals(classifyOwnerLockHealth({ autoLock: true, decaying: true, lockedAlpha: 60, ownerTotalAlpha: 100 }).status, "red");
});

Deno.test("decaying mode without a positive lock does not trigger exit status", () => {
  assertEquals(classifyOwnerLockHealth({ autoLock: false, decaying: true, lockedAlpha: 0, ownerTotalAlpha: 100 }).status, "red");
});

Deno.test("ratio below 10 percent is red", () => {
  assertEquals(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 9.99, ownerTotalAlpha: 100 }).status, "red");
});

Deno.test("ratio exactly 10 percent is orange/yellow", () => {
  assertEquals(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 10, ownerTotalAlpha: 100 }).status, "yellow");
});

Deno.test("ratio exactly 50 percent is orange/yellow", () => {
  assertEquals(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 50, ownerTotalAlpha: 100 }).status, "yellow");
});

Deno.test("ratio above 50 percent is green", () => {
  assertEquals(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 50.01, ownerTotalAlpha: 100 }).status, "green");
});

Deno.test("missing or invalid denominator is unknown", () => {
  assertEquals(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 10, ownerTotalAlpha: null }).status, "unknown");
  assertEquals(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 10, ownerTotalAlpha: 0 }).status, "unknown");
});

Deno.test("missing lock quantity remains unknown unless auto-lock is enabled", () => {
  assertEquals(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: null, ownerTotalAlpha: 100 }).status, "unknown");
  assertEquals(classifyOwnerLockHealth({ autoLock: true, decaying: false, lockedAlpha: null, ownerTotalAlpha: 100 }).status, "green");
});
