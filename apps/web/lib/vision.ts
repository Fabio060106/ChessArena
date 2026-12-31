/**
 * Vision : voir l'échiquier dans sa tête. Les exercices (coordonnées, position à l'aveugle, trajets du cavalier) sont
 * générés ici, sans dépendance à l'interface, pour être testés.
 */

export const FILES = "abcdefgh";
export const SQUARES = Array.from({ length: 64 }, (_, i) => `${FILES[i % 8]}${8 - Math.floor(i / 8)}`);

/** Une case au hasard, différente de la précédente. */
export function randomSquare(rand: () => number, not?: string): string {
  let s: string;
  do { s = SQUARES[Math.floor(rand() * 64)]!; } while (s === not);
  return s;
}

const knightMoves = (sq: string): string[] => {
  const f = FILES.indexOf(sq[0]!), r = Number(sq[1]);
  return [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]
    .map(([df, dr]) => [f + df!, r + dr!] as const).filter(([x, y]) => x >= 0 && x < 8 && y >= 1 && y <= 8).map(([x, y]) => `${FILES[x]}${y}`);
};
export const isKnightMove = (a: string, b: string) => knightMoves(a).includes(b);

/** Le nombre minimal de sauts de cavalier de `a` à `b`. */
export function knightDistance(a: string, b: string): number {
  if (a === b) return 0;
  const seen = new Set([a]); let frontier = [a]; let d = 0;
  while (frontier.length) {
    d++;
    const next: string[] = [];
    for (const s of frontier) for (const t of knightMoves(s)) { if (t === b) return d; if (!seen.has(t)) { seen.add(t); next.push(t); } }
    frontier = next;
  }
  return Infinity;
}

/** Un trajet à trouver : de 2 à 4 sauts (les trajets d'un saut sont trop faciles). */
export function knightTask(rand: () => number): { from: string; to: string; min: number } {
  for (;;) {
    const from = randomSquare(rand), to = randomSquare(rand, from);
    const min = knightDistance(from, to);
    if (min >= 2 && min <= 4) return { from, to, min };
  }
}

export type PieceMap = Record<string, string>; // case → « wK », « bP »…

export function piecesOf(fen: string): PieceMap {
  const out: PieceMap = {};
  const rows = (fen.split(" ")[0] ?? "").split("/");
  rows.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      const color = ch === ch.toUpperCase() ? "w" : "b";
      out[`${FILES[f]}${8 - i}`] = `${color}${ch.toUpperCase()}`;
      f++;
    }
  });
  return out;
}

const NAME: Record<string, string> = { K: "le roi", Q: "la dame", R: "la tour", B: "le fou", N: "le cavalier", P: "le pion" };
const COLOR = { w: "blanc", b: "noir" } as const;
const COLOR_F = { w: "blanche", b: "noire" } as const;
/** « le roi blanc », « la tour noire » */
export function pieceName(code: string): string {
  const t = code[1]!, c = code[0] as "w" | "b";
  const fem = t === "Q" || t === "R";
  return `${NAME[t]} ${fem ? COLOR_F[c] : COLOR[c]}`;
}

/** Une question sur la position cachée : où est une pièce (une seule de son espèce), ou qu'y a-t-il sur une case. */
export type BlindQuestion = { kind: "where"; code: string; answer: string } | { kind: "what"; square: string; answer: string | null; options: Array<string | null> };

/** Case foncée ? a1 est foncée, h1 claire (le repère de base : « la case blanche à droite »). */
export function isDarkSquare(sq: string): boolean {
  return ("abcdefgh".indexOf(sq[0]!) + Number(sq[1])) % 2 === 1;
}

export function blindQuestions(pieces: PieceMap, rand: () => number, n = 5): BlindQuestion[] {
  const entries = Object.entries(pieces);
  const count = (code: string) => entries.filter(([, c]) => c === code).length;
  const uniques = entries.filter(([, c]) => count(c) === 1);
  const out: BlindQuestion[] = [];
  const used = new Set<string>();
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)]!;
  for (let k = 0; k < n * 4 && out.length < n; k++) {
    if (uniques.length && rand() < 0.5) {
      const [sq, code] = pick(uniques);
      if (used.has(`w${code}`)) continue;
      used.add(`w${code}`);
      out.push({ kind: "where", code, answer: sq });
    } else {
      // une case occupée le plus souvent, parfois une case vide voisine d'une pièce (le piège classique)
      const occupied = rand() < 0.75 && entries.length;
      const sq = occupied ? pick(entries)[0] : randomSquare(rand);
      if (used.has(`q${sq}`)) continue;
      used.add(`q${sq}`);
      const answer = pieces[sq] ?? null;
      const pool = [...new Set(entries.map(([, c]) => c))].filter((c) => c !== answer);
      const options: Array<string | null> = [answer, null];
      while (options.length < 4 && pool.length) options.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]!);
      for (const c of ["wP", "bP", "wK", "bK"]) if (options.length < 4 && !options.includes(c)) options.push(c);
      out.push({ kind: "what", square: sq, answer, options: [...new Set(options)].sort(() => rand() - 0.5) });
    }
  }
  return out;
}

/** Positions de finale célèbres, pour s'entraîner sans livre. */
export const CLASSICS: Array<{ name: string; fen: string }> = [
  { name: "Lucena", fen: "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1" },
  { name: "Philidor", fen: "4k3/R7/8/4PK2/8/8/8/r7 b - - 0 1" },
  { name: "Réti", fen: "7K/8/k1P5/7p/8/8/8/8 w - - 0 1" },
  { name: "Saavedra", fen: "8/8/1KP5/3r4/8/8/8/k7 w - - 0 1" },
  { name: "Vancura", fen: "8/8/R4pk1/8/6P1/8/r7/6K1 b - - 0 1" },
  { name: "Opposition", fen: "8/3k4/8/3K4/3P4/8/8/8 w - - 0 1" },
  { name: "Pion de tour", fen: "7k/8/7K/7P/8/8/8/8 w - - 0 1" },
  { name: "Tour contre pion", fen: "8/8/8/8/1k6/1p6/8/K3R3 w - - 0 1" },
];

/** Petit générateur pseudo-aléatoire, reproductible pour les tests. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}
