import { assertEquals } from "jsr:@std/assert@1";
import { isConfirmedPublicIdentityAbsence } from "./public-identity-absence.ts";

Deno.test("does not confirm absence before 31 full days", () => {
  assertEquals(isConfirmedPublicIdentityAbsence({ subnetAgeDays: 30, registryChecks: 3, bittensorIdentityVerified: true }), false);
});
Deno.test("does not confirm absence when Bittensor.ai was not freshly verified", () => {
  assertEquals(isConfirmedPublicIdentityAbsence({ subnetAgeDays: 31, registryChecks: 3, bittensorIdentityVerified: false }), false);
});
Deno.test("does not confirm absence with fewer than three registries", () => {
  assertEquals(isConfirmedPublicIdentityAbsence({ subnetAgeDays: 31, registryChecks: 2, bittensorIdentityVerified: true }), false);
});
Deno.test("confirms absence at day 31 with Bittensor.ai and two other registries", () => {
  assertEquals(isConfirmedPublicIdentityAbsence({ subnetAgeDays: 31, registryChecks: 3, bittensorIdentityVerified: true }), true);
});
Deno.test("confirms absence with more than three successful registries", () => {
  assertEquals(isConfirmedPublicIdentityAbsence({ subnetAgeDays: 90, registryChecks: 4, bittensorIdentityVerified: true }), true);
});
Deno.test("does not confirm absence when subnet age is unknown", () => {
  assertEquals(isConfirmedPublicIdentityAbsence({ subnetAgeDays: null, registryChecks: 4, bittensorIdentityVerified: true }), false);
});
