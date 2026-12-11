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
  for (let ply = skip; ply + 1 < cps.length; ply++) {
    const mover = ply % 2 === 0 ? "w" : "b";
    if (mover !== color) continue;
    const before = mine(cps[ply]!), after = mine(cps[ply + 1]!);
    const loss = before - after;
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
  const all = Object.entries(doc?.tactics ?? {}).map(([key, c]) => ({ key, ...c }));
  const due = all.filter((c) => Date.parse(c.due) <= now).sort((a, b) => a.streak - b.streak || b.date.localeCompare(a.date) || a.ply - b.ply);
  return { all, due, mastered: all.filter((c) => c.streak >= TACTIC_MASTERED).length };
}
