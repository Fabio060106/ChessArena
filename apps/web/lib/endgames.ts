import type { RepertoireDoc } from "./repertoire";
import type { TacticCard } from "./tactics";
import { winOf } from "./tactics";

/**
 * Finales gâchées : dans tes parties non gagnées, la première position de finale où tu étais nettement gagnant.
 * Tu la rejoues contre le moteur jusqu'à la gagner. Les cartes vivent avec la tactique (même révision espacée),
 * sous une clé à part (« <partie>:<demi-coup>:fin ») et marquées `kind: "endgame"`.
 */
export const endgameKey = (game: string, ply: number) => `${game}:${ply}:fin`;

/** Seuil « nettement gagnant » (chances de gain du joueur, 0–100). */
export const WINNING = 85;
/** En dessous, la finale est considérée comme ratée pendant l'entraînement. */
export const SLIPPED = 60;
/** Au-delà, elle est considérée comme gagnée (sans attendre le mat). */
export const CONVERTED = 97;

/** Finale : plus de dames et au plus 6 pièces (tours, fous, cavaliers) en tout ; ou dames seules. */
export function isEndgameFen(fen: string): boolean {
  const board = fen.split(" ")[0] ?? "";
  let queens = 0, pieces = 0;
  for (const ch of board) {
    const c = ch.toLowerCase();
    if (c === "q") queens++;
    else if (c === "r" || c === "b" || c === "n") pieces++;
  }
  return (queens === 0 && pieces <= 6) || (queens > 0 && pieces === 0);
}

/**
 * Première position de finale (à toi de jouer, après l'ouverture) où tes chances dépassaient 85 %,
 * dans une partie que tu n'as pas gagnée. `cps[i]` : éval (point de vue des Blancs) de la position i.
 */
export function findWastedEndgame(fens: readonly string[], cps: readonly number[], color: "w" | "b", outcome: "win" | "loss" | "draw", from = 20): { ply: number; before: number } | null {
  if (outcome === "win") return null;
  for (let ply = from; ply < Math.min(fens.length, cps.length); ply++) {
    if ((ply % 2 === 0 ? "w" : "b") !== color) continue;
    if (!isEndgameFen(fens[ply]!)) continue;
    const mine = color === "w" ? winOf(cps[ply]!) : 100 - winOf(cps[ply]!);
    if (mine >= WINNING) return { ply, before: Math.round(mine) };
  }
  return null;
}

export type EndgameCard = TacticCard & { kind: "endgame"; result: "draw" | "loss" };
type NewEndgame = Omit<EndgameCard, "streak" | "due" | "ok" | "fail" | "seen" | "created">;

export function addEndgame(doc: RepertoireDoc, card: NewEndgame | null, gameId: string, now = new Date()): RepertoireDoc {
  const tactics = { ...(doc.tactics ?? {}) };
  if (card) {
    const k = endgameKey(card.game, card.ply);
    if (!tactics[k]) tactics[k] = { ...card, streak: 0, due: now.toISOString(), ok: 0, fail: 0, seen: null, created: now.toISOString() } as TacticCard;
  }
  const escan = [...(doc.escan ?? []).filter((g) => g !== gameId), gameId].slice(-600);
  return { ...doc, tactics, escan };
}

export const isEndgameCard = (c: TacticCard): c is EndgameCard => (c as Partial<EndgameCard>).kind === "endgame";

export function endgamesOf(doc: RepertoireDoc | null, now = Date.now()) {
  const all = Object.entries(doc?.tactics ?? {}).filter(([, c]) => isEndgameCard(c)).map(([key, c]) => ({ key, ...(c as EndgameCard) }));
  const due = all.filter((c) => Date.parse(c.due) <= now).sort((a, b) => a.streak - b.streak || b.date.localeCompare(a.date));
  return { all, due, mastered: all.filter((c) => c.streak >= 3).length };
}

/**
 * Pendant l'entraînement, après la réponse du moteur : gagné (mat, ou chances ≥ 97 %), raté (chances sous 60 %,
 * pat, nulle par règle) ou en cours. `win` : tes chances de gain (0–100) ; null si la partie est finie.
 */
export function judgeEndgame(s: { win: number | null; checkmateByMe: boolean; drawn: boolean; myMoves: number; maxMoves?: number }): "won" | "lost" | "playing" {
  if (s.checkmateByMe) return "won";
  if (s.drawn) return "lost";
  if (s.win !== null && s.win >= CONVERTED && s.myMoves >= 3) return "won";
  if (s.win !== null && s.win < SLIPPED) return "lost";
  if (s.myMoves >= (s.maxMoves ?? 60)) return "lost";
  return "playing";
}
