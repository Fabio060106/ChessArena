import type { Color, MoveAnalysis } from "@chessarena/shared";

/**
 * Règle anti-triche v3 — le tricheur PARTIEL.
 *
 * La règle v2 n'attrape que le jeu quasi parfait sur 3 parties. Un tricheur qui ne consulte
 * le moteur que sur quelques coups clés passe dessous. La v3 regarde où il est fort :
 *
 *   • coups ORDINAIRES : plusieurs bons coups, ou un coup évident ;
 *   • coups DIFFICILES : position critique (un seul coup tient) ou coup profond (le moteur ne
 *     le trouve qu'en cherchant loin).
 *
 * Chez un humain honnête, la réussite sur les coups difficiles suit son niveau sur les coups
 * ordinaires (relation ajustée sur des joueurs honnêtes de 1100 à l'élite mondiale). Deux tests,
 * sur les dernières parties cumulées :
 *
 *   A. DISCORDANCE — trop fort sur les coups difficiles pour son niveau sur les coups ordinaires
 *      (le tricheur sélectif). Le niveau ordinaire est pris à la borne haute de son intervalle
 *      de confiance : le doute profite au joueur.
 *   B. PLAFOND — réussite sur les coups difficiles au-dessus de ce que montrent les meilleurs
 *      joueurs honnêtes de son Elo (le tricheur fréquent, fort partout).
 *
 * Chaque test donne un score z (écarts-types au-dessus de l'attendu), avec une marge pour les
 * différences entre joueurs (τ). Le score retenu est le plus grand des deux.
 * Seuils fixés par le banc d'essai (services/analysis/scripts/simulate.ts) : voir DEFAULT_V3.
 * Rien n'est sanctionné automatiquement : WATCH ouvre un dossier, HOLD gèle les retraits
 * jusqu'à la décision d'un humain.
 */
export interface MoveClasses {
  /** coups ordinaires : joués / meilleur coup trouvé */
  nOrd: number; kOrd: number;
  /** positions critiques (un seul coup tient) */
  nCrit: number; kCrit: number;
  /** coups profonds qui ne sont pas des positions critiques */
  nDeep: number; kDeep: number;
}

export const EMPTY_CLASSES: MoveClasses = { nOrd: 0, kOrd: 0, nCrit: 0, kCrit: 0, nDeep: 0, kDeep: 0 };

/** Classement des coups retenus d'un joueur (analyse MultiPV 2 obligatoire ; sinon null). */
export function moveClasses(moves: readonly MoveAnalysis[], color: Color): MoveClasses | null {
  if (!moves.some((m) => m.gapCp !== undefined)) return null;
  const c = { ...EMPTY_CLASSES };
  for (const m of moves) {
    if (m.color !== color || !m.included || m.gapCp === undefined || m.gapCp === null) continue;
    const hit = m.matched ? 1 : 0;
    if (m.critical) { c.nCrit++; c.kCrit += hit; }
    else if (m.deep) { c.nDeep++; c.kDeep += hit; }
    else { c.nOrd++; c.kOrd += hit; }
  }
  return c;
}

export function addClasses(a: MoveClasses, b: MoveClasses): MoveClasses {
  return { nOrd: a.nOrd + b.nOrd, kOrd: a.kOrd + b.kOrd, nCrit: a.nCrit + b.nCrit, kCrit: a.kCrit + b.kCrit, nDeep: a.nDeep + b.nDeep, kDeep: a.kDeep + b.kDeep };
}

/** logit(p) = a + b · logit(niveau ordinaire) */
export interface Curve { a: number; b: number }

export interface V3Config {
  /** nombre de parties cumulées (les plus récentes) */
  window: number;
  /** profondeur minimale des analyses retenues */
  minDepth: number;
  /** minimum de coups pour juger */
  minOrd: number;
  minHard: number;
  /** relation honnête, par classe de coups difficiles */
  crit: Curve;
  deep: Curve;
  /** marge pour les différences entre joueurs honnêtes (en proportion), par classe */
  tauCrit: number;
  tauDeep: number;
  /** z utilisé pour la borne haute du niveau ordinaire (le doute profite au joueur) */
  ordUpperZ: number;
  /** minimum de coups d'une classe pour la tester seule */
  minClass: number;
  /** deux classes testées séparément : marge retirée au plus grand des deux z (correction de tests multiples) */
  multiTestMargin: number;
  /** plafond honnête (meilleurs joueurs observés), par classe ; appliqué sous `ceilingMaxRating` Elo */
  ceilOrd: number;
  ceilCrit: number;
  ceilDeep: number;
  tauOrd: number;
  ceilingMaxRating: number;
  /** minimum de coups difficiles pour le test de plafond (le tricheur complet gagne vite : peu de coups) */
  ceilingMinHard: number;
  watchZ: number;
  holdZ: number;
  /** gel des retraits seulement avec au moins autant de coups jugés (toutes classes) */
  holdMinMoves: number;
}

export const V3_RULE_VERSION = "2026.12-v3";

/** Valeurs calibrées sur le banc d'essai (voir docs/ANTITRICHE.md). */
export const DEFAULT_V3: V3Config = {
  window: 20,
  minDepth: 14,
  minOrd: 40,
  minHard: 8,
  crit: { a: 2.48, b: 2.29 },
  deep: { a: -0.38, b: 0.88 },
  tauCrit: 0.06,
  tauDeep: 0.08,
  ordUpperZ: 1,
  minClass: 8,
  multiTestMargin: 0.3,
  ceilOrd: 0.55,
  ceilCrit: 0.92,
  ceilDeep: 0.55,
  tauOrd: 0.03,
  ceilingMaxRating: 2000,
  ceilingMinHard: 10,
  watchZ: 3,
  holdZ: 4.5,
  holdMinMoves: 60,
};

const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const clip = (p: number) => Math.min(0.98, Math.max(0.02, p));

export interface V3Game {
  gameId: string;
  rating: number;
  depth: number;
  classes: MoveClasses | null;
}

export interface V3Outcome {
  verdict: "CLEAN" | "WATCH" | "HOLD";
  score: number;
  zDiscordance: number | null;
  zCeiling: number | null;
  reasons: string[];
  windowGameIds: string[];
  totals: MoveClasses;
  /** taux attendus d'un honnête de ce niveau ordinaire */
  expected: { crit: number; deep: number } | null;
}

/** Niveau ordinaire, pris à la borne haute de son intervalle de confiance. */
export function ordinaryUpper(nOrd: number, kOrd: number, cfg: V3Config = DEFAULT_V3): number {
  const r = (kOrd + 1) / (nOrd + 2);
  return clip(r + cfg.ordUpperZ * Math.sqrt((r * (1 - r)) / Math.max(1, nOrd)));
}

/** z d'un nombre de réussites face à un taux attendu, avec marge τ pour les différences entre joueurs. */
export function zAbove(k: number, n: number, p: number, tau: number): number {
  const v = n * p * (1 - p) + (n * tau) ** 2;
  return v > 0 ? (k - n * p) / Math.sqrt(v) : 0;
}

/** z des réussites sur coups difficiles face à des taux attendus par classe, avec marges τ. */
export function zHard(t: MoveClasses, pCrit: number, pDeep: number, cfg: V3Config = DEFAULT_V3): number {
  const e = t.nCrit * pCrit + t.nDeep * pDeep;
  const v = t.nCrit * pCrit * (1 - pCrit) + t.nDeep * pDeep * (1 - pDeep) + (t.nCrit * cfg.tauCrit) ** 2 + (t.nDeep * cfg.tauDeep) ** 2;
  return v > 0 ? (t.kCrit + t.kDeep - e) / Math.sqrt(v) : 0;
}

/** z au-dessus du plafond honnête, sur les trois classes de coups. */
export function zCeiling(t: MoveClasses, cfg: V3Config = DEFAULT_V3): number {
  const parts: Array<[number, number, number, number]> = [
    [t.nOrd, t.kOrd, cfg.ceilOrd, cfg.tauOrd], [t.nCrit, t.kCrit, cfg.ceilCrit, cfg.tauCrit], [t.nDeep, t.kDeep, cfg.ceilDeep, cfg.tauDeep],
  ];
  let k = 0, e = 0, v = 0;
  for (const [n, hit, p, tau] of parts) { k += hit; e += n * p; v += n * p * (1 - p) + (n * tau) ** 2; }
  return v > 0 ? (k - e) / Math.sqrt(v) : 0;
}

export function expectedRates(t: MoveClasses, cfg: V3Config = DEFAULT_V3): { crit: number; deep: number } {
  const x = logit(ordinaryUpper(t.nOrd, t.kOrd, cfg));
  return { crit: sigmoid(cfg.crit.a + cfg.crit.b * x), deep: sigmoid(cfg.deep.a + cfg.deep.b * x) };
}

const pct = (k: number, n: number) => (n ? `${Math.round((100 * k) / n)} %` : "—");

export function evaluateV3(historyChrono: readonly V3Game[], cfg: V3Config = DEFAULT_V3): V3Outcome {
  const usable = historyChrono.filter((g) => g.classes && g.depth >= cfg.minDepth);
  const window = usable.slice(-cfg.window);
  const totals = window.reduce((acc, g) => addClasses(acc, g.classes!), { ...EMPTY_CLASSES });
  const ids = window.map((g) => g.gameId);
  const nHard = totals.nCrit + totals.nDeep;
  const base: V3Outcome = { verdict: "CLEAN", score: 0, zDiscordance: null, zCeiling: null, reasons: [], windowGameIds: ids, totals, expected: null };
  if (totals.nOrd < cfg.minOrd || nHard < Math.min(cfg.minHard, cfg.ceilingMinHard)) return { ...base, reasons: ["v3 : échantillon insuffisant"] };

  const expected = expectedRates(totals, cfg);
  // discordance : chaque classe de coups difficiles testée séparément (un tricheur sélectif peut
  // briller sur les positions critiques sans jouer de coups profonds, et inversement)
  const zCrit = totals.nCrit >= cfg.minClass ? zAbove(totals.kCrit, totals.nCrit, expected.crit, cfg.tauCrit) : null;
  const zDeepOnly = totals.nDeep >= cfg.minClass ? zAbove(totals.kDeep, totals.nDeep, expected.deep, cfg.tauDeep) : null;
  const zs = [zCrit, zDeepOnly].filter((z): z is number => z !== null);
  const zD = zs.length ? Math.max(...zs) - cfg.multiTestMargin : null;
  const rating = window.at(-1)!.rating;
  const zC = rating < cfg.ceilingMaxRating && nHard >= cfg.ceilingMinHard ? zCeiling(totals, cfg) : null;
  const score = Math.max(zD ?? -Infinity, zC ?? -Infinity);
  if (!Number.isFinite(score)) return { ...base, reasons: ["v3 : échantillon insuffisant"] };
  const reasons: string[] = [];
  const detail = `positions critiques ${totals.kCrit}/${totals.nCrit} (${pct(totals.kCrit, totals.nCrit)}), coups profonds ${totals.kDeep}/${totals.nDeep} (${pct(totals.kDeep, totals.nDeep)}), pour ${pct(totals.kOrd, totals.nOrd)} de meilleurs coups sur les coups ordinaires, sur ${window.length} parties`;
  if (zD !== null && zD >= cfg.watchZ) reasons.push(`v3 discordance (z ${zD.toFixed(1)}${zCrit !== null && zDeepOnly !== null ? `, positions critiques ${zCrit.toFixed(1)}, coups profonds ${zDeepOnly.toFixed(1)}` : ""}) : ${detail} ; un honnête de ce niveau en trouverait environ ${Math.round(expected.crit * 100)} % et ${Math.round(expected.deep * 100)} %`);
  if (zC !== null && zC >= cfg.watchZ) reasons.push(`v3 plafond (z ${zC.toFixed(1)}) : ${detail} ; au-dessus des meilleurs joueurs honnêtes observés (${Math.round(cfg.ceilOrd * 100)} % de meilleurs coups ordinaires, ${Math.round(cfg.ceilCrit * 100)} % des critiques, ${Math.round(cfg.ceilDeep * 100)} % des profonds)`);
  const moves = totals.nOrd + nHard;
  const verdict = score >= cfg.holdZ && moves >= cfg.holdMinMoves ? "HOLD" : score >= cfg.watchZ ? "WATCH" : "CLEAN";
  return { verdict, score, zDiscordance: zD, zCeiling: zC, reasons, windowGameIds: ids, totals, expected };
}
