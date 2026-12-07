// Construit l'arbre d'un cours de répertoire : à nos coups, le choix du cours (imposé par SPEC, sinon le coup le plus
// joué par les maîtres parmi ceux que Stockfish juge à 30 centipions du meilleur) ; aux coups adverses, toutes les
// réponses importantes chez les maîtres (et le meilleur coup de Stockfish s'il manque), jusqu'à la sortie de la théorie.
// Usage : npx tsx scripts/prep/course-build.mjs <spec.json> <out.json> [--depth 20] [--max-ply 22] [--cap 450] [--share 0.04] [--replies 5]
// spec.json : { side, start: "d4", choices: { "<coups SAN depuis le départ>": "<notre coup>" } }
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { shardOf } from "../../lib/masterDb.ts";
import { startLeela } from "../maia.mjs";

const [SPEC, OUT] = process.argv.slice(2);
const args = process.argv.slice(4);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const DEPTH = Number(opt("--depth", "20")), MAX_PLY = Number(opt("--max-ply", "22")), CAP = Number(opt("--cap", "450"));
const SHARE = Number(opt("--share", "0.04")), NREP = Number(opt("--replies", "5"));
// hors base : jusqu'où on suit les meilleures réponses du moteur, et l'écart admis pour la 2e réponse
const ENGINE_UNTIL = Number(opt("--engine-until", "12")), DEEP_GAP = Number(opt("--deep-gap", "25")), THEORY_MIN = Number(opt("--theory-min", "10"));
const spec = JSON.parse(readFileSync(SPEC, "utf8"));
const ROOT = new URL("../..", import.meta.url).pathname;
const CACHE = `${OUT}.cache.json`;
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
let lastSave = 0;
const save = (force = false) => { if (!force && Date.now() - lastSave < 20000) return; lastSave = Date.now(); writeFileSync(CACHE, JSON.stringify(cache)); };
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
      if (m) by.set(Number(m[2]), { cp: m[3] === "cp" ? Number(m[4]) : (Number(m[4]) > 0 ? 10000 - Number(m[4]) : -10000 - Number(m[4])), pv: m[5].trim().split(" ").slice(0, 12) });
    }
    return [...by.values()];
  }
}
const sfs = [new SF(), new SF()];
const leela = startLeela();
const sanOf = (fen, u) => { try { return new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; } catch { return null; } };
const pvSan = (fen, pv) => { const c = new Chess(fen); const o = []; for (const u of pv) { try { o.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } } return o; };
const fenOf = (sans) => { const c = new Chess(); for (const s of sans) c.move(s); return c.fen(); };

// profondeur pleine dans l'ouverture, un peu moindre au-delà du 9e coup (les positions y sont plus calmes et plus nombreuses)
async function analyse(e, fen, ply) {
  const d = ply < 18 ? DEPTH : DEPTH - 2;
  const k = `sf|${epdOf(fen)}|${d}`;
  if (!cache[k] && cache[`sf|${epdOf(fen)}|${DEPTH}`]) return cache[`sf|${epdOf(fen)}|${DEPTH}`];
  if (!cache[k]) { cache[k] = await e.lines(fen, d, 3); save(); }
  return cache[k];
}
async function lz(fen) {
  const k = `lz|${epdOf(fen)}`;
  if (!(k in cache)) { const r = await leela?.evaluate(fen, 400); cache[k] = r ? { wdl: r.wdl, best: r.best } : null; save(); }
  return cache[k];
}

const nodes = new Map(); // chemin → nœud
const byPos = new Map(); // position → chemin (première rencontre : les autres chemins y transposent)
const queue = [{ path: [] }];
let busy = 0, t0 = Date.now();
async function work(e) {
  while (queue.length || busy) {
    const q = queue.shift(); if (!q) { await new Promise((r) => setTimeout(r, 150)); continue; }
    if (nodes.size >= CAP) continue;
    const key = q.path.join(" ");
    if (nodes.has(key)) continue;
    busy++;
    const fen = fenOf(q.path), turn = fen.split(" ")[1], c = new Chess(fen);
    const node = { path: q.path, fen, turn, kids: [] };
    nodes.set(key, node);
    const pk = epdOf(fen);
    if (byPos.has(pk) && byPos.get(pk) !== key) { node.transpose = byPos.get(pk); busy--; continue; }
    byPos.set(pk, key);
    if (c.isGameOver()) { busy--; continue; }
    const rows = masterRows(epdOf(fen)); const total = rows.reduce((a, r) => a + r[1], 0);
    node.total = total;
    node.masters = rows.slice(0, 6).map((r) => ({ san: sanOf(fen, r[0]), games: r[1], white: Math.round((100 * r[2]) / r[1]), draw: Math.round((100 * r[3]) / r[1]), elo: r[5] }));
    const ls = await analyse(e, fen, q.path.length);
    const pov = turn === "w" ? 1 : -1;
    node.sf = ls.map((l) => ({ san: sanOf(fen, l.pv[0]), cp: pov * l.cp, pv: pvSan(fen, l.pv) })); // cp du point de vue des Blancs
    if (turn === spec.side) {
      const lzr = await lz(fen);
      node.leela = lzr ? { best: sanOf(fen, lzr.best), score: Math.round((lzr.wdl[0] + lzr.wdl[1] / 2) / 10) } : null; // score du camp au trait
      let mine = spec.choices[key] ?? (q.path.length === 0 ? spec.start : null);
      if (!mine) {
        const best = ls[0]; if (!best) { busy--; continue; }
        // « le plus de chances » : parmi les coups à 35 centipions du meilleur, celui qui rapporte le plus de points en
        // pratique. Score des maîtres avec ce coup, ramené vers l'estimation du moteur quand il y a peu de parties.
        const winPct = (cp) => 100 / (1 + Math.exp(-0.00368208 * cp));
        node.cands = ls.filter((l) => best.cp - l.cp <= 35).map((l) => {
          const r = rows.find((x) => x[0] === l.pv[0]);
          const g = r ? r[1] : 0;
          const ms = r ? (100 * (turn === "w" ? r[2] + r[3] / 2 : r[4] + r[3] / 2)) / r[1] : null;
          const eng = winPct(l.cp);
          const est = ms == null ? eng : (g * ms + 60 * eng) / (g + 60);
          return { san: sanOf(fen, l.pv[0]), cp: pov * l.cp, games: g, masters: ms == null ? null : Math.round(ms), est: Math.round(est * 10) / 10 };
        });
        // on ne quitte le coup le plus joué que pour un gain pratique net (2,5 points), pas pour un petit échantillon
        const top = [...node.cands].sort((a, b) => b.est - a.est)[0];
        const popular = [...node.cands].sort((a, b) => b.games - a.games)[0];
        mine = popular.games >= 20 && top.est - popular.est < 2.5 ? popular.san : top.san;
      }
      node.choice = mine;
      if (q.path.length < MAX_PLY) { node.kids.push(mine); queue.push({ path: [...q.path, mine] }); }
    } else {
      // réponses adverses : les coups importants chez les maîtres, + le meilleur coup du moteur
      // seuils des tout premiers coups : un cours blanc répond aux premiers coups noirs (demi-coup 1), un cours noir aux deux
      // premiers coups blancs (demi-coups 0 et 2), où l'on garde aussi les systèmes moins fréquents mais courants en open
      const min = q.path.length === 1 ? Math.max(250, total * 0.004) : q.path.length === 2 ? (spec.side === "b" ? Math.max(200, total * 0.005) : Math.max(300, total * 0.015)) : Math.max(8, total * SHARE);
      const reps = rows.filter((r) => r[1] >= min).slice(0, q.path.length <= 2 ? 7 : NREP).map((r) => sanOf(fen, r[0]));
      const sfBest = node.sf[0]?.san;
      if (sfBest && !reps.includes(sfBest) && (total >= THEORY_MIN || q.path.length < 4)) reps.push(sfBest);
      node.theory = total >= THEORY_MIN;
      for (const x of spec.extra?.[key] ?? []) if (!reps.includes(x)) reps.push(x);
      // sortie précoce de la base de maîtres : on continue avec les meilleurs coups du moteur jusqu'au 6e coup environ
      // puis, plus loin, la meilleure réponse et la 2e si elle la vaut presque (les deux plans que l'adversaire peut choisir)
      if (!node.theory && q.path.length < ENGINE_UNTIL) { const gap = q.path.length < 12 ? 40 : DEEP_GAP; for (const l of node.sf.slice(0, 2)) if (l.san && Math.abs(l.cp - node.sf[0].cp) <= gap && !reps.includes(l.san)) reps.push(l.san); }
      if (q.path.length < MAX_PLY && (node.theory || q.path.length < ENGINE_UNTIL)) for (const s of reps) { node.kids.push(s); queue.push({ path: [...q.path, s] }); }
    }
    if (nodes.size % 20 === 0) console.log(`${nodes.size} positions · file ${queue.length} · ${Math.round((Date.now() - t0) / 60000)} min · ${key}`);
    busy--;
  }
}
await Promise.all(sfs.map(work));
save(true);
for (const s of sfs) s.p.kill(); leela?.stop();
writeFileSync(OUT, JSON.stringify({ side: spec.side, depth: DEPTH, nodes: [...nodes.values()] }));
console.log(`terminé : ${nodes.size} positions en ${Math.round((Date.now() - t0) / 60000)} min`);
