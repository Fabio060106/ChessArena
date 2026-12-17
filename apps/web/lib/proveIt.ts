import { Chess } from "chess.js";
import type { Verdict } from "./finales";
import { keeps, type TbCategory } from "./tablebase";

/**
 * « Démontre-le » : tu joues la position de la carte contre une défense parfaite (tables de finales, sinon Stockfish).
 * Ces fonctions pures décident si un coup garde le verdict et si la démonstration est réussie.
 */

/** Verdict (pour le camp qui joue) tiré d'une évaluation du moteur en centipions. */
export function categoryFromCp(cp: number): TbCategory {
  if (cp >= 250) return "win";
  if (cp <= -250) return "loss";
  return "draw";
}

/** Le coup joué garde-t-il le verdict de la carte ? */
export const moveKeeps = (target: Verdict, after: TbCategory) => keeps(after, target === "loss" ? "loss" : target);

interface Board { fen: string; myColor: "w" | "b"; myMoves: number; promoted: boolean }

/**
 * Démonstration réussie ?
 *  • gagner : mat ; ou adversaire réduit à son roi face à une dame ou une tour ; ou pion promu en gardant le gain ;
 *    ou 15 coups joués sans jamais lâcher le gain ;
 *  • annuler : pat, matériel insuffisant, répétition ; ou 8 coups tenus ; ou plus rien à craindre (adversaire sans pièce
 *    ni pion).
 * `current` : verdict actuel pour toi (null si inconnu, ex. partie finie).
 */
export function proofDone(target: Verdict, b: Board, current: TbCategory | null): "won" | "held" | null {
  const c = new Chess(b.fen);
  const meToMove = c.turn() === b.myColor;
  if (c.isCheckmate()) return meToMove ? null : target === "win" ? "won" : "held";
  const opp = b.myColor === "w" ? "b" : "w";
  const oppMaterial = c.board().flat().filter((s) => s && s.color === opp && s.type !== "k").length;
  if (target === "win") {
    const mine = c.board().flat().filter((s) => s && s.color === b.myColor).map((s) => s!.type);
    if (oppMaterial === 0 && (mine.includes("q") || mine.includes("r"))) return "won";
    if (b.promoted && current === "win") return "won";
    if (b.myMoves >= 15 && current === "win") return "won";
    return null;
  }
  if (c.isStalemate() || c.isInsufficientMaterial() || c.isThreefoldRepetition() || c.isDraw()) return "held";
  if (oppMaterial === 0) return "held";
  if (b.myMoves >= 8 && current !== null && keeps(current, "draw")) return "held";
  return null;
}
