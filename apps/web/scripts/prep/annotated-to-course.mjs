// Partie commentée (fichier source écrit à la main) → format des cours (public/courses/<id>.json), lu par /parties/<id>.
// Source : { id, white, black, event, result, date, side, intro, moves: "e4 c5 …",
//   notes: { "<demi-coup>": { t?, c?, n?, s?, d?, a?: ["e2e4"], h?: { e5: "g" }, vars?: [{ moves: "Qh3! Nf6 …", c?, at?: { "<i>": "commentaire" } }] } } }
// Une variante remplace le coup <demi-coup> de la partie ; ses symboles s'écrivent collés au coup (Qh3!, Nf6?!).
// Usage : node scripts/prep/annotated-to-course.mjs source.json public/courses/<id>.json
import { readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";

const [SRC, OUT] = process.argv.slice(2);
const g = JSON.parse(readFileSync(SRC, "utf8"));
const COL = { g: "#22c55e", r: "#ef4444", o: "#f59e0b", b: "#3b82f6" };
const decorate = (node, note) => {
  if (!note) return;
  for (const k of ["t", "c", "n", "s"]) if (note[k]) node[k] = note[k];
  if (note.a) node.a = note.a;
  if (note.h) node.h = Object.entries(note.h).map(([square, c]) => ({ square, color: COL[c] ?? c }));
  if (note.d) node.d = 1;
};
const sign = (tok) => { const m = /^(.+?)([!?]{1,2})?$/.exec(tok); return { san: m[1], n: m[2] }; };
const errors = [];
function chain(fen, toks, at = {}, endComment, label) {
  const c = new Chess(fen); let first = null, prev = null;
  toks.forEach((tok, i) => {
    const { san, n } = sign(tok);
    let mv; try { mv = c.move(san); } catch { errors.push(`${label} : coup illégal ${tok} (n° ${i})`); return; }
    const node = { m: mv.san }; if (n) node.n = n;
    const note = at[i]; if (typeof note === "string") node.c = note; else decorate(node, note);
    if (!first) first = node; else (prev.k ??= []).push(node);
    prev = node;
  });
  if (prev && endComment) prev.c = prev.c ? `${prev.c} ${endComment}` : endComment;
  return first;
}
const sans = g.moves.split(" ");
const root = { m: "" };
const c = new Chess();
let parent = root;
sans.forEach((tok, i) => {
  const ply = i + 1; const fen = c.fen();
  const { san, n } = sign(tok);
  let mv; try { mv = c.move(san); } catch { errors.push(`partie : coup illégal ${tok} au demi-coup ${ply}`); return; }
  const node = { m: mv.san }; if (n) node.n = n;
  const note = g.notes?.[ply];
  decorate(node, note);
  (parent.k ??= []).push(node);
  for (const [j, v] of (note?.vars ?? []).entries()) {
    const first = chain(fen, v.moves.split(" "), v.at, v.c, `variante ${j + 1} au demi-coup ${ply}`);
    if (first) parent.k.push(first);
  }
  parent = node;
});
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
const course = {
  id: g.id, title: `${g.white} – ${g.black}`, side: g.side ?? "w", intro: g.intro, ideas: [], plans: [], tree: root,
  source: g.source ?? "Commentaires du coach ChessAurum, variantes vérifiées par Stockfish 19 et Leela.",
  kind: "game", game: { white: g.white, black: g.black, event: g.event, result: g.result, date: g.date },
};
writeFileSync(OUT, JSON.stringify(course));
const count = (n) => (n.c ? 1 : 0) + (n.k ?? []).reduce((a, k) => a + count(k), 0);
console.log(`${OUT} : ${sans.length} demi-coups, ${count(root)} commentaires`);
