// Approfondit un arbre de cours déjà calculé (course-build.mjs) : chaque fin de ligne est prolongée jusqu'à MAX_PLY demi-coups.
// Tant que les maîtres jouent la position, on suit leurs coups (la réponse principale, et une 2e si elle est très jouée ;
// de notre côté le coup le plus joué s'il est à 35 centipions du meilleur) ; hors théorie, la ligne principale de Stockfish.
// L'arbre existant n'est pas modifié (mêmes choix, mêmes textes du coach) : seules ses feuilles reçoivent une suite.
// Usage : npx tsx scripts/prep/course-deepen.mjs <tree.json.gz> <cache.json.gz> <out-tree.json.gz> [--max-ply 26] [--depth 16]
//         [--min 5] [--share 0.3] [--replies 2] [--cap 12000]
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { Chess } from "chess.js";
import { shardOf } from "../../lib/masterDb.ts";

const [TREE, CACHE, OUT] = process.argv.slice(2);
const args = process.argv.slice(5);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const MAX_PLY = Number(opt("--max-ply", "26")), DEPTH = Number(opt("--depth", "16")), MIN = Number(opt("--min", "5"));
const SHARE = Number(opt("--share", "0.3")), REPLIES = Number(opt("--replies", "2")), CAP = Number(opt("--cap", "12000"));
const readJson = (p) => JSON.parse(p.endsWith(".gz") ? gunzipSync(readFileSync(p)).toString() : readFileSync(p, "utf8"));
const writeJson = (p, o) => writeFileSync(p, p.endsWith(".gz") ? gzipSync(JSON.stringify(o)) : JSON.stringify(o));
const tree = readJson(TREE);
const side = tree.side;
const cache = existsSync(CACHE) ? readJson(CACHE) : {};
let lastSave = Date.now();
const save = (force = false) => { if (!force && Date.now() - lastSave < 60000) return; lastSave = Date.now(); writeJson(CACHE, cache); };
const ROOT = new URL("../..", import.meta.url).pathname;
const epdOf = (fen) => fen.split(" ").slice(0, 4).join(" ");
const shards = new Map();
const masterRows = (epd) => { const sh = shardOf(epd); if (!shards.has(sh)) shards.set(sh, existsSync(`${ROOT}public/master/s/${sh}.json`) ? JSON.parse(readFileSync(`${ROOT}public/master/s/${sh}.json`, "utf8")) : {}); return shards.get(sh)[epd] ?? []; };
const sanOf = (fen, u) => { try { return new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; } catch { return null; } };
const pvSan = (fen, pv) => { const c = new Chess(fen); const o = []; for (const u of pv) { try { o.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } } return o; };
const fenOf = (sans) => { const c = new Chess(); for (const s of sans) c.move(s); return c.fen(); };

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
      if (m) by.set(Number(m[2]), { cp: m[3] === "cp" ? Number(m[4]) : (Number(m[4]) > 0 ? 10000 - Number(m[4]) : -10000 - Number(m[4])), pv: m[5].trim().split(" ").slice(0, 14) });
    }
    return [...by.values()];
  }
}
// analyse en cache (n'importe quelle profondeur au moins égale), sinon à DEPTH avec 3 lignes
async function analyse(e, fen) {
  const epd = epdOf(fen);
  for (const d of [DEPTH, 18, 20, 22]) if (cache[`sf|${epd}|${d}`]) return cache[`sf|${epd}|${d}`];
  const k = `sf|${epd}|${DEPTH}`;
  cache[k] = await e.lines(fen, DEPTH, 3); save();
  return cache[k];
}

const nodes = new Map(tree.nodes.map((n) => [n.path.join(" "), n]));
const byPos = new Map();
for (const n of tree.nodes) if (!n.transpose) byPos.set(epdOf(n.fen), n.path.join(" "));
const queue = [];
const sfBestPv = (n) => (n?.sf?.[0]?.pv ?? []);
// la file : les feuilles de l'arbre, et les enfants annoncés mais jamais calculés (arbre coupé par sa limite de taille)
for (const n of tree.nodes) {
  if (n.transpose || n.path.length >= MAX_PLY) continue;
  if (!n.kids?.length) { queue.push({ path: n.path, pv: null }); continue; }
  for (const k of n.kids) {
    const p = [...n.path, k];
    if (!nodes.has(p.join(" "))) { const pv = sfBestPv(n); queue.push({ path: p, pv: pv[0] === k ? pv.slice(1) : null }); }
  }
}
console.log(`${nodes.size} positions, ${queue.length} lignes à prolonger jusqu'au demi-coup ${MAX_PLY}`);
let added = 0, analysed = 0, busy = 0, done = 0;
const t0 = Date.now();
async function work(e) {
  while (queue.length || busy) {
    const q = queue.shift(); if (!q) { await new Promise((r) => setTimeout(r, 100)); continue; }
    if (added >= CAP) continue;
    busy++;
    try {
      const key = q.path.join(" ");
      let node = nodes.get(key);
      const fen = node?.fen ?? fenOf(q.path);
      if (!node) {
        node = { path: q.path, fen, turn: fen.split(" ")[1], kids: [], deep: 1 };
        nodes.set(key, node); added++;
        const pk = epdOf(fen);
        if (byPos.has(pk) && byPos.get(pk) !== key) { node.transpose = byPos.get(pk); continue; }
        byPos.set(pk, key);
        const rows = masterRows(epdOf(fen)); const total = rows.reduce((a, r) => a + r[1], 0);
        node.total = total;
        if (rows.length) node.masters = rows.slice(0, 6).map((r) => ({ san: sanOf(fen, r[0]), games: r[1], white: Math.round((100 * r[2]) / r[1]), draw: Math.round((100 * r[3]) / r[1]), elo: r[5] }));
      }
      const c = new Chess(fen);
      if (c.isGameOver()) continue;
      const rows = masterRows(epdOf(fen)); const total = rows.reduce((a, r) => a + r[1], 0);
      const theory = total >= MIN;
      const last = q.path.length >= MAX_PLY;
      const turn = node.turn;
      let next = [];
      if (!theory && !last && q.pv?.length && !node.sf) {
        // hors théorie : la ligne de Stockfish déjà calculée plus haut, sans nouvelle analyse
        const san = q.pv[0];
        try { new Chess(fen).move(san); next = [{ san, pv: q.pv.slice(1) }]; } catch { next = []; }
      }
      if (!next.length && !last || last && !node.sf) {
        if (!node.sf) {
          const ls = await analyse(e, fen); analysed++;
          const pov = turn === "w" ? 1 : -1;
          node.sf = ls.map((l) => ({ san: sanOf(fen, l.pv[0]), cp: pov * l.cp, pv: pvSan(fen, l.pv) }));
        }
      }
      if (!next.length && !last && node.sf?.length) {
        const best = node.sf[0], sgn = turn === "w" ? 1 : -1;
        const withPv = (san) => ({ san, pv: san === best.san ? best.pv.slice(1) : null });
        if (turn === side) {
          let mine = best.san;
          const top = rows[0] ? sanOf(fen, rows[0][0]) : null;
          const cand = top && rows[0][1] >= MIN ? node.sf.find((l) => l.san === top) : null;
          if (cand && sgn * (best.cp - cand.cp) <= 35) mine = top;
          node.choice = mine;
          next = [withPv(mine)];
        } else if (theory) {
          next = rows.filter((r, i) => r[1] >= MIN && (i === 0 || r[1] >= total * SHARE)).slice(0, REPLIES).map((r) => withPv(sanOf(fen, r[0])));
        } else next = [withPv(best.san)];
      }
      if (turn === side && next.length) node.choice = next[0].san;
      node.theory = node.theory ?? theory;
      for (const n of next) {
        if (!n.san || node.kids.includes(n.san)) continue;
        node.kids.push(n.san); queue.push({ path: [...q.path, n.san], pv: n.pv });
      }
    } finally {
      busy--;
      if (++done % 500 === 0) console.log(`+${added} positions · ${analysed} analyses · file ${queue.length} · ${Math.round((Date.now() - t0) / 60000)} min`);
    }
  }
}
const sfs = [new SF(), new SF()];
await Promise.all(sfs.map(work));
for (const s of sfs) s.p.kill();
save(true);
writeJson(OUT, { ...tree, nodes: [...nodes.values()] });
console.log(`terminé : +${added} positions (${nodes.size} au total), ${analysed} analyses, ${Math.round((Date.now() - t0) / 60000)} min`);
