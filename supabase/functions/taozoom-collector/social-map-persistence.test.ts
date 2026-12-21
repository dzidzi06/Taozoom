import { assertEquals } from "jsr:@std/assert@1";
import { persistSocialMapIndependently } from "./social-map-persistence.ts";

Deno.test("empty social map does not call the writer", async () => {
  let called = false;
  const error = await persistSocialMapIndependently([], async () => { called = true; });
  assertEquals(called, false);
  assertEquals(error, null);
});

Deno.test("successful social map persistence returns no warning", async () => {
  let saved: number[] = [];
  const error = await persistSocialMapIndependently([1, 2, 3], async rows => { saved = rows; });
  assertEquals(saved, [1, 2, 3]);
  assertEquals(error, null);
});

Deno.test("social map failure is isolated and returned as a warning", async () => {
  const error = await persistSocialMapIndependently([131], async () => {
    throw new Error("constraint rejected social identity row");
  });
  assertEquals(error, "Error: constraint rejected social identity row");
});
