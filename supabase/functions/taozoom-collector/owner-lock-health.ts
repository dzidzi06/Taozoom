export function classifyOwnerLockHealth(input: {
  autoLock: boolean | null;
  decaying: boolean | null;
  lockedAlpha: number | null;
  ownerTotalAlpha: number | null;
}): { status: string; ratioPct: number | null; detail: string } {
  const ratioPct = input.lockedAlpha !== null && input.ownerTotalAlpha !== null && input.ownerTotalAlpha > 0
    ? input.lockedAlpha / input.ownerTotalAlpha * 100
    : null;
  // A decaying mode is an exit signal only when an actual positive lock exists.
  if (input.decaying === true && input.lockedAlpha !== null && input.lockedAlpha > 0) {
    return { status: "red", ratioPct, detail: "Lock owner en mode décroissant · signal de sortie prioritaire" };
  }
  if (input.autoLock === true) {
    return { status: "green", ratioPct, detail: "Auto-lock owner activé on-chain" };
  }
  if (ratioPct !== null) {
    if (ratioPct > 50) return { status: "green", ratioPct, detail: "Alpha verrouillée : " + ratioPct.toFixed(2) + "% du total Alpha owner" };
    if (ratioPct < 10) return { status: "red", ratioPct, detail: "Alpha verrouillée : " + ratioPct.toFixed(2) + "% du total Alpha owner" };
    return { status: "yellow", ratioPct, detail: "Alpha verrouillée : " + ratioPct.toFixed(2) + "% du total Alpha owner" };
  }
  return { status: "unknown", ratioPct: null, detail: "Données owner lock incomplètes · couleur non vérifiée" };
}

