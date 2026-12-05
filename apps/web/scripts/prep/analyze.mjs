// Préparation personnalisée d'un joueur à partir de ses parties : on ne regarde que les positions qui restent théoriques
// (au moins MIN parties de maîtres), et dans chacune :
//  - ses imprécisions : le coup qu'il joue perd par rapport au meilleur (Stockfish), confirmé ou non par Leela ;
//  - ses armes possibles : un coup rare chez les maîtres, aussi bon que le principal pour les deux moteurs, après lequel
//    les réponses naturelles d'un joueur 2000-2400 (Maia 1900) sont souvent des erreurs.
// Usage : npx tsx scripts/prep/analyze.mjs <games.json> <cache.json> <out.json> [--min 20] [--max-ply 24] [--depth 18]
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { shardOf } from "../../lib/masterDb.ts";
import { startLeela, startMaia } from "../maia.mjs";

const [GAMES, CACHE, OUT] = process.argv.slice(2);
const args = process.argv.slice(5);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const MIN = Number(opt("--min", "20")), MAX_PLY = Number(opt("--max-ply", "24")), DEPTH = Number(opt("--depth", "18"));
const ROOT = new URL("../..", import.meta.url).pathname;
const games = JSON.parse(readFileSync(GAMES, "utf8"));
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
const save = () => writeFileSync(CACHE, JSON.stringify(cache));

const shards = new Map();
const masterRows = (epd) => { const sh = shardOf(epd); if (!shards.has(sh)) shards.set(sh, existsSync(`${ROOT}public/master/s/${sh}.json`) ? JSON.parse(readFileSync(`${ROOT}public/master/s/${sh}.json`, "utf8")) : {}); return shards.get(sh)[epd] ?? []; };
const epdOf = (fen) => fen.split(" ").slice(0, 4).join(" ");
const winPct = (cp) => 100 / (1 + Math.exp(-0.00368208 * cp));

// ---- 1. arbre de ses positions théoriques -------------------------------------------------------------------------
const pos = new Map(); // epd → { fen, side, ply, sans (chemin), reach, played: Map(san → {n, pts}) }
for (const g of games) {
  const c = new Chess(); const path = [];
  const pts = g.res === "+" ? 1 : g.res === "=" ? 0.5 : 0;
  for (const [i, san] of g.moves.entries()) {
    if (i >= MAX_PLY) break;
    const fen = c.fen(), e = epdOf(fen);
    const rows = masterRows(e), total = rows.reduce((a, r) => a + r[1], 0);
    if (total < MIN) break;
    if (c.turn() === g.side) {
      const p = pos.get(e) ?? { fen, side: g.side, ply: i, sans: [...path], reach: 0, total, played: new Map() };
      p.reach++;
      const s = p.played.get(san) ?? { n: 0, pts: 0 }; s.n++; s.pts += pts; p.played.set(san, s);
      pos.set(e, p);
    }
    c.move(san); path.push(san);
  }
}
const list = [...pos.values()].sort((a, b) => b.reach - a.reach || a.ply - b.ply);
console.log(`${list.length} positions théoriques où il a le trait (≥ ${MIN} parties de maîtres, ≤ ${MAX_PLY} demi-coups)`);

// ---- moteurs --------------------------------------------------------------------------------------------------------
class SF {
  constructor() {
    this.p = spawn("node", [`${ROOT}../../node_modules/stockfish/bin/stockfish-19-single.js`]);
    this.buf = ""; this.w = null;
    this.p.stdout.on("data", (d) => { this.buf += d; if (this.w && this.buf.includes("bestmove")) { const b = this.buf; this.buf = ""; const f = this.w; this.w = null; f(b); } });
    this.p.stdin.write("uci\nsetoption name Hash value 128\n");
  }
  async lines(fen, depth, mpv) {
    const out = await new Promise((r) => { this.w = r; this.p.stdin.write(`setoption name MultiPV value ${mpv}\nposition fen ${fen}\ngo depth ${depth}\n`); });
    const by = new Map();
    for (const l of out.split("\n")) {
      const m = / depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/.exec(l);
      if (m) by.set(Number(m[2]), { d: Number(m[1]), cp: m[3] === "cp" ? Number(m[4]) : (Number(m[4]) > 0 ? 10000 - Number(m[4]) : -10000 - Number(m[4])), pv: m[5].trim().split(" ").slice(0, 12) });
    }
    return [...by.values()].map((x) => ({ uci: x.pv[0], cp: x.cp, d: x.d, pv: x.pv }));
  }
}
const sfs = [new SF(), new SF()];
async function pool(items, fn, label) {
  let i = 0, done = 0; const t0 = Date.now();
  await Promise.all(sfs.map(async (e) => { while (i < items.length) { const it = items[i++]; await fn(e, it); if (++done % 25 === 0) { save(); console.log(`${label} ${done}/${items.length} · ${Math.round((Date.now() - t0) / 60000)} min`); } } }));
  save();
}
const uciOf = (fen, san) => { const m = new Chess(fen).move(san); return m.from + m.to + (m.promotion ?? ""); };
const sanOf = (fen, uci) => { try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return uci; } };
const after = (fen, uci) => { const c = new Chess(fen); c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return c.fen(); };

// ---- 2. Stockfish MultiPV 5 sur chaque position -------------------------------------------------------------------
await pool(list.filter((p) => !cache[`sf|${epdOf(p.fen)}`]), async (e, p) => { cache[`sf|${epdOf(p.fen)}`] = await e.lines(p.fen, DEPTH, 5); }, "Stockfish");

// coups joués hors MultiPV : on évalue la position après le coup (profondeur DEPTH-2), score ramené au camp qui joue
const extra = [];
for (const p of list) {
  const ls = cache[`sf|${epdOf(p.fen)}`];
  for (const san of p.played.keys()) { const u = uciOf(p.fen, san); if (!ls.some((l) => l.uci === u) && !cache[`sfa|${epdOf(p.fen)}|${u}`]) extra.push({ p, u }); }
}
await pool(extra, async (e, { p, u }) => { const r = await e.lines(after(p.fen, u), DEPTH - 2, 1); cache[`sfa|${epdOf(p.fen)}|${u}`] = r[0] ? { cp: -r[0].cp, pv: [u, ...r[0].pv] } : null; }, "Coups joués");
const cpOfMove = (p, u) => { const l = cache[`sf|${epdOf(p.fen)}`].find((x) => x.uci === u); if (l) return { cp: l.cp, pv: l.pv }; return cache[`sfa|${epdOf(p.fen)}|${u}`]; };

// ---- 3. candidats : imprécisions et armes ---------------------------------------------------------------------------
const errors = [], weaponsC = [];
for (const p of list) {
  const ls = cache[`sf|${epdOf(p.fen)}`]; if (!ls?.length) continue;
  const best = ls[0];
  if (Math.abs(best.cp) > 250) continue; // position déjà décidée : plus de la théorie utile
  const rows = masterRows(epdOf(p.fen)); const total = rows.reduce((a, r) => a + r[1], 0);
  for (const [san, s] of p.played) {
    const u = uciOf(p.fen, san); if (u === best.uci) continue;
    const m = cpOfMove(p, u); if (!m) continue;
    const loss = best.cp - m.cp;
    if (loss >= 25 && winPct(best.cp) - winPct(m.cp) >= 2.5) errors.push({ p, san, u, s, loss, best, mine: m });
  }
  for (const l of ls) {
    if (best.cp - l.cp > 20) continue;
    const r = rows.find((x) => x[0] === l.uci); const g = r ? r[1] : 0;
    const share = total ? (100 * g) / total : 0;
    if (share < 8 && l.cp > -60) weaponsC.push({ p, u: l.uci, cp: l.cp, pv: l.pv, games: g, share, total, best });
  }
}
console.log(`${errors.length} imprécisions candidates, ${weaponsC.length} armes candidates`);

// ---- 4. Leela (second avis) et Maia 1900 (réponses humaines) --------------------------------------------------------
const leela = startLeela(), maia = startMaia(1900);
const NODES = Number(opt("--nodes", "400"));
const lz = async (fen) => { const k = `lz|${epdOf(fen)}|${NODES}`; if (!(k in cache)) { const r = await leela?.evaluate(fen, NODES); cache[k] = r ? { wdl: r.wdl, best: r.best, pv: r.pv.slice(0, 10), cp: r.cp } : null; } return cache[k]; };
const scoreFor = (r) => (r ? (r.wdl[0] + r.wdl[1] / 2) / 1000 : null); // score attendu du camp au trait
let n = 0;
for (const x of errors) {
  const a = await lz(after(x.p.fen, x.u)), b = await lz(after(x.p.fen, x.best.uci));
  x.lzMine = a ? 1 - scoreFor(a) : null; x.lzBest = b ? 1 - scoreFor(b) : null;
  if (++n % 20 === 0) { save(); console.log(`Leela imprécisions ${n}/${errors.length}`); }
}
n = 0;
for (const w of weaponsC) {
  const fa = after(w.p.fen, w.u);
  const a = await lz(fa), b = await lz(after(w.p.fen, w.best.uci));
  w.lzMine = a ? 1 - scoreFor(a) : null; w.lzBest = b ? 1 - scoreFor(b) : null;
  const k = `maia|${epdOf(fa)}`; if (!(k in cache)) cache[k] = maia ? (await maia.policy(fa)).slice(0, 6) : [];
  w.maia = cache[k];
  if (++n % 20 === 0) { save(); console.log(`Leela/Maia armes ${n}/${weaponsC.length}`); }
}
save();
// Réponses humaines aux armes : valeur Stockfish de chaque réponse probable (profondeur 14)
const replies = [];
for (const w of weaponsC) { const fa = after(w.p.fen, w.u); for (const m of w.maia.slice(0, 4)) if (m.p >= 0.05 && !cache[`sfr|${epdOf(fa)}|${m.uci}`]) replies.push({ fa, u: m.uci }); }
await pool(replies, async (e, { fa, u }) => { const r = await e.lines(after(fa, u), 14, 1); cache[`sfr|${epdOf(fa)}|${u}`] = r[0] ? { cp: r[0].cp, pv: [u, ...r[0].pv] } : null; }, "Réponses humaines");
for (const s of sfs) s.p.kill();
leela?.stop(); maia?.stop();

// ---- 5. rapport ---------------------------------------------------------------------------------------------------
const line = (sans) => sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${s}` : s)).join(" ");
const pvSan = (fen, pv) => { const c = new Chess(fen); const out = []; for (const u of pv) { try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } } return out; };
const mastersAt = (fen) => { const rows = masterRows(epdOf(fen)); const total = rows.reduce((a, r) => a + r[1], 0); return rows.slice(0, 6).map((r) => ({ san: sanOf(fen, r[0]), games: r[1], share: Math.round((100 * r[1]) / total), white: Math.round((100 * r[2]) / r[1]), draw: Math.round((100 * r[3]) / r[1]), elo: r[5] })); };
const report = { player: "LeBaronRouge", games: games.length, builtAt: new Date().toISOString(), minGames: MIN, positions: list.length, errors: [], weapons: [] };
for (const x of errors) {
  const lzLoss = x.lzMine != null && x.lzBest != null ? Math.round(100 * (x.lzBest - x.lzMine)) : null;
  report.errors.push({
    side: x.p.side, ply: x.p.ply, line: line(x.p.sans), fen: x.p.fen, reach: x.p.reach,
    move: x.san, times: x.s.n, score: Math.round((100 * x.s.pts) / x.s.n),
    best: sanOf(x.p.fen, x.best.uci), bestLine: pvSan(x.p.fen, x.best.pv).slice(0, 10), mineLine: pvSan(x.p.fen, x.mine.pv ?? [x.u]).slice(0, 10),
    sfBest: x.best.cp, sfMine: x.mine.cp, loss: x.loss, lzLoss, lzBestMove: cache[`lz|${epdOf(x.p.fen)}|${NODES}`]?.best ?? null,
    masters: mastersAt(x.p.fen),
  });
}
for (const w of weaponsC) {
  const fa = after(w.p.fen, w.u);
  const reps = w.maia.slice(0, 4).filter((m) => m.p >= 0.05).map((m) => { const r = cache[`sfr|${epdOf(fa)}|${m.uci}`]; return r ? { san: sanOf(fa, m.uci), p: Math.round(100 * m.p), cp: r.cp, line: pvSan(fa, r.pv).slice(0, 8) } : null; }).filter(Boolean);
  // r.cp est du point de vue du camp au trait après la réponse = le joueur. Gain moyen vs l'éval du coup.
  const trap = reps.reduce((a, r) => a + (r.p / 100) * Math.max(0, r.cp - w.cp), 0);
  const lzGap = w.lzMine != null && w.lzBest != null ? Math.round(100 * (w.lzBest - w.lzMine)) : null;
  report.weapons.push({
    side: w.p.side, ply: w.p.ply, line: line(w.p.sans), fen: w.p.fen, reach: w.p.reach,
    move: sanOf(w.p.fen, w.u), mainMove: sanOf(w.p.fen, w.best.uci), games: w.games, share: Math.round(w.share * 10) / 10, total: w.total,
    sf: w.cp, sfBest: w.best.cp, lzScore: w.lzMine != null ? Math.round(100 * w.lzMine) : null, lzGap, plays: [...w.p.played.keys()],
    pv: pvSan(w.p.fen, w.pv).slice(0, 10), replies: reps, trap: Math.round(trap), masters: mastersAt(w.p.fen),
  });
}
writeFileSync(OUT, JSON.stringify(report, null, 1));
console.log(`rapport : ${report.errors.length} imprécisions, ${report.weapons.length} armes → ${OUT}`);
