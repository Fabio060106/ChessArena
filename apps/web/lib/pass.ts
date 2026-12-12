/** Pass ChessAurum : état renvoyé par le serveur et calcul des économies affiché sur la page Pass. */
export interface PassInfo {
  active: boolean;
  endsAt: string | null;
  source: "beta_trial" | "paid" | "gift" | null;
  trialAvailable: boolean;
  trialDays: number;
  /** commission normale et commission d'un abonné (points de base) */
  rakeBps: number;
  passRakeBps: number;
}

/** Économie mensuelle (centimes) : la part de commission rendue sur chaque entrée de tournoi payant. */
export function monthlySavingsCents(tournaments: number, entryCents: number, rakeBps: number, passRakeBps: number): number {
  if (tournaments <= 0 || entryCents <= 0 || rakeBps <= passRakeBps) return 0;
  return Math.round(tournaments * Math.floor((entryCents * (rakeBps - passRakeBps)) / 10_000));
}

/** « Actif jusqu'au 11 janvier » / « Essai gratuit jusqu'au… » */
export function passLabel(p: Pick<PassInfo, "active" | "endsAt" | "source">): string {
  if (!p.active || !p.endsAt) return "Pas de Pass actif";
  const d = new Date(p.endsAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  return p.source === "beta_trial" ? `Essai gratuit jusqu'au ${d}` : `Actif jusqu'au ${d}`;
}
