import { Chess } from "chess.js";
import { INTERVALS_DAYS, addDay, bumpLog, type RepertoireDoc } from "./repertoire";

/**
 * Tactique : les positions de TES parties (jouées sur le site) où tu as fauté. Chacune devient un exercice « trouve le
 * coup » : la position juste avant ta faute, le ou les bons coups (vérifiés par Stockfish), et la suite qui montre
 * pourquoi. Elles reviennent en répétition espacée jusqu'à ce que le bon réflexe soit acquis.
 */
export interface TacticCard {
  /** partie et demi-coup de la faute (la position est celle d'avant ce coup) */
  game: string;
  ply: number;
  fen: string;
  color: "w" | "b";
  /** dernier coup de l'adversaire (uci), pour le surligner */
  last: string | null;
  /** ton coup dans la partie (SAN) */
  played: string;
  /** les bons coups (SAN), le meilleur d'abord : tous ceux qui gardent presque autant de chances */
  best: string[];
  /** la suite du meilleur coup (SAN, à partir de la position) */
  line: string[];
  /** tes chances de gain (0–100) avant la faute et après ton coup */
  before: number;
  after: number;
  /** mat en N avec le bon coup */
  mate?: number;
  opp: string;
  date: string;
  streak: number; due: string; ok: number; fail: number; seen: string | null; created: string;
}
export const TACTIC_MASTERED = 3;
export const TACTIC_MAX = 300;
export const tacticKey = (game: string, ply: number) => `${game}:${ply}`;

/** Chances de gain (0–100) d'une évaluation en centipions, du point de vue des Blancs (même formule que Lichess). */
export const winOf = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cp)))) - 1);

/**
 * Les fautes d'une partie, d'après une évaluation rapide de chaque position (cps[i] : après i demi-coups, point de vue
 * des Blancs) : tes coups qui font perdre au moins `minLoss` points de chances de gain, hors ouverture et hors parties
 * déjà jouées d'avance. Les plus grosses d'abord, `max` au plus.
 */
export function findMistakes(cps: readonly number[], color: "w" | "b", opts: { minLoss?: number; skipPlies?: number; max?: number } = {}): Array<{ ply: number; before: number; after: number; loss: number }> {
  const minLoss = opts.minLoss ?? 18, skip = opts.skipPlies ?? 4, max = opts.max ?? 4;
  const mine = (cp: number) => (color === "w" ? winOf(cp) : 100 - winOf(cp));
  const out: Array<{ ply: number; before: number; after: number; loss: number }> = [];
  for (let ply = 1; ply + 1 < cps.length; ply++) {
    const mover = ply % 2 === 0 ? "w" : "b";
    if (mover !== color) continue;
    const before = mine(cps[ply]!), after = mine(cps[ply + 1]!);
    const loss = before - after;
    // dans les tout premiers coups, seulement les vraies gaffes (mat, pièce perdue)
    if (ply < skip && loss < 30) continue;
    // déjà perdu, ou encore largement gagnant après le coup : pas un exercice utile
    if (loss < minLoss || before < 8 || after > 90) continue;
    out.push({ ply, before, after, loss });
  }
  return out.sort((a, b) => b.loss - a.loss).slice(0, max).sort((a, b) => a.ply - b.ply);
}

/**
 * Les bons coups d'après l'analyse MultiPV de la position (lignes triées, la meilleure d'abord ; `win` : tes chances
 * après le coup) : le meilleur, et ceux qui en restent à `tolerance` points près. Le coup joué n'en fait jamais partie.
 */
export function acceptedMoves(lines: ReadonlyArray<{ san: string; win: number }>, played: string, tolerance = 6): string[] {
  if (!lines.length) return [];
  const top = lines[0]!.win;
  return lines.filter((l) => l.san !== played && top - l.win <= tolerance).map((l) => l.san);
}

/** Résultat d'un exercice : trouvé du premier coup → il revient plus tard (1, 3, 7, 21, 60 jours) ; raté → demain. */
export function reviewTactic(doc: RepertoireDoc, key: string, ok: boolean, now = new Date()): RepertoireDoc {
  const cur = doc.tactics?.[key];
  if (!cur) return doc;
  const streak = ok ? cur.streak + 1 : 0;
  const days = ok ? INTERVALS_DAYS[Math.min(streak - 1, INTERVALS_DAYS.length - 1)]! : 1;
  const next: TacticCard = { ...cur, streak, ok: cur.ok + (ok ? 1 : 0), fail: cur.fail + (ok ? 0 : 1), seen: now.toISOString(), due: new Date(now.getTime() + days * 86_400_000).toISOString() };
  return { ...doc, tactics: { ...(doc.tactics ?? {}), [key]: next }, days: addDay(doc.days, now), log: bumpLog(doc.log, now, ok ? { f: 1 } : { e: 1 }) };
}

/** Ajoute les exercices trouvés dans une partie (sans toucher à ceux qui existent) et note la partie comme analysée. */
export function addTactics(doc: RepertoireDoc, gameId: string, cards: readonly Omit<TacticCard, "streak" | "due" | "ok" | "fail" | "seen" | "created">[], now = new Date()): RepertoireDoc {
  const tactics = { ...(doc.tactics ?? {}) };
  for (const c of cards) {
    const k = tacticKey(c.game, c.ply);
    if (!tactics[k]) tactics[k] = { ...c, streak: 0, due: now.toISOString(), ok: 0, fail: 0, seen: null, created: now.toISOString() };
  }
  // au plus TACTIC_MAX exercices (la progression a une taille limitée) : on retire d'abord les plus anciens maîtrisés
  const keys = Object.keys(tactics);
  if (keys.length > TACTIC_MAX) {
    const order = keys.sort((a, b) => Number(tactics[b]!.streak >= TACTIC_MASTERED) - Number(tactics[a]!.streak >= TACTIC_MASTERED) || tactics[a]!.date.localeCompare(tactics[b]!.date));
    for (const k of order.slice(0, keys.length - TACTIC_MAX)) delete tactics[k];
  }
  const scanned = [...(doc.tscan ?? []).filter((g) => g !== gameId), gameId].slice(-600);
  return { ...doc, tactics, tscan: scanned };
}

/** Les exercices : à revoir maintenant (les plus récents d'abord), en attente, maîtrisés. */
export function tacticsOf(doc: RepertoireDoc | null, now = Date.now()) {
  // les finales gâchées (« :fin ») ont leur propre entraînement
  const all = Object.entries(doc?.tactics ?? {}).filter(([, c]) => (c as { kind?: string }).kind !== "endgame").map(([key, c]) => ({ key, ...c }));
  const due = all.filter((c) => Date.parse(c.due) <= now).sort((a, b) => a.streak - b.streak || b.date.localeCompare(a.date) || a.ply - b.ply);
  return { all, due, mastered: all.filter((c) => c.streak >= TACTIC_MASTERED).length };
}

// ——— thèmes tactiques ———
const VAL: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const THEMES = ["Mat", "Fourchette", "Clouage", "Pièce en prise", "Gain de matériel", "Promotion", "Attaque du roi", "Défense"] as const;
export type Theme = (typeof THEMES)[number];

/** Matériel (sans le roi) du camp `c`. */
function material(ch: Chess, c: "w" | "b"): number {
  let n = 0;
  for (const row of ch.board()) for (const sq of row) if (sq && sq.color === c && sq.type !== "k") n += VAL[sq.type]!;
  return n;
}

/**
 * Le thème de l'exercice, d'après la position et la suite du bon coup : mat, fourchette, clouage, pièce en prise, gain
 * de matériel, promotion, attaque du roi, ou défense (le bon coup sauve la position). Le premier est le principal.
 */
export function tacticThemes(c: Pick<TacticCard, "fen" | "line" | "best" | "mate" | "before" | "color">): Theme[] {
  const out: Theme[] = [];
  const me = c.color, them = me === "w" ? "b" : "w";
  if (c.mate) out.push("Mat");
  let ch: Chess;
  try { ch = new Chess(c.fen); } catch { return out.length ? out : ["Défense"]; }
  const first = c.line[0] && c.best.includes(c.line[0]) ? c.line[0] : c.best[0];
  if (!first) return out.length ? out : ["Défense"];
  const mat0 = material(ch, me) - material(ch, them);
  let mv;
  try { mv = ch.move(first); } catch { return out.length ? out : ["Défense"]; }
  // pièce en prise : on prend une pièce non défendue, ou plus forte que celle qui prend
  if (mv.captured) {
    const defended = ch.attackers(mv.to, them).length > 0;
    if (!defended || VAL[mv.captured]! > VAL[mv.piece]!) out.push("Pièce en prise");
  }
  if (mv.promotion) out.push("Promotion");
  // fourchette : la pièce jouée attaque au moins deux cibles de valeur (roi compris) qu'elle peut gagner
  {
    const targets = [];
    for (const row of ch.board()) for (const sq of row) {
      if (!sq || sq.color !== them || sq.type === "p") continue;
      if (!ch.attackers(sq.square, me).includes(mv.to)) continue;
      const defended = ch.attackers(sq.square, them).length > 0;
      if (sq.type === "k" || VAL[sq.type]! > VAL[mv.piece]! || !defended) targets.push(sq.square);
    }
    if (targets.length >= 2) out.push("Fourchette");
  }
  // clouage : une pièce adverse ne peut plus bouger sans découvrir son roi (ou sa dame) sur une ligne de la pièce jouée
  if ("brq".includes(mv.piece)) {
    for (const row of ch.board()) for (const sq of row) {
      if (!sq || sq.color !== them || sq.type === "k" || out.includes("Clouage")) continue;
      const probe = new Chess(ch.fen());
      probe.remove(sq.square);
      for (const r2 of probe.board()) for (const t of r2) {
        if (!t || t.color !== them || (t.type !== "k" && t.type !== "q") || t.square === sq.square) continue;
        if (probe.attackers(t.square, me).includes(mv.to) && !ch.attackers(t.square, me).includes(mv.to)) out.push("Clouage");
      }
    }
  }
  // la suite : gain de matériel, attaque du roi
  const rest = new Chess(c.fen);
  let checks = 0;
  for (const san of c.line.slice(0, 6)) {
    let m; try { m = rest.move(san); } catch { break; }
    if (m.color === me && rest.inCheck()) checks++;
  }
  const gain = material(rest, me) - material(rest, them) - mat0;
  if (gain >= 2 && !out.includes("Pièce en prise") && !out.includes("Fourchette")) out.push("Gain de matériel");
  if (checks >= 2 && !out.includes("Mat")) out.push("Attaque du roi");
  // rien de tout ça : le bon coup est un coup de défense (il sauve ce que ton coup a perdu)
  if (!out.length) out.push(c.before >= 35 && gain < 2 ? "Défense" : "Gain de matériel");
  return out;
}

/** Tes points faibles : par thème, le nombre d'exercices et combien sont encore ratés ou pas maîtrisés. */
export function weakThemes(cards: ReadonlyArray<TacticCard>): Array<{ theme: Theme; total: number; missed: number; mastered: number }> {
  const m = new Map<Theme, { total: number; missed: number; mastered: number }>();
  for (const c of cards) {
    const th = tacticThemes(c)[0]!;
    const e = m.get(th) ?? { total: 0, missed: 0, mastered: 0 };
    e.total++;
    if (c.streak >= TACTIC_MASTERED) e.mastered++; else e.missed++;
    m.set(th, e);
  }
  return [...m.entries()].map(([theme, e]) => ({ theme, ...e })).sort((a, b) => b.missed - a.missed || b.total - a.total);
}
