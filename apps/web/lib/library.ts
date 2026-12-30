import { Chess } from "chess.js";
import { mainLine, mainNodes, parseLine, serialize } from "./bookLine";
import { confident, findPair, outcome, uniqueMove, type Oracle, type Outcome, type Tweak } from "./forge";
import type { CardProgress, FinaleCard } from "./finales";
import type { TbCategory } from "./tablebase";

/**
 * Ma bibliothèque : les livres de l'utilisateur et les diagrammes qu'il en recopie (positions seulement : le texte
 * reste dans son livre). La forge en tire les exercices toute seule. Tout est privé, dans son document d'étude.
 */

export interface Book { id: string; title: string; created: string; updated: string }

/** longueur maximale d'une règle : les propriétés d'un manuel (cas, exceptions, plan) dépassent souvent 600 signes */
export const RULE_MAX = 1500;

export interface Forged {
  at: string;
  source: "tables" | "moteur";
  /** verdict pour le camp au trait */
  category: TbCategory;
  outcome: Outcome;
  /** le seul coup qui garde le verdict, s'il est unique */
  unique?: { uci: string; san: string };
  /** paire minimale trouvée par la forge (null : cherchée, aucune) */
  pair?: { fen: string; tweak: Tweak; category: TbCategory; outcome: Outcome } | null;
  /** version des règles de la forge (2 : au-delà de 7 pièces, le livre fait foi) */
  v?: number;
}

/** Version actuelle de la forge : un verdict du moteur forgé avant elle est refait. */
export const FORGE_V = 2;

/** À (re)forger : jamais forgé, ou jugé par le moteur avec les anciennes règles. */
export const needsForge = (d: Pick<Diagram, "forged">) =>
  !d.forged || (d.forged !== "unsure" && d.forged.source === "moteur" && d.forged.v !== FORGE_V);

/** La fin de la suite principale du livre (position et nombre de demi-coups), pour vérifier le verdict du moteur. */
export function bookEnd(d: Pick<Diagram, "fen" | "line">): { fen: string; plies: number } | null {
  const t = lineOf(d);
  if (!t) return null;
  const c = new Chess(d.fen);
  const ns = mainNodes(t);
  try { for (const n of ns) c.move(n.m); } catch { return null; }
  return ns.length ? { fen: c.fen(), plies: ns.length } : null;
}

export interface Diagram {
  id: string;
  book: string;
  fen: string;
  /** chapitre ou partie du livre, tel que l'utilisateur le note */
  chapter?: string;
  page?: string;
  /** numéro ou nom du diagramme */
  label?: string;
  /** sa propre note : l'idée à retenir, dans ses mots */
  note?: string;
  /** la règle que le livre met en avant (en gras), reformulée en français : à savoir par cœur */
  rule?: string;
  /** position essentielle (à connaître par cœur) */
  key?: boolean;
  /** les coups de l'exposé (suite principale et variantes, SAN anglais, variantes entre parenthèses) */
  line?: string;
  created: string;
  updated: string;
  /** résultat de la forge ; "unsure" : ni les tables ni le moteur ne sont sûrs */
  forged?: Forged | "unsure";
}

export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ——— saisie rapide : « Rb8 Td1 b7 » ———

type Kind = "k" | "q" | "r" | "b" | "n" | "p";
const FR: Record<string, Kind> = { R: "k", D: "q", T: "r", F: "b", C: "n", P: "p" };
const TO_FR: Record<Kind, string> = { k: "R", q: "D", r: "T", b: "F", n: "C", p: "" };
const ORDER: Kind[] = ["k", "q", "r", "b", "n", "p"];

export type Placement = Map<string, `${"w" | "b"}${Kind}`>;

/**
 * Une liste de pièces en notation française, comme sous les diagrammes : « Rb8, Td1, b7 » (R roi, D dame, T tour,
 * F fou, C cavalier ; un pion s'écrit sans lettre ou avec P). Renvoie les pièces et les morceaux non compris.
 */
export function parsePieces(text: string, color: "w" | "b"): { pieces: Array<{ square: string; code: `${"w" | "b"}${Kind}` }>; bad: string[] } {
  const pieces: Array<{ square: string; code: `${"w" | "b"}${Kind}` }> = [];
  const bad: string[] = [];
  for (const tok of text.split(/[\s,;]+/).filter(Boolean)) {
    const m = /^([RDTFCP]?)([a-h])([1-8])$/.exec(tok.trim());
    if (!m) { bad.push(tok); continue; }
    const kind = m[1] ? FR[m[1]]! : "p";
    pieces.push({ square: `${m[2]}${m[3]}`, code: `${color}${kind}` });
  }
  return { pieces, bad };
}

/** L'inverse : « Rb8 Td1 b7 », roi d'abord puis les pièces, les pions à la fin. */
export function formatPieces(board: Placement, color: "w" | "b"): string {
  const list = [...board.entries()].filter(([, c]) => c[0] === color)
    .sort(([sa, a], [sb, b]) => ORDER.indexOf(a[1] as Kind) - ORDER.indexOf(b[1] as Kind) || sa.localeCompare(sb));
  return list.map(([sq, c]) => `${TO_FR[c[1] as Kind]}${sq}`).join(" ");
}

export function placementFromFen(fen: string): Placement {
  const map: Placement = new Map();
  const rows = (fen.split(" ")[0] ?? "").split("/");
  rows.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      const color = ch === ch.toUpperCase() ? "w" : "b";
      map.set(`${"abcdefgh"[f]}${8 - i}`, `${color}${ch.toLowerCase() as Kind}`);
      f++;
    }
  });
  return map;
}

export function fenFromPlacement(board: Placement, turn: "w" | "b"): string {
  const rows: string[] = [];
  for (let r = 8; r >= 1; r--) {
    let row = "", empty = 0;
    for (const f of "abcdefgh") {
      const c = board.get(`${f}${r}`);
      if (!c) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += c[0] === "w" ? c[1]!.toUpperCase() : c[1];
    }
    rows.push(row + (empty ? empty : ""));
  }
  return `${rows.join("/")} ${turn} - - 0 1`;
}

/** Ce qui cloche dans une position saisie, en français ; null si elle est jouable. */
export function positionProblem(fen: string): string | null {
  const board = placementFromFen(fen);
  const count = (code: string) => [...board.values()].filter((c) => c === code).length;
  if (count("wk") !== 1) return count("wk") ? "Un seul roi blanc, s'il te plaît." : "Il manque le roi blanc.";
  if (count("bk") !== 1) return count("bk") ? "Un seul roi noir, s'il te plaît." : "Il manque le roi noir.";
  for (const [sq, c] of board) if (c[1] === "p" && (sq[1] === "1" || sq[1] === "8")) return `Un pion ne peut pas être en ${sq}.`;
  if (count("wp") > 8 || count("bp") > 8) return "Plus de 8 pions d'une couleur.";
  try {
    const c = new Chess(fen);
    const parts = fen.split(" ");
    parts[1] = parts[1] === "w" ? "b" : "w";
    if (new Chess(parts.join(" "), { skipValidation: true }).inCheck()) return "Le camp qui n'a pas le trait est en échec : change le trait.";
    if (c.isGameOver()) return c.isCheckmate() ? "La position est déjà mat." : "La position est déjà nulle (pat ou matériel insuffisant).";
  } catch { return "Position illisible."; }
  return null;
}

// ——— la forge ———

/**
 * Tout ce que la forge sait tirer d'une position : verdict, coup unique, paire minimale.
 * null : les tables étaient injoignables et le moteur pas assez sûr — on réessaiera plus tard (rien n'est enregistré).
 */
export async function forgeDiagram(fen: string, oracle: Oracle, now = new Date(), end: { fen: string; plies: number } | null = null): Promise<Forged | "unsure" | null> {
  const base = await oracle(fen);
  if (!base) return null;
  const fallback = !!base.fallback;
  if (!confident(base)) return fallback ? null : "unsure";
  if (base.source === "moteur") {
    if (fallback) return null; // les tables auraient dû répondre : on réessaiera
    // Au-delà de 7 pièces, le livre fait foi : Dvoretsky est plein de positions où le moteur se trompe (études,
    // forteresses, pat). On ne garde qu'un gain (ou une perte) que la suite du livre confirme, sans « coup unique »
    // ni paire (le moteur n'est pas assez sûr pour ça) ; une nulle du moteur n'est jamais prise.
    if (base.category === "draw" || !end || end.plies < 4) return "unsure";
    const e = new Chess(end.fen);
    if (e.isGameOver()) {
      const mated = e.isCheckmate() ? e.turn() : null;
      if (!mated) return "unsure";
      const winnerIsStart = (mated === "w" ? "b" : "w") === fen.split(" ")[1];
      if ((base.category === "win") !== winnerIsStart) return "unsure";
    } else {
      const r = await oracle(end.fen);
      if (!r || (r.source === "moteur" && !confident(r))) return "unsure";
      // le verdict à la fin, ramené au camp qui avait le trait au départ
      const atEnd = end.plies % 2 === 0 ? r.category : r.category === "win" ? "loss" : r.category === "loss" ? "win" : "draw";
      if (atEnd !== base.category) return "unsure";
    }
    return { at: now.toISOString(), source: "moteur", category: base.category, outcome: outcome(fen, base.category), pair: null, v: FORGE_V };
  }
  const u = uniqueMove(base);
  const p = await findPair(fen, oracle);
  return {
    at: now.toISOString(), source: base.source, category: base.category, outcome: outcome(fen, base.category),
    ...(u ? { unique: { uci: u.uci, san: u.san } } : {}),
    pair: p ? { fen: p.b.fen, tweak: p.tweak, category: p.b.category, outcome: p.b.outcome } : null,
    v: FORGE_V,
  };
}

/** … et « spar » : jouer la position contre l'ordi (les exercices du livre, sans solution à rejouer) */
export type Game = "rule" | "line" | "verdict" | "key" | "pair" | "prove" | "spar";

/** L'exposé d'un diagramme, s'il a des coups. */
export function lineOf(d: Pick<Diagram, "fen" | "line">) {
  if (!d.line) return null;
  const r = parseLine(d.fen, d.line);
  return "error" in r || !r.moves ? null : r.tree;
}

/** le commentaire du livre quand le diagramme n'a pas de coups (une position expliquée, sans suite) */
export function bookNote(d: Pick<Diagram, "fen" | "line">): string | null {
  if (!d.line) return null;
  const r = parseLine(d.fen, d.line);
  return "error" in r || r.moves ? null : r.tree.c?.trim() || null;
}

/**
 * Les jeux qu'un diagramme permet : rejouer l'exposé du livre (s'il a des coups), et ce que la forge en a tiré
 * (verdict, coup unique, paire minimale, démontre-le).
 */
export function gamesOf(d: Diagram): Game[] {
  const tree = lineOf(d);
  const g: Game[] = [];
  if (d.rule?.trim()) g.push("rule");
  if (tree && mainLine(tree).length) g.push("line");
  // un exercice (ni coups ni propriété) se travaille aussi contre l'ordi, tout de suite, sans attendre la forge
  const exercise = !g.length;
  if (d.forged && d.forged !== "unsure") {
    g.push("verdict");
    if (d.forged.unique) g.push("key");
    if (d.forged.pair) g.push("pair");
    if (d.forged.category !== "loss") g.push("prove");
  }
  if (exercise) g.push("spar");
  return g;
}

/** À chaque révision, un autre jeu : on tourne parmi ceux que la position permet. */
export function gameFor(d: Diagram, p: CardProgress | undefined): Game | null {
  const g = gamesOf(d);
  if (!g.length) return null;
  const n = p ? p.ok + p.fail : 0;
  return g[n % g.length]!;
}

/** Le diagramme sous la forme d'une fiche, pour réutiliser les jeux des finales. */
export function diagramCard(d: Diagram, bookTitle: string): FinaleCard {
  const f = d.forged && d.forged !== "unsure" ? d.forged : null;
  const where = [d.chapter, d.page ? `p. ${d.page}` : "", d.label].filter(Boolean).join(" · ");
  return {
    id: d.id, fen: d.fen,
    name: where ? `${bookTitle} · ${where}` : bookTitle,
    verdict: f?.category ?? "draw",
    rule: d.rule ?? d.note ?? "",
    ...(f?.unique ? { ideal: f.unique.san, accepted: [f.unique.san] } : {}),
    ...(d.note || d.rule ? { idea: d.note ?? d.rule } : {}),
  };
}

export const diagramsOf = (all: Record<string, Diagram> | undefined, book: string) =>
  Object.values(all ?? {}).filter((d) => d.book === book).sort((a, b) => a.created.localeCompare(b.created));

/** File de révision d'un livre : d'abord les diagrammes dont la révision est due (essentiels en tête), puis les nouveaux. */
export function reviewQueue(diagrams: readonly Diagram[], prog: Record<string, CardProgress> | undefined, now = Date.now(), n = 12): Diagram[] {
  const playable = diagrams.filter((d) => gamesOf(d).length);
  const due = playable.filter((d) => prog?.[d.id] && Date.parse(prog[d.id]!.due) <= now)
    .sort((a, b) => Number(!!b.key) - Number(!!a.key) || Date.parse(prog![a.id]!.due) - Date.parse(prog![b.id]!.due));
  const fresh = playable.filter((d) => !prog?.[d.id]).sort((a, b) => Number(!!b.key) - Number(!!a.key));
  return [...due, ...fresh].slice(0, n);
}

export function bookStats(diagrams: readonly Diagram[], prog: Record<string, CardProgress> | undefined, now = Date.now()) {
  return {
    total: diagrams.length,
    due: diagrams.filter((d) => gamesOf(d).length && prog?.[d.id] && Date.parse(prog[d.id]!.due) <= now).length,
    fresh: diagrams.filter((d) => gamesOf(d).length && !prog?.[d.id]).length,
  };
}

// ——— import : un fichier PGN de positions (une « partie » par diagramme) ———

/** Longueur maximale d'un exposé gardé (la bibliothèque vit dans ton document d'étude, de taille limitée). */
export const LINE_MAX = 3000;

export interface ImportedDiagram { fen: string; chapter?: string; page?: string; label?: string; key?: boolean; rule?: string; line?: string; problem?: string; lineProblem?: string }

/**
 * Lit un PGN de diagrammes : chaque partie porte la position dans [FEN "…"], et, au choix, [Chapitre "…"]
 * (ou [Event]), [Page "…"], [Diagramme "…"] (ou [Round]), [Regle "…"] (la règle du livre, en français) et
 * [Essentiel "1"]. Les coups qui suivent (suite principale
 * et variantes) deviennent l'exposé à rejouer, avec les signes du livre (! ? !! ?? !? ?!) et les commentaires.
 */
export function parseDiagramPgn(text: string): ImportedDiagram[] {
  const games = text.replace(/\r/g, "").split(/\n\s*\n(?=\s*\[)/);
  const out: ImportedDiagram[] = [];
  for (const g of games) {
    const tags: Record<string, string> = {};
    for (const m of g.matchAll(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/gm)) tags[m[1]!.toLowerCase()] = m[2]!.replace(/\\"/g, '"').trim();
    if (!tags.fen) continue;
    const parts = tags.fen.split(/\s+/);
    const fen = `${parts[0]} ${parts[1] === "b" ? "b" : "w"} - - 0 1`;
    const chapter = tags.chapitre || (tags.event && tags.event !== "?" ? tags.event : "");
    const label = tags.diagramme || (tags.round && tags.round !== "?" && tags.round !== "-" ? tags.round : "");
    const problem = parts[0]?.split("/").length === 8 ? positionProblem(fen) : "Position illisible.";
    // les coups : tout ce qui suit les en-têtes
    const movetext = g.replace(/^\s*\[[^\]]*\]\s*$/gm, " ").trim();
    let line: string | undefined, lineProblem: string | undefined;
    if (!problem && movetext) {
      const r = parseLine(fen, movetext);
      if ("error" in r) lineProblem = r.error;
      // sans coups, le commentaire du livre reste (il s'affiche sur la fiche du diagramme)
      else if (r.moves || r.tree.c) line = fitLine(r.tree);
    }
    out.push({
      fen, ...(chapter ? { chapter } : {}), ...(tags.page ? { page: tags.page } : {}), ...(label ? { label } : {}),
      ...(tags.essentiel === "1" ? { key: true } : {}), ...(tags.regle || tags["règle"] ? { rule: (tags.regle || tags["règle"])!.slice(0, RULE_MAX) } : {}), ...(line ? { line } : {}), ...(lineProblem ? { lineProblem } : {}), ...(problem ? { problem } : {}),
    });
  }
  return out;
}

/** Les diagrammes à ajouter à un livre : positions valides, sans doublon (même position à la même page). */
export function importPlan(items: readonly ImportedDiagram[], existing: readonly Diagram[]) {
  const seen = new Set(existing.map((d) => `${d.fen.split(" ").slice(0, 2).join(" ")}|${d.page ?? ""}`));
  const add: ImportedDiagram[] = [], dup: ImportedDiagram[] = [], bad: ImportedDiagram[] = [];
  for (const it of items) {
    if (it.problem) { bad.push(it); continue; }
    const k = `${it.fen.split(" ").slice(0, 2).join(" ")}|${it.page ?? ""}`;
    if (seen.has(k)) { dup.push(it); continue; }
    seen.add(k); add.push(it);
  }
  return { add, dup, bad };
}

/**
 * L'exposé à garder : entier s'il tient ; sinon sans les commentaires des variantes, puis sans commentaires ; en
 * dernier recours la suite principale (avec ses signes), coupée entre deux coups.
 */
export function fitLine(tree: import("./bookLine").LineNode): string {
  for (const notes of ["all", "main", "none"] as const) {
    const s = serialize(tree, notes);
    if (s.length <= LINE_MAX) return s;
  }
  const main = mainNodes(tree).map((n) => n.m + (n.g ?? "")).join(" ");
  if (main.length <= LINE_MAX) return main;
  const cut = main.slice(0, LINE_MAX);
  return cut.slice(0, cut.lastIndexOf(" "));
}

/** Les règles d'un livre (sans doublon), dans l'ordre du livre, avec leurs diagrammes. */
export function rulesOf(diagrams: readonly Diagram[]): Array<{ rule: string; chapter?: string; diagrams: Diagram[] }> {
  const out: Array<{ rule: string; chapter?: string; diagrams: Diagram[] }> = [];
  for (const d of diagrams) {
    const r = d.rule?.trim();
    if (!r) continue;
    const g = out.find((x) => x.rule === r);
    if (g) g.diagrams.push(d); else out.push({ rule: r, ...(d.chapter ? { chapter: d.chapter } : {}), diagrams: [d] });
  }
  return out;
}

/**
 * Les choix d'une question « quelle règle ? » : la bonne et jusqu'à trois autres du même livre (du même chapitre
 * d'abord), mélangées de façon stable pour un diagramme donné.
 */
export function ruleChoices(d: Diagram, all: readonly Diagram[], seen?: (rule: string) => boolean): string[] {
  const right = d.rule?.trim();
  if (!right) return [];
  // les leurres qu'on confond vraiment : la même section, puis le même chapitre (« Ch. 7 »), puis le reste ;
  // à niveau égal, une idée déjà vue, puis la plus proche dans le livre
  const rules = rulesOf(all);
  const at = Math.max(0, rules.findIndex((x) => x.rule === right));
  const chap = (c?: string) => /^Ch\.\s*(\d+)/.exec(c ?? "")?.[1] ?? c ?? "";
  const tier = (c?: string) => (c === d.chapter ? 0 : chap(c) === chap(d.chapter) ? 1 : 2);
  const others = rules.map((x, i) => ({ ...x, i })).filter((x) => x.rule !== right)
    .sort((a, b) => tier(a.chapter) - tier(b.chapter) || Number(seen ? !seen(a.rule) : 0) - Number(seen ? !seen(b.rule) : 0) || Math.abs(a.i - at) - Math.abs(b.i - at));
  const pick = [right, ...others.slice(0, 3).map((x) => x.rule)];
  let h = 0;
  for (const ch of d.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return pick.map((r, i) => ({ r, k: (h + i * 2654435761) >>> 0 })).sort((a, b) => a.k - b.k).map((x) => x.r);
}
