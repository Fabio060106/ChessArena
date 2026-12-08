// Analyse profonde d'une partie pour la commenter : à chaque coup, les 3 meilleures suites de Stockfish (et la valeur du
// coup joué s'il n'en fait pas partie), plus l'avis de Leela. Usage : npx tsx scripts/prep/game-analyse.mjs "<coups SAN>" out.json [--depth 22] [--from 1]
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { startLeela } from "../maia.mjs";

const [moves, OUT] = process.argv.slice(2);
const opt = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1]; };
const DEPTH = Number(opt("--depth", "22")), FROM = Number(opt("--from", "1"));
const ROOT = new URL(".", import.meta.url).pathname;
class SF {
  constructor() {
    this.p = spawn("node", [`${ROOT}../../../../node_modules/stockfish/bin/stockfish-19-single.js`]);
    this.buf = ""; this.w = null;
    this.p.stdout.on("data", (d) => { this.buf += d; if (this.w && this.buf.includes("bestmove")) { const b = this.buf; this.buf = ""; const f = this.w; this.w = null; f(b); } });
    this.p.stdin.write("uci\nsetoption name Hash value 128\n");
  }
  async lines(fen, depth, mpv) {
    const out = await new Promise((r) => { this.w = r; this.p.stdin.write(`setoption name MultiPV value ${mpv}\nposition fen ${fen}\ngo depth ${depth}\n`); });
    const by = new Map();
    for (const l of out.split("\n")) {
      const m = / depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/.exec(l);
      if (m) by.set(Number(m[2]), { cp: m[3] === "cp" ? Number(m[4]) : (Number(m[4]) > 0 ? 10000 - Number(m[4]) : -10000 - Number(m[4])), pv: m[5].trim().split(" ").slice(0, 14) });
    }
    return [...by.values()];
  }
  quit() { this.p.kill(); }
}
const san = (fen, ucis) => { const c = new Chess(fen); const out = []; for (const u of ucis) { try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } } return out; };
const sans = moves.split(" ");
const c = new Chess(); const items = [];
for (let i = 0; i < sans.length; i++) { items.push({ ply: i + 1, fen: c.fen(), played: sans[i] }); c.move(sans[i]); }
items.push({ ply: sans.length + 1, fen: c.fen(), played: null });
const res = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
const todo = items.filter((x) => x.ply >= FROM && !res[x.ply]);
const sfs = [new SF(), new SF()];
const leela = startLeela();
let k = 0;
await Promise.all(sfs.map(async (e) => {
  while (k < todo.length) {
    const it = todo[k++];
    const white = it.fen.split(" ")[1] === "w";
    const ls = (await e.lines(it.fen, DEPTH, 3)).map((l) => ({ cp: white ? l.cp : -l.cp, pv: san(it.fen, l.pv) }));
    let playedCp = null;
    if (it.played && !ls.some((l) => l.pv[0] === it.played)) {
      const c2 = new Chess(it.fen); c2.move(it.played);
      const r = await e.lines(c2.fen(), DEPTH - 2, 1);
      if (r[0]) playedCp = c2.fen().split(" ")[1] === "w" ? r[0].cp : -r[0].cp;
    } else if (it.played) playedCp = ls.find((l) => l.pv[0] === it.played).cp;
    res[it.ply] = { fen: it.fen, played: it.played, lines: ls, playedCp };
    writeFileSync(OUT, JSON.stringify(res));
    process.stdout.write(`${it.ply} `);
  }
}));
if (leela) {
  for (const it of items) {
    if (it.ply < FROM || res[it.ply]?.leela) continue;
    const r = await leela.evaluate(it.fen, 800);
    if (r) res[it.ply].leela = { wdl: r.wdl, white: it.fen.split(" ")[1] === "w", pv: san(it.fen, r.pv).slice(0, 8) };
    writeFileSync(OUT, JSON.stringify(res));
  }
  leela.stop();
}
sfs.forEach((s) => s.quit());
console.log("\nterminé");
