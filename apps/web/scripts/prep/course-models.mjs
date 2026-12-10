// Parties modèles d'un cours : pour chaque variante, les meilleures parties de la base de maîtres qui la suivent le plus
// loin, gagnées (ou annulées après un vrai combat) par notre camp, pour voir comment les forts joueurs mènent la suite.
// On ne garde de la base que les coups, les joueurs, l'Elo, le tournoi et le résultat (jamais de commentaires) ; le
// « plan » affiché est calculé ici à partir des coups (poussées de pions, atouts gagnés).
// Usage : npx tsx scripts/prep/course-models.mjs <id du cours> [--per-line 3]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Chess } from "chess.js";
import { courseLines } from "../../lib/course.ts";
import { shardOf } from "../../lib/masterDb.ts";
import { positionalGains } from "../../lib/positional.ts";

const [ID] = process.argv.slice(2);
const args = process.argv.slice(3);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const PER_LINE = Number(opt("--per-line", "3"));
const ROOT = new URL("../..", import.meta.url).pathname;
const course = JSON.parse(readFileSync(`${ROOT}public/courses/${ID}.json`, "utf8"));
const side = course.side;
const epdOf = (fen) => fen.split(" ").slice(0, 4).join(" ");
const gz = (p) => (existsSync(p) ? JSON.parse(gunzipSync(readFileSync(p)).toString()) : null);
const memo = (f) => { const m = new Map(); return (k) => { if (!m.has(k)) m.set(k, f(k)); return m.get(k); }; };
const shard = memo((sh) => gz(`${ROOT}public/master/p/${sh}.json.gz`) ?? {});
const heads = memo((k) => gz(`${ROOT}public/master/h/${k}.json.gz`) ?? []);
const movesChunk = memo((k) => gz(`${ROOT}public/master/m/${k}.json.gz`) ?? []);
const idsAt = (fen) => { const epd = epdOf(fen); const enc = shard(shardOf(epd))[epd]; if (!enc) return []; let id = 0; return enc.split(",").map((d) => (id += parseInt(d, 36))); };
const headOf = (id) => heads(Math.floor(id / 1000))[id % 1000] ?? null;
const movesOf = (id) => movesChunk(Math.floor(id / 1000))[id % 1000]?.split(" ") ?? [];
// parties humaines seulement (la base contient aussi des tournois de moteurs)
const human = (h) => h && (!h[2] || h[2] <= 2900) && (!h[3] || h[3] <= 2900) && !/TCEC|CCC|engine|computer|\bbot\b/i.test(h[6] ?? "");

// toutes les variantes, à tous les niveaux (une variante du niveau 1 peut s'arrêter avant celles du niveau 4)
const lines = new Map();
for (const lv of [1, 2, 3, 4]) for (const l of courseLines(course, lv)) lines.set(l.moves, l);

const games = {};
const out = {};
const plan = (gm, at) => {
  // le plan suivi par notre camp une fois la ligne du cours quittée : ses poussées de pions et ce qu'il y gagne
  const c = new Chess();
  for (let i = 0; i < at; i++) c.move(gm[i]);
  const start = c.fen();
  const keys = [];
  const end = Math.min(gm.length, at + 24);
  for (let i = at; i < end; i++) {
    const m = c.move(gm[i]);
    if (m.color === side && (m.piece === "p" || m.san.startsWith("O-O")) && keys.length < 4) keys.push(`${Math.floor(i / 2) + 1}${i % 2 ? "..." : "."}${m.san}`);
  }
  const gains = positionalGains(start, c.fen(), side).filter((t) => t.weight >= 4).slice(0, 2).map((t) => t.text);
  return { keys, gains };
};
let n = 0;
for (const [moves, line] of lines) {
  const sans = moves.split(" ");
  const fens = []; const c = new Chess();
  for (const s of sans) { c.move(s); fens.push(c.fen()); }
  // la position la plus profonde de la ligne que des maîtres ont jouée, puis on remonte un peu pour avoir le choix
  const cands = new Map();
  let deepest = -1;
  for (let p = fens.length - 1; p >= 7; p--) {
    const ids = idsAt(fens[p]);
    if (!ids.length) continue;
    if (deepest < 0) deepest = p;
    for (const id of ids.slice(0, 60)) if (!cands.has(id)) cands.set(id, p + 1);
    if (cands.size >= 40 || p < deepest - 6) break;
  }
  const picked = [];
  for (const [id, ply] of cands) {
    const h = headOf(id);
    if (!human(h)) continue;
    const r = h[5];
    const res = r === "1/2-1/2" ? 0.5 : (r === "1-0") === (side === "w") ? 1 : 0;
    if (res === 0) continue;
    const gm = movesOf(id);
    // la partie doit continuer assez longtemps après la ligne pour montrer un plan (une nulle : un vrai combat)
    if (gm.length < ply + (res === 1 ? 16 : 50)) continue;
    // l'endroit où la partie atteint la position (elle a pu y arriver dans un autre ordre de coups)
    const target = epdOf(fens[ply - 1]);
    const g = new Chess(); let at = -1;
    for (let i = 0; i < Math.min(gm.length, ply + 6); i++) { try { g.move(gm[i]); } catch { break; } if (epdOf(g.fen()) === target) { at = i + 1; break; } }
    if (at < 0) continue;
    const elo = ((h[2] || 2300) + (h[3] || 2300)) / 2;
    // les parties lentes ou rapides d'abord : le blitz montre moins bien les plans
    const blitz = /blitz|bullet|titled|\bbl\b|\d\+\d|\d-0 |arena|banter/i.test(h[6] ?? "");
    const score = res * 400 + elo + ply * 12 + ((h[4] || 2020) - 2020) * 4 - (blitz ? 250 : 0);
    picked.push({ id, at, score });
  }
  picked.sort((a, b) => b.score - a.score);
  const best = picked.slice(0, PER_LINE);
  if (!best.length) continue;
  out[moves] = best.map(({ id, at }) => {
    const h = headOf(id), gm = movesOf(id);
    games[id] ??= [h[0], h[1], h[2] || 0, h[3] || 0, h[4] || 0, h[5], h[6] ?? "", gm.length];
    const p = plan(gm, at);
    return [id, at, p.keys, p.gains];
  });
  if (++n % 100 === 0) console.log(`${n} variantes avec parties modèles…`);
}
const file = `${ROOT}public/courses/${ID}.models.json`;
writeFileSync(file, JSON.stringify({ v: 1, games, lines: out }));
console.log(`${Object.keys(out).length}/${lines.size} variantes avec parties modèles, ${Object.keys(games).length} parties → ${file}`);
