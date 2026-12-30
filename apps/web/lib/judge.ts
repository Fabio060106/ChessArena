import { Chess } from "chess.js";
import type { Oracle } from "./forge";
import type { TbCategory } from "./tablebase";

/**
 * Ton coup n'est pas celui du livre : l'ordi dit s'il garde le résultat (une autre bonne voie, pas une faute) ou
 * s'il le laisse filer, avec la réponse qui le prouve. Les tables de finales jugent jusqu'à 7 pièces (exact),
 * Stockfish au-delà.
 */
export interface Judgement {
  /** same : ton coup garde le résultat du livre ; worse : il le perd ; better : il fait mieux que le livre */
  kind: "same" | "worse" | "better" | "unknown";
  /** le résultat pour toi après ton coup, et après le coup du livre */
  mine: TbCategory | null;
  book: TbCategory | null;
  source: "tables" | "moteur" | null;
  /** la meilleure réponse de l'adversaire à ton coup (SAN) */
  reply: string | null;
}

const RANK: Record<TbCategory, number> = { loss: 0, draw: 1, win: 2 };
const flip = (c: TbCategory): TbCategory => (c === "win" ? "loss" : c === "loss" ? "win" : "draw");

export async function judgeMove(oracle: Oracle, fen: string, mine: { from: string; to: string; promotion?: string }, bookSan: string): Promise<Judgement> {
  const none: Judgement = { kind: "unknown", mine: null, book: null, source: null, reply: null };
  let afterMine: string, afterBook: string;
  try {
    const a = new Chess(fen); a.move({ from: mine.from, to: mine.to, promotion: mine.promotion ?? "q" }); afterMine = a.fen();
    const b = new Chess(fen); b.move(bookSan); afterBook = b.fen();
  } catch { return none; }
  const [rm, rb] = await Promise.all([oracle(afterMine), oracle(afterBook)]);
  if (!rm || !rb) return none;
  // l'oracle juge pour le camp au trait (l'adversaire) : on retourne pour avoir ton point de vue
  const m = flip(rm.category), k = flip(rb.category);
  let reply: string | null = null;
  if (rm.best) { try { reply = new Chess(afterMine).move({ from: rm.best.slice(0, 2), to: rm.best.slice(2, 4), promotion: rm.best[4] }).san; } catch { reply = null; } }
  const kind = RANK[m] === RANK[k] ? "same" : RANK[m] < RANK[k] ? "worse" : "better";
  return { kind, mine: m, book: k, source: rm.source === "tables" && rb.source === "tables" ? "tables" : "moteur", reply };
}

const VERB: Record<TbCategory, string> = { win: "gagne", draw: "tient la nulle", loss: "perd" };

/**
 * Le coup hors du livre est pardonné (pas compté comme une faute) seulement si les tables de finales, exactes,
 * le disent aussi bon. Au-delà de 7 pièces, Stockfish peut se tromper là où le livre a raison : son avis est
 * montré, mais c'est la voie du livre qu'on apprend.
 */
export const forgives = (j: Judgement | null | undefined | "pending"): boolean =>
  !!j && j !== "pending" && j.source === "tables" && (j.kind === "same" || j.kind === "better");

/** La phrase du jugement (sans le coup lui-même, qui est affiché devant). */
export function judgementText(j: Judgement): string | null {
  if (j.kind === "unknown" || !j.mine || !j.book) return null;
  const by = j.source === "tables" ? "les tables de finales" : "Stockfish";
  if (j.source !== "tables" && (j.kind === "same" || j.kind === "better")) {
    if (j.kind === "same" && j.mine === "loss") return null;
    return `${VERB[j.mine]} ${j.kind === "same" ? "aussi" : "même mieux"} d'après Stockfish. Mais avec plus de 7 pièces, le moteur se trompe parfois là où le livre a raison : retiens la voie du livre.`;
  }
  if (j.kind === "same") {
    if (j.mine === "loss") return null;
    return `${VERB[j.mine]} aussi, d'après ${by} : ce n'est pas une faute. Le livre suit une autre voie, c'est elle qu'on apprend.`;
  }
  if (j.kind === "better") return `${VERB[j.mine]}, alors que le coup du livre ${VERB[j.book]}, d'après ${by}. Note-le !`;
  const lost = j.book === "win" && j.mine === "draw" ? "laisse filer le gain : c'est nulle" : "perd";
  return `${lost}${j.reply ? ` après ${j.reply}` : ""}, d'après ${by}.`;
}

/** En quelques mots, pour une barre sous l'échiquier : « gagne aussi 📚 », « laisse filer le gain 🖥 ». */
export function judgementShort(j: Judgement): string | null {
  if (j.kind === "unknown" || !j.mine || !j.book) return null;
  const by = j.source === "tables" ? "📚" : "🖥";
  if (j.source !== "tables" && (j.kind === "same" || j.kind === "better")) return j.kind === "same" && j.mine === "loss" ? null : `${j.kind === "same" ? "tient aussi" : "mieux"} selon ${by}, mais le livre fait foi`;
  if (j.kind === "same") return j.mine === "loss" ? null : `${j.mine === "win" ? "gagne aussi" : "tient aussi la nulle"} ${by}`;
  if (j.kind === "better") return `${VERB[j.mine]}, mieux que le livre ${by}`;
  return `${j.book === "win" && j.mine === "draw" ? "laisse filer le gain" : "perd"}${j.reply ? ` (${j.reply})` : ""} ${by}`;
}
