// Analyse approfondie d'un concept d'ouverture : on part d'une position, on explore un arbre (Stockfish MultiPV,
// profondeur élevée) jusqu'à une profondeur donnée, avec Leela en second avis, et on note les parties de maîtres.
// Usage : npx tsx scripts/prep/concept.mjs "<coups SAN>" <out.json> [--depth 22] [--plies 4] [--width 3] [--side w]
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { shardOf } from "../../lib/masterDb.ts";
import { startLeela } from "../maia.mjs";

const [LINE, OUT] = process.argv.slice(2);
const args = process.argv.slice(4);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const DEPTH = Number(opt("--depth", "22")), PLIES = Number(opt("--plies", "4")), WIDTH = Number(opt("--width", "3")), SIDE = opt("--side", "w");
const ROOT = new URL("../..", import.meta.url).pathname;
const CACHE = `${OUT}.cache.json`;
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
const save = () => writeFileSync(CACHE, JSON.stringify(cache));
const epdOf = (fen) => fen.split(" ").slice(0, 4).join(" ");
const shards = new Map();
const masterRows = (epd) => { const sh = shardOf(epd); if (!shards.has(sh)) shards.set(sh, existsSync(`${ROOT}public/master/s/${sh}.json`) ? JSON.parse(readFileSync(`${ROOT}public/master/s/${sh}.json`, "utf8")) : {}); return shards.get(sh)[epd] ?? []; };

class SF {
  constructor() {
    this.p = spawn("node", [`${ROOT}../../node_modules/stockfish/bin/stockfish-19-single.js`]);
    this.buf = ""; this.w = null;
    this.p.stdout.on("data", (d) => { this.buf += d; if (this.w && this.buf.includes("bestmove")) { const b = this.buf; this.buf = ""; const f = this.w; this.w = null; f(b); } });
    this.p.stdin.write("uci\nsetoption name Hash value 256\n");
  }
  async lines(fen, depth, mpv) {
    const out = await new Promise((r) => { this.w = r; this.p.stdin.write(`setoption name MultiPV value ${mpv}\nposition fen ${fen}\ngo depth ${depth}\n`); });
    const by = new Map();
    for (const l of out.split("\n")) {
      const m = / depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/.exec(l);
      if (m) by.set(Number(m[2]), { d: Number(m[1]), cp: m[3] === "cp" ? Number(m[4]) : (Number(m[4]) > 0 ? 10000 - Number(m[4]) : -10000 - Number(m[4])), pv: m[5].trim().split(" ").slice(0, 14) });
    }
    return [...by.values()];
  }
}
const sfs = [new SF(), new SF()];
const leela = startLeela();
const san = (fen, u) => { try { return new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; } catch { return u; } };
const pvSan = (fen, pv) => { const c = new Chess(fen); const o = []; for (const u of pv) { try { o.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } } return o; };

const start = new Chess(); for (const m of LINE.split(" ").filter(Boolean)) start.move(m);
// arbre : à chaque nœud, Stockfish MultiPV (largeur WIDTH pour l'adversaire, 2 pour nous) + coups de maîtres fréquents
const nodes = [];
const queue = [{ fen: start.fen(), path: [], d: 0 }];
const seen = new Set();
let busy = 0;
async function work(e) {
  while (queue.length || busy) {
    const n = queue.shift(); if (!n) { await new Promise((r) => setTimeout(r, 200)); continue; }
    const k = epdOf(n.fen); if (seen.has(k)) continue; seen.add(k);
    busy++;
    const turn = n.fen.split(" ")[1];
    const mpv = turn === SIDE ? 3 : Math.max(WIDTH, 4);
    if (!cache[`sf|${k}|${DEPTH}|${mpv}`]) { cache[`sf|${k}|${DEPTH}|${mpv}`] = await e.lines(n.fen, DEPTH, mpv); save(); }
    const ls = cache[`sf|${k}|${DEPTH}|${mpv}`];
    if (!(`lz|${k}` in cache)) { const r = await leela?.evaluate(n.fen, 800); cache[`lz|${k}`] = r ? { wdl: r.wdl, best: r.best, pv: r.pv.slice(0, 8) } : null; save(); }
    const lz = cache[`lz|${k}`];
    const rows = masterRows(k); const total = rows.reduce((a, r) => a + r[1], 0);
    nodes.push({
      path: n.path, fen: n.fen, turn, d: n.d,
      lines: ls.map((l) => ({ san: san(n.fen, l.pv[0]), cp: turn === "w" ? l.cp : -l.cp, d: l.d, pv: pvSan(n.fen, l.pv).slice(0, 12) })),
      leela: lz ? { best: san(n.fen, lz.best), score: Math.round((lz.wdl[0] + lz.wdl[1] / 2) / 10), wdl: lz.wdl, pv: pvSan(n.fen, lz.pv) } : null,
      masters: rows.slice(0, 5).map((r) => ({ san: san(n.fen, r[0]), games: r[1], white: Math.round((100 * r[2]) / r[1]), draw: Math.round((100 * r[3]) / r[1]) })), total,
    });
    console.log(`${nodes.length} · ${n.path.join(" ") || "(départ)"} → ${ls.map((l) => `${san(n.fen, l.pv[0])} ${(turn === "w" ? l.cp : -l.cp) / 100}`).join(", ")}${lz ? ` | Leela ${san(n.fen, lz.best)} ${Math.round((lz.wdl[0] + lz.wdl[1] / 2) / 10)}%` : ""}`);
    if (n.d < PLIES) {
      const kids = new Set(ls.filter((l) => Math.abs(l.cp - ls[0].cp) <= (turn === SIDE ? 35 : 400)).slice(0, turn === SIDE ? 2 : WIDTH).map((l) => l.pv[0]));
      if (turn !== SIDE) for (const r of rows) if (r[1] >= 3 && kids.size < WIDTH + 2) kids.add(r[0]);
      for (const u of kids) { const c = new Chess(n.fen); try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { continue; } queue.push({ fen: c.fen(), path: [...n.path, san(n.fen, u)], d: n.d + 1 }); }
    }
    busy--;
  }
}
await Promise.all(sfs.map(work));
for (const s of sfs) s.p.kill(); leela?.stop();
writeFileSync(OUT, JSON.stringify({ line: LINE, depth: DEPTH, nodes }, null, 1));
console.log(`terminé : ${nodes.length} positions`);
