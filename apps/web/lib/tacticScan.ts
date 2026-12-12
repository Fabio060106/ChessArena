import type { RepertoireGame } from "@chessarena/shared";
import { Engine, pvToSan, scoreToCp, terminalScore, type EngineLine } from "./engine";
import { replayFromPgn } from "./replay";
import { acceptedMoves, findMistakes, winOf, type TacticCard } from "./tactics";
import { isEndgameFen, WINNING, type EndgameCard } from "./endgames";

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

/**
 * Finales gâchées : dans une partie que tu n'as pas gagnée, la première position de finale où tu étais nettement
 * gagnant (confirmée par une analyse plus profonde). Seules les positions de finale sont analysées : c'est rapide.
 * Rend undefined si l'analyse a été interrompue, null s'il n'y a rien.
 */
export async function scanEndgame(engine: Engine, g: RepertoireGame, opts: { quick?: number; deep?: number; stopped?: () => boolean } = {}): Promise<Omit<EndgameCard, "streak" | "due" | "ok" | "fail" | "seen" | "created"> | null | undefined> {
  if (g.outcome === "win") return null;
  const quick = opts.quick ?? 10, deep = opts.deep ?? 16;
  let steps;
  try { steps = replayFromPgn(g.pgn); } catch { return null; }
  const mine = (cp: number) => (g.color === "w" ? winOf(cp) : 100 - winOf(cp));
  for (let ply = 20; ply < steps.length - 1; ply++) {
    if ((ply % 2 === 0 ? "w" : "b") !== g.color || !isEndgameFen(steps[ply]!.fen)) continue;
    if (opts.stopped?.()) return undefined;
    const fen = steps[ply]!.fen;
    const q = await engine.analyse(fen, quick);
    if (!q) return undefined;
    if (mine(scoreToCp(q.score)) < WINNING) continue;
    const d = await engine.analyse(fen, deep);
    if (!d) return undefined;
    const before = mine(scoreToCp(d.score));
    if (before < 80) continue;
    return {
      game: g.gameId, ply, fen, color: g.color, last: steps[ply]!.uci, played: steps[ply + 1]!.san ?? "", best: [],
      line: pvToSan(fen, d.pv, 10), before: Math.round(before), after: g.outcome === "draw" ? 50 : 0,
      opp: g.opponent, date: g.endedAt.slice(0, 10), kind: "endgame", result: g.outcome,
    };
  }
  return null;
}
