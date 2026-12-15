export function classifyOwnerLockHealth(input: {
  autoLock: boolean | null;
  decaying: boolean | null;
  lockedAlpha: number | null;
  ownerTotalAlpha: number | null;
}): { status: string; ratioPct: number | null; detail: string } {
  const total = input.ownerTotalAlpha;
  const locked = input.lockedAlpha;
  const validDenominator = total !== null && Number.isFinite(total) && total > 0;
  const exceedsTotal = total !== null && validDenominator && locked !== null && locked > total;
  const ratioPct = locked !== null && total !== null && validDenominator && !exceedsTotal
    ? locked / total * 100
    : null;
  // A positive decaying owner lock is always a red exit-risk signal.
  if (input.decaying === true && input.lockedAlpha !== null && input.lockedAlpha > 0) {
    return { status: "red", ratioPct, detail: "Lock owner en mode décroissant · signal de sortie prioritaire" };
  }
  if (exceedsTotal) {
    return { status: "red", ratioPct: null, detail: "Alpha verrouillée supérieure au solde Alpha total du coldkey owner · ratio non fiable" };
  }
  if (ratioPct !== null) {
    if (ratioPct > 50 && input.autoLock === true) {
      return { status: "green", ratioPct, detail: "Auto-lock activé · Alpha verrouillée : " + ratioPct.toFixed(2) + "% du solde Alpha total du coldkey owner" };
    }
    if (ratioPct < 10) return { status: "red", ratioPct, detail: "Alpha verrouillée : " + ratioPct.toFixed(2) + "% du solde Alpha total du coldkey owner" };
    return { status: "yellow", ratioPct, detail: (input.autoLock === true ? "Auto-lock activé · " : "Auto-lock désactivé · ") + "Alpha verrouillée : " + ratioPct.toFixed(2) + "% du solde Alpha total du coldkey owner" };
  }
  return { status: "unknown", ratioPct: null, detail: "Données owner lock incomplètes · couleur non vérifiée" };
}

