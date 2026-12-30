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
  /** signe du livre sur ce coup : ! ? !! ?? !? ?! */
  g?: string;
  /** commentaire après ce coup (pour la racine : l'idée de la position, avant le premier coup) */
  c?: string;
  /**
   * coup qui compte : le seul qui garde le résultat (gain ou nulle) d'après le moteur — noté $8 dans le PGN, pas
   * affiché comme un signe du livre ; c'est sur ces coups qu'on fait réfléchir
   */
  o?: boolean;
}

const FR_TO_EN: Record<string, string> = { R: "K", D: "Q", T: "R", F: "B", C: "N" };

/** Signes de coup reconnus, et leurs équivalents PGN ($1…$6). */
export const GLYPHS = ["!", "?", "!!", "??", "!?", "?!"] as const;
const NAG: Record<string, string> = { "1": "!", "2": "?", "3": "!!", "4": "??", "5": "!?", "6": "?!" };

type Tok = { t: "m"; s: string; g?: string; o?: boolean } | { t: "(" } | { t: ")" } | { t: "c"; s: string };

/** Le texte en jetons : coups (avec leur signe), parenthèses, commentaires ; numéros, évaluations et résultat ignorés. */
function lex(text: string): Tok[] {
  const out: Tok[] = [];
  const lastMove = () => { const l = out[out.length - 1]; return l?.t === "m" ? l : null; };
  for (const m of text.matchAll(/\{([^}]*)\}|;[^\n]*|\$(\d+)|\(|\)|[^\s(){};$]+/g)) {
    const w = m[0];
    if (m[1] !== undefined) { const c = m[1].replace(/\s+/g, " ").trim(); if (c) out.push({ t: "c", s: c }); continue; }
    if (w.startsWith(";")) continue;
    if (m[2] !== undefined) {
      const g = NAG[m[2]], l = lastMove();
      if (l && (m[2] === "7" || m[2] === "8")) l.o = true;      // coup forcé / seul coup
      else if (g && l && !l.g) l.g = g;
      continue;
    }
    if (w === "(" || w === ")") { out.push({ t: w }); continue; }
    if (/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(w)) continue;
    let t = w.replace(/^\d+\.+/, "");          // « 12. », « 12... », collés ou non
    // les évaluations (± = +−…) sont ignorées ; un « + » d'échec reste collé au coup
    if (!/[a-h][1-8]|O-O|0-0/.test(t)) {
      const g = /^[!?]{1,2}$/.test(t) ? t : null, l = lastMove();   // signe détaché : « Rc7 ! »
      if (g && l && !l.g) l.g = g;
      continue;
    }
    const gm = /([!?]{1,2})[±∓⩲⩱=∞]*$/u.exec(t);
    if (gm) t = t.slice(0, gm.index);
    t = t.replace(/[±∓⩲⩱=∞]+$/u, "");
    if (!t || /^\d+\.*$/.test(t)) continue;
    out.push({ t: "m", s: t, ...(gm && (GLYPHS as readonly string[]).includes(gm[1]!) ? { g: gm[1] } : {}) });
  }
  return out;
}

/** Les jetons utiles au jeu : coups et parenthèses (numéros, signes, commentaires et résultat ôtés). */
export function tokenize(text: string): string[] {
  return lex(text).flatMap((x) => (x.t === "m" ? [x.s] : x.t === "c" ? [] : [x.t]));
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
  const toks = lex(text);
  const tokens = tokenize(text);
  if (!tokens.length) {
    // pas de coups : le commentaire du livre reste (une position expliquée, sans suite)
    const c = toks.filter((x) => x.t === "c").map((x) => x.s).join(" ").trim();
    return { tree: { m: "", k: [], ...(c ? { c } : {}) }, moves: 0 };
  }
  const tryWith = (french: boolean): ParseResult => {
    const root: LineNode = { m: "", k: [] };
    let count = 0;
    /** juste après « ( » : un commentaire ici n'a pas de coup où se poser */
    let opening = false;
    // pile : [nœud courant, position courante, nœud parent du dernier coup (pour ouvrir une variante), position avant ce coup]
    type Frame = { node: LineNode; fen: string; prev: LineNode | null; prevFen: string | null };
    const stack: Frame[] = [];
    let cur: Frame = { node: root, fen, prev: null, prevFen: null };
    for (const x of toks) {
      if (x.t === "c") {
        if (!opening) cur.node.c = cur.node.c ? `${cur.node.c} ${x.s}` : x.s;
        continue;
      }
      const tok = x.t === "m" ? x.s : x.t;
      opening = tok === "(";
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
      let child = cur.node.k.find((n) => n.m === san);
      if (!child) { child = { m: san, k: [] }; cur.node.k.push(child); }
      if (x.t === "m" && x.g && !child.g) child.g = x.g;
      if (x.t === "m" && x.o) child.o = true;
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

const note = (c: string) => `{${c.replace(/[{}]/g, "")}}`;

/**
 * L'arbre en texte compact (SAN anglais, signes, variantes entre parenthèses, commentaires entre accolades), pour le
 * stockage. `notes` : quels commentaires garder (tous, ceux de la suite principale, aucun).
 */
export function serialize(tree: LineNode, notes: "all" | "main" | "none" = "all"): string {
  const keep = (inVar: boolean) => notes === "all" || (notes === "main" && !inVar);
  const mv = (x: LineNode, inVar: boolean) => [x.m + (x.g ?? ""), x.o ? "$8" : "", x.c && keep(inVar) ? note(x.c) : ""].filter(Boolean).join(" ");
  const walk = (n: LineNode, inVar: boolean): string => {
    if (!n.k.length) return "";
    const [main, ...vars] = n.k;
    const v = vars.map((x) => `(${[mv(x, true), walk(x, true)].filter(Boolean).join(" ")})`);
    return [mv(main!, inVar), ...v, walk(main!, inVar)].filter(Boolean).join(" ");
  };
  return [tree.c && notes !== "none" ? note(tree.c) : "", walk(tree, false)].filter(Boolean).join(" ");
}

/** La suite principale (SAN anglais). */
export function mainLine(tree: LineNode): string[] {
  return mainNodes(tree).map((n) => n.m);
}

/** Les nœuds de la suite principale (avec leurs signes et commentaires). */
export function mainNodes(tree: LineNode): LineNode[] {
  const out: LineNode[] = [];
  let n = tree;
  while (n.k[0]) { n = n.k[0]; out.push(n); }
  return out;
}

/** Une ligne à rejouer de mémoire : la suite principale, ou une variante jusqu'au bout. */
export interface TrainLine {
  /** chemin complet (indices des suites) depuis le diagramme jusqu'au dernier coup de la ligne */
  path: number[];
  /** nombre de coups du tronc commun, déjà joués quand la ligne commence (le coup suivant est l'écart) */
  start: number;
  /** le camp que l'on joue sur cette ligne */
  side: "w" | "b";
}

/**
 * Toutes les lignes de l'exposé, dans l'ordre de lecture du livre : d'abord la suite principale (on joue le camp au
 * trait du diagramme), puis chaque variante à l'endroit où elle part. Sur une variante, l'écart est joué pour toi et tu
 * joues la réponse du livre : si l'adversaire dévie, tu gardes ton camp ; si c'est ton camp qui dévie (souvent une
 * faute marquée ?), tu joues l'autre camp, celui qui la punit. Une variante sans réponse à jouer (un seul coup) est
 * laissée de côté : elle se lit dans l'exposé.
 */
/** Signes du livre qui marquent une faute : on ne demande jamais de jouer ces coups, on les montre. */
export const BAD_GLYPHS: ReadonlySet<string> = new Set(["?", "??", "?!"]);
export const isBad = (n: LineNode | undefined) => !!n?.g && BAD_GLYPHS.has(n.g);

export function trainLines(fen: string, tree: LineNode): TrainLine[] {
  const first: "w" | "b" = fen.split(" ")[1] === "b" ? "b" : "w";
  const other = (s: "w" | "b") => (s === "w" ? "b" : "w");
  const sideAt = (ply: number) => (ply % 2 === 0 ? first : other(first));
  const toEnd = (n: LineNode, path: number[]) => { const p = [...path]; while (n.k[0]) { n = n.k[0]; p.push(0); } return p; };
  const playable = (l: TrainLine) => l.path.some((_, i) => i >= l.start && sideAt(i) === l.side);
  const out: TrainLine[] = [];
  // la suite principale commence par une faute du livre (la partie, souvent) : on joue le camp qui la punit
  const mainPath = toEnd(tree, []);
  const punish: TrainLine = { path: mainPath, start: 0, side: other(first) };
  const main: TrainLine = isBad(tree.k[0]) && playable(punish) ? punish : { path: mainPath, start: 0, side: first };
  if (main.path.length) out.push(main);
  const visit = (from: LineNode, path: number[], ply: number) => {
    let n = from, p = path, k = ply;
    while (n.k[0]) {
      for (let i = 1; i < n.k.length; i++) {
        const vp = [...p, i];
        const line: TrainLine = { path: toEnd(n.k[i]!, vp), start: k, side: other(sideAt(k)) };
        if (playable(line)) out.push(line);
        visit(n.k[i]!, vp, k + 1);
      }
      n = n.k[0]; p = [...p, 0]; k++;
    }
  };
  visit(tree, [], 0);
  return out;
}

/**
 * Les coups sur lesquels on fait réfléchir (mode Comprendre) : ceux qui comptent (le seul coup qui garde le gain ou la
 * nulle, $8), les coups « ! » et « !! » du livre, ceux que le livre explique, et le premier coup à jouer de la ligne.
 * Les autres (plusieurs coups marchent, reprises évidentes) se jouent tout seuls.
 */
export function isQuestion(node: LineNode, firstOfLine: boolean): boolean {
  if (isBad(node)) return false;
  return firstOfLine || !!node.o || node.g === "!" || node.g === "!!" || !!node.c;
}

/** Pour la révision : seulement les coups qui comptent, les « ! » et « !! » du livre, et le premier coup de la ligne. */
export function isReviewQuestion(node: LineNode, firstOfLine: boolean): boolean {
  if (isBad(node)) return false;
  return firstOfLine || !!node.o || node.g === "!" || node.g === "!!";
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

/** L'exposé en texte lisible, comme dans un livre français : « 1.Td4! Ta1 (1...Re6 2.Rc7) 2.Rc7 {commentaire} ». */
export function formatLine(fen: string, tree: LineNode): string {
  const parts = fen.split(" ");
  const fullmove = Number(parts[5]) || 1;
  const offset = parts[1] === "b" ? 1 : 0;
  const num = (i: number, force: boolean) => { const n = fullmove + Math.floor((i + offset) / 2); return (i + offset) % 2 === 0 ? `${n}.` : force ? `${n}...` : ""; };
  const walk = (node: LineNode, i: number, force: boolean): string => {
    if (!node.k.length) return "";
    const [main, ...vars] = node.k;
    const one = (x: LineNode, f: boolean) => [`${num(i, f)}${fr(x.m)}${x.g ?? ""}`, x.c ? note(x.c) : ""].filter(Boolean).join(" ");
    const bits = [one(main!, force)];
    for (const v of vars) bits.push(`(${[one(v, true), walk(v, i + 1, !!v.c)].filter(Boolean).join(" ")})`);
    const rest = walk(main!, i + 1, vars.length > 0 || !!main!.c);
    return [...bits, rest].filter(Boolean).join(" ");
  };
  return [tree.c ? note(tree.c) : "", walk(tree, 0, true)].filter(Boolean).join(" ");
}
