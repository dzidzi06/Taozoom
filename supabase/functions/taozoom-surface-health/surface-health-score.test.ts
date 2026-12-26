import { assertEquals } from "jsr:@std/assert@1";
import { classifySurfaceHealth } from "./surface-health-score.ts";

const base = { absenceConfirmed: false, websiteDeclared: false, surfacesTotal: 2, surfacesVerified: 2, failureDays: 0 };
Deno.test("verified API can be green without a declared website", () => {
  assertEquals(classifySurfaceHealth({ ...base, ok: 2, degraded: 0, failed: 0 }).status, "green");
});
Deno.test("verified API remains green when website absence is confirmed", () => {
  assertEquals(classifySurfaceHealth({ ...base, absenceConfirmed: true, ok: 2, degraded: 0, failed: 0 }).status, "green");
});
Deno.test("degraded API remains yellow when website absence is confirmed", () => {
  assertEquals(classifySurfaceHealth({ ...base, absenceConfirmed: true, ok: 1, degraded: 1, failed: 0 }).status, "yellow");
});
Deno.test("degraded API is yellow without a declared website", () => {
  assertEquals(classifySurfaceHealth({ ...base, ok: 1, degraded: 1, failed: 0 }).status, "yellow");
});
Deno.test("all failed verified APIs stay yellow during the 30-day grace period", () => {
  assertEquals(classifySurfaceHealth({ ...base, ok: 0, degraded: 0, failed: 2, failureDays: 29 }).status, "yellow");
});
Deno.test("all failed verified APIs turn red only after 30 continuous days", () => {
  assertEquals(classifySurfaceHealth({ ...base, ok: 0, degraded: 0, failed: 2, failureDays: 30 }).status, "red");
});
Deno.test("unprobed interfaces remain unknown", () => {
  assertEquals(classifySurfaceHealth({ ...base, surfacesVerified: 0, websiteDeclared: true, ok: 0, degraded: 0, failed: 0 }).status, "unknown");
});
Deno.test("unmeasured API remains unknown even when website absence is confirmed", () => {
  assertEquals(classifySurfaceHealth({ ...base, absenceConfirmed: true, surfacesVerified: 0, ok: 0, degraded: 0, failed: 0 }).status, "unknown");
});
Deno.test("absence remains red only after independent confirmation and no public interfaces", () => {
  assertEquals(classifySurfaceHealth({ ...base, absenceConfirmed: true, surfacesTotal: 0, surfacesVerified: 0, ok: 0, degraded: 0, failed: 0 }).status, "red");
});
