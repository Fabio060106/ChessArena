// Analyses « niveau GM » publiées avec le site : à partir du cache de scripts/deep-eval.mjs (Stockfish profond, Leela, Maia),
// écrit public/reviews/<dossier>/<id>.json et public/reviews/index.json (pour retrouver une partie par ses coups).
// Usage : npx tsx scripts/build-reviews.mjs <parties.txt> <cache.json> <dossier> "<nom de l'événement>"
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { buildGmReview } from "../lib/gmReview.ts";
import { epdOf, OpeningBook } from "../lib/openingBook.ts";
import { masterMovesOf, shardOf } from "../lib/masterDb.ts";

const [, , GAMES, CACHE, DIR, EVENT] = process.argv;
const ROOT = new URL("..", import.meta.url).pathname;
const cache = JSON.parse(readFileSync(CACHE, "utf8"));
const k4 = (fen) => fen.split(" ").slice(0, 4).join(" ");

// positions non analysées (ouverture) : Stockfish profondeur 18, 3 suites
const sf = spawn("node", [`${ROOT}../../node_modules/stockfish/bin/stockfish-19-single.js`]);
let buf = "", waiter = null;
sf.stdout.on("data", (d) => { buf += d; if (waiter && buf.includes("bestmove")) { const b = buf; buf = ""; const w = waiter; waiter = null; w(b); } });
sf.stdin.write("uci\nsetoption name Hash value 256\nsetoption name MultiPV value 3\n");
async function quick(fen) {
  const out = await new Promise((r) => { waiter = r; sf.stdin.write(`position fen ${fen}\ngo depth 18\n`); });
  const best = new Map();
  for (const l of out.split("\n")) {
    const m = / depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/.exec(l);
    if (m && Number(m[1]) === 18) best.set(Number(m[2]), { d: 18, cp: m[3] === "cp" ? Number(m[4]) : null, mate: m[3] === "mate" ? Number(m[4]) : null, pv: m[5].trim().split(" ").slice(0, 16) });
  }
  return [...best.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}

const book = new OpeningBook(JSON.parse(readFileSync(`${ROOT}public/opening-book.json`, "utf8")));
const shards = new Map();
const masterAt = (fen) => {
  const epd = epdOf(fen), sh = shardOf(epd);
  if (!shards.has(sh)) { const f = `${ROOT}public/master/s/${sh}.json`; shards.set(sh, existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {}); }
  return masterMovesOf(fen, shards.get(sh)[epd]);
};

const games = readFileSync(GAMES, "utf8").trim().split("\n").map((l) => { const [id, w, b, r, m] = l.split("|"); return { id, w, b, r, sans: m.trim().split(/\s+/) }; });
mkdirSync(`${ROOT}public/reviews/${DIR}`, { recursive: true });
const idxPath = `${ROOT}public/reviews/index.json`;
const index = existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, "utf8")) : { games: [] };
for (const g of games) {
  const c = new Chess();
  const fens = [c.fen()], ucis = [];
  for (const s of g.sans) { const m = c.move(s); ucis.push(m.from + m.to + (m.promotion ?? "")); fens.push(c.fen()); }
  const deep = [];
  for (const fen of fens) {
    const k = k4(fen);
    if (new Chess(fen).isGameOver()) { deep.push(null); continue; }
    let lines = cache[`${k}|24|3`] ?? cache[`${k}|20|3`];
    if (!lines?.length) { lines = cache[`${k}|18|3`] ??= await quick(fen); }
    deep.push({ lines, lz: cache[`lz|${k}`] ?? null, maia: cache[`maia|${k}`] ?? null });
  }
  const master = fens.slice(0, 40).map(masterAt);
  const review = buildGmReview({ sans: g.sans, ucis, fens, deep, names: { w: g.w, b: g.b }, result: g.r, book, master });
  writeFileSync(`${ROOT}public/reviews/${DIR}/${g.id}.json`, JSON.stringify(review));
  index.games = index.games.filter((x) => !(x.dir === DIR && x.id === g.id));
  index.games.push({ dir: DIR, id: g.id, event: EVENT, white: g.w, black: g.b, result: g.r, moves: g.sans.join(" ") });
  console.log(`${g.id} : ${review.gm.critical.length} moments critiques, ${review.moves.filter((m) => m.note).length} notes`);
}
writeFileSync(CACHE, JSON.stringify(cache));
writeFileSync(idxPath, JSON.stringify(index));
sf.kill();
