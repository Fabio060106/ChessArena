/**
 * Fiches d'exercice tirées d'une position (les diagrammes de tes livres) : verdict, coup clé, et la révision espacée
 * qui les fait revenir au bon moment. Les jeux sont dans components/finales (verdict éclair, coup clé, démontre-le,
 * paire minimale).
 */

export type Verdict = "win" | "draw" | "loss";

export interface FinaleCard {
  id: string;
  name: string;
  /** position (le camp au trait est celui qui « joue » la fiche) */
  fen: string;
  /** résultat avec le meilleur jeu, pour le camp au trait */
  verdict: Verdict;
  /** la règle ou l'idée à retenir, en une ou deux phrases */
  rule: string;
  /** d'où vient la position, en une ligne */
  story?: string;
  /** coup clé (SAN) ; absent = fiche « verdict » seulement */
  ideal?: string;
  /** tous les coups qui gardent le verdict (SAN) */
  accepted?: string[];
  /** pourquoi le coup clé marche */
  idea?: string;
}

/** « Les Blancs jouent », « Les Noirs jouent » */
export const sideToMove = (fen: string): "w" | "b" => (fen.split(" ")[1] === "b" ? "b" : "w");

export const VERDICT_LABEL: Record<Verdict, string> = { win: "Gagné", draw: "Nulle", loss: "Perdu" };

// ——— progression : révision espacée, collection ———
export interface CardProgress {
  streak: number;
  due: string;
  ok: number;
  fail: number;
  seen: string | null;
  /** coup clé trouvé au moins une fois */
  key?: boolean;
  /** position démontrée contre la défense parfaite au moins une fois */
  proven?: boolean;
}

/** de plus en plus espacé : une position juste après plusieurs mois est vraiment retenue */
const INTERVALS = [1, 3, 7, 16, 35, 80, 180];

/** Réponse à une carte (verdict ou coup clé) : la série monte ou retombe, prochaine révision espacée. */
export function reviewCard(p: CardProgress | undefined, ok: boolean, now = new Date(), extra: Partial<CardProgress> = {}): CardProgress {
  const cur = p ?? { streak: 0, due: now.toISOString(), ok: 0, fail: 0, seen: null };
  const streak = ok ? cur.streak + 1 : 0;
  const days = ok ? INTERVALS[Math.min(streak - 1, INTERVALS.length - 1)]! : 1;
  return {
    ...cur, ...extra, streak, ok: cur.ok + (ok ? 1 : 0), fail: cur.fail + (ok ? 0 : 1), seen: now.toISOString(),
    due: new Date(now.getTime() + days * 86_400_000).toISOString(),
  };
}

/** « aujourd'hui », « demain », « dans 6 j » */
export function dueLabel(p: CardProgress, now = Date.now()): string {
  const days = Math.ceil((Date.parse(p.due) - now) / 86_400_000);
  return days <= 0 ? "aujourd'hui" : days === 1 ? "demain" : `dans ${days} j`;
}
