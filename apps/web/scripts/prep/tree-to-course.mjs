// Transforme l'arbre calculé (course-build.mjs) en cours lisible : ordre des variantes (la plus jouée d'abord), signes de
// livre à partir des évaluations (jamais de chiffres), et fusion des textes du coach (notes.json, clé = coups SAN).
// Usage : npx tsx scripts/prep/tree-to-course.mjs <tree.json> <meta.json> <notes.json> <out.json> [--outline out.txt]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { analysePosition, portrait, positionalGains } from "../../lib/positional.ts";

const [TREE, META, NOTES, OUT] = process.argv.slice(2);
const args = process.argv.slice(6);
const outlineAt = args.includes("--outline") ? args[args.indexOf("--outline") + 1] : null;
const tree = JSON.parse(readFileSync(TREE, "utf8"));
const meta = JSON.parse(readFileSync(META, "utf8"));
const notes = existsSync(NOTES) ? JSON.parse(readFileSync(NOTES, "utf8")) : {};
const side = tree.side;
const fr = (san) => san.replace(/[NBRQK]/g, (c) => ({ N: "C", B: "F", R: "T", Q: "D", K: "R" })[c]);
const by = new Map(tree.nodes.map((n) => [n.path.join(" "), n]));

/** signe de livre (point de vue des Blancs, centipions) */
const sym = (cp) => {
  if (cp == null) return undefined;
  const a = Math.abs(cp);
  if (a < 30) return "=";
  if (a < 75) return cp > 0 ? "+=" : "=+";
  if (a < 180) return cp > 0 ? "+/-" : "-/+";
  return cp > 0 ? "+-" : "-+";
};
const evalOf = (n) => n?.sf?.[0]?.cp ?? null;

const fenOf = (sans) => { const c = new Chess(); for (const m of sans) c.move(m); return c.fen(); };
// suite du moteur : n demi-coups, prolongée tant que le dernier coup est une prise ou un échec (position calme pour le bilan)
const playPv = (fen, pv, n) => {
  const c = new Chess(fen); const out = [];
  for (let i = 0; i < pv.length; i++) {
    let m; try { m = c.move(pv[i]); } catch { break; }
    out.push(m.san);
    if (i + 1 >= n && !m.captured && !m.san.includes("+")) break;
    if (i + 1 >= n + 3) break;
  }
  return { sans: out, fen: c.fen() };
};
const join = (xs) => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} et ${xs[xs.length - 1]}`;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** cases à mettre en évidence : avant-postes blancs (vert), faiblesses noires (rouge), roi noir exposé (orange) */
function marksOf(fen) {
  const F = analysePosition(fen), out = [];
  for (const o of F.w.outpostsHeld) out.push({ square: o.slice(1), color: "#22c55e" });
  if (!F.w.outpostsHeld.length) for (const sq of F.w.outpostsFree.slice(0, 1)) out.push({ square: sq, color: "#22c55e" });
  for (const p of [...F.b.isolated, ...F.b.backward].slice(0, 2)) out.push({ square: p, color: "#ef4444" });
  for (const o of F.b.outpostsHeld) out.push({ square: o.slice(1), color: "#ef4444" });
  if (F.b.castled && F.b.kingShieldMissing >= 2) { const k = new Chess(fen).board().flat().find((x) => x?.type === "k" && x.color === "b"); if (k) out.push({ square: k.square, color: "#f59e0b" }); }
  return out.slice(0, 5);
}
/** bilan d'une fin de ligne : atouts durables des deux camps */
function bilan(fen, cp) {
  const P = portrait(fen);
  const keep = (t) => t.weight >= 4 && !/isolé (blanc|noir) [ah]/.test(t.text);
  const w = P.w.filter(keep).slice(0, 2).map((t) => t.text), b = P.b.filter(keep).slice(0, 2).map((t) => t.text);
  const parts = [];
  if (w.length) parts.push(`atouts blancs : ${join(w)}`);
  if (b.length) parts.push(`atouts noirs : ${join(b)}`);
  if (!parts.length) return null;
  const v = cp == null ? "" : Math.abs(cp) < 30 ? " Position équilibrée : la partie se jouera sur ces atouts." : cp > 0 ? " Les Blancs gardent l'initiative." : " Attention : ici les Noirs ont les meilleures chances, à jouer avec précision.";
  return `Bilan. ${cap(parts.join(" ; "))}.${v}`;
}
const lines = [];
const idx = new Map(); // chemin SAN → chemin d'indices
const pending = [];
// Niveau à partir duquel une suite est montrée : 1 (< 1600), 2 (1600-2000), 3 (2000-2300), 4 (2300 et plus).
// Les réponses adverses rares ou profondes sont réservées aux niveaux élevés ; nos coups héritent du niveau de la position.
function levelOf(path, parent, parentLevel) {
  if (!parent || parent.turn === side) return parentLevel;
  const ply = path.length - 1;
  const kids = parent.kids ?? [];
  const games = (s) => parent.masters?.find((m) => m.san === s)?.games ?? 0;
  const ranked = [...kids].sort((a, b) => games(b) - games(a));
  const rank = ranked.indexOf(path[path.length - 1]);
  const share = parent.total ? games(path[path.length - 1]) / parent.total : 0;
  let l;
  // niveau 1 : tout ce qu'un joueur de club rencontre vraiment — tous les premiers coups adverses courants, puis les trois
  // réponses les plus jouées jusqu'au 5e coup (sinon des schémas de base, comme la pyramide contre …e6, manqueraient)
  if (ply <= 1) l = rank <= 6 ? 1 : 2;
  else if (ply <= 9) l = rank <= 2 || share >= 0.15 ? 1 : share >= 0.08 ? 2 : share >= 0.04 ? 3 : 4;
  else l = rank === 0 ? 1 : rank === 1 || share >= 0.15 ? 2 : share >= 0.06 || rank === 2 ? 3 : 4;
  // en profondeur, la suite principale reste au niveau de la ligne (elle est poussée pour tous) ; les déviations montent
  if (ply > 16 && rank > 0) l = Math.max(l, 2);
  if (ply > 20 && rank > 0) l = Math.max(l, 3);
  return Math.max(parentLevel, l);
}
function build(path, ip = [], plevel = 1) {
  idx.set(path.join(" "), ip);
  const key = path.join(" ");
  const n = by.get(key);
  const parent = path.length ? by.get(path.slice(0, -1).join(" ")) : null;
  const out = { m: path[path.length - 1] ?? "" };
  const lvl = levelOf(path, parent, plevel);
  if (lvl > 1) out.l = lvl;
  // signe du coup : erreur adverse (perte par rapport au meilleur coup), ou coup unique de notre côté
  if (parent?.sf?.length && path.length) {
    const mover = parent.turn, sgn = mover === "w" ? 1 : -1;
    const best = sgn * parent.sf[0].cp;
    const me = parent.sf.find((l) => l.san === out.m);
    const val = me ? sgn * me.cp : n?.sf?.[0] ? sgn * n.sf[0].cp : null;
    if (val != null) {
      const loss = best - val;
      if (mover !== side && loss >= 90) out.n = "?";
      else if (mover !== side && loss >= 45) out.n = "?!";
      else if (mover === side && parent.sf.length > 1 && parent.sf[0].san === out.m && sgn * (parent.sf[0].cp - parent.sf[1].cp) >= 70) out.n = "!";
    }
  }
  const note = notes[key];
  if (note?.t) out.t = note.t;
  if (note?.c) out.c = note.c;
  if (note?.s) out.s = note.s;
  if (note?.a) out.a = note.a; // flèches du coach : ["b3b7", ...]
  if (note?.d) out.d = 1; // diagramme dans le texte
  // cases du coach : { "e5": "g", "e6": "r" } (vert : case forte, rouge : faiblesse, orange : roi, bleu : cible)
  if (note?.h) out.h = Object.entries(note.h).map(([square, c]) => ({ square, color: { g: "#22c55e", r: "#ef4444", o: "#f59e0b", b: "#3b82f6" }[c] ?? c }));
  // une déviation noire sans texte du coach : ce qu'elle change, mesuré au bout de sa ligne principale
  if (!out.c && parent && parent.turn !== side && (parent.kids?.length ?? 0) > 1 && n && path.length >= 5 && (ip[ip.length - 1] ?? 0) > 0) {
    let q = path, m = n;
    while (m?.kids?.length) { q = [...q, m.kids[0]]; m = by.get(q.join(" ")); }
    const end = m?.sf?.[0]?.pv ? playPv(fenOf(q), m.sf[0].pv, 8).fen : fenOf(q);
    const before = fenOf(path.slice(0, -1));
    const gw = positionalGains(before, end, "w").filter((t) => t.weight >= 4 && t.key !== "material").slice(0, 2).map((t) => t.text);
    const gb = positionalGains(before, end, "b").filter((t) => t.weight >= 4 && t.key !== "material").slice(0, 1).map((t) => t.text);
    if (gw.length || gb.length) out.c = `${gw.length ? `Ce que les Blancs obtiennent : ${join(gw)}.` : ""}${gb.length ? ` En échange, ${gb[0]}.` : ""}`.trim();
  }
  const kids = n?.kids ?? [];
  if (n && kids.length) {
    const games = (s) => n.masters?.find((m) => m.san === s)?.games ?? 0;
    const order = [...kids].sort((a, b) => games(b) - games(a));
    if (note?.main) order.sort((a, b) => (a === note.main ? -1 : b === note.main ? 1 : 0));
    out.k = order.map((s, i) => build([...path, s], [...ip, i], lvl));
  } else if (n?.transpose) {
    pending.push([out, n.transpose]);
  } else if (path.length) {
    lines.push(key);
    // la théorie s'arrête : on prolonge avec la suite logique (ligne de Stockfish, 8 demi-coups), puis le bilan
    const pv = n?.sf?.[0]?.pv ?? [];
    const fen = fenOf(path);
    const ext = playPv(fen, pv, 8);
    const extEval = evalOf(n);
    if (ext.sans.length >= 2) {
      let cur = out;
      ext.sans.forEach((m, i) => {
        const e = { m, e: 1 };
        if (lvl > 1) e.l = lvl;
        if (i === 0) e.c = "(fin de la théorie : suite logique)";
        cur.k = [e]; cur = e;
      });
      cur.s = sym(evalOf(n));
      const b = bilan(ext.fen, evalOf(n)); if (b) cur.c = b;
      const mk = marksOf(ext.fen); if (mk.length) cur.h = mk;
    } else {
      out.s ??= sym(evalOf(n) ?? (parent?.sf?.find((l) => l.san === out.m)?.cp ?? null));
      const b = bilan(fen, evalOf(n)); if (b && !out.c) out.c = b;
      const mk = marksOf(fen); if (mk.length && !out.h) out.h = mk;
    }
  }
  return out;
}
const root = build([]);
for (const [o, t] of pending) { o.x = idx.get(t); o.c ??= `Transpose dans la ligne ${t.split(" ").map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}.${fr(m)}` : fr(m))).join(" ")}.`; }
const course = { ...meta, side, tree: root };
writeFileSync(OUT, JSON.stringify(course));
console.log(`${by.size} positions, ${lines.length} variantes`);

if (outlineAt) {
  // plan lisible pour la rédaction : chaque position avec les coups des maîtres et la ligne de Stockfish
  const txt = [];
  const walk = (path, depth) => {
    const n = by.get(path.join(" ")); if (!n) return;
    const pad = "  ".repeat(depth);
    const ms = (n.masters ?? []).slice(0, 4).map((m) => `${m.san} ${m.games}`).join(", ");
    const sf = n.sf?.[0] ? `${(n.sf[0].cp / 100).toFixed(2)} ${n.sf[0].pv.slice(0, 8).join(" ")}` : "";
    txt.push(`${pad}[${path.join(" ")}] (${n.turn}) maîtres: ${ms} | SF ${sf}${n.leela ? ` | Leela ${n.leela.best} ${n.leela.score}%` : ""}`);
    for (const k of n.kids ?? []) walk([...path, k], n.kids.length > 1 ? depth + 1 : depth);
  };
  walk([], 0);
  writeFileSync(outlineAt, txt.join("\n"));
}
