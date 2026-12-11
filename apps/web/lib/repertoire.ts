import { Chess } from "chess.js";
import type { Color, RepertoireGame } from "@chessarena/shared";
import { classify, winPct, type MoveMark } from "./engine";

/**
 * Répertoire d'ouvertures construit automatiquement à partir des parties du joueur.
 *
 * - un arbre par couleur : chaque position (clé = FEN sans les compteurs) → coups joués, nombre, score ;
 * - Stockfish évalue les positions où c'est au joueur de jouer : un coup qui fait perdre ≥ 20 % de
 *   chances de gain (« ? » / « ?? ») devient un EXERCICE ;
 * - l'exercice résolu enregistre le bon coup comme coup de répertoire (« choix »), révisé ensuite
 *   à intervalles croissants (répétition espacée) ;
 * - export PGN avec variantes, importable dans ChessBase.
 */

/** Profondeur du répertoire : les 12 premiers coups de chaque camp. */
export const MAX_PLY = 24;
/** Perte de chances de gain tolérée pour accepter une autre réponse que le premier choix du moteur. */
export const ACCEPT_LOSS = 5;
/** Intervalles de révision (jours) après 1, 2, 3… réussites consécutives. */
export const INTERVALS_DAYS = [1, 3, 7, 21, 60];

export const fenKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
export const turnOf = (fen: string): Color => (fen.split(" ")[1] === "b" ? "b" : "w");
export const START = new Chess().fen();

export interface MoveStat {
  uci: string;
  san: string;
  count: number;
  /** points du joueur (1 / 0,5 / 0) cumulés sur ces parties */
  points: number;
  lastAt: string;
}
export interface RepNode {
  key: string;
  fen: string;
  ply: number;
  /** coups joués depuis cette position, du plus fréquent au moins fréquent */
  moves: MoveStat[];
  total: number;
}
export interface Tree {
  color: Color;
  nodes: Map<string, RepNode>;
  games: number;
}

/** Évaluation en cache : point de vue des Blancs (centipions, mat = ±10 000) et meilleur coup. */
export interface EvalEntry { cp: number; best: string | null; bestSan: string | null; depth: number }
export interface Choice { uci: string; san: string; learnedAt: string }
export interface Card {
  key: string;
  fen: string;
  color: Color;
  played: string;
  playedSan: string;
  /** nombre de parties où l'erreur a été jouée */
  times: number;
  mark: MoveMark;
  best: string;
  bestSan: string;
  createdAt: string;
  due: string;
  streak: number;
  solved: number;
  failed: number;
  lastReview: string | null;
}
/** Document enregistré côté serveur (un par joueur). */
/** Révision d'une ligne de théorie (répétition espacée). */
export interface LineDrill {
  streak: number; due: string; ok: number; fail: number; last: string | null;
  /** demi-coup de la première erreur à la dernière révision ratée (la prochaine fois, on reprend juste avant) */
  miss?: number;
  /** la ligne a été prolongée dans le cours : ses `grown` premiers demi-coups sont sus, la suite est à lire puis à jouer */
  grown?: number;
}
/**
 * Une erreur de répertoire tirée de tes parties : la position où tu as quitté le cours, le coup joué et celui du cours.
 * Elle revient en exercice (répétition espacée) jusqu'à ce que le bon coup soit automatique.
 */
export interface MistakeCard {
  /** coups de la partie jusqu'à la position (SAN, séparés par des espaces) */
  before: string;
  /** coup joué à la place (vide : tu ne te souvenais plus du coup) */
  played: string;
  /** d'où vient l'erreur : tes parties (par défaut) ou l'entraînement */
  src?: "game" | "drill";
  /** coup(s) du cours dans cette position */
  expected: string[];
  /** nombre de parties où tu as joué ce coup */
  times: number;
  streak: number; due: string; ok: number; fail: number; last: string | null; created: string;
}
export const MISTAKE_MASTERED = 3;
export interface RepertoireDoc {
  v: 1;
  evals: Record<string, EvalEntry>;
  choices: Record<string, Choice>;
  cards: Record<string, Card>;
  /** lignes de théorie révisées (clé : id du répertoire + nom de la ligne) */
  drills?: Record<string, LineDrill>;
  /** répertoire de référence choisi pour chaque couleur */
  refs?: Partial<Record<Color, string>>;
  /** erreurs de répertoire tirées des parties (clé : « <id du cours>|<coups avant l'erreur> ») */
  mistakes?: Record<string, MistakeCard>;
  /** les jours où tu t'es entraîné (AAAA-MM-JJ, heure locale), pour la série de jours d'affilée */
  days?: string[];
  /** tes changements sur les cours tout faits : variantes promues ou retirées (par id de cours) */
  edits?: Record<string, { promote?: string[]; hide?: string[] }>;
}
export const emptyDoc = (): RepertoireDoc => ({ v: 1, evals: {}, choices: {}, cards: {}, drills: {}, refs: {}, mistakes: {} });

export function asDoc(x: unknown): RepertoireDoc {
  const d = x as Partial<RepertoireDoc> | null;
  if (!d || d.v !== 1) return emptyDoc();
  return { v: 1, evals: d.evals ?? {}, choices: d.choices ?? {}, cards: d.cards ?? {}, drills: d.drills ?? {}, refs: d.refs ?? {}, mistakes: d.mistakes ?? {}, ...(d.edits ? { edits: d.edits } : {}), ...(Array.isArray(d.days) ? { days: d.days.filter((x): x is string => typeof x === "string") } : {}) };
}

const POINTS = { win: 1, draw: 0.5, loss: 0 } as const;

/** Arbre des ouvertures d'une couleur à partir des parties (PGN). */
export function buildTree(games: readonly RepertoireGame[], color: Color, maxPly = MAX_PLY): Tree {
  const nodes = new Map<string, RepNode>();
  let n = 0;
  for (const g of games) {
    if (g.color !== color) continue;
    let sans: string[];
    try { const c = new Chess(); c.loadPgn(g.pgn); sans = c.history(); } catch { continue; }
    if (sans.length === 0) continue;
    n++;
    const c = new Chess();
    for (let ply = 0; ply < Math.min(maxPly, sans.length); ply++) {
      const fen = c.fen();
      const key = fenKey(fen);
      let node = nodes.get(key);
      if (!node) { node = { key, fen, ply, moves: [], total: 0 }; nodes.set(key, node); }
      const m = c.move(sans[ply]!);
      const uci = m.from + m.to + (m.promotion ?? "");
      let st = node.moves.find((x) => x.uci === uci);
      if (!st) { st = { uci, san: m.san, count: 0, points: 0, lastAt: g.endedAt }; node.moves.push(st); }
      st.count++;
      st.points += POINTS[g.outcome];
      if (g.endedAt > st.lastAt) st.lastAt = g.endedAt;
      node.total++;
    }
  }
  for (const node of nodes.values()) node.moves.sort((a, b) => b.count - a.count || (a.lastAt < b.lastAt ? 1 : -1));
  return { color, nodes, games: n };
}

export function playUci(fen: string, uci: string): { fen: string; san: string } | null {
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { fen: c.fen(), san: m.san };
  } catch { return null; }
}

/**
 * Positions à faire évaluer par le moteur, les plus jouées d'abord : chaque position où c'est au joueur
 * (meilleur coup + évaluation) et chaque position obtenue après un de ses coups (évaluation).
 */
export function positionsToAnalyse(tree: Tree, doc: RepertoireDoc, limit = 400): string[] {
  const want = new Map<string, number>(); // fen → poids
  for (const node of tree.nodes.values()) {
    if (turnOf(node.fen) !== tree.color) continue;
    const add = (fen: string, w: number) => { if (!doc.evals[fenKey(fen)]) want.set(fen, Math.max(want.get(fen) ?? 0, w)); };
    add(node.fen, node.total + 0.5);
    for (const m of node.moves) { const r = playUci(node.fen, m.uci); if (r) add(r.fen, m.count); }
  }
  return [...want.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([f]) => f);
}

/** Qualité d'un coup du joueur depuis une position, d'après les évaluations en cache. */
export function judge(fen: string, uci: string, doc: RepertoireDoc, color: Color): { mark: MoveMark; loss: number } | null {
  const before = doc.evals[fenKey(fen)];
  const after = playUci(fen, uci);
  const ev = after && doc.evals[fenKey(after.fen)];
  if (!before || !ev) return null;
  const loss = color === "w" ? winPct(before.cp) - winPct(ev.cp) : winPct(ev.cp) - winPct(before.cp);
  return { mark: classify(before.cp, ev.cp, color), loss };
}

/**
 * Crée (ou met à jour) les exercices : une carte par position où le joueur a joué un coup « ? » ou « ?? ».
 * Une position dont le coup de répertoire a déjà été corrigé garde sa carte (et sa progression).
 */
export function syncCards(tree: Tree, doc: RepertoireDoc, now = new Date()): RepertoireDoc {
  const cards = { ...doc.cards };
  for (const node of tree.nodes.values()) {
    if (turnOf(node.fen) !== tree.color) continue;
    const ev = doc.evals[node.key];
    if (!ev?.best) continue;
    // l'erreur la plus répétée dans cette position
    let worst: { m: MoveStat; mark: MoveMark } | null = null;
    for (const m of node.moves) {
      const j = judge(node.fen, m.uci, doc, tree.color);
      if (!j || (j.mark !== "?" && j.mark !== "??")) continue;
      if (!worst || m.count > worst.m.count) worst = { m, mark: j.mark };
    }
    const existing = cards[node.key];
    if (!worst) continue;
    cards[node.key] = existing
      ? { ...existing, played: worst.m.uci, playedSan: worst.m.san, times: worst.m.count, mark: worst.mark, best: ev.best, bestSan: ev.bestSan ?? ev.best }
      : {
          key: node.key, fen: node.fen, color: tree.color, played: worst.m.uci, playedSan: worst.m.san, times: worst.m.count,
          mark: worst.mark, best: ev.best, bestSan: ev.bestSan ?? ev.best, createdAt: now.toISOString(), due: now.toISOString(),
          streak: 0, solved: 0, failed: 0, lastReview: null,
        };
  }
  return { ...doc, cards };
}

export const isDue = (c: Card, now = new Date()) => new Date(c.due) <= now;

/** Enregistre le résultat d'un exercice : bonne réponse → coup de répertoire + prochaine révision plus lointaine. */
export function review(doc: RepertoireDoc, key: string, ok: boolean, answer: { uci: string; san: string } | null, now = new Date()): RepertoireDoc {
  const card = doc.cards[key];
  if (!card) return doc;
  const streak = ok ? card.streak + 1 : 0;
  const days = ok ? INTERVALS_DAYS[Math.min(streak - 1, INTERVALS_DAYS.length - 1)]! : 1;
  const next: Card = {
    ...card, streak, solved: card.solved + (ok ? 1 : 0), failed: card.failed + (ok ? 0 : 1),
    lastReview: now.toISOString(), due: new Date(now.getTime() + days * 86_400_000).toISOString(),
  };
  const choice = answer ?? { uci: card.best, san: card.bestSan };
  return {
    ...doc,
    cards: { ...doc.cards, [key]: next },
    // la bonne réponse (ou, après échec, celle du moteur) devient le coup de répertoire
    choices: { ...doc.choices, [key]: { uci: choice.uci, san: choice.san, learnedAt: now.toISOString() } },
  };
}

/** Coup de répertoire dans une position où c'est au joueur : coup corrigé, sinon le plus joué. */
export function repertoireMove(node: RepNode | undefined, key: string, doc: RepertoireDoc): { uci: string; san: string; learned: boolean } | null {
  const ch = doc.choices[key];
  if (ch) return { uci: ch.uci, san: ch.san, learned: true };
  const m = node?.moves[0];
  return m ? { uci: m.uci, san: m.san, learned: false } : null;
}

/** Ligne lisible d'une suite de SAN depuis le début : « 1.e4 Cf6 2.e5 ». */
export function lineLabel(sans: readonly string[]): string {
  return sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${s}` : s)).join(" ");
}

/** Chemin (SAN depuis la position initiale) menant à chaque position de l'arbre, par les coups les plus joués. */
export function pathsTo(tree: Tree): Map<string, string[]> {
  const paths = new Map<string, string[]>();
  const queue: Array<{ fen: string; sans: string[] }> = [{ fen: START, sans: [] }];
  paths.set(fenKey(START), []);
  while (queue.length) {
    const { fen, sans } = queue.shift()!;
    const node = tree.nodes.get(fenKey(fen));
    if (!node) continue;
    for (const m of node.moves) {
      const r = playUci(fen, m.uci);
      if (!r || paths.has(fenKey(r.fen))) continue;
      const p = [...sans, m.san];
      paths.set(fenKey(r.fen), p);
      queue.push({ fen: r.fen, sans: p });
    }
  }
  return paths;
}

// ─── Export PGN (ChessBase, Lichess, Chessable…) ─────────────────────────────

interface Opt { uci: string; san: string; comment?: string; nag?: string }

/**
 * Répertoire d'une couleur en PGN avec variantes :
 * - à ton trait : ton coup de répertoire (corrigé ou le plus joué), et tes erreurs passées en sous-variantes annotées ;
 * - au trait adverse : toutes les réponses rencontrées, de la plus fréquente à la plus rare.
 */
export function exportPgn(tree: Tree, doc: RepertoireDoc, player: string, date = new Date()): string {
  const color = tree.color;
  const optionsAt = (fen: string): Opt[] => {
    const key = fenKey(fen);
    const node = tree.nodes.get(key);
    if (turnOf(fen) === color) {
      const rep = repertoireMove(node, key, doc);
      if (!rep) return [];
      const n = node?.moves.find((m) => m.uci === rep.uci);
      const main: Opt = { uci: rep.uci, san: rep.san, comment: rep.learned ? (n ? `coup de répertoire (corrigé) - joué ${n.count} fois` : "coup de répertoire (appris à l'entraînement)") : n && n.count > 1 ? `joué ${n.count} fois - ${Math.round((100 * n.points) / n.count)} %` : undefined };
      const errs: Opt[] = (node?.moves ?? []).filter((m) => m.uci !== rep.uci).flatMap((m) => {
        const j = judge(fen, m.uci, doc, color);
        if (!j?.mark) return [];
        return [{ uci: m.uci, san: m.san, nag: j.mark === "??" ? "$4" : j.mark === "?" ? "$2" : "$6", comment: `ton ancienne erreur - jouée ${m.count} fois` }];
      });
      return [main, ...errs];
    }
    return (node?.moves ?? []).map((m) => ({ uci: m.uci, san: m.san, comment: tree.games > 1 ? `${m.count} fois - ton score ${Math.round((100 * m.points) / m.count)} %` : undefined }));
  };

  const num = (ply: number, force: boolean) => (ply % 2 === 0 ? `${ply / 2 + 1}. ` : force ? `${(ply + 1) / 2}... ` : "");
  const tok = (o: Opt, ply: number, force: boolean) =>
    `${num(ply, force)}${o.san}${o.nag ? ` ${o.nag}` : ""}${o.comment ? ` {${o.comment.replace(/[{}]/g, "")}}` : ""}`;

  const walk = (fen: string, ply: number, force: boolean, seen: Set<string>): string => {
    if (ply >= MAX_PLY + 2) return "";
    const key = fenKey(fen);
    if (seen.has(key)) return "";
    const opts = optionsAt(fen);
    if (opts.length === 0) return "";
    const next = new Set(seen).add(key);
    const [main, ...alts] = opts;
    const mainFen = playUci(fen, main!.uci)?.fen;
    let s = tok(main!, ply, force);
    for (const alt of alts) {
      const f = playUci(fen, alt.uci)?.fen;
      const cont = f && !alt.nag ? walk(f, ply + 1, !!alt.comment, next) : ""; // pas de suite après une erreur
      s += ` (${tok(alt, ply, true)}${cont ? ` ${cont}` : ""})`;
    }
    const cont = mainFen ? walk(mainFen, ply + 1, alts.length > 0 || !!main!.comment, next) : "";
    return cont ? `${s} ${cont}` : s;
  };

  const d = date.toISOString().slice(0, 10).replace(/-/g, ".");
  const headers = [
    `[Event "Répertoire ChessAurum - ${color === "w" ? "Blancs" : "Noirs"}"]`,
    `[Site "ChessAurum"]`, `[Date "${d}"]`, `[Round "-"]`,
    `[White "${color === "w" ? player : "Répertoire"}"]`, `[Black "${color === "b" ? player : "Répertoire"}"]`,
    `[Result "*"]`, `[Annotator "ChessAurum - Stockfish 19"]`,
  ].join("\n");
  const body = walk(START, 0, false, new Set());
  return `${headers}\n\n${wrap(`${body}${body ? " " : ""}*`)}\n`;
}

/** Lignes de 80 caractères au plus (recommandation du standard PGN). */
function wrap(text: string, width = 80): string {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(" ")) {
    if (line && line.length + 1 + w.length > width) { out.push(line); line = w; }
    else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out.join("\n");
}

export const drillKey = (repId: string, line: string) => `${repId}|${line}`;

/** Résultat de la révision d'une ligne : réussie sans faute → prochaine révision plus lointaine ; sinon demain. */
export function reviewLine(doc: RepertoireDoc, key: string, ok: boolean, now = new Date(), miss?: number): RepertoireDoc {
  const cur = doc.drills?.[key] ?? { streak: 0, due: now.toISOString(), ok: 0, fail: 0, last: null };
  const streak = ok ? cur.streak + 1 : 0;
  const days = ok ? INTERVALS_DAYS[Math.min(streak - 1, INTERVALS_DAYS.length - 1)]! : 1;
  const next: LineDrill = { streak, ok: cur.ok + (ok ? 1 : 0), fail: cur.fail + (ok ? 0 : 1), last: now.toISOString(), due: new Date(now.getTime() + days * 86_400_000).toISOString(), ...(!ok && miss !== undefined ? { miss } : {}) };
  return { ...doc, drills: { ...(doc.drills ?? {}), [key]: next }, days: addDay(doc.days, now) };
}

/** Ordre de révision : d'abord les lignes à revoir (les ratées en tête, puis la plus en retard), puis les nouvelles. */
export function drillOrder<T extends { key: string }>(lines: readonly T[], doc: RepertoireDoc, now = new Date()): Array<T & { status: "new" | "due" | "later"; dueIn: number }> {
  // les lignes ratées à la dernière révision passent avant les autres révisions
  const failedFirst = (k: string) => { const d = doc.drills?.[k]; return d && d.streak === 0 && d.fail > 0 ? 0 : 1; };
  return lines.map((l) => {
    const d = doc.drills?.[l.key];
    const dueIn = d ? Math.ceil((new Date(d.due).getTime() - now.getTime()) / 86_400_000) : 0;
    return { ...l, status: !d ? "new" as const : dueIn <= 0 ? "due" as const : "later" as const, dueIn };
  }).sort((a, b) => ({ due: 0, new: 1, later: 2 }[a.status] - { due: 0, new: 1, later: 2 }[b.status]) || failedFirst(a.key) - failedFirst(b.key) || a.dueIn - b.dueIn);
}

/**
 * Où reprendre une ligne pour la mémoriser sans rejouer cent fois le même début : on saute le tronc commun avec les
 * lignes déjà travaillées (le site le joue tout seul), mais on reprend toujours avant la dernière erreur de cette ligne.
 * Rend le nombre de demi-coups joués automatiquement (0 = depuis le départ).
 */
export function drillStart(line: { key: string; moves: string }, lines: ReadonlyArray<{ key: string; moves: string }>, doc: RepertoireDoc, color: "w" | "b"): number {
  const sans = line.moves.split(" ");
  let shared = 0;
  for (const o of lines) {
    // une ligne déjà travaillée (même avec des erreurs) rend son début connu… jusqu'à son erreur, qu'on retravaille
    const d = o.key === line.key ? undefined : doc.drills?.[o.key];
    if (!d) continue;
    const os = o.moves.split(" ");
    let k = 0; while (k < sans.length && k < os.length && sans[k] === os[k]) k++;
    const known = d.miss !== undefined ? Math.min(k, d.miss) : k;
    if (known > shared) shared = known;
  }
  const own = doc.drills?.[line.key];
  // ligne prolongée : son ancien parcours est su, on reprend là où elle s'arrêtait
  if (own?.grown !== undefined && own.grown > shared) shared = own.grown;
  const miss = own?.miss;
  let start = miss !== undefined ? Math.min(shared, Math.max(0, miss - 2)) : shared;
  // il faut qu'il reste au moins un de nos coups à jouer
  const lastMine = sans.map((_, i) => i).filter((i) => (i % 2 === 0) === (color === "w")).pop() ?? 0;
  if (start > lastMine) start = lastMine;
  // on démarre toujours sur un coup adverse, qui se rejoue sous nos yeux ; si la ligne se sépare sur un de nos coups, on
  // recule d'un demi-coup pour voir le coup adverse qui le précède
  if (start > 0 && (start % 2 === 0) === (color === "w")) start--;
  return start;
}

/**
 * L'ordre d'étude d'un arbre, comme on travaille un livre : à chaque embranchement, on voit d'abord les sous-lignes
 * (les réponses secondaires, dans l'ordre du fichier), puis on revient au coup principal et on enchaîne jusqu'au
 * prochain embranchement. `path` : les numéros des coups choisis à chaque nœud (0 = coup principal).
 */
export function compareStudyOrder(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    const x = a[i] === 0 ? Infinity : a[i]!, y = b[i] === 0 ? Infinity : b[i]!;
    return x - y;
  }
  return a.length - b.length;
}

/** Les lignes nouvelles d'une séance : les plus importantes d'abord (rang le plus bas), puis dans l'ordre d'étude. */
export function pickNewLines<T extends { key: string; path: readonly number[] }>(fresh: readonly T[], n: number, rank?: ReadonlyMap<string, number>): T[] {
  return [...fresh].sort((a, b) => (rank?.get(a.key) ?? 0) - (rank?.get(b.key) ?? 0) || compareStudyOrder(a.path, b.path)).slice(0, n);
}

export const mistakeKey = (courseId: string, before: readonly string[] | string) => `${courseId}|${typeof before === "string" ? before : before.join(" ")}`;

/**
 * Ajoute les erreurs trouvées dans tes parties (une carte par position, à revoir tout de suite) et met à jour celles qui
 * existent (nombre de parties, coup joué) sans toucher à leur progression. Rend le même document si rien ne change.
 */
export function syncMistakes(doc: RepertoireDoc, courseId: string, found: ReadonlyArray<{ before: readonly string[]; played: string; expected: readonly string[]; times: number }>, now = new Date()): RepertoireDoc {
  let changed = false;
  const all = { ...(doc.mistakes ?? {}) };
  for (const f of found) {
    const key = mistakeKey(courseId, f.before);
    const cur = all[key];
    const expected = [...f.expected];
    if (cur) {
      if (cur.times !== f.times || cur.played !== f.played || cur.expected.join() !== expected.join()) { all[key] = { ...cur, times: f.times, played: f.played, expected }; changed = true; }
      continue;
    }
    all[key] = { before: f.before.join(" "), played: f.played, expected, times: f.times, streak: 0, due: now.toISOString(), ok: 0, fail: 0, last: null, created: now.toISOString() };
    changed = true;
  }
  return changed ? { ...doc, mistakes: all } : doc;
}

/** Résultat d'un exercice d'erreur : trouvée → elle revient plus tard (1, 3, 7, 21, 60 jours) ; ratée → demain. */
export function reviewMistake(doc: RepertoireDoc, key: string, ok: boolean, now = new Date()): RepertoireDoc {
  const cur = doc.mistakes?.[key];
  if (!cur) return doc;
  const streak = ok ? cur.streak + 1 : 0;
  const days = ok ? INTERVALS_DAYS[Math.min(streak - 1, INTERVALS_DAYS.length - 1)]! : 1;
  const next: MistakeCard = { ...cur, streak, ok: cur.ok + (ok ? 1 : 0), fail: cur.fail + (ok ? 0 : 1), last: now.toISOString(), due: new Date(now.getTime() + days * 86_400_000).toISOString() };
  return { ...doc, mistakes: { ...(doc.mistakes ?? {}), [key]: next }, days: addDay(doc.days, now) };
}

/** Les erreurs d'un cours : à revoir (les plus en retard et les plus fréquentes d'abord), en attente, maîtrisées. */
export function mistakesOf(doc: RepertoireDoc, courseId: string, now = new Date()) {
  const own = Object.entries(doc.mistakes ?? {}).filter(([k]) => k.startsWith(`${courseId}|`)).map(([key, c]) => ({ key, ...c }));
  const t = now.getTime();
  const due = own.filter((c) => Date.parse(c.due) <= t).sort((a, b) => a.streak - b.streak || b.times - a.times || Date.parse(a.due) - Date.parse(b.due));
  const later = own.filter((c) => Date.parse(c.due) > t).sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
  return { all: own, due, later, mastered: own.filter((c) => c.streak >= MISTAKE_MASTERED).length };
}

/**
 * Quand un cours est approfondi, ses lignes s'allongent et changent de clé (« <id>:<coups> ») : la progression d'une
 * ancienne ligne passe à la ou les lignes qui la prolongent, avec la même date de révision. Le début est su ; la suite
 * sera lue puis jouée à la prochaine révision. Rend le même document si rien ne change.
 */
export function migrateGrown(doc: RepertoireDoc, courseId: string, lines: ReadonlyArray<{ key: string; moves: string }>): RepertoireDoc {
  const drills = doc.drills ?? {};
  const keys = new Set(lines.map((l) => l.key));
  let out: Record<string, LineDrill> | null = null;
  for (const [k, d] of Object.entries(drills)) {
    if (!k.startsWith(`${courseId}:`) || keys.has(k)) continue;
    const moves = k.slice(courseId.length + 1);
    const longer = lines.filter((l) => l.moves.startsWith(moves + " ") && !drills[l.key] && !out?.[l.key]);
    // l'inverse : la ligne a été raccourcie (fichier arrêté à un coup donné) ; sa progression passe à la ligne courte
    const shorter = longer.length ? [] : lines.filter((l) => moves.startsWith(l.moves + " ") && !drills[l.key] && !out?.[l.key]);
    if (!longer.length && !shorter.length) continue;
    out ??= { ...drills };
    const plies = moves.split(" ").length;
    for (const l of longer) out[l.key] = { ...d, grown: d.grown !== undefined ? Math.min(d.grown, plies) : plies };
    for (const l of shorter.slice(0, 1)) {
      const n = l.moves.split(" ").length;
      const { grown: _g, miss, ...rest } = d;
      out[l.key] = { ...rest, ...(miss !== undefined && miss < n ? { miss } : {}), ...(d.grown !== undefined && d.grown < n ? { grown: d.grown } : {}) };
    }
    delete out[k];
  }
  return out ? { ...doc, drills: out } : doc;
}

/** Lignes apprises, lignes à revoir et erreurs de parties à corriger pour un cours ou un fichier (clés « <id>:… », « <id>|… »). */
export function progressOf(doc: RepertoireDoc | null, id: string, now = Date.now()) {
  let learned = 0, due = 0, mistakes = 0;
  for (const [k, d] of Object.entries(doc?.drills ?? {})) {
    if (!k.startsWith(`${id}:`)) continue;
    if (d.streak > 0) learned++;
    if (Date.parse(d.due) <= now) due++;
  }
  for (const [k, m] of Object.entries(doc?.mistakes ?? {})) if (k.startsWith(`${id}|`) && Date.parse(m.due) <= now) mistakes++;
  return { learned, due, mistakes };
}

/**
 * Une erreur à l'entraînement : la position devient une carte « Tes erreurs » à revoir tout de suite (puis les jours
 * suivants), comme celles tirées de tes parties. `played` vide : tu as demandé le coup (« Je ne sais plus »).
 */
export function recordDrillMistake(doc: RepertoireDoc, courseId: string, before: readonly string[], played: string, expected: string, now = new Date()): RepertoireDoc {
  const key = `${courseId}|drill|${before.join(" ")}`;
  const cur = doc.mistakes?.[key];
  const card: MistakeCard = cur
    ? { ...cur, played: played || cur.played, expected: [expected], times: cur.times + 1, streak: 0, due: now.toISOString(), fail: cur.fail + 1, last: now.toISOString() }
    : { before: before.join(" "), played, expected: [expected], times: 1, src: "drill", streak: 0, due: now.toISOString(), ok: 0, fail: 1, last: now.toISOString(), created: now.toISOString() };
  return { ...doc, mistakes: { ...(doc.mistakes ?? {}), [key]: card } };
}

/** La date du jour en heure locale (AAAA-MM-JJ). */
export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Ajoute le jour à la liste des jours d'entraînement (les 120 derniers). */
export function addDay(days: readonly string[] | undefined, now = new Date()): string[] {
  const t = dayOf(now);
  const list = days ?? [];
  return list[list.length - 1] === t ? [...list] : [...list.filter((x) => x !== t), t].slice(-120);
}
/**
 * Ta série : les jours d'affilée où tu t'es entraîné, jusqu'à aujourd'hui (ou hier, si tu ne t'es pas encore entraîné
 * aujourd'hui : la série tient jusqu'à ce soir). `today` : déjà fait aujourd'hui.
 */
export function streakOf(doc: RepertoireDoc | null, now = new Date()): { days: number; today: boolean } {
  const set = new Set(doc?.days ?? []);
  const today = set.has(dayOf(now));
  const d = new Date(now);
  if (!today) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(dayOf(d))) { n++; d.setDate(d.getDate() - 1); }
  return { days: n, today };
}
/** Ce que tu as travaillé aujourd'hui : lignes revues et erreurs corrigées. */
export function todayOf(doc: RepertoireDoc | null, now = new Date()): { lines: number; errors: number } {
  const t = dayOf(now);
  const isToday = (iso: string | null | undefined) => !!iso && dayOf(new Date(iso)) === t;
  return {
    lines: Object.values(doc?.drills ?? {}).filter((d) => isToday(d.last)).length,
    errors: Object.values(doc?.mistakes ?? {}).filter((m) => isToday(m.last) && m.streak > 0).length,
  };
}
