import { assertEquals } from "jsr:@std/assert@1";
import { classifySurfaceHealth } from "./surface-health-score.ts";

const base = { absenceConfirmed: false, websiteDeclared: false, surfacesTotal: 2, surfacesVerified: 2 };
Deno.test("verified API can be green without a declared website", () => {
  assertEquals(classifySurfaceHealth({ ...base, ok: 2, degraded: 0, failed: 0 }).status, "green");
});
Deno.test("degraded API is yellow without a declared website", () => {
  assertEquals(classifySurfaceHealth({ ...base, ok: 1, degraded: 1, failed: 0 }).status, "yellow");
});
Deno.test("all failed verified APIs are red", () => {
  assertEquals(classifySurfaceHealth({ ...base, ok: 0, degraded: 0, failed: 2 }).status, "red");
});
Deno.test("unprobed interfaces remain unknown", () => {
  assertEquals(classifySurfaceHealth({ ...base, surfacesVerified: 0, websiteDeclared: true, ok: 0, degraded: 0, failed: 0 }).status, "unknown");
});
Deno.test("absence remains red only after independent confirmation", () => {
  assertEquals(classifySurfaceHealth({ ...base, absenceConfirmed: true, surfacesTotal: 0, surfacesVerified: 0, ok: 0, degraded: 0, failed: 0 }).status, "red");
});
