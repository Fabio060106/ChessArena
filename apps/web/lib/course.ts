import { Chess } from "chess.js";

/**
 * Cours de répertoire, rédigé comme un livre : un arbre de variantes annoté (signes de livre, commentaires de coach),
 * des plans, et toutes les lignes à rejouer. Fichier : public/courses/<id>.json.
 */
export interface CourseNode {
  /** coup qui mène à ce nœud (SAN anglaise) ; vide à la racine */
  m: string;
  /** signe du coup : ! ? !? ?! !! ?? */
  n?: string;
  /** appréciation de la position (signes de livre) : = ⩲ ⩱ ± ∓ +− −+ ∞ */
  s?: string;
  /** commentaire du coach après le coup */
  c?: string;
  /** titre de la variante qui commence ici (chapitre ou sous-chapitre) */
  t?: string;
  /** suite logique proposée par le moteur après la fin de la théorie (pas à apprendre par cœur) */
  e?: 1;
  /** cases à mettre en évidence */
  h?: Array<{ square: string; color: string }>;
  /** flèches explicatives du coach (cases uci, ex. « b3b7 ») */
  a?: string[];
  /** diagramme dans le texte : position importante, montrée avec les flèches et les cases du coach */
  d?: 1;
  /** fin de variante : la suite du plan (SAN), montrée en flèches */
  p?: string[];
  /** niveau minimal pour voir cette suite : 1 (< 1600, par défaut), 2 (1600-2000), 3 (2000-2300), 4 (2300+) */
  l?: number;
  /** coup ajouté par le joueur dans son fichier, pas encore enregistré */
  dr?: 1;
  /** transposition : chemin d'indices de la même position ailleurs dans le cours */
  x?: number[];
  /** suites : la première est la ligne principale */
  k?: CourseNode[];
}
export interface CoursePlan { title: string; text: string; line?: string }
export interface Course {
  id: string;
  title: string;
  side: "w" | "b";
  intro: string;
  ideas: string[];
  plans: CoursePlan[];
  tree: CourseNode;
  source: string;
  /** « game » : une partie commentée (la ligne principale est la partie, les variantes sont les analyses) */
  kind?: "game";
  game?: { white: string; black: string; event: string; result: string; date?: string };
}

/** Notation française des pièces (C, F, T, D, R) pour l'affichage. */
export const frSan = (san: string) => san.replace(/[NBRQK]/g, (c) => ({ N: "C", B: "F", R: "T", Q: "D", K: "R" })[c]!);

export const LEVELS: Array<{ v: number; label: string; hint: string }> = [
  { v: 1, label: "Moins de 1600", hint: "les lignes principales et les plans" },
  { v: 2, label: "1600 à 2000", hint: "les réponses fréquentes en plus" },
  { v: 3, label: "2000 à 2300", hint: "les variantes secondaires sérieuses" },
  { v: 4, label: "2300 et plus", hint: "tout l'arbre, jusqu'aux finesses" },
];
/** Suites visibles à un niveau, avec leur indice d'origine (les chemins restent ceux de l'arbre complet). */
export function visibleKids(n: CourseNode | null | undefined, level: number): Array<{ node: CourseNode; i: number }> {
  return (n?.k ?? []).map((node, i) => ({ node, i })).filter((x) => (x.node.l ?? 1) <= level);
}
/** Le chemin est-il entièrement visible à ce niveau ? */
export function pathVisible(root: CourseNode, path: readonly number[], level: number): boolean {
  let n: CourseNode | undefined = root;
  for (const i of path) { n = n?.k?.[i]; if (!n || (n.l ?? 1) > level) return false; }
  return true;
}

export const SYMBOL_TEXT: Record<string, string> = {
  "=": "la position est équilibrée", "+=": "les Blancs ont un léger avantage", "=+": "les Noirs ont un léger avantage",
  "+/-": "les Blancs ont un net avantage", "-/+": "les Noirs ont un net avantage", "+-": "les Blancs ont un avantage décisif",
  "-+": "les Noirs ont un avantage décisif", "∞": "position peu claire", "=∞": "compensation",
};

/** Nœud au bout d'un chemin d'indices (chaque indice choisit une suite). */
export function nodeAt(root: CourseNode, path: readonly number[]): CourseNode | null {
  let n: CourseNode | undefined = root;
  for (const i of path) { n = n?.k?.[i]; if (!n) return null; }
  return n ?? null;
}

/** Coups SAN joués pour arriver au bout du chemin. */
export function sansAt(root: CourseNode, path: readonly number[]): string[] {
  const out: string[] = [];
  let n: CourseNode | undefined = root;
  for (const i of path) { n = n?.k?.[i]; if (!n) break; out.push(n.m); }
  return out;
}

/** Position (FEN) après une suite de coups SAN depuis la position initiale. */
export function fenAfter(sans: readonly string[]): { fen: string; lastUci: string | null } {
  const c = new Chess();
  let lastUci: string | null = null;
  for (const s of sans) { const m = c.move(s); lastUci = m.from + m.to + (m.promotion ?? ""); }
  return { fen: c.fen(), lastUci };
}

/** Numéro de coup devant un demi-coup (index 0 = 1er coup blanc) : « 5. » ou « 5… » en début de variante. */
export function moveNumber(ply: number, force: boolean): string {
  const n = Math.floor(ply / 2) + 1;
  if (ply % 2 === 0) return `${n}.`;
  return force ? `${n}…` : "";
}

export interface CourseLine { key: string; name: string; moves: string; note: string; path: number[] }

/** Toutes les lignes du cours (de la racine à chaque fin de variante), nommées par leurs titres de chapitre. */
export function courseLines(course: Course, level = 4, maxPly?: number): CourseLine[] {
  const out: CourseLine[] = [];
  const walk = (n: CourseNode, path: number[], sans: string[], titles: string[], notes: string[]) => {
    const t = n.t ? [...titles, n.t] : titles;
    const c = n.c ? [...notes, n.c] : notes;
    // au-delà de maxPly (la fin de la théorie d'un fichier : souvent des parties entières), la ligne s'arrête
    const kids = maxPly !== undefined && sans.length >= maxPly ? [] : visibleKids(n, level).filter((x) => !x.node.e);
    if (!kids.length) {
      if (n.x && !(maxPly !== undefined && sans.length >= maxPly)) return; // transposition : la ligne est déjà dans le cours
      const tail = sans.slice(-2).map((s, i, a) => { const ply = sans.length - a.length + i; return `${moveNumber(ply, i === 0)}${frSan(s)}`; }).join(" ");
      out.push({ key: `${course.id}:${sans.join(" ")}`, name: `${t.slice(-2).join(" · ") || course.title} — ${tail}`, moves: sans.join(" "), note: c.slice(-2).join(" ") || course.intro, path });
      return;
    }
    kids.forEach(({ node: k, i }) => walk(k, [...path, i], [...sans, k.m], t, c));
  };
  walk(course.tree, [], [], [], []);
  return out;
}

/** Chapitres : les premiers nœuds titrés sous la racine (ou ses suites directes). */
export function chapters(course: Course, level = 4): Array<{ title: string; path: number[]; lines: number }> {
  const lines = courseLines(course, level);
  const out: Array<{ title: string; path: number[]; lines: number }> = [];
  const walk = (n: CourseNode, path: number[]) => {
    if (n.t && path.length) { out.push({ title: n.t, path, lines: lines.filter((l) => path.every((v, i) => l.path[i] === v)).length }); return; }
    visibleKids(n, level).forEach(({ node: k, i }) => walk(k, [...path, i]));
  };
  walk(course.tree, []);
  return out.filter((c) => c.lines > 0);
}

/** Vérifie que tous les coups du cours sont légaux (renvoie les chemins fautifs). */
export function invalidMoves(course: Course): string[] {
  const bad: string[] = [];
  const walk = (n: CourseNode, c: Chess, sans: string[]) => {
    for (const k of n.k ?? []) {
      const d = new Chess(c.fen());
      try { d.move(k.m); } catch { bad.push([...sans, k.m].join(" ")); continue; }
      walk(k, d, [...sans, k.m]);
    }
  };
  walk(course.tree, new Chess(), []);
  return bad;
}

/** Flèches d'une position : la suite principale du cours (vert), les autres suites (gris), le plan en fin de variante
 * (bleu) et les flèches du coach (orange). */
export function arrowsAt(sans: readonly string[], node: CourseNode | null, level: number): Array<{ from: string; to: string; color: string }> {
  if (!node) return [];
  const out: Array<{ from: string; to: string; color: string }> = [];
  const c = new Chess(); for (const s of sans) c.move(s);
  const uciOf = (fen: string, san: string) => { try { const m = new Chess(fen).move(san); return { from: m.from, to: m.to }; } catch { return null; } };
  const kids = visibleKids(node, level);
  kids.forEach((k, j) => { const u = uciOf(c.fen(), k.node.m); if (u) out.push({ ...u, color: j === 0 ? "#22c55e" : "#94a3b8" }); });
  if (!kids.length && node.p?.length) {
    const d = new Chess(c.fen());
    for (const s of node.p.slice(0, 3)) { try { const m = d.move(s); out.push({ from: m.from, to: m.to, color: "#3b82f6" }); } catch { break; } }
  }
  for (const a of node.a ?? []) out.push({ from: a.slice(0, 2), to: a.slice(2, 4), color: "#f59e0b" });
  return out;
}

export interface Uncovered { path: number[]; before: string[]; move: string; mine: boolean; count: number; expected: string[] }
/**
 * Ce que tes parties rencontrent et que le cours ne couvre pas encore : un coup adverse absent de l'arbre, ou un coup à
 * toi qui s'écarte du cours. Uniquement dans les parties jouées avec la couleur du cours et commencées comme lui.
 */
export function uncovered(course: Course, games: ReadonlyArray<{ color: "w" | "b"; pgn: string }>, level = 4): Uncovered[] {
  const map = new Map<string, Uncovered>();
  for (const g of games) {
    if (g.color !== course.side) continue;
    let sans: string[];
    try { const c = new Chess(); c.loadPgn(g.pgn); sans = c.history(); } catch { continue; }
    let n: CourseNode = course.tree; const path: number[] = [];
    for (let i = 0; i < sans.length && i < 40; i++) {
      const kids = visibleKids(n, level).filter((k) => !k.node.e);
      if (!kids.length) break; // fin du cours : la suite est le plan
      const hit = kids.find((k) => k.node.m === sans[i]);
      if (!hit) {
        const mine = (i % 2 === 0) === (course.side === "w");
        if (mine) break; // le joueur a quitté le répertoire de lui-même : ce n'est pas un trou du cours
        const key = `${path.join(".")}|${sans[i]}`;
        const u = map.get(key) ?? { path: [...path], before: sans.slice(0, i), move: sans[i]!, mine, count: 0, expected: kids.map((k) => k.node.m) };
        u.count++; map.set(key, u);
        break;
      }
      path.push(hit.i); n = hit.node;
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.before.length - b.before.length);
}

/** Ce qu'une de tes parties a fait du cours : jusqu'où elle l'a suivi, et qui en est sorti. */
export interface GameFollow {
  /** coups joués dans le cours (demi-coups) */
  plies: number;
  /** « fin » : la partie a suivi le cours jusqu'au bout ; « oubli » : tu as quitté le cours ; « adverse » : ton adversaire
   * a joué un coup que le cours ne traite pas ; « hors » : la partie n'a pas commencé comme le cours */
  kind: "fin" | "oubli" | "adverse" | "hors";
  /** chemin dans le cours de la position où la partie en est sortie */
  path: number[];
  /** coups de la partie jusque-là (SAN) */
  before: string[];
  /** coup joué à la sortie du cours */
  played: string | null;
  /** coup(s) du cours à cet endroit */
  expected: string[];
}

export function followGame(course: Course, pgn: string, level = 4): GameFollow | null {
  let sans: string[];
  try { const c = new Chess(); c.loadPgn(pgn); sans = c.history(); } catch { return null; }
  let n: CourseNode = course.tree; const path: number[] = [];
  for (let i = 0; i < sans.length; i++) {
    const kids = visibleKids(n, level).filter((k) => !k.node.e);
    if (!kids.length) return { plies: i, kind: "fin", path, before: sans.slice(0, i), played: sans[i] ?? null, expected: [] };
    const hit = kids.find((k) => k.node.m === sans[i]);
    if (!hit) {
      const mine = (i % 2 === 0) === (course.side === "w");
      // le premier coup blanc d'un cours noir est un coup adverse comme un autre ; un premier coup différent du nôtre, lui,
      // veut dire que la partie n'a rien à voir avec le cours
      const kind = mine && i === 0 ? "hors" : mine ? "oubli" : "adverse";
      return { plies: i, kind, path, before: sans.slice(0, i), played: sans[i]!, expected: kids.map((k) => k.node.m) };
    }
    path.push(hit.i); n = hit.node;
  }
  return { plies: sans.length, kind: "fin", path, before: sans, played: null, expected: [] };
}

/**
 * Tes erreurs de répertoire dans tes parties, une par position : le coup que tu y as joué le plus souvent à la place
 * de celui du cours, et dans combien de parties (toutes erreurs confondues dans cette position).
 */
export function courseMistakes(course: Course, games: ReadonlyArray<{ color: string; pgn: string; endedAt: string }>, level = 4) {
  const by = new Map<string, { path: number[]; before: string[]; expected: string[]; plies: number; times: number; moves: Map<string, number>; last: string }>();
  for (const g of games) {
    if (g.color !== course.side) continue;
    const f = followGame(course, g.pgn, level);
    if (!f || f.kind !== "oubli" || !f.played) continue;
    const k = f.before.join(" ");
    const e = by.get(k) ?? { path: f.path, before: f.before, expected: f.expected, plies: f.plies, times: 0, moves: new Map<string, number>(), last: g.endedAt };
    e.times++; e.moves.set(f.played, (e.moves.get(f.played) ?? 0) + 1);
    if (g.endedAt > e.last) e.last = g.endedAt;
    by.set(k, e);
  }
  return [...by.values()].map(({ moves, ...e }) => ({ ...e, played: [...moves.entries()].sort((a, b) => b[1] - a[1])[0]![0] }))
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last));
}

/** Les lignes du cours qui passent par une position (pour réviser là où tu t'es trompé). */
export function linesThrough(lines: readonly CourseLine[], path: readonly number[], max = Infinity): CourseLine[] {
  const through = lines.filter((l) => path.every((v, i) => l.path[i] === v));
  if (through.length <= max) return through;
  // les plus proches de la ligne principale d'abord (indices de sous-variantes les plus petits après la position)
  const dist = (l: CourseLine) => l.path.slice(path.length).reduce((a, v, i) => a + v * (20 - Math.min(i, 19)), 0);
  return [...through].sort((a, b) => dist(a) - dist(b)).slice(0, max);
}

/** Tes changements sur un cours tout fait : variantes promues (devenues principales) et variantes retirées. */
export interface CourseEdits { promote?: string[]; hide?: string[] }

/** Le dernier embranchement de la ligne où l'on n'est pas sur la suite principale (indice dans le chemin), ou -1. */
export function branchDepth(tree: CourseNode, path: readonly number[], level = 4): number {
  let n: CourseNode | undefined = tree;
  let at = -1;
  for (let d = 0; d < path.length && n; d++) {
    const vis = visibleKids(n, level);
    if (vis.findIndex((x) => x.i === path[d]) > 0) at = d;
    n = n.k?.[path[d]!];
  }
  return at;
}

/** Promouvoir : la variante du coup affiché devient la suite principale à son embranchement. */
export function promoteAt(tree: CourseNode, path: readonly number[], level = 4): { tree: CourseNode; path: number[]; sans: string } | null {
  const d = branchDepth(tree, path, level);
  if (d < 0) return null;
  const parentPath = path.slice(0, d);
  const idx = path[d]!;
  const move = (n: CourseNode, depth: number): CourseNode => {
    if (depth < parentPath.length) return { ...n, k: n.k!.map((k, i) => (i === parentPath[depth] ? move(k, depth + 1) : k)) };
    const k = [...n.k!];
    const [x] = k.splice(idx, 1);
    return { ...n, k: [x!, ...k] };
  };
  // le nouveau chemin : le coup promu passe en tête, ses frères qui le précédaient reculent d'un cran
  const next = [...path];
  next[d] = 0;
  return { tree: move(tree, 0), path: next, sans: sansAt(tree, path.slice(0, d + 1)).join(" ") };
}

/** Supprimer : le coup affiché et toute sa suite disparaissent ; on revient au coup d'avant. */
export function removeAt(tree: CourseNode, path: readonly number[]): { tree: CourseNode; path: number[]; sans: string } | null {
  if (!path.length) return null;
  const parentPath = path.slice(0, -1);
  const idx = path[path.length - 1]!;
  const cut = (n: CourseNode, depth: number): CourseNode => (depth < parentPath.length
    ? { ...n, k: n.k!.map((k, i) => (i === parentPath[depth] ? cut(k, depth + 1) : k)) }
    : { ...n, k: n.k!.filter((_, i) => i !== idx) });
  return { tree: cut(tree, 0), path: parentPath, sans: sansAt(tree, path).join(" ") };
}

/** Applique tes changements (par coups, donc stables quand le cours est reconstruit) à l'arbre d'un cours. */
export function applyEdits(tree: CourseNode, e?: CourseEdits | null): CourseNode {
  if (!e || (!e.promote?.length && !e.hide?.length)) return tree;
  let t = tree;
  const pathOf = (sans: string): number[] | null => {
    const out: number[] = []; let n: CourseNode | undefined = t;
    for (const m of sans.split(" ")) { const i: number = (n?.k ?? []).findIndex((k) => k.m === m); if (i < 0) return null; out.push(i); n = n!.k![i]; }
    return out;
  };
  for (const s of e.promote ?? []) {
    const p = pathOf(s);
    if (!p?.length || p[p.length - 1] === 0) continue;
    const parentPath = p.slice(0, -1), idx = p[p.length - 1]!;
    const move = (n: CourseNode, d: number): CourseNode => (d < parentPath.length ? { ...n, k: n.k!.map((k, i) => (i === parentPath[d] ? move(k, d + 1) : k)) } : (() => { const k = [...n.k!]; const [x] = k.splice(idx, 1); return { ...n, k: [x!, ...k] }; })());
    t = move(t, 0);
  }
  for (const s of e.hide ?? []) { const p = pathOf(s); if (p) t = removeAt(t, p)!.tree; }
  return t;
}

/** Un coup tapé en français (C, F, T, D, R) ou en anglais, sans numéro : la notation anglaise du site. */
function enSan(tok: string, rookR = false): string {
  const t = tok.replace(/[!?+#]+$/g, "").replace(/^0-0-0$/, "O-O-O").replace(/^0-0$/, "O-O");
  if (rookR && t.startsWith("R")) return t;
  if (/^[CFTDR]/.test(t)) return ({ C: "N", F: "B", T: "R", D: "Q", R: "K" } as Record<string, string>)[t[0]!]! + t.slice(1);
  return t;
}

/**
 * Chercher dans un fichier : « Fg5 », « 6.Fg5 », « Cxd4 Cf6 » ou « 6…e6 » (français ou anglais). Rend les positions
 * trouvées (une par chemin), avec le nombre de lignes qui y passent, les plus courtes d'abord.
 */
export function searchMoves(lines: ReadonlyArray<{ moves: string; path: number[] }>, query: string, limit = 12, rookR = false): Array<{ path: number[]; sans: string[]; count: number }> {
  const raw = query.trim().replace(/…/g, "...");
  if (!raw) return [];
  // un numéro de coup devant le premier coup : « 6. » (Blancs) ou « 6... » (Noirs)
  const num = /^(\d+)\s*(\.{3}|\.)?\s*/.exec(raw);
  const startPly = num && num[1] ? (Number(num[1]) - 1) * 2 + (num[2] === "..." ? 1 : 0) : null;
  const toks = raw.slice(num ? num[0].length : 0).split(/[\s,]+/).map((t) => t.replace(/^\d+\.(\.\.)?/, "")).filter(Boolean).map((t) => enSan(t, rookR));
  if (!toks.length) return [];
  const hits = new Map<string, { path: number[]; sans: string[]; count: number }>();
  for (const l of lines) {
    const mv = l.moves.split(" ");
    for (let i = 0; i + toks.length <= mv.length; i++) {
      if (startPly !== null && i !== startPly) continue;
      if (!toks.every((t, j) => mv[i + j] === t || (j === toks.length - 1 && mv[i + j]!.startsWith(t) && t.length >= 2))) continue;
      const end = i + toks.length;
      const key = l.path.slice(0, end).join(".");
      const cur = hits.get(key);
      if (cur) cur.count++; else hits.set(key, { path: l.path.slice(0, end), sans: mv.slice(0, end), count: 1 });
    }
  }
  // rien trouvé avec R = roi (français) : on essaie R = tour (anglais)
  if (!hits.size && !rookR && /(^|[\s.])R/.test(raw)) return searchMoves(lines, query, limit, true);
  return [...hits.values()].sort((a, b) => a.sans.length - b.sans.length || b.count - a.count).slice(0, limit);
}
