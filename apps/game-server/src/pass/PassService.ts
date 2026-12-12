import type pg from "pg";
import type { Currency, SngSnapshot } from "@chessarena/shared";
import { acct, type Ledger } from "../settlement/ledger.js";

/**
 * Pass ChessAurum — l'abonnement des joueurs réguliers :
 *   • commission réduite sur les tournois payants : la différence est rendue au joueur à la fin
 *     du tournoi (« remise Pass », écriture `rakeback:<tournoi>:<joueur>` du grand livre) ;
 *   • freerolls réservés au Pass (entrée gratuite, dotation offerte par le site) ;
 *   • entraînement complet.
 *
 * Pendant la bêta, un essai gratuit de 30 jours par joueur (jetons seulement : un essai ne donne
 * jamais de remise en argent réel). Les périodes payantes viendront avec le prestataire de paiement.
 */
export type PassSource = "beta_trial" | "paid" | "gift";

export interface PassStatus {
  active: boolean;
  endsAt: string | null;
  source: PassSource | null;
  /** essai gratuit encore disponible */
  trialAvailable: boolean;
}

export interface PassStore {
  status(userId: string, now?: Date): Promise<PassStatus>;
  /** démarre l'essai gratuit ; null s'il a déjà été utilisé */
  startTrial(userId: string, days: number, now?: Date): Promise<PassStatus | null>;
  /** joueurs (parmi `users`) dont le Pass est actif et donne droit à la remise dans cette monnaie */
  activeAmong(users: string[], currency: Currency, now?: Date): Promise<Set<string>>;
}

export class PassError extends Error {
  constructor(readonly code: "TRIAL_USED" | "PASS_REQUIRED") { super(code); }
}

/** Remise Pass d'une entrée : la part de commission au-delà du taux Pass. */
export function rakebackCents(buyInCents: number, rakeBps: number, passRakeBps: number): number {
  if (buyInCents <= 0 || rakeBps <= passRakeBps) return 0;
  return Math.floor((buyInCents * (rakeBps - passRakeBps)) / 10_000);
}

/**
 * Fin d'un tournoi payant : chaque abonné inscrit (et non remboursé) récupère la part de commission
 * au-delà du taux Pass. Écriture idempotente : rejouer la fin d'un tournoi ne paie pas deux fois.
 * Retourne le nombre de remises versées.
 */
export async function payRakeback(ledger: Ledger, passes: PassStore, s: SngSnapshot, passRakeBps: number): Promise<number> {
  if (s.status !== "finished") return 0;
  const share = rakebackCents(s.buyInCents, s.rakeBps, passRakeBps);
  if (share <= 0) return 0;
  const paid = s.players.filter((p) => !["unregistered", "refunded", "locking"].includes(p.status)).map((p) => p.userId);
  let n = 0;
  for (const userId of await passes.activeAmong(paid, s.currency)) {
    await ledger.post(`rakeback:${s.id}:${userId}`, s.currency, [
      { account: acct.rake(s.currency), amountCents: -share },
      { account: acct.user(userId, s.currency), amountCents: share },
    ], { kind: "pass_rakeback", tournamentId: s.id, userId });
    n++;
  }
  return n;
}

export class PgPassStore implements PassStore {
  constructor(private readonly pool: pg.Pool) {}

  async status(userId: string, now = new Date()): Promise<PassStatus> {
    const r = await this.pool.query<{ source: PassSource; ends_at: Date }>(
      "SELECT source, ends_at FROM pass_subscriptions WHERE user_id = $1 AND starts_at <= $2 ORDER BY ends_at DESC", [userId, now],
    );
    const cur = r.rows.find((x) => x.ends_at > now);
    return {
      active: !!cur, endsAt: (cur ?? r.rows[0])?.ends_at.toISOString() ?? null, source: cur?.source ?? null,
      trialAvailable: !r.rows.some((x) => x.source === "beta_trial"),
    };
  }

  async startTrial(userId: string, days: number, now = new Date()): Promise<PassStatus | null> {
    await this.pool.query("INSERT INTO users (id, username) VALUES ($1, $1) ON CONFLICT (id) DO NOTHING", [userId]);
    // l'essai commence à la fin d'une période en cours (rien n'est perdu)
    const cur = await this.status(userId, now);
    const start = cur.active && cur.endsAt ? new Date(cur.endsAt) : now;
    const r = await this.pool.query(
      `INSERT INTO pass_subscriptions (user_id, source, starts_at, ends_at) VALUES ($1, 'beta_trial', $2, $3)
       ON CONFLICT DO NOTHING`, [userId, start, new Date(start.getTime() + days * 86_400_000)],
    );
    if ((r.rowCount ?? 0) === 0) return null;
    return this.status(userId, now);
  }

  async activeAmong(users: string[], currency: Currency, now = new Date()): Promise<Set<string>> {
    if (!users.length) return new Set();
    const r = await this.pool.query<{ user_id: string }>(
      `SELECT DISTINCT user_id FROM pass_subscriptions
        WHERE user_id = ANY($1) AND starts_at <= $2 AND ends_at > $2 AND ($3 = 'PLAY' OR source <> 'beta_trial')`,
      [users, now, currency],
    );
    return new Set(r.rows.map((x) => x.user_id));
  }
}

/** Sans base de données (tests, développement local). */
export class InMemoryPassStore implements PassStore {
  private rows: Array<{ userId: string; source: PassSource; start: number; end: number }> = [];

  async status(userId: string, now = new Date()): Promise<PassStatus> {
    const mine = this.rows.filter((x) => x.userId === userId && x.start <= now.getTime()).sort((a, b) => b.end - a.end);
    const cur = mine.find((x) => x.end > now.getTime());
    return {
      active: !!cur, endsAt: (cur ?? mine[0]) ? new Date((cur ?? mine[0])!.end).toISOString() : null, source: cur?.source ?? null,
      trialAvailable: !this.rows.some((x) => x.userId === userId && x.source === "beta_trial"),
    };
  }

  async startTrial(userId: string, days: number, now = new Date()): Promise<PassStatus | null> {
    if (this.rows.some((x) => x.userId === userId && x.source === "beta_trial")) return null;
    const cur = await this.status(userId, now);
    const start = cur.active && cur.endsAt ? Date.parse(cur.endsAt) : now.getTime();
    this.rows.push({ userId, source: "beta_trial", start, end: start + days * 86_400_000 });
    return this.status(userId, now);
  }

  async activeAmong(users: string[], currency: Currency, now = new Date()): Promise<Set<string>> {
    const t = now.getTime();
    return new Set(this.rows.filter((x) => users.includes(x.userId) && x.start <= t && x.end > t && (currency === "PLAY" || x.source !== "beta_trial")).map((x) => x.userId));
  }
}
