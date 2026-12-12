/** Confiance d'un joueur (badge des tournois) : renvoyé par le serveur de jeu, sans historique. */
export interface Trust {
  verified: boolean;
  since: string | null;
  games: number;
}

/** Libellé du badge : identité vérifiée, ou compte récent (moins de 10 parties) ; rien sinon. */
export function trustLabel(t: Trust, now = new Date()): { kind: "verified" | "new"; title: string } | null {
  const since = t.since ? new Date(t.since) : null;
  const sinceText = since && !Number.isNaN(since.getTime())
    ? ` · membre depuis ${since.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}`
    : "";
  const games = `${t.games} partie${t.games > 1 ? "s" : ""}`;
  if (t.verified) return { kind: "verified", title: `Identité vérifiée${sinceText} · ${games}` };
  if (t.games < 10) {
    const days = since ? Math.floor((now.getTime() - since.getTime()) / 86_400_000) : null;
    return { kind: "new", title: `Compte récent : ${games}${days !== null && days < 31 ? `, créé il y a ${days} jour${days > 1 ? "s" : ""}` : ""}` };
  }
  return null;
}
