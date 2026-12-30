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

/** Moyens d'encaissement notés dans le livre des recettes. */
export const PAY_METHODS = ["virement", "lydia", "wero", "especes", "carte", "autre"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

/** Une activation Premium faite à la main par l'organisateur (après un paiement, ou offerte). */
export interface PremiumGrant {
  userId: string;
  days: number;
  source: "paid" | "gift";
  amountCents: number | null;
  method: PayMethod | null;
  note: string | null;
  by: string;
}

/** Une ligne du livre : une période d'abonnement, avec ce qui a été encaissé. */
export interface PassBookRow {
  id: string;
  userId: string;
  source: PassSource;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  amountCents: number | null;
  method: PayMethod | null;
  note: string | null;
  grantedBy: string | null;
  revokedAt: string | null;
}

export interface PassStore {
  status(userId: string, now?: Date): Promise<PassStatus>;
  /** démarre l'essai gratuit ; null s'il a déjà été utilisé */
  startTrial(userId: string, days: number, now?: Date): Promise<PassStatus | null>;
  /** joueurs (parmi `users`) dont le Pass est actif et donne droit à la remise dans cette monnaie */
  activeAmong(users: string[], currency: Currency, now?: Date): Promise<Set<string>>;
  /** activation par l'organisateur : commence à la fin de la période en cours (rien n'est perdu) */
  grant(g: PremiumGrant, now?: Date): Promise<PassStatus>;
  /** retire l'accès en cours et à venir (les lignes restent dans le livre, marquées retirées) ; nombre de périodes retirées */
  revoke(userId: string, now?: Date): Promise<number>;
  /** le livre : toutes les périodes, les plus récentes d'abord */
  book(limit?: number): Promise<PassBookRow[]>;
}

/** Durée d'une activation : de 1 jour à 10 ans. */
export const validDays = (d: unknown): d is number => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 3660;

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
    const r = await this.pool.query<{ source: PassSource; starts_at: Date; ends_at: Date }>(
      "SELECT source, starts_at, ends_at FROM pass_subscriptions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY ends_at DESC", [userId],
    );
    const cur = r.rows.find((x) => x.starts_at <= now && x.ends_at > now);
    // les périodes s'enchaînent : l'accès court jusqu'à la fin de la dernière
    const past = r.rows.filter((x) => x.starts_at <= now);
    return {
      active: !!cur, endsAt: (cur ? r.rows[0] : past[0])?.ends_at.toISOString() ?? null, source: cur?.source ?? null,
      // un seul essai, même retiré ou pas encore commencé
      trialAvailable: !(await this.pool.query("SELECT 1 FROM pass_subscriptions WHERE user_id = $1 AND source = 'beta_trial'", [userId])).rowCount,
    };
  }

  /** fin de la dernière période non retirée (en cours ou à venir), sinon maintenant */
  private async endOfAccess(userId: string, now: Date): Promise<Date> {
    const r = await this.pool.query<{ end: Date | null }>(
      "SELECT max(ends_at) AS end FROM pass_subscriptions WHERE user_id = $1 AND revoked_at IS NULL AND ends_at > $2", [userId, now]);
    return r.rows[0]?.end ?? now;
  }

  async grant(g: PremiumGrant, now = new Date()): Promise<PassStatus> {
    await this.pool.query("INSERT INTO users (id, username) VALUES ($1, $1) ON CONFLICT (id) DO NOTHING", [g.userId]);
    const start = await this.endOfAccess(g.userId, now);
    await this.pool.query(
      `INSERT INTO pass_subscriptions (user_id, source, starts_at, ends_at, amount_cents, method, note, granted_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [g.userId, g.source, start, new Date(start.getTime() + g.days * 86_400_000), g.amountCents, g.method, g.note, g.by],
    );
    return this.status(g.userId, now);
  }

  async revoke(userId: string, now = new Date()): Promise<number> {
    const r = await this.pool.query(
      "UPDATE pass_subscriptions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL AND ends_at > $2", [userId, now]);
    return r.rowCount ?? 0;
  }

  async book(limit = 500): Promise<PassBookRow[]> {
    const r = await this.pool.query<{ id: string; user_id: string; source: PassSource; starts_at: Date; ends_at: Date; created_at: Date;
      amount_cents: number | null; method: PayMethod | null; note: string | null; granted_by: string | null; revoked_at: Date | null }>(
      `SELECT id, user_id, source, starts_at, ends_at, created_at, amount_cents, method, note, granted_by, revoked_at
         FROM pass_subscriptions ORDER BY created_at DESC, id DESC LIMIT $1`, [Math.min(Math.max(1, limit), 2000)]);
    return r.rows.map((x) => ({
      id: String(x.id), userId: x.user_id, source: x.source, startsAt: x.starts_at.toISOString(), endsAt: x.ends_at.toISOString(),
      createdAt: x.created_at.toISOString(), amountCents: x.amount_cents, method: x.method, note: x.note, grantedBy: x.granted_by,
      revokedAt: x.revoked_at?.toISOString() ?? null,
    }));
  }

  async startTrial(userId: string, days: number, now = new Date()): Promise<PassStatus | null> {
    await this.pool.query("INSERT INTO users (id, username) VALUES ($1, $1) ON CONFLICT (id) DO NOTHING", [userId]);
    // l'essai commence à la fin d'une période en cours ou à venir (rien n'est perdu)
    const start = await this.endOfAccess(userId, now);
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
        WHERE user_id = ANY($1) AND starts_at <= $2 AND ends_at > $2 AND revoked_at IS NULL AND ($3 = 'PLAY' OR source <> 'beta_trial')`,
      [users, now, currency],
    );
    return new Set(r.rows.map((x) => x.user_id));
  }
}

/** Sans base de données (tests, développement local). */
type MemRow = { id: number; userId: string; source: PassSource; start: number; end: number; created: number;
  amountCents: number | null; method: PayMethod | null; note: string | null; by: string | null; revoked: number | null };

export class InMemoryPassStore implements PassStore {
  private rows: MemRow[] = [];
  private seq = 0;
  private add(r: Omit<MemRow, "id" | "created" | "amountCents" | "method" | "note" | "by" | "revoked"> & Partial<MemRow>, now: number) {
    this.rows.push({ amountCents: null, method: null, note: null, by: null, revoked: null, ...r, id: ++this.seq, created: now });
  }
  private live = (x: MemRow) => x.revoked === null;
  private endOfAccess(userId: string, t: number): number {
    return Math.max(t, ...this.rows.filter((x) => x.userId === userId && this.live(x) && x.end > t).map((x) => x.end));
  }

  async status(userId: string, now = new Date()): Promise<PassStatus> {
    const t = now.getTime();
    const mine = this.rows.filter((x) => x.userId === userId && this.live(x)).sort((a, b) => b.end - a.end);
    const cur = mine.find((x) => x.start <= t && x.end > t);
    const last = cur ? mine[0] : mine.find((x) => x.start <= t);
    return {
      active: !!cur, endsAt: last ? new Date(last.end).toISOString() : null, source: cur?.source ?? null,
      trialAvailable: !this.rows.some((x) => x.userId === userId && x.source === "beta_trial"),
    };
  }

  async startTrial(userId: string, days: number, now = new Date()): Promise<PassStatus | null> {
    if (this.rows.some((x) => x.userId === userId && x.source === "beta_trial")) return null;
    const start = this.endOfAccess(userId, now.getTime());
    this.add({ userId, source: "beta_trial", start, end: start + days * 86_400_000 }, now.getTime());
    return this.status(userId, now);
  }

  async grant(g: PremiumGrant, now = new Date()): Promise<PassStatus> {
    const start = this.endOfAccess(g.userId, now.getTime());
    this.add({ userId: g.userId, source: g.source, start, end: start + g.days * 86_400_000, amountCents: g.amountCents, method: g.method, note: g.note, by: g.by }, now.getTime());
    return this.status(g.userId, now);
  }

  async revoke(userId: string, now = new Date()): Promise<number> {
    let n = 0;
    for (const x of this.rows) if (x.userId === userId && this.live(x) && x.end > now.getTime()) { x.revoked = now.getTime(); n++; }
    return n;
  }

  async book(limit = 500): Promise<PassBookRow[]> {
    return [...this.rows].sort((a, b) => b.created - a.created || b.id - a.id).slice(0, limit).map((x) => ({
      id: String(x.id), userId: x.userId, source: x.source, startsAt: new Date(x.start).toISOString(), endsAt: new Date(x.end).toISOString(),
      createdAt: new Date(x.created).toISOString(), amountCents: x.amountCents, method: x.method, note: x.note, grantedBy: x.by,
      revokedAt: x.revoked === null ? null : new Date(x.revoked).toISOString(),
    }));
  }

  async activeAmong(users: string[], currency: Currency, now = new Date()): Promise<Set<string>> {
    const t = now.getTime();
    return new Set(this.rows.filter((x) => users.includes(x.userId) && this.live(x) && x.start <= t && x.end > t && (currency === "PLAY" || x.source !== "beta_trial")).map((x) => x.userId));
  }
}
