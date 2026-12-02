import { classifyOwnerLockHealth } from "./owner-lock-health.ts";

function assertStatus(actual: string, expected: string, label: string) {
  if (actual !== expected) throw new Error(label + ": expected " + expected + ", got " + actual);
}

Deno.test("auto-lock enabled is green even with a low ratio", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: true, decaying: false, lockedAlpha: 1, ownerTotalAlpha: 100 }).status, "green", "auto-lock");
});
Deno.test("decaying lock with positive locked Alpha overrides auto-lock", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: true, decaying: true, lockedAlpha: 60, ownerTotalAlpha: 100 }).status, "red", "exit priority");
});
Deno.test("decaying mode without an active lock falls back to ratio thresholds", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: true, lockedAlpha: 20, ownerTotalAlpha: 100 }).status, "yellow", "no active decaying lock");
});
Deno.test("ratio below 10 percent is red", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 9.99, ownerTotalAlpha: 100 }).status, "red", "<10%");
});
Deno.test("ratio exactly 10 percent is yellow", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 10, ownerTotalAlpha: 100 }).status, "yellow", "10%");
});
Deno.test("ratio exactly 50 percent is yellow", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 50, ownerTotalAlpha: 100 }).status, "yellow", "50%");
});
Deno.test("ratio above 50 percent is green", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 50.01, ownerTotalAlpha: 100 }).status, "green", ">50%");
});
Deno.test("missing or zero denominator is unknown", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 10, ownerTotalAlpha: null }).status, "unknown", "missing total");
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 10, ownerTotalAlpha: 0 }).status, "unknown", "zero total");
});
Deno.test("missing lock quantity is unknown unless auto-lock is enabled", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: null, ownerTotalAlpha: 100 }).status, "unknown", "missing lock");
  assertStatus(classifyOwnerLockHealth({ autoLock: true, decaying: false, lockedAlpha: null, ownerTotalAlpha: 100 }).status, "green", "auto-lock without ratio");
});
