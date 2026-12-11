import type { GameHistoryItem, RepertoireGame, TimeControlId } from "@chessarena/shared";
import { dayOf, type RepertoireDoc } from "./repertoire";

/**
 * « Ma semaine » : le bilan du lundi au dimanche (heure locale), lisible en quelques secondes.
 * Tout est calculé ici, sans réseau : les parties (historique + PGN du site) et le journal d'entraînement.
 */

/** Lundi 0 h (heure locale) de la semaine qui contient `d`. */
export function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
/** Les 7 jours (AAAA-MM-JJ) de la semaine qui commence le lundi `start`. */
export const weekDays = (start: Date) => Array.from({ length: 7 }, (_, i) => dayOf(addDays(start, i)));
/** Clé de la semaine (le lundi), pour se souvenir qu'un bilan a été vu. */
export const weekKey = (d: Date) => dayOf(weekStart(d));

export const TC_LABEL: Record<string, string> = { bullet_1_0: "Bullet 1+0", blitz_3_0: "Blitz 3+0", blitz_3_2: "Blitz 3+2", rapid_5_0: "Rapide 5+0", rapid_10_0: "Rapide 10+0" };
export const tcLabel = (tc: string) => TC_LABEL[tc] ?? tc.replace(/_/g, " ");

export interface OpeningCost { name: string; games: number; points: number; elo: number; lastGameId: string }
export interface WeekSummary {
  days: string[];
  /** entraînement ce jour-là (répertoire, tactique, erreurs) */
  trained: boolean[];
  /** au moins une partie jouée ce jour-là */
  played: boolean[];
  games: { n: number; w: number; d: number; l: number };
  /** Elo gagné ou perdu par cadence (parties classées), la plus jouée d'abord */
  elo: Array<{ tc: TimeControlId; delta: number; games: number; after: number | null }>;
  lines: number;
  /** % de lignes jouées sans faute (null : trop peu de lignes) */
  clean: number | null;
  /** positions corrigées (erreurs de répertoire et tactique) */
  fixed: number;
  /** l'ouverture qui t'a coûté le plus de points (au moins 2 parties, ou une défaite) */
  costly: OpeningCost | null;
  /** la victoire contre l'adversaire le mieux classé */
  bestWin: { opponent: string; rating: number; gameId: string } | null;
  active: boolean;
}

/**
 * Bilan d'une semaine. `openingOf(pgn)` donne la famille d'ouverture d'une partie (livre d'ouvertures), ou null.
 */
export function weekSummary(p: { start: Date; history: readonly GameHistoryItem[]; games?: readonly RepertoireGame[]; doc: RepertoireDoc | null; openingOf?: (pgn: string) => string | null }): WeekSummary {
  const days = weekDays(p.start);
  const inWeek = new Set(days);
  const dayIdx = (iso: string) => days.indexOf(dayOf(new Date(iso)));
  const hist = p.history.filter((g) => g.outcome !== "aborted" && inWeek.has(dayOf(new Date(g.endedAt))));
  const played = days.map(() => false);
  for (const g of hist) played[dayIdx(g.endedAt)] = true;
  const trainedSet = new Set([...(p.doc?.days ?? []), ...Object.entries(p.doc?.log ?? {}).filter(([, l]) => l.l + l.f + l.e > 0).map(([k]) => k)]);
  const trained = days.map((d) => trainedSet.has(d));
  const games = { n: hist.length, w: hist.filter((g) => g.outcome === "win").length, d: hist.filter((g) => g.outcome === "draw").length, l: hist.filter((g) => g.outcome === "loss").length };
  // Elo par cadence (parties classées avec un Elo avant/après)
  const by = new Map<TimeControlId, { delta: number; games: number; after: number | null; at: string }>();
  for (const g of hist) {
    if (!g.rated || g.ratingBefore === null || g.ratingAfter === null) continue;
    const e = by.get(g.timeControl) ?? { delta: 0, games: 0, after: null, at: "" };
    e.delta += g.ratingAfter - g.ratingBefore; e.games++;
    if (g.endedAt > e.at) { e.at = g.endedAt; e.after = g.ratingAfter; }
    by.set(g.timeControl, e);
  }
  const elo = [...by.entries()].map(([tc, e]) => ({ tc, delta: e.delta, games: e.games, after: e.after })).sort((a, b) => b.games - a.games || Math.abs(b.delta) - Math.abs(a.delta));
  // entraînement
  let lines = 0, ok = 0, fixed = 0;
  for (const d of days) { const l = p.doc?.log?.[d]; if (l) { lines += l.l; ok += l.ok; fixed += l.f; } }
  // ouverture qui coûte le plus : points perdus (défaites, nulles à moitié), puis Elo
  let costly: OpeningCost | null = null;
  if (p.openingOf && p.games?.length) {
    const fam = new Map<string, OpeningCost & { lost: number; at: string }>();
    const eloOf = new Map(hist.map((g) => [g.gameId, g.ratingBefore !== null && g.ratingAfter !== null ? g.ratingAfter - g.ratingBefore : 0]));
    for (const g of p.games) {
      if (!inWeek.has(dayOf(new Date(g.endedAt)))) continue;
      const name = p.openingOf(g.pgn);
      if (!name) continue;
      const e = fam.get(name) ?? { name, games: 0, points: 0, elo: 0, lastGameId: g.gameId, lost: 0, at: "" };
      e.games++;
      e.points += g.outcome === "win" ? 1 : g.outcome === "draw" ? 0.5 : 0;
      e.lost += g.outcome === "loss" ? 1 : g.outcome === "draw" ? 0.5 : 0;
      e.elo += eloOf.get(g.gameId) ?? 0;
      if (g.endedAt > e.at) { e.at = g.endedAt; e.lastGameId = g.gameId; }
      fam.set(name, e);
    }
    const worst = [...fam.values()].filter((e) => e.lost >= 1).sort((a, b) => b.lost - a.lost || a.elo - b.elo || b.games - a.games)[0];
    if (worst) costly = { name: worst.name, games: worst.games, points: worst.points, elo: worst.elo, lastGameId: worst.lastGameId };
  }
  const wins = hist.filter((g) => g.outcome === "win" && g.opponentRating !== null).sort((a, b) => b.opponentRating! - a.opponentRating!);
  const bestWin = wins[0] ? { opponent: wins[0].opponent, rating: wins[0].opponentRating!, gameId: wins[0].gameId } : null;
  return {
    days, trained, played, games, elo, lines, clean: lines >= 5 ? Math.round((100 * ok) / lines) : null, fixed, costly, bestWin,
    active: games.n > 0 || trained.some(Boolean) || lines > 0 || fixed > 0,
  };
}

const plural = (n: number, s: string, pl = `${s}s`) => `${n} ${n > 1 ? pl : s}`;

/** La phrase du bilan : ce qu'on retient d'un coup d'œil. */
export function weekHeadline(s: WeekSummary, current: boolean): string {
  const t = s.trained.filter(Boolean).length;
  const elo = s.elo[0];
  if (!s.active) return current ? "Ta semaine commence : une partie ou une séance de 5 minutes, et ton bilan se remplit tout seul." : "Semaine au repos : aucune partie ni séance.";
  const parts: string[] = [];
  if (t) parts.push(`${plural(t, "jour")} d'entraînement`);
  if (s.games.n) parts.push(plural(s.games.n, "partie"));
  if (elo && elo.delta) parts.push(`${elo.delta > 0 ? "+" : "−"}${Math.abs(elo.delta)} Elo en ${tcLabel(elo.tc)}`);
  const good = (elo?.delta ?? 0) > 0 || t >= 4 || (s.games.n >= 3 && s.games.w > s.games.l);
  const lead = good ? (t >= 5 || (elo?.delta ?? 0) >= 30 ? "Très belle semaine" : "Belle semaine") : t === 0 && s.games.n > 0 ? "Semaine de jeu" : current ? "Semaine en cours de route" : "Semaine tranquille";
  return `${lead} : ${parts.join(", ")}.`;
}

/** Écart avec la semaine d'avant, à afficher en petit (« +3 », « −12 »). */
export const diff = (cur: number, prev: number) => (cur === prev ? "=" : `${cur > prev ? "+" : "−"}${Math.abs(cur - prev)}`);

/** Le bilan a-t-il de quoi être annoncé lundi ? (la semaine passée n'était pas vide) */
export const worthNudge = (s: WeekSummary) => s.active;

/* ─── Partage ─────────────────────────────────────────────────────────────────── */

/** Les chiffres de l'image de partage (bornés, rien de privé : ni adversaires, ni parties). */
export interface WeekCard { n: number; w: number; d: number; l: number; e: number | null; tc: string | null; j: number; li: number; f: number; u: string | null }
const int = (v: string | null | undefined, max: number, min = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(n, max)) : 0; };

export function weekCardOf(s: WeekSummary, user: string | null): WeekCard {
  const e = s.elo[0];
  return { n: s.games.n, w: s.games.w, d: s.games.d, l: s.games.l, e: e ? e.delta : null, tc: e ? e.tc : null, j: s.trained.filter(Boolean).length, li: s.lines, f: s.fixed, u: user };
}
export function readWeekCard(q: { get(k: string): string | null }): WeekCard {
  const u = q.get("u"), tc = q.get("tc"), e = q.get("e");
  return {
    n: int(q.get("n"), 999), w: int(q.get("w"), 999), d: int(q.get("d"), 999), l: int(q.get("l"), 999),
    e: e === null || e === "" ? null : int(e, 999, -999), tc: tc && /^[a-z]+_\d+_\d+$/.test(tc) ? tc : null,
    j: int(q.get("j"), 7), li: int(q.get("li"), 9999), f: int(q.get("f"), 9999), u: u && /^[\w-]{1,20}$/.test(u) ? u : null,
  };
}
export function weekQuery(c: WeekCard): string {
  const q = new URLSearchParams({ n: String(c.n), w: String(c.w), d: String(c.d), l: String(c.l), j: String(c.j), li: String(c.li), f: String(c.f) });
  if (c.e !== null) q.set("e", String(c.e));
  if (c.tc) q.set("tc", c.tc);
  if (c.u) q.set("u", c.u);
  return q.toString();
}
export function weekText(c: WeekCard): string {
  const bits = [c.j ? `${plural(c.j, "jour")} d'entraînement` : null, c.n ? plural(c.n, "partie") : null, c.e ? `${c.e > 0 ? "+" : "−"}${Math.abs(c.e)} Elo` : null].filter(Boolean);
  return bits.length ? `Ma semaine d'échecs sur ChessAurum : ${bits.join(", ")}. Et toi ?` : "Je m'entraîne aux échecs sur ChessAurum. Et toi ?";
}
