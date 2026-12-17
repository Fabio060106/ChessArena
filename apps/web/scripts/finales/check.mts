/**
 * Vérification des positions de la Culture des finales : pour chaque position, TOUS les coups légaux sont
 * évalués par Stockfish (profondeur donnée), du point de vue du camp au trait.
 *
 *   npx tsx scripts/finales/check.mts <fichier id|fen> [profondeur]
 *
 * Sert à fixer le verdict d'une carte et la liste des coups acceptés (ceux qui gardent le verdict).
 * Limite connue : quelques nulles théoriques (fou de la mauvaise couleur…) restent à +1 pour le moteur ;
 * elles sont tranchées par la théorie (tables de finales) et marquées comme telles dans les cartes.
 */
import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { MATE_CP, UciEngine } from "../../../../services/analysis/src/uci.ts";

const [file, depthArg] = process.argv.slice(2);
const depth = Number(depthArg ?? 20);
const cmd = `${process.execPath} ${new URL("../../../../node_modules/stockfish/bin/stockfish-19-single.js", import.meta.url).pathname}`;
let e = new UciEngine({ command: cmd, hashMb: 64, evalTimeoutMs: 600_000 });
await e.init();

/** Score (centipions, camp au trait de `fen`) après le coup ; ±MATE pour un mat. */
async function scoreAfter(fen: string, move: { from: string; to: string; promotion?: string }): Promise<number> {
  const c = new Chess(fen);
  c.move(move);
  if (c.isCheckmate()) return MATE_CP;
  if (c.isDraw() || c.isStalemate()) return 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await e.evaluate(c.fen(), Math.max(8, depth - 1));
      return -r.cp;
    } catch {
      e = new UciEngine({ command: cmd, hashMb: 64, evalTimeoutMs: 600_000 });
      await e.init();
    }
  }
  return NaN;
}

const show = (cp: number) => (Math.abs(cp) > MATE_CP - 1000 ? (cp > 0 ? `#${MATE_CP - cp}` : `-#${MATE_CP + cp}`) : (cp / 100).toFixed(2));

for (const line of readFileSync(file!, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#"))) {
  const [id, fen] = line.split("|").map((x) => x.trim()) as [string, string];
  let c: Chess;
  try { c = new Chess(fen); } catch (err) { console.log(`${id} FEN INVALIDE ${(err as Error).message}`); continue; }
  const moves = c.moves({ verbose: true });
  const scored: Array<[string, number]> = [];
  await e.newGame().catch(() => {});
  for (const m of moves) scored.push([m.san, await scoreAfter(fen, { from: m.from, to: m.to, promotion: m.promotion })]);
  scored.sort((a, b) => b[1] - a[1]);
  console.log(`${id} (${c.turn() === "w" ? "Blancs" : "Noirs"}) : ${scored.map(([s, v]) => `${s} ${show(v)}`).join(" | ")}`);
}
e.quit();
