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
}

/** Notation française des pièces (C, F, T, D, R) pour l'affichage. */
export const frSan = (san: string) => san.replace(/[NBRQK]/g, (c) => ({ N: "C", B: "F", R: "T", Q: "D", K: "R" })[c]!);

export const SYMBOL_TEXT: Record<string, string> = {
  "=": "égalité", "⩲": "léger avantage blanc", "⩱": "léger avantage noir", "±": "net avantage blanc", "∓": "net avantage noir",
  "+−": "avantage décisif blanc", "−+": "avantage décisif noir", "∞": "position peu claire", "=∞": "compensation",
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
export function courseLines(course: Course): CourseLine[] {
  const out: CourseLine[] = [];
  const walk = (n: CourseNode, path: number[], sans: string[], titles: string[], notes: string[]) => {
    const t = n.t ? [...titles, n.t] : titles;
    const c = n.c ? [...notes, n.c] : notes;
    if (!n.k?.length) {
      if (n.x) return; // transposition : la ligne est déjà dans le cours
      const tail = sans.slice(-2).map((s, i, a) => { const ply = sans.length - a.length + i; return `${moveNumber(ply, i === 0)}${s}`; }).join(" ");
      out.push({ key: `${course.id}:${sans.join(" ")}`, name: `${t.slice(-2).join(" · ") || course.title} — ${tail}`, moves: sans.join(" "), note: c.slice(-2).join(" ") || course.intro, path });
      return;
    }
    n.k.forEach((k, i) => walk(k, [...path, i], [...sans, k.m], t, c));
  };
  walk(course.tree, [], [], [], []);
  return out;
}

/** Chapitres : les premiers nœuds titrés sous la racine (ou ses suites directes). */
export function chapters(course: Course): Array<{ title: string; path: number[]; lines: number }> {
  const lines = courseLines(course);
  const out: Array<{ title: string; path: number[]; lines: number }> = [];
  const walk = (n: CourseNode, path: number[]) => {
    if (n.t && path.length) { out.push({ title: n.t, path, lines: lines.filter((l) => path.every((v, i) => l.path[i] === v)).length }); return; }
    n.k?.forEach((k, i) => walk(k, [...path, i]));
  };
  walk(course.tree, []);
  return out;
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
