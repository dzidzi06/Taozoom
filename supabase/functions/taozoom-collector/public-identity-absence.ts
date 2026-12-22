export type PublicIdentityAbsenceEvidence = {
  subnetAgeDays: number | null;
  registryChecks: number;
  bittensorIdentityVerified: boolean;
};

/**
 * An absent public identity link is a negative signal only after 31 full days,
 * a fresh Bittensor.ai identity check, and two additional successful registries.
 */
export function isConfirmedPublicIdentityAbsence(evidence: PublicIdentityAbsenceEvidence): boolean {
  return evidence.subnetAgeDays !== null &&
    Number.isFinite(evidence.subnetAgeDays) &&
    evidence.subnetAgeDays >= 31 &&
    evidence.bittensorIdentityVerified === true &&
    Number.isFinite(evidence.registryChecks) &&
    evidence.registryChecks >= 3;
}
