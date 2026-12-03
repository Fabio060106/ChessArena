/**
 * Ce qu'une mise peut rapporter, affiché AVANT de jouer — mêmes formules que le serveur (settlement/rake.ts) :
 * commission = floor(pot × bps / 10 000), l'arrondi profite au joueur ; le reliquat d'arrondi d'un tournoi va au 1er.
 */
export const DUEL_RAKE_BPS = 500;
export const TOURNAMENT_RAKE_BPS = 1000;

export interface DuelOutcome { potCents: number; rakeCents: number; winCents: number; drawCents: number }

/** Duel à mise égale : ce que reçoit le gagnant (pot − commission) et chaque joueur en cas de nulle. */
export function duelOutcome(stakeCents: number, rakeBps = DUEL_RAKE_BPS): DuelOutcome {
  const pot = stakeCents * 2;
  const rake = Math.floor((pot * rakeBps) / 10_000);
  const net = pot - rake;
  return { potCents: pot, rakeCents: rake, winCents: net, drawCents: Math.floor(net / 2) };
}

export interface PrizePlan { grossCents: number; rakeCents: number; netCents: number; prizes: number[] }

/** Tournoi complet : entrées, commission, cagnotte nette et gain par place. */
export function prizePlan(entryCents: number, players: number, structureBps: readonly number[], rakeBps = TOURNAMENT_RAKE_BPS, addedCents = 0): PrizePlan {
  const gross = entryCents * players;
  const rake = Math.floor((gross * rakeBps) / 10_000);
  const net = gross - rake + addedCents;
  const prizes = structureBps.map((b) => Math.floor((net * b) / 10_000));
  if (prizes.length) prizes[0]! += net - prizes.reduce((a, b) => a + b, 0);
  return { grossCents: gross, rakeCents: rake, netCents: net, prizes };
}
