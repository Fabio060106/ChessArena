import { isEndgameCard, isEndgameFen, type EndgameCard } from "./endgames";
import type { ChapterId } from "./finales";
import { tacticThemes, type TacticCard, type Theme } from "./tactics";

/**
 * Le diagnostic : d'où viennent les points que tu laisses filer, d'après les fautes relevées par Stockfish dans tes
 * parties. Chaque faute « coûte » la baisse de tes chances de gain qu'elle a causée (20 % de chances en moins =
 * 0,2 point). On regroupe par domaine, on classe, et chaque domaine a son ordonnance.
 */

export type Area = "ouverture" | "tactique" | "finale" | "conversion";
export type EndgameKind = "pions" | "tours" | "mineures" | "dames" | "mixtes";

export interface Leak {
  /** identifiant stable du domaine : « finale:tours », « tactique:Fourchette »… */
  key: string;
  area: Area;
  label: string;
  /** le conseil en une phrase */
  advice: string;
  /** points (espérance) laissés filer dans la fenêtre */
  points: number;
  /** parties concernées dans la fenêtre */
  games: number;
  /** les positions de tes parties, de la plus récente à la plus ancienne */
  cards: Array<TacticCard & { key: string }>;
  /** chapitre de la Culture des finales qui va avec */
  chapter?: ChapterId;
  /** même mesure sur la fenêtre précédente (null : pas assez de parties pour comparer) */
  before: number | null;
}

/** Nature d'une finale d'après le matériel. */
export function endgameKind(fen: string): EndgameKind {
  const board = fen.split(" ")[0] ?? "";
  const n = (re: RegExp) => (board.match(re) ?? []).length;
  const q = n(/[qQ]/g), r = n(/[rR]/g), minor = n(/[bBnN]/g);
  if (q && !r && !minor) return "dames";
  if (!q && !r && !minor) return "pions";
  if (!q && r && !minor) return "tours";
  if (!q && !r && minor) return "mineures";
  return "mixtes";
}

const KIND_LABEL: Record<EndgameKind, string> = { pions: "de pions", tours: "de tours", mineures: "de pièces mineures", dames: "de dames", mixtes: "mixtes" };
const KIND_CHAPTER: Partial<Record<EndgameKind, ChapterId>> = { pions: "pions", tours: "tours", mineures: "mineures", dames: "dames" };

const THEME_LABEL: Record<Theme, [string, string]> = {
  "Mat": ["Mats que tu n'as pas vus", "Avant chaque coup, regarde les échecs : les tiens d'abord."],
  "Fourchette": ["Fourchettes non vues", "Cherche les cases d'où une pièce attaque deux cibles à la fois."],
  "Clouage": ["Clouages non vus", "Repère les pièces alignées avec leur roi ou leur dame."],
  "Pièce en prise": ["Matériel offert que tu n'as pas pris", "Avant de jouer, vérifie ce qui est en prise des deux côtés."],
  "Gain de matériel": ["Gains de matériel manqués", "Compte les attaquants et les défenseurs de chaque pièce adverse."],
  "Promotion": ["Promotions manquées", "Un pion passé avancé vaut souvent une pièce : calcule sa course."],
  "Attaque du roi": ["Attaques sur le roi manquées", "Quand le roi adverse est exposé, les coups forcés d'abord."],
  "Défense": ["Menaces adverses non vues", "Avant ton coup, demande-toi ce que l'adversaire veut faire."],
};

type Keyed = TacticCard & { key: string };

/** Le domaine d'une faute. Les 10 premiers coups comptent pour l'ouverture. */
export function classify(c: TacticCard): Pick<Leak, "key" | "area" | "label" | "advice" | "chapter"> {
  if (isEndgameCard(c)) {
    const k = endgameKind(c.fen);
    return { key: `conversion:${k}`, area: "conversion", label: `Finales ${KIND_LABEL[k]} gagnantes non converties`, advice: "Tu étais gagnant : rejoue ces finales contre le moteur jusqu'à les gagner, et apprends la technique.", ...(KIND_CHAPTER[k] ? { chapter: KIND_CHAPTER[k] } : {}) };
  }
  if (isEndgameFen(c.fen)) {
    const k = endgameKind(c.fen);
    return { key: `finale:${k}`, area: "finale", label: `Finales ${KIND_LABEL[k]}`, advice: "Ce sont des positions connues : la théorie te les fait reconnaître sans calculer.", ...(KIND_CHAPTER[k] ? { chapter: KIND_CHAPTER[k] } : {}) };
  }
  if (c.ply < 20) return { key: "ouverture", area: "ouverture", label: "Ouverture (10 premiers coups)", advice: "Revois tes lignes : une erreur d'ouverture se répète à chaque partie." };
  const th = tacticThemes(c)[0] ?? "Défense";
  const [label, advice] = THEME_LABEL[th];
  return { key: `tactique:${th}`, area: "tactique", label, advice };
}

/** Ce que coûte une faute (en points de partie). */
export function cost(c: TacticCard): number {
  if (isEndgameCard(c)) return Math.max(0, c.before / 100 - ((c as EndgameCard).result === "draw" ? 0.5 : 0));
  return Math.max(0, (c.before - c.after) / 100);
}

export interface Diagnosis {
  /** parties analysées dans la fenêtre */
  games: number;
  /** parties de la fenêtre précédente (pour comparer) */
  previous: number;
  points: number;
  byArea: Record<Area, number>;
  leaks: Leak[];
}

/**
 * Diagnostic sur les `window` dernières parties analysées (`scanned` : tes parties analysées, la plus récente
 * d'abord), comparé aux `window` d'avant.
 */
export function diagnose(tactics: Record<string, TacticCard> | undefined, scanned: ReadonlyArray<{ gameId: string }>, window = 20): Diagnosis {
  const recent = new Set(scanned.slice(0, window).map((g) => g.gameId));
  const older = new Set(scanned.slice(window, window * 2).map((g) => g.gameId));
  const byArea: Record<Area, number> = { ouverture: 0, tactique: 0, finale: 0, conversion: 0 };
  const leaks = new Map<string, Leak & { gameSet: Set<string> }>();
  const olderPts = new Map<string, number>();
  // une partie ne peut pas coûter plus d'un point : si ses fautes additionnées dépassent 1 (l'adversaire a rendu la
  // main entre deux), on les ramène à l'échelle
  const perGame = new Map<string, number>();
  for (const c of Object.values(tactics ?? {})) perGame.set(c.game, (perGame.get(c.game) ?? 0) + cost(c));
  for (const [key, c] of Object.entries(tactics ?? {})) {
    const cls = classify(c);
    const pts = cost(c) / Math.max(1, perGame.get(c.game) ?? 1);
    if (older.has(c.game)) olderPts.set(cls.key, (olderPts.get(cls.key) ?? 0) + pts);
    if (!recent.has(c.game)) continue;
    byArea[cls.area] += pts;
    const l = leaks.get(cls.key) ?? { ...cls, points: 0, games: 0, cards: [] as Keyed[], before: null, gameSet: new Set<string>() };
    l.points += pts; l.gameSet.add(c.game); l.cards.push({ key, ...c });
    leaks.set(cls.key, l);
  }
  const canCompare = recent.size >= Math.min(window, 8) && older.size >= Math.min(window, 8);
  const out: Leak[] = [...leaks.values()].map(({ gameSet, ...l }) => ({
    ...l, games: gameSet.size,
    cards: l.cards.sort((a, b) => b.date.localeCompare(a.date) || a.ply - b.ply),
    // ramené au même nombre de parties que la fenêtre récente
    before: canCompare ? ((olderPts.get(l.key) ?? 0) * recent.size) / older.size : null,
  })).sort((a, b) => b.points - a.points);
  return { games: recent.size, previous: older.size, points: out.reduce((a, l) => a + l.points, 0), byArea, leaks: out };
}

/** « 3 points », « 1,5 point », « 0,4 point » */
export function fmtPoints(p: number): string {
  const r = Math.round(p * 10) / 10;
  return `${r.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} point${r >= 2 ? "s" : ""}`;
}

/** Tendance d'un domaine : moins de points perdus qu'avant = en progrès. */
export function trend(l: Pick<Leak, "points" | "before">): "mieux" | "pire" | "stable" | null {
  if (l.before === null) return null;
  const d = l.points - l.before;
  if (Math.abs(d) < 0.3 && Math.abs(d) < 0.25 * Math.max(l.points, l.before)) return "stable";
  return d < 0 ? "mieux" : "pire";
}
