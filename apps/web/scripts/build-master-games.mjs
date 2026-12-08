// Index de TOUTES les parties de maîtres par position : pour chaque position de la base (public/master/s), la liste
// complète des parties qui y sont passées, rangées de la plus forte à la plus faible (Elo moyen, puis récence).
// Usage : npx tsx scripts/build-master-games.mjs <fichier.pgn> [--max-ply 30]
// Les parties sont renumérotées par force décroissante : la partie 0 est la plus forte de la base. Produit :
//   public/master/p/<shard>.json.gz  { epd: "ids" }   ids croissants, codés en écarts successifs en base 36 ("0,3,a,…")
//   public/master/h/<n>.json.gz      [[blancs, noirs, eloB, eloN, année, résultat, tournoi], …]   1000 parties par fichier
//   public/master/m/<n>.json.gz      ["d4 Nf6 …", …]   les coups des mêmes parties (chargés seulement pour rejouer)
import { createReadStream, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { gzipSync } from "node:zlib";
import { Chess } from "chess.js";
import { shardOf } from "../lib/masterDb.ts";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const MAX_PLY = Number(opt("--max-ply", "30"));
const SRC = args[0];
const OUT = new URL("../public/master", import.meta.url).pathname;
const epdOf = (fen) => fen.split(" ").slice(0, 4).join(" ");

// positions connues de la base (celles du tableau des coups de maîtres)
const posIdx = new Map(); const posKeys = [];
for (const f of readdirSync(`${OUT}/s`)) for (const k of Object.keys(JSON.parse(readFileSync(`${OUT}/s/${f}`, "utf8")))) { posIdx.set(k, posKeys.length); posKeys.push(k); }
console.log(`${posKeys.length} positions dans la base`);

const games = []; // { head, moves, score, pos: Int32Array }
const tag = (h, k) => (new RegExp(`\\[${k} "([^"]*)"\\]`).exec(h)?.[1] ?? "").trim();
let n = 0;
function handle(text) {
  n++;
  const cut = text.indexOf("\n\n");
  const head = cut > 0 ? text.slice(0, cut) : "";
  if (/\[(FEN|SetUp) /.test(head)) return;
  const body = text.slice(head.length).replace(/\{[^}]*\}/g, " ").replace(/\([^()]*\)/g, " ").replace(/\$\d+/g, " ");
  const sans = body.replace(/\d+\.(\.\.)?/g, " ").split(/\s+/).filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
  if (sans.length < 2) return;
  const we = Number(tag(head, "WhiteElo")) || 0, be = Number(tag(head, "BlackElo")) || 0;
  const year = Number(tag(head, "Date").slice(0, 4)) || 0;
  const c = new Chess();
  const pos = [];
  for (let i = 0; i <= Math.min(sans.length, MAX_PLY); i++) {
    if (i > 0) { const p = posIdx.get(epdOf(c.fen())); if (p !== undefined && pos[pos.length - 1] !== p) pos.push(p); }
    if (i === sans.length || i === MAX_PLY) break;
    try { c.move(sans[i]); } catch { return; }
  }
  if (!pos.length) return;
  games.push({
    head: [tag(head, "White"), tag(head, "Black"), we || null, be || null, year || null, tag(head, "Result"), tag(head, "Event")],
    moves: sans.slice(0, 200).join(" "),
    score: (we && be ? (we + be) / 2 : Math.max(we, be, 2200)) + (year - 2020) * 3,
    pos: Int32Array.from(pos),
  });
  if (n % 20000 === 0) console.log(`${n} parties lues`);
}

const rl = createInterface({ input: createReadStream(SRC, { encoding: "utf8" }), crlfDelay: Infinity });
let buf = [], inMoves = false;
for await (const line of rl) {
  if (line.startsWith("[Event ") && buf.length && inMoves) { handle(buf.join("\n")); buf = []; inMoves = false; }
  if (!line.startsWith("[") && line.trim()) inMoves = true;
  buf.push(line);
}
if (buf.length) handle(buf.join("\n"));

// renumérotation par force : la liste d'une position, triée par numéro, est déjà de la plus forte à la plus faible
games.sort((a, b) => b.score - a.score);
const lists = Array.from({ length: posKeys.length }, () => []);
games.forEach((g, id) => { for (const p of g.pos) lists[p].push(id); });

for (const d of ["p", "h", "m", "g", "games"]) rmSync(`${OUT}/${d}`, { recursive: true, force: true });
for (const d of ["p", "h", "m"]) mkdirSync(`${OUT}/${d}`, { recursive: true });
const byShard = new Map();
lists.forEach((ids, p) => {
  if (!ids.length) return;
  let prev = 0; const enc = ids.map((id) => { const d = id - prev; prev = id; return d.toString(36); }).join(",");
  const e = posKeys[p]; const sh = shardOf(e);
  if (!byShard.has(sh)) byShard.set(sh, {});
  byShard.get(sh)[e] = enc;
});
let pBytes = 0, hBytes = 0, mBytes = 0;
for (const [sh, obj] of byShard) { const z = gzipSync(JSON.stringify(obj), { level: 9 }); pBytes += z.length; writeFileSync(`${OUT}/p/${sh}.json.gz`, z); }
for (let k = 0; k * 1000 < games.length; k++) {
  const part = games.slice(k * 1000, (k + 1) * 1000);
  const h = gzipSync(JSON.stringify(part.map((g) => g.head)), { level: 9 }); hBytes += h.length; writeFileSync(`${OUT}/h/${k}.json.gz`, h);
  const m = gzipSync(JSON.stringify(part.map((g) => g.moves)), { level: 9 }); mBytes += m.length; writeFileSync(`${OUT}/m/${k}.json.gz`, m);
}
const mb = (b) => `${(b / 1048576).toFixed(1)} Mo`;
console.log(`terminé : ${n} parties lues, ${games.length} indexées, ${byShard.size} fichiers de positions (${mb(pBytes)}), en-têtes ${mb(hBytes)}, coups ${mb(mBytes)}`);
