// Évaluations Stockfish précalculées des positions de la base de maîtres (les plus jouées) : le site les utilise
// pour juger un répertoire sans tout recalculer dans le navigateur.
// Usage : npx tsx scripts/master-evals.mjs [--min-games 50] [--depth 18] [--workers 2]
// Écrit public/master/e/<shard>.json : { epd: [cp (point de vue des Blancs), meilleur coup UCI, profondeur] }.
// Cache : scripts/.master-evals-cache.json (relance = reprise).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { shardOf } from "../lib/masterDb.ts";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const MIN = Number(opt("--min-games", "50")), DEPTH = Number(opt("--depth", "18")), WORKERS = Number(opt("--workers", "2"));
const ROOT = new URL("..", import.meta.url).pathname;
const CACHE = `${ROOT}scripts/.master-evals-cache.json`;
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
let dirty = 0;
const save = () => { writeFileSync(CACHE, JSON.stringify(cache)); dirty = 0; };

// positions : celles de la base avec au moins MIN parties, et les positions après chacun de leurs coups joués ≥ MIN/2 fois
const todo = new Set();
for (const f of readdirSync(`${ROOT}public/master/s`)) {
  const s = JSON.parse(readFileSync(`${ROOT}public/master/s/${f}`, "utf8"));
  for (const [epd, rows] of Object.entries(s)) {
    const total = rows.reduce((a, r) => a + r[1], 0);
    if (total < MIN) continue;
    todo.add(epd);
    for (const r of rows) if (r[1] >= MIN / 2) {
      const c = new Chess(`${epd} 0 1`);
      try { c.move({ from: r[0].slice(0, 2), to: r[0].slice(2, 4), promotion: r[0][4] }); } catch { continue; }
      todo.add(c.fen().split(" ").slice(0, 4).join(" "));
    }
  }
}
const list = [...todo].filter((e) => !cache[e] && !new Chess(`${e} 0 1`).isGameOver());
console.log(`${todo.size} positions (≥ ${MIN} parties), ${list.length} à calculer, profondeur ${DEPTH}`);

class Engine {
  constructor() {
    this.p = spawn("node", [`${ROOT}../../node_modules/stockfish/bin/stockfish-19-single.js`]);
    this.buf = ""; this.w = null;
    this.p.stdout.on("data", (d) => { this.buf += d; if (this.w && this.buf.includes("bestmove")) { const b = this.buf; this.buf = ""; const f = this.w; this.w = null; f(b); } });
    this.p.stdin.write("uci\nsetoption name Hash value 128\n");
  }
  async run(fen) {
    const out = await new Promise((r) => { this.w = r; this.p.stdin.write(`position fen ${fen}\ngo depth ${DEPTH}\n`); });
    let best = null;
    for (const l of out.split("\n")) {
      const m = / depth (\d+) .*score (cp|mate) (-?\d+).* pv (\S+)/.exec(l);
      if (m) best = { d: Number(m[1]), cp: m[2] === "cp" ? Number(m[3]) : Number(m[3]) > 0 ? 10000 : -10000, uci: m[4] };
    }
    return best;
  }
}
const engines = Array.from({ length: WORKERS }, () => new Engine());
let i = 0; const t0 = Date.now();
await Promise.all(engines.map(async (e) => {
  while (i < list.length) {
    const epd = list[i++];
    const r = await e.run(`${epd} 0 1`);
    if (r) { const black = epd.split(" ")[1] === "b"; cache[epd] = [black ? -r.cp : r.cp, r.uci, r.d]; }
    if (++dirty >= 50) { save(); console.log(`${Object.keys(cache).length}/${todo.size} · ${Math.round((Date.now() - t0) / 60000)} min`); }
  }
}));
save();
for (const e of engines) e.p.kill();
// fichiers du site
const out = {};
for (const [epd, v] of Object.entries(cache)) (out[shardOf(epd)] ??= {})[epd] = v;
mkdirSync(`${ROOT}public/master/e`, { recursive: true });
for (const [sh, v] of Object.entries(out)) writeFileSync(`${ROOT}public/master/e/${sh}.json`, JSON.stringify(v));
console.log(`terminé : ${Object.keys(cache).length} évaluations en ${Math.round((Date.now() - t0) / 60000)} min`);
