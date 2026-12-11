import { activityOf, LINE_MASTERED, streakOf, type RepertoireDoc } from "./repertoire";

/** Partage de la série : les chiffres affichés sur l'image (bornés, jamais rien de privé) et les liens. */
export interface StreakCard { j: number; m: number; p: number | null; u: string | null }

const int = (v: string | null | undefined, max: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0; };

export function readStreakCard(q: { get(k: string): string | null }): StreakCard {
  const u = q.get("u");
  const p = q.get("p");
  return { j: int(q.get("j"), 9999), m: int(q.get("m"), 99999), p: p === null || p === "" ? null : int(p, 100), u: u && /^[\w-]{1,20}$/.test(u) ? u : null };
}

export function streakQuery(c: StreakCard): string {
  const q = new URLSearchParams({ j: String(c.j), m: String(c.m) });
  if (c.p !== null) q.set("p", String(c.p));
  if (c.u) q.set("u", c.u);
  return q.toString();
}

export function streakText(c: StreakCard): string {
  return c.j >= 2
    ? `🔥 ${c.j} jours d'affilée à travailler mon répertoire sur ChessAurum${c.m ? ` (${c.m} lignes maîtrisées)` : ""}. Et toi ?`
    : `Je travaille mon répertoire d'échecs sur ChessAurum${c.m ? ` : ${c.m} lignes maîtrisées` : ""}. Et toi ?`;
}


/** Les chiffres de ta carte : série (ou meilleure série du moment), lignes maîtrisées, sans faute sur 30 jours. */
export function streakCardOf(doc: RepertoireDoc, user: string | null): StreakCard {
  const st = streakOf(doc);
  const m = Object.values(doc.drills ?? {}).filter((d) => d.streak >= LINE_MASTERED).length;
  const a = activityOf(doc, 30);
  const l = a.reduce((x, d) => x + d.l, 0), ok = a.reduce((x, d) => x + d.ok, 0);
  return { j: st.days, m, p: l >= 5 ? Math.round((100 * ok) / l) : null, u: user };
}
