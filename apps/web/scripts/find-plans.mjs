// Plans des lignes de répertoire : pour la position de fin de chaque ligne, la suite de Stockfish et ce qu'elle rapporte
// positionnellement (avant-postes, colonnes, structure, fous, complexes de couleur, espace, roi), plus les atouts durables
// de chaque camp. But : dire au joueur COMMENT on obtient l'avantage, pas seulement qu'il existe.
// Usage : npx tsx scripts/find-plans.mjs [--depth 18] [--workers 2] [--only id,id]
// Écrit public/plans.json. Analyses gardées dans scripts/.plans-cache.json (relance = reprise).
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { REPERTOIRES } from "../lib/repertoireBook.ts";
import { epdOf } from "../lib/openingBook.ts";
import { portrait, positionalGains } from "../lib/positional.ts";
import { startLeela } from "./maia.mjs";
import { norms, pieceValues, standouts, startStaticEval } from "./pieceValues.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const DEPTH = Number(opt("--depth", "18"));
const WORKERS = Number(opt("--workers", "2"));
const ONLY = opt("--only", "") ? new Set(opt("--only", "").split(",")) : null;
const ROOT = new URL("..", import.meta.url).pathname;
const CACHE = `${ROOT}scripts/.plans-cache.json`;
const OUT = `${ROOT}public/plans.json`;
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
const save = () => writeFileSync(CACHE, JSON.stringify(cache));

class Engine {
  constructor() {
    this.p = spawn("node", [`${ROOT}../../node_modules/stockfish/bin/stockfish-19-single.js`]);
    this.buf = ""; this.w = null;
    this.p.stdout.on("data", (d) => { this.buf += d; if (this.w && this.buf.includes("bestmove")) { const b = this.buf; this.buf = ""; const f = this.w; this.w = null; f(b); } });
    this.send("uci"); this.send("setoption name Hash value 256");
  }
  send(s) { this.p.stdin.write(s + "\n"); }
  async run(fen, depth) {
    this.send("ucinewgame");
    const out = await new Promise((r) => { this.w = r; this.send(`position fen ${fen}`); this.send(`go depth ${depth}`); });
    let best = null;
    for (const l of out.split("\n")) {
      const m = / depth (\d+) .*score (cp|mate) (-?\d+).* pv (.+)$/.exec(l);
      if (!m) continue;
      const cp = m[2] === "cp" ? Number(m[3]) : (Number(m[3]) > 0 ? 3000 - Number(m[3]) : -3000 - Number(m[3]));
      best = { depth: Number(m[1]), cp, pv: m[4].trim().split(" ").slice(0, 18) };
    }
    return best;
  }
}
const engines = Array.from({ length: WORKERS }, () => new Engine());
const leela = startLeela();
const statics = startStaticEval();
const valuesAt = new Map(); // fin de plan → valeurs des pièces
console.log(leela ? "Leela (réseau expert) : chances pratiques de chaque ligne" : "Leela absente");
const free = [...engines], waiting = [];
async function analyse(fen) {
  const key = `${epdOf(fen)}|${DEPTH}`;
  if (cache[key]) return cache[key];
  const e = free.pop() ?? await new Promise((r) => waiting.push(r));
  try { const r = await e.run(fen, DEPTH); cache[key] = r; save(); return r; }
  finally { const n = waiting.shift(); if (n) n(e); else free.push(e); }
}

/** Joue la suite du moteur et s'arrête sur une position calme (pas au milieu d'un échange), entre 6 et 16 demi-coups. */
function quietEnd(fen, pv) {
  const c = new Chess(fen);
  const sans = [];
  let quiet = null;
  for (const u of pv.slice(0, 16)) {
    let m;
    try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    sans.push(m.san);
    if (sans.length >= 6 && !m.captured && !c.inCheck()) quiet = { fen: c.fen(), n: sans.length };
  }
  return quiet ? { fen: quiet.fen, sans: sans.slice(0, quiet.n) } : { fen: c.fen(), sans };
}

const jobs = [];
for (const r of REPERTOIRES) {
  if (ONLY && !ONLY.has(r.id)) continue;
  for (const l of r.lines) {
    const c = new Chess();
    for (const san of l.moves.split(" ")) c.move(san);
    jobs.push({ rep: r.id, side: r.side, line: l.name, fen: c.fen() });
  }
}
console.log(`${jobs.length} lignes (profondeur ${DEPTH}, ${WORKERS} moteurs)`);
let done = 0;
const t0 = Date.now();
const out = {};
await Promise.all(jobs.map(async (j) => {
  const a = await analyse(j.fen);
  done++;
  process.stdout.write(`\r${done}/${jobs.length} lignes · ${Math.round((Date.now() - t0) / 60000)} min   `);
  if (!a?.pv?.length) return;
  const turn = new Chess(j.fen).turn();
  const evalForRep = (turn === j.side ? 1 : -1) * a.cp; // centipions du point de vue du camp du répertoire
  const end = quietEnd(j.fen, a.pv);
  const opp = j.side === "w" ? "b" : "w";
  const gains = positionalGains(j.fen, end.fen, j.side).slice(0, 4);
  const concessions = positionalGains(j.fen, end.fen, opp).slice(0, 2);
  const p = portrait(end.fen);
  // Leela : gains / nulles / pertes (‰) vus du camp du répertoire
  const lz = leela ? await leela.evaluate(j.fen, 500) : null;
  const leelaWdl = lz ? (turn === j.side ? lz.wdl : [lz.wdl[2], lz.wdl[1], lz.wdl[0]]) : null;
  valuesAt.set(`${j.rep}|${j.line}`, { fen: end.fen, values: await pieceValues(statics, end.fen) });
  (out[j.rep] ??= {})[j.line] = {
    eval: evalForRep,
    leela: leelaWdl,
    // la suite, à partir de la fin de ligne
    plan: end.sans,
    gains, concessions,
    assets: p[j.side].slice(0, 3),
    counter: p[opp].slice(0, 2),
  };
}));
// les pièces qui font la différence, par rapport à la valeur habituelle de chaque type (mesurée sur toutes les fins de plan)
const nrm = norms([...valuesAt.values()].flatMap((x) => x.values));
for (const [k, { values }] of valuesAt) {
  const [rep, line] = k.split("|");
  const side = jobs.find((j) => j.rep === rep && j.line === line)?.side;
  const st = standouts(values, nrm);
  const plan = out[rep]?.[line];
  if (!plan) continue;
  // d'abord tes pièces fortes et ses pièces faibles (ce qui te favorise), puis l'inverse
  plan.pieces = [...st.filter((x) => (x.color === side) === (x.delta > 0)), ...st.filter((x) => (x.color === side) !== (x.delta > 0))].slice(0, 4).map((x) => ({ text: x.text, good: (x.color === side) === (x.delta > 0) }));
}
statics.stop();
console.log("valeurs habituelles (échelle du réseau) :", JSON.stringify(nrm));
for (const e of engines) e.p.kill();
leela?.stop();
writeFileSync(OUT, JSON.stringify({ builtAt: new Date().toISOString(), depth: DEPTH, source: "Stockfish 19 + analyse positionnelle", reps: out }));
const n = Object.values(out).reduce((s, x) => s + Object.keys(x).length, 0);
const withGains = Object.values(out).flatMap((x) => Object.values(x)).filter((x) => x.gains.length).length;
console.log(`\n${n} lignes analysées, ${withGains} avec un gain positionnel identifié → ${OUT}`);
