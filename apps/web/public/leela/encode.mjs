// Entrées du réseau Leela (format INPUT_CLASSICAL_112_PLANE de lc0) et index des coups de la tête de politique.
// 8 positions d'historique × 13 plans (nos pièces, les siennes, répétition) + 8 plans auxiliaires, vus du camp au trait.
import { MOVES } from "./moves.mjs";

const IDX = new Map(MOVES.map((m, i) => [m, i]));
const PIECES = "PNBRQK";
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

function parse(fen) {
  const [place, stm, castle, ep, half] = fen.split(" ");
  const sq = []; // [{ color, type, square }]
  let r = 7, f = 0;
  for (const ch of place) {
    if (ch === "/") { r--; f = 0; continue; }
    if (/\d/.test(ch)) { f += Number(ch); continue; }
    sq.push({ color: ch === ch.toUpperCase() ? "w" : "b", type: ch.toUpperCase(), square: r * 8 + f });
    f++;
  }
  return { place, stm, castle: castle || "-", ep: ep || "-", half: Number(half) || 0, pieces: sq };
}

/**
 * fens : de la plus ancienne à la position à analyser (l'historique de la partie). Rend 112 × 64 flottants.
 */
export function encode(fens) {
  const out = new Float32Array(112 * 64);
  const boards = fens.map(parse);
  const cur = boards[boards.length - 1];
  const persp = cur.stm; // tout est vu du camp au trait
  const map = (s) => (persp === "w" ? s : (7 - (s >> 3)) * 8 + (s & 7));
  const key = (b) => `${b.place} ${b.stm} ${b.castle} ${b.ep}`;
  const fill = (plane, v = 1) => out.fill(v, plane * 64, plane * 64 + 64);
  const fromStart = boards[0].place === START && boards[0].stm === "w";
  for (let i = 0; i < 8; i++) {
    let idx = boards.length - 1 - i;
    if (idx < 0) { if (fromStart) break; idx = 0; } // position sans historique : on répète la plus ancienne
    const b = boards[idx];
    const base = i * 13;
    for (const p of b.pieces) {
      const t = PIECES.indexOf(p.type) + (p.color === persp ? 0 : 6);
      out[(base + t) * 64 + map(p.square)] = 1;
    }
    const k = key(b);
    let reps = 0; for (let j = 0; j < idx; j++) if (key(boards[j]) === k) reps++;
    if (reps >= 1) fill(base + 12);
  }
  const us = persp === "w" ? ["Q", "K"] : ["q", "k"], them = persp === "w" ? ["q", "k"] : ["Q", "K"];
  if (cur.castle.includes(us[0])) fill(104);
  if (cur.castle.includes(us[1])) fill(105);
  if (cur.castle.includes(them[0])) fill(106);
  if (cur.castle.includes(them[1])) fill(107);
  if (persp === "b") fill(108);
  fill(109, cur.half);
  fill(111);
  return out;
}

/** Index d'un coup UCI (joué par le camp au trait) dans la sortie de politique. */
export function policyIndex(uci, stm) {
  const flip = (s) => (stm === "w" ? s : s[0] + String(9 - Number(s[1])));
  let m = flip(uci.slice(0, 2)) + flip(uci.slice(2, 4));
  const promo = uci[4];
  if (promo && promo !== "n") m += promo;
  return IDX.get(m) ?? -1;
}
