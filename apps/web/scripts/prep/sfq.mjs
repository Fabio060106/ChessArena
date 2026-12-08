// Analyse ponctuelle : npx tsx scripts/prep/sfq.mjs "<coups SAN depuis le départ>" [profondeur] [suites] [--null]
import { spawn } from "node:child_process";
import { Chess } from "chess.js";
const [moves, d = "22", mpv = "3"] = process.argv.slice(2);
const c = new Chess(); for (const m of moves.split(" ").filter(Boolean)) c.move(m);
let fen = c.fen();
if (process.argv.includes("--null")) { const p = fen.split(" "); p[1] = p[1] === "w" ? "b" : "w"; p[3] = "-"; fen = p.join(" "); }
const ROOT = new URL(".", import.meta.url).pathname;
const p = spawn("node", [`${ROOT}../../../../node_modules/stockfish/bin/stockfish-19-single.js`]);
let buf = "";
p.stdout.on("data", (x) => {
  buf += x;
  if (buf.includes("bestmove")) {
    const by = new Map();
    for (const l of buf.split("\n")) { const m = / depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/.exec(l); if (m) by.set(m[2], [m[3], Number(m[4]), m[5].trim().split(" ")]); }
    const white = fen.split(" ")[1] === "w";
    for (const [, [t, v, pv]] of by) {
      const cc = new Chess(fen); const s = [];
      for (const u of pv.slice(0, 14)) { try { s.push(cc.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } }
      const sc = t === "mate" ? `#${white ? v : -v}` : ((white ? v : -v) / 100).toFixed(2);
      console.log(sc, s.join(" "));
    }
    p.kill(); process.exit(0);
  }
});
p.stdin.write(`uci\nsetoption name Hash value 128\nsetoption name MultiPV value ${mpv}\nposition fen ${fen}\ngo depth ${d}\n`);
