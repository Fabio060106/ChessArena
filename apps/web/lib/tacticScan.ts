import type { RepertoireGame } from "@chessarena/shared";
import { Engine, pvToSan, scoreToCp, terminalScore, type EngineLine } from "./engine";
import { replayFromPgn } from "./replay";
import { acceptedMoves, findMistakes, winOf, type TacticCard } from "./tactics";

type NewCard = Omit<TacticCard, "streak" | "due" | "ok" | "fail" | "seen" | "created">;

/** Plusieurs meilleures suites d'une position (MultiPV) ; [] si la recherche a été interrompue. */
function bestLines(engine: Engine, fen: string, depth: number, n: number): Promise<EngineLine[]> {
  let last: EngineLine[] = [];
  return engine.analyseLines(fen, depth, n, (ls) => { last = ls; }).then((best) => (best ? (last.length ? last : [best]) : []));
}

/**
 * Analyse une de tes parties pour la tactique : une évaluation rapide de chaque position, puis, là où ton coup a fait
 * basculer la partie, une analyse plus profonde (3 meilleures suites) qui confirme la faute et donne les bons coups.
 * `stopped()` : on arrête tout de suite (page quittée). Rend null si l'analyse a été interrompue.
 */
export async function scanGame(engine: Engine, g: RepertoireGame, opts: { quick?: number; deep?: number; stopped?: () => boolean; onStep?: (done: number, total: number) => void } = {}): Promise<NewCard[] | null> {
  const quick = opts.quick ?? 10, deep = opts.deep ?? 16;
  let steps;
  try { steps = replayFromPgn(g.pgn); } catch { return []; }
  if (steps.length < 6) return [];
  const cps: number[] = [];
  for (let i = 0; i < steps.length; i++) {
    if (opts.stopped?.()) return null;
    const term = terminalScore(steps[i]!.fen);
    if (term) { cps.push(scoreToCp(term)); continue; }
    const l = await engine.analyse(steps[i]!.fen, quick);
    if (!l) return null;
    cps.push(scoreToCp(l.score));
    opts.onStep?.(i + 1, steps.length);
  }
  const mine = (cp: number) => (g.color === "w" ? winOf(cp) : 100 - winOf(cp));
  const out: NewCard[] = [];
  for (const m of findMistakes(cps, g.color)) {
    if (opts.stopped?.()) return null;
    const fen = steps[m.ply]!.fen;
    const played = steps[m.ply + 1]!.san!;
    const lines = await bestLines(engine, fen, deep, 3);
    if (!lines.length) return null;
    // la faute se confirme en profondeur : ton coup laisse bien moins que le meilleur
    const afterTerm = terminalScore(steps[m.ply + 1]!.fen);
    const afterLine = afterTerm ? null : await engine.analyse(steps[m.ply + 1]!.fen, deep - 2);
    if (!afterTerm && !afterLine) return null;
    const after = mine(scoreToCp(afterTerm ?? afterLine!.score));
    const scored = lines.map((l) => ({ san: pvToSan(fen, l.pv, 1)[0] ?? "", win: mine(scoreToCp(l.score)), line: l })).filter((x) => x.san);
    if (!scored.length || scored[0]!.win - after < 15) continue;
    const best = acceptedMoves(scored, played);
    if (!best.length) continue;
    const top = scored[0]!.line;
    const mate = top.score.mate !== null && (g.color === "w" ? top.score.mate > 0 : top.score.mate < 0) ? Math.abs(top.score.mate) : undefined;
    out.push({
      game: g.gameId, ply: m.ply, fen, color: g.color, last: steps[m.ply]!.uci, played, best,
      line: pvToSan(fen, top.pv, 6), before: Math.round(mine(cps[m.ply]!)), after: Math.round(after),
      ...(mate ? { mate } : {}), opp: g.opponent, date: g.endedAt.slice(0, 10),
    });
  }
  return out;
}
