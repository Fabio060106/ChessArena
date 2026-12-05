// Analyse profonde, hors ligne, de parties (Championnat du monde…) : chaque position à profondeur fixe en MultiPV,
// puis les moments critiques plus profond, avec Leela (second avis, chances pratiques) et Maia (ce qu'un humain joue).
// Usage : npx tsx scripts/deep-eval.mjs <parties.txt> <cache.json> [--depth 20] [--deep 24] [--workers 2]
// parties.txt : une partie par ligne « id|Blancs|Noirs|résultat|coups SAN séparés par des espaces ».
// Le cache garde tout (relance = reprise). Rien n'est écrit dans le site : le script build-reviews.mjs s'en charge.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { startLeela, startMaia } from "./maia.mjs";

const [, , GAMES, CACHE, ...rest] = process.argv;
const opt = (k, d) => { const i = rest.indexOf(k); return i < 0 ? d : rest[i + 1]; };
const DEPTH = Number(opt("--depth", "20"));
const DEEP = Number(opt("--deep", "24"));
const WORKERS = Number(opt("--workers", "2"));
const ROOT = new URL("..", import.meta.url).pathname;
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
let dirty = 0;
const save = () => { writeFileSync(CACHE, JSON.stringify(cache)); dirty = 0; };

class Engine {
  constructor() {
    this.p = spawn("node", [`${ROOT}../../node_modules/stockfish/bin/stockfish-19-single.js`]);
    this.buf = ""; this.w = null;
    this.p.stdout.on("data", (d) => { this.buf += d; if (this.w && this.buf.includes("bestmove")) { const b = this.buf; this.buf = ""; const f = this.w; this.w = null; f(b); } });
    this.send("uci"); this.send("setoption name Hash value 512");
  }
  send(s) { this.p.stdin.write(s + "\n"); }
  async run(fen, depth, multipv) {
    this.send(`setoption name MultiPV value ${multipv}`);
    let t;
    const out = await new Promise((r) => { this.w = r; this.send(`position fen ${fen}`); this.send(`go depth ${depth}`); t = setTimeout(() => { if (this.w === r) this.send("stop"); }, 600000); });
    clearTimeout(t);
    const best = new Map();
    let reached = 0;
    for (const l of out.split("\n")) {
      const m = / depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* nodes (\d+).* pv (.+)$/.exec(l);
      if (!m) continue;
      const d = Number(m[1]);
      if (d < reached) continue;
      if (d > reached && Number(m[2]) === 1) { reached = d; }
      best.set(Number(m[2]), { d, cp: m[3] === "cp" ? Number(m[4]) : null, mate: m[3] === "mate" ? Number(m[4]) : null, pv: m[6].trim().split(" ").slice(0, 16) });
    }
    return [...best.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v).filter((v) => v.d >= reached - 1);
  }
}
const engines = Array.from({ length: WORKERS }, () => new Engine());
const free = [...engines], waiting = [];
async function analyse(fen, depth, multipv) {
  const key = `${fen.split(" ").slice(0, 4).join(" ")}|${depth}|${multipv}`;
  if (cache[key]) return cache[key];
  const e = free.pop() ?? await new Promise((r) => waiting.push(r));
  try {
    const r = await e.run(fen, depth, multipv);
    cache[key] = r;
    if (++dirty >= 5) save();
    return r;
  } finally { const n = waiting.shift(); if (n) n(e); else free.push(e); }
}

const games = readFileSync(GAMES, "utf8").trim().split("\n").map((l) => { const [id, w, b, r, m] = l.split("|"); return { id, w, b, r, sans: m.trim().split(/\s+/) }; });
const fensOf = (g) => { const c = new Chess(); const f = [c.fen()]; for (const s of g.sans) { c.move(s); f.push(c.fen()); } return f; };

// 1) toutes les positions (après le 4e coup : avant, c'est la théorie la plus connue)
const all = games.flatMap((g) => fensOf(g).slice(6).filter((f) => new Chess(f).moves().length > 0));
console.log(`${games.length} parties, ${all.length} positions (profondeur ${DEPTH}, MultiPV 3, ${WORKERS} moteurs)`);
let done = 0; const t0 = Date.now();
await Promise.all(all.map(async (f) => {
  await analyse(f, DEPTH, 3);
  if (++done % 20 === 0) console.log(`${done}/${all.length} · ${Math.round((Date.now() - t0) / 60000)} min`);
}));
save();

// 2) moments critiques : grosse variation d'évaluation, ou un seul bon coup → profondeur DEEP
const win = (l, white) => { const cp = l.mate != null ? (l.mate > 0 ? 2000 : -2000) : l.cp; const w = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1); return white ? w : 100 - w; };
const critical = [];
for (const g of games) {
  const f = fensOf(g);
  for (let i = 6; i < f.length - 1; i++) {
    const a = cache[`${f[i].split(" ").slice(0, 4).join(" ")}|${DEPTH}|3`], b = cache[`${f[i + 1].split(" ").slice(0, 4).join(" ")}|${DEPTH}|3`];
    if (!a?.length) continue;
    const whiteToMove = f[i].split(" ")[1] === "w";
    const loss = b?.length ? win(a[0], whiteToMove) - (100 - win(b[0], !whiteToMove)) : 0;
    const only = a.length > 1 ? win(a[0], whiteToMove) - win(a[1], whiteToMove) : 0;
    if (loss >= 8 || only >= 12) critical.push(f[i]);
  }
}
console.log(`${critical.length} moments critiques → profondeur ${DEEP}`);
done = 0;
await Promise.all(critical.map(async (f) => { await analyse(f, DEEP, 3); if (++done % 10 === 0) console.log(`critiques ${done}/${critical.length} · ${Math.round((Date.now() - t0) / 60000)} min`); }));
save();

// 3) Leela (chances pratiques) et Maia 1900 (probabilité humaine) sur toutes les positions
const leela = startLeela();
const maia = startMaia(1900);
done = 0;
for (const f of all) {
  const k = f.split(" ").slice(0, 4).join(" ");
  if (leela && !cache[`lz|${k}`]) { const r = await leela.evaluate(f, 800); if (r) cache[`lz|${k}`] = { cp: r.cp, wdl: r.wdl, best: r.best, pv: r.pv.slice(0, 10) }; }
  if (maia && !cache[`maia|${k}`]) { const p = await maia.policy(f); cache[`maia|${k}`] = p.slice(0, 8); }
  if (++done % 50 === 0) { save(); console.log(`Leela/Maia ${done}/${all.length}`); }
}
save();
leela?.stop(); maia?.stop();
for (const e of engines) e.p.kill();
console.log(`terminé en ${Math.round((Date.now() - t0) / 60000)} min`);
