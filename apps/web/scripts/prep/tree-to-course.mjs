// Transforme l'arbre calculé (course-build.mjs) en cours lisible : ordre des variantes (la plus jouée d'abord), signes de
// livre à partir des évaluations (jamais de chiffres), et fusion des textes du coach (notes.json, clé = coups SAN).
// Usage : npx tsx scripts/prep/tree-to-course.mjs <tree.json> <meta.json> <notes.json> <out.json> [--outline out.txt]
import { existsSync, readFileSync, writeFileSync } from "node:fs";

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
  if (a < 75) return cp > 0 ? "⩲" : "⩱";
  if (a < 180) return cp > 0 ? "±" : "∓";
  return cp > 0 ? "+−" : "−+";
};
const evalOf = (n) => n?.sf?.[0]?.cp ?? null;

const lines = [];
const idx = new Map(); // chemin SAN → chemin d'indices
const pending = [];
function build(path, ip = []) {
  idx.set(path.join(" "), ip);
  const key = path.join(" ");
  const n = by.get(key);
  const parent = path.length ? by.get(path.slice(0, -1).join(" ")) : null;
  const out = { m: path[path.length - 1] ?? "" };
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
  const kids = n?.kids ?? [];
  if (n && kids.length) {
    const games = (s) => n.masters?.find((m) => m.san === s)?.games ?? 0;
    const order = [...kids].sort((a, b) => games(b) - games(a));
    if (note?.main) order.sort((a, b) => (a === note.main ? -1 : b === note.main ? 1 : 0));
    out.k = order.map((s, i) => build([...path, s], [...ip, i]));
  } else if (n?.transpose) {
    pending.push([out, n.transpose]);
  } else if (path.length) {
    out.s ??= sym(evalOf(n) ?? (parent?.sf?.find((l) => l.san === out.m)?.cp ?? null));
    lines.push(key);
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
