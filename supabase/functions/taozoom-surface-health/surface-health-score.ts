export type SurfaceHealthInput = {
  absenceConfirmed: boolean;
  websiteDeclared: boolean;
  surfacesTotal: number;
  surfacesVerified: number;
  ok: number;
  degraded: number;
  failed: number;
};

export function classifySurfaceHealth(input: SurfaceHealthInput): { status: "green" | "yellow" | "red" | "unknown"; detail: string } {
  const { absenceConfirmed, websiteDeclared, surfacesTotal, surfacesVerified, ok, degraded, failed } = input;
  if (absenceConfirmed) return { status: "red", detail: "Absence officielle confirmée après 31 jours et trois registres vérifiés" };
  if (surfacesTotal <= 0) return {
    status: "unknown",
    detail: websiteDeclared ? "Site officiel déclaré · aucune interface publique suivie par le registre" : "Site officiel et interface publique non confirmés · absence non confirmée"
  };
  if (surfacesVerified <= 0) return {
    status: "unknown",
    detail: surfacesTotal + " interface(s) publiée(s), statut non mesuré" + (websiteDeclared ? "" : " · site officiel non confirmé")
  };
  if (failed >= surfacesVerified) return {
    status: "red",
    detail: "0 interface(s) OK · " + degraded + " dégradée(s) · " + failed + " en échec" + (websiteDeclared ? "" : " · site officiel non confirmé")
  };
  return {
    status: degraded > 0 || failed > 0 ? "yellow" : "green",
    detail: ok + " interface(s) OK · " + degraded + " dégradée(s) · " + failed + " en échec" +
      (websiteDeclared ? "" : " · site officiel non confirmé, disponibilité API mesurée")
  };
}
