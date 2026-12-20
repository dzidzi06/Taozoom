import { trustedOnChainXHandle } from "./x-account-identity.ts";

const NOW = Date.parse("2026-12-20T16:00:00.000Z");
const FRESH = "2026-12-20T15:30:00.000Z";

Deno.test("accepts a fresh X handle from the direct subnet identity source", () => {
  const actual = trustedOnChainXHandle({
    source: "api.taoswap.org-direct", capturedAt: FRESH, xId: "PocketDotFun_", nowMs: NOW
  });
  if (actual !== "PocketDotFun_") throw new Error("Expected the on-chain handle to be preserved");
});

Deno.test("accepts an X profile URL and extracts its handle", () => {
  const actual = trustedOnChainXHandle({
    source: "api.taoswap.org-direct", capturedAt: FRESH, xId: "https://x.com/Example_123", nowMs: NOW
  });
  if (actual !== "Example_123") throw new Error("Expected the X URL handle");
});

Deno.test("rejects identities from an untrusted source", () => {
  const actual = trustedOnChainXHandle({
    source: "subnetalpha.ai", capturedAt: FRESH, xId: "Example", nowMs: NOW
  });
  if (actual !== null) throw new Error("Untrusted source must not be accepted");
});

Deno.test("rejects stale or future identity snapshots", () => {
  const stale = trustedOnChainXHandle({
    source: "api.taoswap.org-direct", capturedAt: "2026-12-19T15:00:00.000Z", xId: "Example", nowMs: NOW
  });
  const future = trustedOnChainXHandle({
    source: "api.taoswap.org-direct", capturedAt: "2026-12-20T16:10:00.000Z", xId: "Example", nowMs: NOW
  });
  if (stale !== null || future !== null) throw new Error("Stale/future snapshot must not be accepted");
});

Deno.test("rejects empty or malformed handles", () => {
  for (const xId of ["", null, "two words", "a".repeat(16)]) {
    const actual = trustedOnChainXHandle({
      source: "api.taoswap.org-direct", capturedAt: FRESH, xId, nowMs: NOW
    });
    if (actual !== null) throw new Error("Malformed handle must not be accepted");
  }
});
