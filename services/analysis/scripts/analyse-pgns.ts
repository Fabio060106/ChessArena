/**
 * Banc d'essai : analyse de VRAIES parties humaines (témoin), avec exactement le même calcul
 * qu'en production (Stockfish, MultiPV 2). Sortie au même format que simulate.ts.
 *
 *   npx tsx scripts/analyse-pgns.ts --input parties.txt --profile wc --rating 2750 --out /tmp/sim/wc.jsonl
 *
 * Format d'entrée : une partie par ligne « id|Blancs|Noirs|résultat|coups SAN séparés par des espaces ».
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Chess } from "chess.js";
import type { AnalysisRequest } from "@chessarena/shared";
import { UciEngine } from "../src/uci.js";
import { aggregatePlayers, computeMoveAnalyses, replay, DEFAULT_METRICS } from "../src/metrics.js";

const { values: a } = parseArgs({
  options: {
    input: { type: "string" }, out: { type: "string" }, profile: { type: "string", default: "human" },
    rating: { type: "string", default: "2000" }, depth: { type: "string", default: "14" },
    stockfish: { type: "string", default: process.env.STOCKFISH_CMD ?? `${process.execPath} ${new URL("../../../node_modules/stockfish/bin/stockfish-19-single.js", import.meta.url).pathname}` },
  },
});
if (!a.input || !a.out) throw new Error("--input et --out requis");
const depth = Number(a.depth);
const done = new Set(existsSync(a.out) ? readFileSync(a.out, "utf8").split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { id: string }).id) : []);
const sf = new UciEngine({ command: a.stockfish!, hashMb: 64, evalTimeoutMs: 120_000 });
await sf.init();
for (const line of readFileSync(a.input, "utf8").split("\n").filter(Boolean)) {
  const [id, white, black, result, sans] = line.split("|") as [string, string, string, string, string];
  const gid = `${a.profile}-${id}`;
  if (done.has(gid)) continue;
  const c = new Chess();
  for (const m of sans.trim().split(/\s+/)) c.move(m);
  const pgn = c.pgn();
  const { positions, moves } = replay(pgn);
  await sf.newGame();
  const evals = [];
  for (const p of positions) evals.push(p.terminal ?? (await sf.evaluate(p.fen, depth, { multiPv: 2 })));
  const times = moves.map(() => 0);
  const analyses = computeMoveAnalyses(moves, positions, evals, times, DEFAULT_METRICS);
  const rating = Number(a.rating);
  const req: AnalysisRequest = {
    gameId: gid, pgn, timeControl: "rapid_5_0", moveTimesMs: times, focusLoss: { w: 0, b: 0 }, currency: "PLAY",
    players: { w: { userId: white, rating }, b: { userId: black, rating } },
  };
  const players = aggregatePlayers(req, analyses, DEFAULT_METRICS, depth);
  appendFileSync(a.out, JSON.stringify({ id: gid, profile: a.profile, kind: "real", subjectColor: "w", depth, plies: moves.length, result, cheatedPlies: [], pgn, moves: analyses, players }) + "\n");
  console.log(`${gid} ${moves.length} demi-coups : ${players.map((p) => `${p.userId} ACPL ${p.acpl} crit ${p.criticalFound}/${p.criticalMoves} profonds ${p.deepMatched}/${p.deepMoves}`).join(" · ")}`);
}
sf.quit();
