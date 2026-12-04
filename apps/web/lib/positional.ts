import { Chess } from "chess.js";

/**
 * Analyse positionnelle d'une position : ce qu'un entraîneur regarde au-delà des pièges.
 * Cases fortes (avant-postes), colonnes ouvertes, structure de pions (isolés, doublés, arriérés, passés),
 * fous bons ou mauvais, paire de fous, complexes de couleur, espace, sécurité du roi, activité des pièces.
 * Tout est calculé à partir de la position seule (déterministe), pour expliquer en mots ce que le moteur voit en chiffres.
 */

type Color = "w" | "b";
type Piece = { t: "p" | "n" | "b" | "r" | "q" | "k"; c: Color };
const FILES = "abcdefgh";
const sq = (f: number, r: number) => `${FILES[f]}${r + 1}`;
const other = (c: Color): Color => (c === "w" ? "b" : "w");
const fwd = (c: Color) => (c === "w" ? 1 : -1);
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 } as const;
const NAME = { p: "pion", n: "cavalier", b: "fou", r: "tour", q: "dame", k: "roi" } as const;
const isLight = (f: number, r: number) => (f + r) % 2 === 1;

function parse(fen: string): (Piece | null)[][] {
  const b: (Piece | null)[][] = Array.from({ length: 8 }, () => Array<Piece | null>(8).fill(null));
  const rows = fen.split(" ")[0]!.split("/");
  rows.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      const c: Color = ch === ch.toUpperCase() ? "w" : "b";
      b[f]![7 - i] = { t: ch.toLowerCase() as Piece["t"], c };
      f++;
    }
  });
  return b;
}

export interface SideFeatures {
  material: number;
  bishops: { light: number; dark: number };
  bishopPair: boolean;
  /** fous dont la diagonale est encombrée par leurs propres pions fixés */
  badBishops: string[];
  passed: string[];
  isolated: string[];
  doubled: string[];
  backward: string[];
  /** avant-postes occupés : « Nd5 » */
  outpostsHeld: string[];
  /** avant-postes libres disponibles pour un cavalier */
  outpostsFree: string[];
  /** tours et dames sur une colonne ouverte ou semi-ouverte */
  openFiles: string[];
  /** cases de la couleur où ce camp n'a plus de fou, et où ses pions ne protègent rien */
  weakColor: "light" | "dark" | null;
  space: number;
  mobility: number;
  /** pions manquants devant le roi roqué, colonnes ouvertes vers lui */
  kingShieldMissing: number;
  kingOpenFiles: string[];
  castled: boolean;
}

export type Features = Record<Color, SideFeatures>;

export function analysePosition(fen: string): Features {
  const b = parse(fen);
  const at = (f: number, r: number) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? b[f]![r] : null);
  const pawns = (c: Color) => { const out: [number, number][] = []; for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) { const p = at(f, r); if (p?.t === "p" && p.c === c) out.push([f, r]); } return out; };
  const P = { w: pawns("w"), b: pawns("b") };
  const pawnOnFile = (c: Color, f: number) => P[c].filter(([pf]) => pf === f);
  // une case peut-elle un jour être attaquée par un pion de `by` ? (pion sur une colonne voisine, encore « derrière » la case)
  const everAttackedBy = (by: Color, f: number, r: number) => P[by].some(([pf, pr]) => Math.abs(pf - f) === 1 && (by === "w" ? pr < r : pr > r));
  const attackedByPawn = (by: Color, f: number, r: number) => P[by].some(([pf, pr]) => Math.abs(pf - f) === 1 && pr + fwd(by) === r);

  const side = (c: Color): SideFeatures => {
    const o = other(c);
    let material = 0;
    const bishops = { light: 0, dark: 0 };
    const pieces: Array<{ p: Piece; f: number; r: number }> = [];
    for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
      const p = at(f, r);
      if (!p || p.c !== c) continue;
      material += VALUE[p.t];
      pieces.push({ p, f, r });
      if (p.t === "b") isLight(f, r) ? bishops.light++ : bishops.dark++;
    }
    const passed: string[] = [], isolated: string[] = [], doubled: string[] = [], backward: string[] = [];
    for (const [f, r] of P[c]) {
      const ahead = (pr: number) => (c === "w" ? pr > r : pr < r);
      if (!P[o].some(([pf, pr]) => Math.abs(pf - f) <= 1 && ahead(pr))) passed.push(sq(f, r));
      const neighbours = P[c].filter(([pf]) => Math.abs(pf - f) === 1);
      if (!neighbours.length) isolated.push(sq(f, r));
      else if (neighbours.every(([, pr]) => ahead(pr)) && attackedByPawn(o, f, r + fwd(c)) && !pawnOnFile(o, f).length) backward.push(sq(f, r));
      if (pawnOnFile(c, f).length > 1 && !doubled.includes(FILES[f]!)) doubled.push(FILES[f]!);
    }
    // avant-postes : dans le camp adverse (rangées 4 à 6 vues de ce camp), protégés par un pion, jamais attaquables par un pion adverse
    const outpostsHeld: string[] = [], outpostsFree: string[] = [];
    for (let f = 1; f < 7; f++) for (let rr = 3; rr <= 5; rr++) {
      const r = c === "w" ? rr : 7 - rr;
      if (!attackedByPawn(c, f, r) || everAttackedBy(o, f, r)) continue;
      const p = at(f, r);
      if (p && p.c === c && (p.t === "n" || p.t === "b")) outpostsHeld.push(`${p.t === "n" ? "N" : "B"}${sq(f, r)}`);
      else if (!p && pieces.some((x) => x.p.t === "n")) outpostsFree.push(sq(f, r));
    }
    const openFiles: string[] = [];
    for (const { p, f } of pieces) if ((p.t === "r" || p.t === "q") && !pawnOnFile(c, f).length) {
      const label = `${FILES[f]}${pawnOnFile(o, f).length ? " (semi-ouverte)" : ""}`;
      if (!openFiles.includes(label)) openFiles.push(label);
    }
    // fou mauvais : au moins 3 de ses pions sur sa couleur, dont un pion central bloqué
    const badBishops: string[] = [];
    for (const { p, f, r } of pieces) if (p.t === "b") {
      const light = isLight(f, r);
      // pions avancés (hors rangée de départ) sur la couleur du fou : ce sont eux qui l'enferment
      const same = P[c].filter(([pf, pr]) => isLight(pf, pr) === light && pr !== (c === "w" ? 1 : 6));
      // un pion central bloqué, sur sa couleur, ET devant le fou : un fou sorti avant sa chaîne (Bf4 du Londres) n'est pas mauvais
      const ahead = (pr: number) => (c === "w" ? pr > r : pr < r);
      const blockedCentral = same.some(([pf, pr]) => (pf === 3 || pf === 4) && ahead(pr) && at(pf, pr + fwd(c))?.t === "p");
      if (same.length >= 2 && blockedCentral) badBishops.push(sq(f, r));
    }
    // complexe de couleur : plus de fou de cette couleur, l'adversaire en a un, et ses pions sont sur l'autre couleur
    let weakColor: SideFeatures["weakColor"] = null;
    const oBishops = { light: 0, dark: 0 };
    for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) { const p = at(f, r); if (p?.t === "b" && p.c === o) isLight(f, r) ? oBishops.light++ : oBishops.dark++; }
    const onLight = P[c].filter(([f, r]) => isLight(f, r)).length;
    if (!bishops.dark && oBishops.dark && P[c].length >= 4 && onLight / P[c].length >= 0.6) weakColor = "dark";
    if (!bishops.light && oBishops.light && P[c].length >= 4 && onLight / P[c].length <= 0.4) weakColor = "light";
    // espace : cases du camp adverse tenues par ses pions
    let space = 0;
    for (let f = 0; f < 8; f++) for (let rr = 4; rr <= 6; rr++) { const r = c === "w" ? rr : 7 - rr; if (attackedByPawn(c, f, r)) space++; }
    // roi
    const king = pieces.find((x) => x.p.t === "k");
    let kingShieldMissing = 0, castled = false;
    const kingOpenFiles: string[] = [];
    if (king) {
      castled = (king.f >= 6 || king.f <= 2) && (c === "w" ? king.r === 0 : king.r === 7);
      if (castled) {
        for (const f of [king.f - 1, king.f, king.f + 1].filter((x) => x >= 0 && x < 8)) {
          const home = c === "w" ? [1, 2] : [6, 5];
          if (!home.some((r) => at(f, r)?.t === "p" && at(f, r)?.c === c)) kingShieldMissing++;
          if (!pawnOnFile(c, f).length) kingOpenFiles.push(FILES[f]!);
        }
      }
    }
    return { material, bishops, bishopPair: bishops.light > 0 && bishops.dark > 0, badBishops, passed, isolated, doubled, backward, outpostsHeld, outpostsFree, openFiles, weakColor, space, mobility: mobilityOf(fen, c), kingShieldMissing, kingOpenFiles, castled };
  };
  return { w: side("w"), b: side("b") };
}

/** Nombre de coups possibles de ce camp (on lui donne le trait). */
function mobilityOf(fen: string, c: Color): number {
  const parts = fen.split(" ");
  parts[1] = c; parts[3] = "-";
  try { return new Chess(parts.join(" ")).moves().length; } catch { return 0; }
}

export interface Theme { key: string; text: string; weight: number }

const colorName = (k: "light" | "dark") => (k === "light" ? "blanches" : "noires");
// les constats nomment le camp (« pion isolé noir ») : lus du point de vue de l'un ou de l'autre, ils restent justes
const camp = (c: Color) => (c === "w" ? "blanc" : "noir");
const camps = (c: Color) => (c === "w" ? "blancs" : "noirs");
const campe = (c: Color) => (c === "w" ? "Blancs" : "Noirs");
const campf = (c: Color) => (c === "w" ? "blanche" : "noire");
const campfs = (c: Color) => (c === "w" ? "blanches" : "noires");
const newIn = <T,>(after: readonly T[], before: readonly T[]) => after.filter((x) => !before.includes(x));

/**
 * Ce que `side` a gagné entre deux positions (typiquement : avant un coup, puis au bout de la suite du moteur).
 * Seulement les changements, du plus important au moins important.
 */
export function positionalGains(before: string, after: string, side: Color): Theme[] {
  const A = analysePosition(before), B = analysePosition(after);
  const me = B[side], op = B[other(side)], me0 = A[side], op0 = A[other(side)];
  const out: Theme[] = [];
  const dMat = (me.material - op.material) - (me0.material - op0.material);
  if (dMat >= 1) out.push({ key: "material", text: dMat === 1 ? `les ${campe(side)} gagnent un pion` : `les ${campe(side)} gagnent du matériel (+${dMat})`, weight: 10 * dMat });
  for (const o of newIn(me.outpostsHeld, me0.outpostsHeld)) out.push({ key: "outpost", text: `${o[0] === "N" ? "cavalier" : "fou"} ${camp(side)} installé en ${o.slice(1)}, une case qu'aucun pion ${camp(other(side))} ne peut plus chasser`, weight: 7 });
  if (!me.outpostsHeld.length) for (const s of newIn(me.outpostsFree, me0.outpostsFree).slice(0, 1)) out.push({ key: "outpost-free", text: `la case ${s} devient un avant-poste pour un cavalier ${camp(side)}`, weight: 4 });
  const opFiles = new Set(op.openFiles.map((f) => f[0]));
  for (const f of newIn(me.openFiles, me0.openFiles).filter((x) => !opFiles.has(x[0])).slice(0, 2)) out.push({ key: "file", text: `tour ${campf(side)} sur la colonne ${f.replace(" (semi-ouverte)", "")}${f.includes("semi") ? " semi-ouverte" : " ouverte"}`, weight: f.includes("semi") ? 4 : 5 });
  for (const p of newIn(me.passed, me0.passed)) out.push({ key: "passed", text: `pion passé ${camp(side)} en ${p}`, weight: 6 + ((side === "w" ? Number(p[1]) : 9 - Number(p[1])) >= 5 ? 2 : 0) });
  for (const p of newIn(op.isolated, op0.isolated)) out.push({ key: "isolated", text: `pion isolé ${camp(other(side))} en ${p}${"ah".includes(p[0]!) ? "" : ", une cible durable"}`, weight: "ah".includes(p[0]!) ? 2 : 5 });
  for (const p of newIn(op.backward, op0.backward)) out.push({ key: "backward", text: `pion arriéré ${camp(other(side))} en ${p}, et la case devant lui pour les pièces ${campfs(side)}`, weight: 5 });
  for (const f of newIn(op.doubled, op0.doubled)) out.push({ key: "doubled", text: `pions doublés ${camps(other(side))} sur la colonne ${f}`, weight: 3 });
  if (me.bishopPair && !op.bishopPair && !(me0.bishopPair && !op0.bishopPair)) out.push({ key: "bishops", text: `la paire de fous pour les ${campe(side)}`, weight: 5 });
  for (const s of newIn(op.badBishops, op0.badBishops)) out.push({ key: "bad-bishop", text: `fou ${camp(other(side))} en ${s} enfermé derrière ses propres pions`, weight: 5 });
  if (op.weakColor && op.weakColor !== op0.weakColor) out.push({ key: "color", text: `cases ${colorName(op.weakColor)} affaiblies chez les ${campe(other(side))}, sans fou pour les défendre`, weight: 6 });
  if (op.castled && op.kingShieldMissing > op0.kingShieldMissing) out.push({ key: "king", text: `abri du roi ${camp(other(side))} entamé`, weight: 5 + op.kingShieldMissing });
  const dSpace = (me.space - op.space) - (me0.space - op0.space);
  if (dSpace >= 3) out.push({ key: "space", text: `plus d'espace pour les ${campe(side)}`, weight: 3 + Math.min(3, dSpace - 3) });
  const dMob = (me.mobility - op.mobility) - (me0.mobility - op0.mobility);
  if (dMob >= 8) out.push({ key: "activity", text: `pièces ${campfs(side)} nettement plus actives`, weight: 3 + Math.min(3, Math.floor((dMob - 8) / 4)) });
  return out.sort((a, b) => b.weight - a.weight);
}

/** Portrait statique : les atouts durables de chaque camp dans une position. */
export function portrait(fen: string): Record<Color, Theme[]> {
  const F = analysePosition(fen);
  const of = (c: Color): Theme[] => {
    const me = F[c], op = F[other(c)];
    const t: Theme[] = [];
    for (const o of me.outpostsHeld) t.push({ key: "outpost", text: `${o[0] === "N" ? "cavalier" : "fou"} ${camp(c)} sur l'avant-poste ${o.slice(1)}`, weight: 7 });
    if (!me.outpostsHeld.length && me.outpostsFree.length) t.push({ key: "outpost-free", text: `avant-poste pour les ${campe(c)} en ${me.outpostsFree.slice(0, 2).join(" et ")}`, weight: 3 });
    for (const p of me.passed) t.push({ key: "passed", text: `pion passé ${camp(c)} ${p}`, weight: 6 });
    for (const f of me.openFiles.filter((x) => !x.includes("semi") && !op.openFiles.some((y) => y[0] === x[0])).slice(0, 1)) t.push({ key: "file", text: `colonne ${f} ouverte tenue par les ${campe(c)}`, weight: 4 });
    if (me.bishopPair && !op.bishopPair) t.push({ key: "bishops", text: `paire de fous pour les ${campe(c)}`, weight: 5 });
    for (const p of op.isolated) t.push({ key: "isolated", text: `cible : pion isolé ${camp(other(c))} ${p}`, weight: 4 });
    for (const p of op.backward) t.push({ key: "backward", text: `cible : pion arriéré ${camp(other(c))} ${p}`, weight: 4 });
    for (const s of op.badBishops) t.push({ key: "bad-bishop", text: `fou ${camp(other(c))} mauvais (${s})`, weight: 4 });
    if (op.weakColor) t.push({ key: "color", text: `cases ${colorName(op.weakColor)} faibles chez les ${campe(other(c))}`, weight: 5 });
    if (me.space - op.space >= 3) t.push({ key: "space", text: `avantage d'espace pour les ${campe(c)}`, weight: 3 });
    return t.sort((a, b) => b.weight - a.weight);
  };
  return { w: of("w"), b: of("b") };
}

export const pieceName = NAME;
