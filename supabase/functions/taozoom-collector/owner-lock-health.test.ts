import { classifyOwnerLockHealth } from "./owner-lock-health.ts";

function assertStatus(actual: string, expected: string, label: string) {
  if (actual !== expected) throw new Error(label + ": expected " + expected + ", got " + actual);
}

Deno.test("green requires auto-lock and more than 50 percent locked", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: true, decaying: false, lockedAlpha: 60, ownerTotalAlpha: 100 }).status, "green", "auto-lock + >50%");
});
Deno.test("auto-lock with less than 10 percent remains red", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: true, decaying: false, lockedAlpha: 1, ownerTotalAlpha: 100 }).status, "red", "auto-lock + <10%");
});
Deno.test("auto-lock with 10 to 50 percent remains yellow", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: true, decaying: false, lockedAlpha: 30, ownerTotalAlpha: 100 }).status, "yellow", "auto-lock + 10-50%");
});
Deno.test("positive decaying lock overrides auto-lock and ratio", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: true, decaying: true, lockedAlpha: 60, ownerTotalAlpha: 100 }).status, "red", "decaying lock priority");
});
Deno.test("perpetual lock with a 20 percent ratio is yellow", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 20, ownerTotalAlpha: 100 }).status, "yellow", "perpetual lock ratio");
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
Deno.test("more than 50 percent without auto-lock remains yellow", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 50.01, ownerTotalAlpha: 100 }).status, "yellow", ">50% without auto-lock");
});
Deno.test("missing or zero denominator is unknown", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 10, ownerTotalAlpha: null }).status, "unknown", "missing total");
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: 10, ownerTotalAlpha: 0 }).status, "unknown", "zero total");
});
Deno.test("missing lock quantity remains unknown", () => {
  assertStatus(classifyOwnerLockHealth({ autoLock: false, decaying: false, lockedAlpha: null, ownerTotalAlpha: 100 }).status, "unknown", "missing lock");
  assertStatus(classifyOwnerLockHealth({ autoLock: true, decaying: false, lockedAlpha: null, ownerTotalAlpha: 100 }).status, "unknown", "auto-lock without measured lock");
});
