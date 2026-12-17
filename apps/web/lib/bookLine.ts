import { Chess } from "chess.js";

/**
 * Les coups d'un exposé de livre, à partir de la position du diagramme : la suite principale et ses variantes,
 * tapées comme dans le livre (« 1.Td4 Rf7 2.Tf4+ (2.Rc7?? Tc2+) Re6 »), en notation française ou anglaise.
 * On les garde sous forme d'arbre de coups SAN (anglais), vérifiés coup par coup avec chess.js.
 */

export interface LineNode {
  /** coup qui mène à ce nœud (SAN anglais) ; vide pour la racine */
  m: string;
  /** suites : la première est la principale, les autres sont des variantes */
  k: LineNode[];
}

const FR_TO_EN: Record<string, string> = { R: "K", D: "Q", T: "R", F: "B", C: "N" };

/** Découpe le texte en jetons : coups, parenthèses ; numéros, commentaires, signes d'évaluation et résultat ignorés. */
export function tokenize(text: string): string[] {
  const clean = text
    .replace(/\{[^}]*\}/g, " ")          // commentaires PGN
    .replace(/;[^\n]*/g, " ")            // commentaires de fin de ligne
    .replace(/\$\d+/g, " ")              // NAG
    .replace(/\(/g, " ( ").replace(/\)/g, " ) ");
  const out: string[] = [];
  for (let t of clean.split(/\s+/)) {
    if (!t) continue;
    if (t === "(" || t === ")") { out.push(t); continue; }
    if (/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(t)) continue;
    t = t.replace(/^\d+\.+/, "");        // « 12. », « 12... », collés ou non
    t = t.replace(/[!?]+$/g, "").replace(/[±∓⩲⩱=∞]+$/u, "");
    if (!t || /^\d+\.*$/.test(t)) continue;
    out.push(t);
  }
  return out;
}

/** Un coup tapé (français ou anglais) → SAN anglais attendu par chess.js. */
export function toEnglish(tok: string, french: boolean): string {
  let t = tok.replace(/^0-0-0/, "O-O-O").replace(/^0-0/, "O-O").replace(/[‒–—]/g, "-");
  if (french) {
    t = t.replace(/^([RDTFC])/, (_, p: string) => FR_TO_EN[p]!);
    t = t.replace(/=?([DTFC])([+#]?)$/, (_, p: string, c: string) => `=${FR_TO_EN[p]}${c}`);
  } else {
    t = t.replace(/=?([QRBN])([+#]?)$/, (_, p: string, c: string) => (/^[a-h]/.test(t) ? `=${p}${c}` : `${p}${c}`));
  }
  return t;
}

/**
 * La notation la plus probable. Française dès qu'une lettre n'existe qu'en français (D, T, F, C) ; anglaise dès
 * qu'une lettre n'existe qu'en anglais (K, Q, B, N) ; sinon (seulement R et des pions) : française d'abord, le site
 * est en français et « R » y est le roi.
 */
export function looksFrench(tokens: readonly string[]): boolean {
  if (tokens.some((t) => /^[DTFC][a-h1-8x]/.test(t) || /=[DTFC]/.test(t))) return true;
  if (tokens.some((t) => /^[KQBN][a-h1-8x]/.test(t) || /=[QBN]/.test(t))) return false;
  return true;
}

export type ParseResult = { tree: LineNode; moves: number } | { error: string };

/** Lit l'exposé à partir de `fen`. Erreur en français si un coup est illisible ou illégal (avec son rang). */
export function parseLine(fen: string, text: string): ParseResult {
  const tokens = tokenize(text);
  const root: LineNode = { m: "", k: [] };
  if (!tokens.length) return { tree: root, moves: 0 };
  const tryWith = (french: boolean): ParseResult => {
    let count = 0;
    // pile : [nœud courant, position courante, nœud parent du dernier coup (pour ouvrir une variante), position avant ce coup]
    type Frame = { node: LineNode; fen: string; prev: LineNode | null; prevFen: string | null };
    const stack: Frame[] = [];
    let cur: Frame = { node: root, fen, prev: null, prevFen: null };
    for (const tok of tokens) {
      if (tok === "(") {
        if (!cur.prev || cur.prevFen === null) return { error: "Une variante « ( » ne peut pas commencer avant le premier coup." };
        stack.push(cur);
        // la variante remplace le dernier coup joué : elle part de la position d'avant
        cur = { node: cur.prev, fen: cur.prevFen, prev: null, prevFen: null };
        continue;
      }
      if (tok === ")") {
        const back = stack.pop();
        if (!back) return { error: "Une parenthèse « ) » ferme une variante qui n'a pas été ouverte." };
        cur = back;
        continue;
      }
      const c = new Chess(cur.fen);
      let san: string;
      try { san = c.move(toEnglish(tok, french)).san; } catch { return { error: `Coup ${count + 1} : « ${tok} » n'est pas jouable dans cette position.` }; }
      let child = cur.node.k.find((x) => x.m === san);
      if (!child) { child = { m: san, k: [] }; cur.node.k.push(child); }
      count++;
      cur = { node: child, fen: c.fen(), prev: cur.node, prevFen: cur.fen };
    }
    if (stack.length) return { error: "Il manque une parenthèse « ) » pour fermer une variante." };
    return { tree: root, moves: count };
  };
  const first = tryWith(looksFrench(tokens));
  if ("error" in first) {
    // notation devinée de travers (« R » = roi en français, tour en anglais) : on essaie l'autre
    const other = tryWith(!looksFrench(tokens));
    return "error" in other ? first : other;
  }
  return first;
}

/** L'arbre en texte compact (SAN anglais, variantes entre parenthèses), pour le stockage. */
export function serialize(tree: LineNode): string {
  const walk = (n: LineNode): string => {
    if (!n.k.length) return "";
    const [main, ...vars] = n.k;
    const v = vars.map((x) => `(${[x.m, walk(x)].filter(Boolean).join(" ")})`);
    return [main!.m, ...v, walk(main!)].filter(Boolean).join(" ");
  };
  return walk(tree);
}

/** La suite principale (SAN anglais). */
export function mainLine(tree: LineNode): string[] {
  const out: string[] = [];
  let n = tree;
  while (n.k[0]) { n = n.k[0]; out.push(n.m); }
  return out;
}

/** Nœud au bout d'un chemin (indices des suites choisies). */
export function nodeAt(tree: LineNode, path: readonly number[]): LineNode | null {
  let n: LineNode | undefined = tree;
  for (const i of path) { n = n?.k[i]; if (!n) return null; }
  return n ?? null;
}

/** Position et dernier coup (uci) au bout d'un chemin. */
export function positionAt(fen: string, tree: LineNode, path: readonly number[]): { fen: string; last: string | null; sans: string[] } {
  const c = new Chess(fen);
  let n = tree, last: string | null = null;
  const sans: string[] = [];
  for (const i of path) {
    const k = n.k[i];
    if (!k) break;
    const mv = c.move(k.m);
    last = mv.from + mv.to; sans.push(k.m); n = k;
  }
  return { fen: c.fen(), last, sans };
}

const EN_TO_FR: Record<string, string> = { K: "R", Q: "D", R: "T", B: "F", N: "C" };
const fr = (san: string) => san.replace(/[KQRBN]/g, (c) => EN_TO_FR[c]!);

/** L'exposé en texte lisible, comme dans un livre français : « 1.Td4 Ta1 (1...Re6 2.Rc7) 2.Rc7 ». */
export function formatLine(fen: string, tree: LineNode): string {
  const parts = fen.split(" ");
  const fullmove = Number(parts[5]) || 1;
  const offset = parts[1] === "b" ? 1 : 0;
  const num = (i: number, force: boolean) => { const n = fullmove + Math.floor((i + offset) / 2); return (i + offset) % 2 === 0 ? `${n}.` : force ? `${n}...` : ""; };
  const walk = (node: LineNode, i: number, force: boolean): string => {
    if (!node.k.length) return "";
    const [main, ...vars] = node.k;
    const bits = [`${num(i, force)}${fr(main!.m)}`];
    for (const v of vars) bits.push(`(${[`${num(i, true)}${fr(v.m)}`, walk(v, i + 1, false)].filter(Boolean).join(" ")})`);
    const rest = walk(main!, i + 1, vars.length > 0);
    return [...bits, rest].filter(Boolean).join(" ");
  };
  return walk(tree, 0, true);
}
