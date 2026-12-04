import type { RepertoireGame } from "@chessarena/shared";
import type { Weapon, WeaponTrap } from "./weapons";

/**
 * Niveau du joueur et de SES adversaires, d'après ses parties (Elo des en-têtes PGN, 50 dernières parties) :
 * les armes sont choisies pour les adversaires qu'il affronte vraiment — ce sont eux qui doivent tomber dans le piège.
 */
export interface PlayerLevel { player: number | null; opponents: number | null; games: number }

export function playerLevel(games: readonly RepertoireGame[]): PlayerLevel {
  const recent = [...games].sort((a, b) => b.endedAt.localeCompare(a.endedAt)).slice(0, 50);
  const mine: number[] = [], theirs: number[] = [];
  for (const g of recent) {
    const w = Number(/\[WhiteElo "(\d+)"\]/.exec(g.pgn)?.[1]), b = Number(/\[BlackElo "(\d+)"\]/.exec(g.pgn)?.[1]);
    const [me, opp] = g.color === "w" ? [w, b] : [b, w];
    if (me > 0) mine.push(me);
    if (opp > 0) theirs.push(opp);
  }
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
  return { player: avg(mine), opponents: avg(theirs), games: recent.length };
}

/** Les trois niveaux pour lesquels les pièges sont calculés (réseaux Maia). */
export type Band = 1100 | 1500 | 1900;
export const BANDS: readonly Band[] = [1100, 1500, 1900];
export function bandOf(rating: number | null): Band {
  if (rating === null) return 1500;
  return rating < 1300 ? 1100 : rating < 1700 ? 1500 : 1900;
}
export const bandLabel = (b: Band) => (b === 1100 ? "moins de 1300" : b === 1500 ? "1300 à 1700" : "plus de 1700");

/** % de joueurs de ce niveau qui jouent la réponse piège (repli : le niveau 1900, seul calculé avant). */
export function trapOdds(t: WeaponTrap, band: Band): number | null {
  return t.humanBy?.[band] ?? (band === 1900 ? t.human ?? null : null);
}

/**
 * Les armes utiles contre des adversaires de ce niveau :
 * - un piège n'est gardé que si au moins 10 % des joueurs de ce niveau y tombent ;
 * - une arme reste si elle garde un piège, une défense difficile (1 ou 2 coups qui tiennent) ou un gain positionnel durable ;
 * - classement : ce que l'arme rapporte en pratique à ce niveau (gain du piège × probabilité qu'on y tombe).
 */
export function weaponsForLevel(list: readonly Weapon[], band: Band): Weapon[] {
  const out: Array<{ w: Weapon; value: number }> = [];
  for (const w of list) {
    const traps = w.traps.filter((t) => { const p = trapOdds(t, band); return p === null ? !t.humanBy : p >= 10; });
    const keep = traps.length > 0 || w.style === "positionnel" || (w.hard && w.holding.length <= 2);
    if (!keep) continue;
    const value = traps.reduce((s, t) => s + Math.min(t.gain, 500) * ((trapOdds(t, band) ?? 15) / 100), 0) + (w.style === "positionnel" ? 40 : 0) + (w.hard && w.holding.length <= 2 ? 30 : 0);
    out.push({ w: { ...w, traps }, value });
  }
  return out.sort((a, b) => b.value - a.value).map((x) => x.w);
}
