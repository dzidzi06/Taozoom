export type SurfaceHealthInput = {
  absenceConfirmed: boolean;
  websiteDeclared: boolean;
  surfacesTotal: number;
  surfacesVerified: number;
  ok: number;
  degraded: number;
  failed: number;
  failureDays: number;
};

export function classifySurfaceHealth(input: SurfaceHealthInput): { status: "green" | "yellow" | "red" | "unknown"; detail: string } {
  const { absenceConfirmed, websiteDeclared, surfacesTotal, surfacesVerified, ok, degraded, failed, failureDays } = input;
  const websiteNote = websiteDeclared ? "" : absenceConfirmed
    ? " · absence du site officiel confirmée"
    : " · site officiel non confirmé";
  if (surfacesTotal <= 0) return absenceConfirmed
    ? { status: "red", detail: "Aucune interface publique identifiée · absence officielle confirmée après 30 jours et trois registres vérifiés" }
    : {
      status: "unknown",
      detail: websiteDeclared ? "Site officiel déclaré · aucune interface publique suivie par le registre" : "Site officiel et interface publique non confirmés · absence non confirmée"
    };
  if (surfacesVerified <= 0) return {
    status: "unknown",
    detail: surfacesTotal + " interface(s) publiée(s), statut non mesuré" + websiteNote
  };
  if (failed >= surfacesVerified) {
    const days = Number.isFinite(failureDays) ? Math.max(0, failureDays) : 0;
    return days >= 30
      ? { status: "red", detail: "Toutes les interfaces vérifiées sont en échec depuis " + Math.floor(days) + " jours · absence persistante confirmée" + websiteNote }
      : { status: "yellow", detail: "Panne temporaire · 0 interface(s) OK · " + degraded + " dégradée(s) · " + failed + " en échec · " + Math.floor(days) + "/30 jours avant rouge" + websiteNote };
  }
  return {
    status: degraded > 0 || failed > 0 ? "yellow" : "green",
    detail: ok + " interface(s) OK · " + degraded + " dégradée(s) · " + failed + " en échec" +
      (websiteNote || " · disponibilité API mesurée")
  };
}
