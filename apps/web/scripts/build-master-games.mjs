// Index des parties de maîtres par position : pour chaque position de la base (public/master/s), les meilleures parties
// qui y sont passées (joueurs, Elo, année, tournoi, résultat), et le texte de ces parties pour pouvoir les rejouer.
// Usage : npx tsx scripts/build-master-games.mjs <fichier.pgn> [--per 8] [--max-ply 30]
// Produit public/master/g/<shard>.json.gz ({ epd: [id, …] }) et public/master/games/<n>.json.gz ({ id: [blancs, noirs,
// eloB, eloN, année, résultat, tournoi, coups SAN] }), 1000 parties par fichier.
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { gzipSync } from "node:zlib";
import { Chess } from "chess.js";
import { shardOf } from "../lib/masterDb.ts";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const PER = Number(opt("--per", "8")), MAX_PLY = Number(opt("--max-ply", "30"));
const SRC = args[0];
const OUT = new URL("../public/master", import.meta.url).pathname;
const epdOf = (fen) => fen.split(" ").slice(0, 4).join(" ");

// positions connues de la base
const known = new Set();
for (const f of readdirSync(`${OUT}/s`)) for (const k of Object.keys(JSON.parse(readFileSync(`${OUT}/s/${f}`, "utf8")))) known.add(k);
console.log(`${known.size} positions dans la base`);

const best = new Map(); // epd → [{ id, score }]
const games = []; // id → données
const tag = (h, k) => (new RegExp(`\\[${k} "([^"]*)"\\]`).exec(h)?.[1] ?? "").trim();
let n = 0, kept = 0;
function handle(text) {
  n++;
  const head = text.slice(0, text.indexOf("\n\n") > 0 ? text.indexOf("\n\n") : 0);
  if (/\[(FEN|SetUp) /.test(head)) return;
  const body = text.slice(head.length).replace(/\{[^}]*\}/g, " ").replace(/\([^()]*\)/g, " ").replace(/\$\d+/g, " ");
  const sans = body.replace(/\d+\.(\.\.)?/g, " ").split(/\s+/).filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
  if (sans.length < 10) return;
  const we = Number(tag(head, "WhiteElo")) || 0, be = Number(tag(head, "BlackElo")) || 0;
  const year = Number(tag(head, "Date").slice(0, 4)) || 0;
  const res = tag(head, "Result");
  const c = new Chess();
  const id = games.length;
  const score = (we && be ? (we + be) / 2 : Math.max(we, be, 2200)) + (year - 2020) * 3;
  let touched = false;
  for (let i = 0; i < sans.length && i <= MAX_PLY; i++) {
    const e = epdOf(c.fen());
    if (i > 0 && known.has(e)) {
      const arr = best.get(e) ?? [];
      if (arr.length < PER || arr[arr.length - 1].score < score) {
        arr.push({ id, score }); arr.sort((a, b) => b.score - a.score); if (arr.length > PER) arr.length = PER;
        best.set(e, arr); touched = true;
      }
    }
    try { c.move(sans[i]); } catch { return; }
  }
  games.push([tag(head, "White"), tag(head, "Black"), we || null, be || null, year || null, res, tag(head, "Event"), sans.slice(0, 160).join(" ")]);
  if (touched) kept++;
  if (n % 20000 === 0) console.log(`${n} parties lues`);
}

const rl = createInterface({ input: createReadStream(SRC, { encoding: "latin1" }), crlfDelay: Infinity });
let buf = [], inMoves = false;
for await (const line of rl) {
  if (line.startsWith("[Event ") && buf.length && inMoves) { handle(buf.join("\n")); buf = []; inMoves = false; }
  if (!line.startsWith("[") && line.trim()) inMoves = true;
  buf.push(line);
}
if (buf.length) handle(buf.join("\n"));

// on ne garde que les parties citées, renumérotées
const used = new Map();
for (const arr of best.values()) for (const x of arr) if (!used.has(x.id)) used.set(x.id, used.size);
mkdirSync(`${OUT}/g`, { recursive: true }); mkdirSync(`${OUT}/games`, { recursive: true });
const byShard = new Map();
for (const [e, arr] of best) { const sh = shardOf(e); if (!byShard.has(sh)) byShard.set(sh, {}); byShard.get(sh)[e] = arr.map((x) => used.get(x.id)); }
for (const [sh, obj] of byShard) writeFileSync(`${OUT}/g/${sh}.json.gz`, gzipSync(JSON.stringify(obj), { level: 9 }));
const chunks = new Map();
for (const [old, id] of used) { const k = Math.floor(id / 1000); if (!chunks.has(k)) chunks.set(k, {}); chunks.get(k)[id] = games[old]; }
for (const [k, obj] of chunks) writeFileSync(`${OUT}/games/${k}.json.gz`, gzipSync(JSON.stringify(obj), { level: 9 }));
console.log(`terminé : ${n} parties lues, ${used.size} parties citées, ${best.size} positions`);
