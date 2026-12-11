import { Chess } from "chess.js";
import type { RepNode, Tree } from "./repertoire";
import type { BaseNote, BasesDoc, Color, UserBase } from "@chessarena/shared";
import type { Course, CourseNode } from "./course";
import type { RepertoireDef } from "./repertoireBook";
import { frenchOpening, type OpeningBook } from "./openingBook";

/**
 * Bases d'ouvertures du joueur : il importe un PGN (export ChessBase, Lichess, Chessable…) avec toutes ses variantes ;
 * chaque fin de variante devient une ligne. L'outil ne range rien à sa place : il lit ce qu'il donne.
 */

export const BASE_LIMITS = { lines: 5000, plies: 80 } as const;

/** Lignes (coups SAN) d'un PGN, variantes comprises ; parties à position de départ spéciale ignorées. */
const NAG_MOVE: Record<string, string> = { "1": "!", "2": "?", "3": "!!", "4": "??", "5": "!?", "6": "?!" };
const NAG_POS: Record<string, string> = { "10": "=", "11": "=", "13": "∞", "14": "+=", "15": "=+", "16": "+/-", "17": "-/+", "18": "+-", "19": "-+" };

/** Commentaire PGN : texte lisible, flèches [%cal] et cases [%csl] (format ChessBase / Lichess). */
export function parseComment(raw: string): BaseNote {
  const out: BaseNote = {};
  const cal = [...raw.matchAll(/\[%cal\s+([^\]]+)\]/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim()).filter((x) => /^[GRYB][a-h][1-8][a-h][1-8]$/.test(x)));
  const csl = [...raw.matchAll(/\[%csl\s+([^\]]+)\]/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim()).filter((x) => /^[GRYB][a-h][1-8]$/.test(x)));
  if (cal.length) out.a = cal;
  if (csl.length) out.h = Object.fromEntries(csl.map((x) => [x.slice(1), x[0]!]));
  const text = raw.replace(/\[%[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
  if (text) out.c = text;
  return out;
}
const mergeNote = (a: BaseNote | undefined, b: BaseNote): BaseNote => ({
  ...a, ...b,
  ...(a?.c && b.c && a.c !== b.c ? { c: `${a.c} ${b.c}` } : {}),
  ...(a?.a || b.a ? { a: [...new Set([...(a?.a ?? []), ...(b.a ?? [])])] } : {}),
  ...(a?.h || b.h ? { h: { ...a?.h, ...b.h } } : {}),
});

/** Lignes (coups SAN) d'un PGN, variantes comprises, avec ses annotations ; parties à position de départ spéciale ignorées. */
export function parseBasePgn(pgn: string, maxPly: number = BASE_LIMITS.plies): { lines: string[][]; notes: Record<string, BaseNote>; errors: number; games: number } {
  const notes: Record<string, BaseNote> = {};
  const r = linesFromPgn(pgn, maxPly, notes);
  // on ne garde que les annotations des positions qui restent dans la base
  const keep = new Set<string>([""]);
  for (const l of r.lines) for (let i = 1; i <= l.length; i++) keep.add(l.slice(0, i).join(" "));
  for (const k of Object.keys(notes)) if (!keep.has(k) || !Object.keys(notes[k]!).length) delete notes[k];
  return { ...r, notes };
}

export function linesFromPgn(pgn: string, maxPly: number = BASE_LIMITS.plies, notes?: Record<string, BaseNote>): { lines: string[][]; errors: number; games: number } {
  const chunks = pgn.split(/\n(?=\s*\[Event\s)/).filter((x) => x.trim());
  const lines: string[][] = [];
  let errors = 0, games = 0;
  for (const chunk of chunks) {
    if (/\[FEN\s+"/.test(chunk) && !/\[FEN\s+"rnbqkbnr\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/RNBQKBNR w KQkq - 0 1"/.test(chunk)) continue;
    const body = chunk.replace(/^\s*\[[^\]]*\]\s*$/gm, " ");
    const tokens = body.match(/\{[^}]*\}|;[^\n]*|\(|\)|\$\d+|1-0|0-1|1\/2-1\/2|\*|\d+\.(?:\.\.)?|…|[^\s(){};]+/g) ?? [];
    if (!tokens.some((t) => /^[a-hKQRBNO]/.test(t))) continue;
    games++;
    // nœuds : coups depuis le départ, position, parent, a-t-il des enfants ?
    type N = { sans: string[]; fen: string; parent: number; kids: number; order: number[] };
    const nodes: N[] = [{ sans: [], fen: new Chess().fen(), parent: -1, kids: 0, order: [] }];
    let cur = 0;
    const stack: number[] = [];
    let broken = false;
    const note = (n: BaseNote) => { if (!notes) return; const k = nodes[cur]!.sans.join(" "); notes[k] = mergeNote(notes[k], n); };
    for (const raw of tokens) {
      if (broken) { if (raw === "(") stack.push(-1); else if (raw === ")") { const b = stack.pop(); if (b !== undefined && b >= 0) { cur = b; broken = false; } } continue; }
      if (raw.startsWith("{")) { note(parseComment(raw.slice(1, -1))); continue; }
      if (raw.startsWith(";")) { note(parseComment(raw.slice(1))); continue; }
      if (raw.startsWith("$")) { const v = raw.slice(1); if (NAG_MOVE[v]) note({ n: NAG_MOVE[v] }); else if (NAG_POS[v]) note({ s: NAG_POS[v] }); continue; }
      if (/^[*]/.test(raw) || /^(1-0|0-1|1\/2-1\/2|…)$/.test(raw) || /^\d+\.(\.\.)?$/.test(raw)) continue;
      if (raw === "(") { stack.push(cur); cur = nodes[cur]!.parent; if (cur < 0) { broken = true; } continue; }
      if (raw === ")") { const b = stack.pop(); if (b !== undefined && b >= 0) cur = b; continue; }
      const sign = raw.match(/[!?]+$/)?.[0];
      const san = raw.replace(/^\d+\.+/, "").replace(/[!?]+$/, "").replace(/^0-0-0/, "O-O-O").replace(/^0-0/, "O-O");
      if (!san) continue;
      const n = nodes[cur]!;
      if (n.sans.length >= maxPly) continue; // trop profond : on garde la ligne jusque-là
      const c = new Chess(n.fen);
      let m;
      try { m = c.move(san, { strict: false }); } catch { errors++; broken = true; continue; }
      n.kids++;
      nodes.push({ sans: [...n.sans, m.san], fen: c.fen(), parent: cur, kids: 0, order: [...n.order, n.kids - 1] });
      cur = nodes.length - 1;
      if (sign && ["!", "?", "!!", "??", "!?", "?!"].includes(sign)) note({ n: sign });
    }
    // dans l'ordre du fichier : la ligne principale d'abord, puis les variantes dans l'ordre où elles sont écrites
    const cmp = (x: number[], y: number[]) => { for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! - y[i]!; return x.length - y.length; };
    for (const n of nodes.filter((x) => x.kids === 0 && x.sans.length).sort((x, y) => cmp(x.order, y.order))) lines.push(n.sans);
    if (lines.length >= BASE_LIMITS.lines) break;
  }
  // doublons et lignes contenues dans une autre
  const keys = new Set(lines.map((l) => l.join(" ")));
  const uniq = [...keys].filter((k) => ![...keys].some((o) => o !== k && o.startsWith(`${k} `)));
  return { lines: uniq.slice(0, BASE_LIMITS.lines).map((k) => k.split(" ")), errors, games };
}

/** Une base vue comme un répertoire (pour le bilan face aux maîtres et la recherche d'armes). */
export function baseAsRepertoire(b: UserBase): RepertoireDef {
  return { id: `base:${b.id}`, title: b.name, side: b.side, summary: "", ideas: [], lines: b.lines.map((moves, i) => ({ name: `Ligne ${i + 1}`, moves, note: "" })) } as RepertoireDef;
}

/** Positions de la base où le joueur a le trait (pour chercher des armes), avec le coup qu'il y joue. */
export function basePositions(b: UserBase, maxPly = 20): Array<{ key: string; fen: string; ply: number; total: number; moves: Array<{ uci: string; san: string }> }> {
  const map = new Map<string, { key: string; fen: string; ply: number; total: number; moves: Array<{ uci: string; san: string }> }>();
  for (const l of b.lines) {
    const c = new Chess();
    const sans = l.split(" ");
    for (let i = 0; i < sans.length && i < maxPly; i++) {
      const fen = c.fen();
      const key = fen.split(" ").slice(0, 4).join(" ");
      const m = c.move(sans[i]!);
      const n = map.get(key) ?? { key, fen, ply: i, total: 0, moves: [] };
      n.total++;
      if (!n.moves.some((x) => x.san === m.san)) n.moves.push({ uci: m.from + m.to + (m.promotion ?? ""), san: m.san });
      map.set(key, n);
    }
  }
  return [...map.values()];
}

/** Chemins (coups SAN) vers chaque position de la base. */
export function basePaths(b: UserBase): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const l of b.lines) {
    const c = new Chess();
    const sans = l.split(" ");
    out.set(c.fen().split(" ").slice(0, 4).join(" "), []);
    sans.forEach((s, i) => { c.move(s); const k = c.fen().split(" ").slice(0, 4).join(" "); if (!out.has(k)) out.set(k, sans.slice(0, i + 1)); });
  }
  return out;
}

/** PGN de la base, une ligne par partie (lisible par ChessBase). */
export function basePgn(b: UserBase): string {
  return b.lines.map((l, i) => {
    const moves = l.split(" ").map((s, j) => (j % 2 === 0 ? `${j / 2 + 1}. ${s}` : s)).join(" ");
    return `[Event "${b.name.replace(/"/g, "'")}"]\n[Round "${i + 1}"]\n[White "${b.side === "w" ? "Moi" : "?"}"]\n[Black "${b.side === "b" ? "Moi" : "?"}"]\n[Result "*"]\n\n${moves} *\n`;
  }).join("\n");
}

const NAG: Record<string, string> = { "!": "$1", "?": "$2", "!!": "$3", "??": "$4", "!?": "$5", "?!": "$6", "=": "$10", "∞": "$13", "+=": "$14", "=+": "$15", "+/-": "$16", "-/+": "$17", "+-": "$18", "-+": "$19" };
/**
 * Le fichier en un seul PGN avec toutes ses variantes et ses annotations (commentaires, symboles, flèches et cases),
 * comme dans ChessBase : à réimporter dans ChessBase, Lichess ou n'importe quel logiciel.
 */
export function baseTreePgn(b: UserBase, date = new Date()): string {
  type N = { san: string; path: string; kids: N[] };
  const root: N = { san: "", path: "", kids: [] };
  for (const l of b.lines) {
    let n = root;
    for (const s of l.split(" ").filter(Boolean)) {
      let k = n.kids.find((x) => x.san === s);
      if (!k) { k = { san: s, path: n.path ? `${n.path} ${s}` : s, kids: [] }; n.kids.push(k); }
      n = k;
    }
  }
  const note = (path: string) => {
    const x = b.notes?.[path];
    if (!x) return { nag: "", text: "" };
    const nag = [x.n, x.s].filter((v): v is string => !!v && !!NAG[v]).map((v) => NAG[v]).join(" ");
    const marks = [x.a?.length ? `[%cal ${x.a.map((a) => (/^[GRYB]/.test(a) ? a : `G${a}`)).join(",")}]` : "", x.h && Object.keys(x.h).length ? `[%csl ${Object.entries(x.h).map(([sq, c]) => `${c}${sq}`).join(",")}]` : ""].filter(Boolean).join(" ");
    const body = [x.c?.replace(/[{}]/g, ""), marks].filter(Boolean).join(" ");
    return { nag, text: body ? `{${body}}` : "" };
  };
  const num = (ply: number, force: boolean) => (ply % 2 === 0 ? `${ply / 2 + 1}.` : force ? `${(ply + 1) / 2}...` : "");
  const move = (n: N, ply: number, force: boolean) => { const t = note(n.path); return [`${num(ply, force)}${n.san}`, t.nag, t.text].filter(Boolean).join(" "); };
  const line = (kids: N[], ply: number, force: boolean): string => {
    if (!kids.length) return "";
    const [main, ...alts] = kids;
    const parts = [move(main!, ply, force)];
    for (const a of alts) parts.push(`(${[move(a, ply, true), line(a.kids, ply + 1, !!note(a.path).text)].filter(Boolean).join(" ")})`);
    const rest = line(main!.kids, ply + 1, alts.length > 0 || !!note(main!.path).text);
    if (rest) parts.push(rest);
    return parts.join(" ");
  };
  const d = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
  const name = b.name.replace(/"/g, "'");
  const start = note("").text;
  const body = [start, line(root.kids, 0, false)].filter(Boolean).join(" ");
  // lignes de 80 caractères au plus (lisible partout)
  const wrapped: string[] = []; let cur = "";
  for (const w of `${body} *`.split(" ")) { if (cur && cur.length + w.length + 1 > 80) { wrapped.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
  if (cur) wrapped.push(cur);
  return `[Event "${name}"]\n[Site "ChessAurum"]\n[Date "${d}"]\n[White "${b.side === "w" ? name : "?"}"]\n[Black "${b.side === "b" ? name : "?"}"]\n[Result "*"]\n[Annotator "ChessAurum"]\n\n${wrapped.join("\n")}\n`;
}

/** Une base vue comme un arbre de répertoire (mêmes outils que l'arbre tiré des parties : explorateur, faiblesses, armes). */
export function baseToTree(b: UserBase, maxPly = BASE_LIMITS.plies): Tree {
  const nodes = new Map<string, RepNode>();
  const get = (fen: string, ply: number) => {
    const key = fen.split(" ").slice(0, 4).join(" ");
    let n = nodes.get(key);
    if (!n) { n = { key, fen, ply, moves: [], total: 0 }; nodes.set(key, n); }
    return n;
  };
  for (const l of b.lines) {
    const c = new Chess();
    const sans = l.split(" ");
    for (let i = 0; i < sans.length && i < maxPly; i++) {
      const n = get(c.fen(), i);
      let m;
      try { m = c.move(sans[i]!); } catch { break; }
      const uci = m.from + m.to + (m.promotion ?? "");
      n.total++;
      const s = n.moves.find((x) => x.uci === uci);
      if (s) s.count++; else n.moves.push({ uci, san: m.san, count: 1, points: 0.5, lastAt: b.createdAt });
    }
    get(c.fen(), Math.min(sans.length, maxPly));
  }
  for (const n of nodes.values()) n.moves.sort((a, b) => b.count - a.count);
  return { color: b.side, nodes, games: b.lines.length };
}

export const emptyBases = (): BasesDoc => ({ v: 1, bases: [] });
export function asBases(x: unknown): BasesDoc {
  const d = x as Partial<BasesDoc> | null;
  return d && d.v === 1 && Array.isArray(d.bases) ? { v: 1, bases: d.bases } : emptyBases();
}
export const sideLabel = (c: Color) => (c === "w" ? "Blancs" : "Noirs");

const MARK_HEX: Record<string, string> = { G: "#22c55e", R: "#ef4444", Y: "#f59e0b", B: "#3b82f6" };

/** Ce que le fichier dit de lui-même : nom de l'étude Lichess, camp (en-tête Orientation), chapitres qui partent d'une position particulière. */
export function pgnInfo(pgn: string): { name: string | null; side: Color | null; fromPosition: number } {
  const name = pgn.match(/\[StudyName\s+"([^"]+)"\]/)?.[1] ?? null;
  const w = (pgn.match(/\[Orientation\s+"white"\]/gi) ?? []).length, b = (pgn.match(/\[Orientation\s+"black"\]/gi) ?? []).length;
  const fromPosition = (pgn.match(/\[FEN\s+"[^"]*"\]/g) ?? []).filter((f) => !f.includes("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq")).length;
  return { name, side: w > b ? "w" : b > w ? "b" : null, fromPosition };
}

/**
 * Une base de chapitres se range en un fichier par chapitre : dans ChessBase, une « partie » par ouverture, titrée dans
 * le champ des Blancs (« Najdorf », « Annexe au Benko »…), chacune avec son camp. Une étude Lichess reste un seul
 * fichier, et une base de vraies parties (deux noms de joueurs) aussi.
 */
export function splitChapters(pgn: string): Array<{ name: string | null; pgn: string }> {
  if (/\[StudyName\s/.test(pgn)) return [{ name: null, pgn }];
  const games = pgn.split(/\r?\n(?=\[Event\s)/).map((g) => g.trim()).filter((g) => g.length > 0);
  if (games.length < 2 || games.length > 60) return [{ name: null, pgn }];
  const tag = (g: string, k: string) => (new RegExp(`\\[${k}\\s+"([^"]*)"\\]`).exec(g)?.[1] ?? "").trim();
  const empty = (x: string) => !x || x === "?" || x === "-" || x === "??";
  if (games.filter((g) => empty(tag(g, "Black"))).length < games.length / 2) return [{ name: null, pgn }];
  return games.map((g) => {
    const w = tag(g, "White"), b = tag(g, "Black"), ev = tag(g, "Event"), ch = tag(g, "ChapterName");
    const name = !empty(ch) ? ch : !empty(w) ? (empty(b) ? w : `${w} – ${b}`) : !empty(ev) ? ev : null;
    return { name, pgn: g };
  });
}

/**
 * Ajoute des lignes à un fichier : une ligne qui en prolonge une existante la remplace sur place (sa progression suit),
 * une ligne déjà contenue dans une autre ne change rien, une nouvelle branche s'ajoute à la fin.
 */
export function mergeLines(old: readonly string[], add: readonly string[]): { lines: string[]; added: number; extended: number } {
  const lines = [...old];
  let added = 0, extended = 0;
  for (const x of add) {
    if (!x || lines.some((l) => l === x || l.startsWith(x + " "))) continue;
    const at = lines.findIndex((l) => x.startsWith(l + " "));
    if (at >= 0) { lines[at] = x; extended++; } else { lines.push(x); added++; }
  }
  return { lines, added, extended };
}

/** Nom comparable (sans accents, casse ni ponctuation). */
export const sameName = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  return n(a) === n(b);
};

/** Le tronc commun d'un fichier : les coups que toutes ses lignes partagent. */
export function baseTrunk(lines: readonly string[]): string[] {
  if (!lines.length) return [];
  let trunk = lines[0]!.split(" ");
  for (const l of lines) {
    const s = l.split(" ");
    let k = 0; while (k < trunk.length && k < s.length && trunk[k] === s[k]) k++;
    trunk = trunk.slice(0, k);
    if (!k) break;
  }
  return trunk;
}

/** Un nom qui ne dit rien du contenu (nom par défaut d'une base ChessBase, d'une étude…). */
export function isGenericName(name: string): boolean {
  return /^\s*(base[ _-]?transf[ée]rable|transferable[ _-]?database|base( (blancs|noirs|\d+))?|nouvelle base|new database|database|untitled|sans titre|r[ée]pertoire|repertoire|study|[ée]tude|chapter \d+|\d+)\s*$/i.test(name);
}

const SUB: Array<[RegExp, string]> = [[/^(.+) Variation$/, "variante $1"], [/^(.+) Attack$/, "attaque $1"], [/^(.+) Gambit$/, "gambit $1"], [/^(.+) Defense$/, "défense $1"], [/^(.+) System$/, "système $1"], [/^(.+) Line$/, "ligne $1"]];
const frSub = (x: string) => { const t = x.trim(); for (const [re, to] of SUB) if (re.test(t)) return t.replace(re, to); return t; };
const PIECE_FR: Record<string, string> = { N: "C", B: "F", R: "T", Q: "D", K: "R" };
const fr = (san: string) => san.replace(/[NBRQK]/g, (c) => PIECE_FR[c]!);
/** « 1.e4 c5 2.Cf3 » (notation française), à partir d'un demi-coup donné. */
export function movesText(sans: readonly string[], from = 0): string {
  return sans.slice(from).map((m, j) => { const i = from + j; return i % 2 === 0 ? `${i / 2 + 1}.${fr(m)}` : j === 0 ? `${Math.floor(i / 2) + 1}…${fr(m)}` : fr(m); }).join(" ");
}

/**
 * L'ouverture d'un fichier, pour le reconnaître parmi les autres : la variante la plus précise du livre d'ouvertures sur
 * son tronc commun, puis les coups qui le distinguent (« Défense sicilienne : variante Najdorf · 6.Df3 »).
 */
export function baseOpening(lines: readonly string[], book: OpeningBook | null, side?: Color): { label: string | null; trunk: string[] } {
  const trunk = baseTrunk(lines);
  // nos coups joués dans toutes les lignes après le tronc (un système : 1.d4 puis 2.Ff4 contre tout)
  const system: string[] = [];
  if (side) {
    const split = lines.map((l) => l.split(" "));
    for (let i = trunk.length; i < 12 && system.length < 2; i++) {
      if ((i % 2 === 0) !== (side === "w")) continue;
      const at = new Set(split.filter((l) => l.length > i).map((l) => l[i]));
      if (at.size !== 1) break;
      const m = [...at][0]!;
      system.push(i % 2 === 0 ? `${i / 2 + 1}.${fr(m)}` : `${Math.floor(i / 2) + 1}…${fr(m)}`);
    }
  }
  const withSystem = (label: string) => (system.length ? `${label} … ${system.join(" ")}` : label);
  if (!book || !trunk.length) return { label: null, trunk };
  const c = new Chess();
  let deepest: { name: string; ply: number } | null = null;
  for (let i = 0; i < trunk.length; i++) {
    try { c.move(trunk[i]!); } catch { break; }
    const e = book.lookup(c.fen());
    if (e) deepest = { name: e.name, ply: i + 1 };
  }
  if (!deepest) return { label: null, trunk };
  const [fam, ...rest] = frenchOpening(deepest.name).split(" : ");
  const name = rest.length ? `${fam} : ${rest.join(" : ").split(",").map(frSub).join(", ")}` : fam!;
  // les coups après la dernière position nommée (au plus deux), qui font la particularité du fichier
  const tail = trunk.length > deepest.ply ? movesText(trunk.slice(0, Math.min(trunk.length, deepest.ply + 3)), deepest.ply) : "";
  return { label: withSystem(tail ? `${name} · ${tail}` : name), trunk };
}

/** Le camp du répertoire : celui qui a le moins de choix à ses propres coups (l'adversaire, lui, a toutes les variantes). */
export function guessSide(lines: string[][]): Color {
  const kids = new Map<string, Set<string>>();
  for (const l of lines) for (let i = 0; i < l.length; i++) {
    const k = l.slice(0, i).join(" ");
    if (!kids.has(k)) kids.set(k, new Set());
    kids.get(k)!.add(l[i]!);
  }
  let w = 0, b = 0;
  for (const [k, s] of kids) if (s.size > 1) { if ((k ? k.split(" ").length : 0) % 2 === 0) w += s.size - 1; else b += s.size - 1; }
  return b >= w ? "w" : "b";
}

/**
 * Une base importée vue comme un cours : même lecteur, mêmes flèches, même entraînement (toutes les lignes en répétition
 * espacée) et même suivi de tes parties. Les chapitres sont les réponses au premier embranchement du fichier.
 */
export function baseToCourse(b: UserBase): Course {
  const root: CourseNode = { m: "" };
  const at = new Map<string, CourseNode>([["", root]]);
  for (const l of b.lines) {
    let n = root; const sans = l.split(" "); let key = "";
    for (const san of sans) {
      key = key ? `${key} ${san}` : san;
      let k = n.k?.find((x) => x.m === san);
      if (!k) { k = { m: san }; (n.k ??= []).push(k); at.set(key, k); }
      n = k;
    }
  }
  for (const [key, note] of Object.entries(b.notes ?? {})) {
    const n = at.get(key);
    if (!n) continue;
    if (note.c) n.c = note.c;
    if (note.n) n.n = note.n;
    if (note.s) n.s = note.s;
    if (note.a?.length) n.a = note.a.map((x) => x.slice(1));
    if (note.h && Object.keys(note.h).length) n.h = Object.entries(note.h).map(([square, c]) => ({ square, color: MARK_HEX[c] ?? c }));
    if (key && (n.a?.length || n.h?.length)) n.d = 1;
  }
  // chapitres : les suites au premier embranchement
  let fork: CourseNode = root; const forkPath: string[] = [];
  while (fork.k?.length === 1) { forkPath.push(fork.k[0]!.m); fork = fork.k[0]!; }
  if ((fork.k?.length ?? 0) > 1) {
    const ply = forkPath.length;
    const theirs = (ply % 2 === 0) !== (b.side === "w"); // le coup au premier embranchement est-il adverse ?
    for (const k of fork.k!) if (!k.t) k.t = `${theirs ? "Contre" : "Avec"} ${Math.floor(ply / 2) + 1}${ply % 2 ? "…" : "."}${k.m.replace(/[NBRQK]/g, (c) => ({ N: "C", B: "F", R: "T", Q: "D", K: "R" })[c]!)}`;
  }
  const intro = b.notes?.[""]?.c;
  return {
    id: `base-${b.id}`, title: b.name, side: b.side,
    intro: intro || `Ton fichier : ${b.lines.length} ligne${b.lines.length > 1 ? "s" : ""}, toutes rejouables en entraînement. Avec les ${b.side === "w" ? "Blancs" : "Noirs"}.`,
    ideas: [], plans: [], tree: root,
    source: "Importé de ton fichier : tes coups et toutes tes variantes, rien d'autre.",
  };
}

/**
 * Fusion de tes fichiers quand ils ont changé ailleurs (autre onglet, téléphone) : `base` est la liste que cet appareil
 * savait enregistrée. Un fichier importé ailleurs arrive, un fichier modifié ailleurs (et pas ici) prend sa nouvelle
 * version, ce que tu as changé ou supprimé ici l'emporte. Rend `mine` tel quel si rien ne change.
 */
export function mergeBases(mine: BasesDoc, remote: BasesDoc, base: BasesDoc | null): BasesDoc {
  const key = (b: UserBase | undefined) => (b ? JSON.stringify(b) : "");
  const r = new Map(remote.bases.map((b) => [b.id, b]));
  const o = new Map((base?.bases ?? []).map((b) => [b.id, b]));
  const m = new Set(mine.bases.map((b) => b.id));
  let changed = false;
  const out = mine.bases.map((b) => {
    const rv = r.get(b.id);
    if (rv && key(b) === key(o.get(b.id)) && key(rv) !== key(b)) { changed = true; return rv; }
    return b;
  });
  for (const rv of remote.bases) if (!m.has(rv.id) && !o.has(rv.id)) { out.push(rv); changed = true; }
  return changed ? { v: 1, bases: out } : mine;
}
