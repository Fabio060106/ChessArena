import type pg from "pg";
import {
  DEFAULT_RATING, TIME_CONTROLS, type AccountState, type GameHistoryDetail, type GameHistoryItem, type LeaderboardEntry, type PlayerProfile, type RatingPoint, type RepertoireGame, type TimeControlId,
} from "@chessarena/shared";
import type { FinishedGame } from "../game/GameRoom.js";
import type { ImportedGame } from "../imports/lichessImport.js";
import { withTx } from "../db/tx.js";
import {
  computeGameRatings, nextState, scoreFromResult, type RatingChange, type RatingState,
} from "../rating/elo.js";

/**
 * Persistance des parties et du classement.
 *
 * `recordGame` est IDEMPOTENT (clé = id de partie) et ATOMIQUE : la partie, les deux
 * classements et l'historique sont écrits dans une seule transaction SERIALIZABLE.
 * Un rejeu (retry après crash, double notification) renvoie le résultat déjà enregistré
 * sans recalculer — un Elo ne peut pas être appliqué deux fois.
 */
export interface RecordedGame {
  gameId: string;
  rated: boolean;
  /** variations Elo par userId (null si partie non classée) */
  changes: Record<string, RatingChange> | null;
  duplicate: boolean;
}

export interface GameRepository {
  ensureUser(userId: string): Promise<void>;
  /** état du compte EN BASE (source de vérité ; le JWT peut être périmé) */
  getAccountState(userId: string): Promise<AccountState>;
  getRatings(userId: string): Promise<Record<TimeControlId, RatingState>>;
  recordGame(g: FinishedGame): Promise<RecordedGame>;
  /** Historique d'un joueur, du plus récent au plus ancien (pagination par date). */
  listGames(userId: string, limit: number, before?: string): Promise<GameHistoryItem[]>;
  /** Détail d'une partie (PGN) — null si elle n'existe pas ou si le joueur n'y a pas pris part. */
  getGame(userId: string, gameId: string): Promise<GameHistoryDetail | null>;
  /** Partie terminée consultable par tout joueur (lien partagé) : vue du `viewer` s'il y a joué, sinon des Blancs. */
  getGamePublic(gameId: string, viewer: string): Promise<GameHistoryDetail | null>;
  /** Parties terminées (hors annulées), plus récentes d'abord, pour le répertoire. */
  listRepertoireGames(userId: string, limit: number): Promise<RepertoireGame[]>;
  getRepertoire(userId: string): Promise<{ data: unknown; updatedAt: string } | null>;
  /** Parties importées d'un autre site (Lichess) : ajoutées sans doublon, renvoie le nombre de nouvelles. */
  saveImportedGames(userId: string, games: ImportedGame[]): Promise<number>;
  listImportedGames(userId: string, limit: number): Promise<ImportedGame[]>;
  deleteImportedGames(userId: string, source?: "lichess" | "pgn" | "chesscom"): Promise<number>;
  saveRepertoire(userId: string, data: unknown): Promise<{ updatedAt: string }>;
  /** rappel quotidien : les joueurs qui l'ont activé (réglage et jours d'entraînement, tirés de leur progression) */
  listReminders(): Promise<Array<{ userId: string; reminder: unknown; days: unknown }>>;
  /** Jours d'entraînement (et fuseau du rappel) de quelques joueurs : de quoi calculer leur série, rien d'autre. */
  trainingDays(userIds: string[]): Promise<Map<string, { days: unknown; tz: unknown }>>;
  /** Les joueurs qui t'ont mis dans leurs amis (pour ne montrer la série qu'entre amis réciproques). */
  friendedBy(userId: string): Promise<Set<string>>;
  getBases(userId: string): Promise<{ data: unknown; updatedAt: string } | null>;
  saveBases(userId: string, data: unknown): Promise<{ updatedAt: string }>;
  /** Réglages du joueur (apparence, son) : petits, retrouvés sur tous ses appareils. */
  getSettings(userId: string): Promise<unknown | null>;
  saveSettings(userId: string, data: unknown): Promise<void>;
  /** Profil public d'un joueur (pseudo insensible à la casse) ; null s'il n'existe pas. */
  getProfile(pseudo: string): Promise<Omit<PlayerProfile, "liveGameId"> | null>;
  /** Classement d'une cadence (joueurs ayant au moins une partie classée) + la place de `me`. */
  /** Toutes les parties terminées d'un joueur (PGN), de la plus ancienne à la plus récente : export complet. */
  exportPgns(userId: string, max: number): Promise<string[]>;
  /** parties (terminées, non annulées) d'un tournoi : identifiant et PGN */
  tournamentPgns(tournamentId: string): Promise<Array<{ gameId: string; pgn: string }>>;
  /** `country` : code ISO du drapeau affiché (« FR ») pour un classement par pays */
  leaderboard(tc: TimeControlId, limit: number, me?: string, country?: string): Promise<{ entries: LeaderboardEntry[]; me: LeaderboardEntry | null }>;
  /** Liste d'amis (comptes suspendus ou clôturés exclus), par ordre alphabétique. */
  listFriends(userId: string): Promise<Array<{ userId: string; flag: string | null; rating: number }>>;
  /** Ajoute un ami ; "full" au-delà de FRIENDS_MAX. Déjà présent : sans effet. */
  addFriend(userId: string, friendId: string): Promise<"ok" | "full">;
  removeFriend(userId: string, friendId: string): Promise<void>;
}

/** Nombre maximal d'amis par joueur. */
export const FRIENDS_MAX = 200;

/** Comptes exclus des classements (suspendus, clôturés). */
const HIDDEN_STATES = ["suspended", "closed"];
/** points de la courbe d'Elo renvoyés par cadence */
const HISTORY_POINTS = 200;

/** Taille maximale du document de répertoire (octets JSON) : il porte aussi les livres (un manuel de finales
 * complet, ses règles, ses variantes et la progression dépassent 1 Mo). */
export const REPERTOIRE_MAX_BYTES = 4_194_304;
/** bases d'ouvertures créées par le joueur (répertoires importés avec leurs variantes) */
export const BASES_MAX_BYTES = 4_194_304;
export const SETTINGS_MAX_BYTES = 4_096;

function toRepertoireGame(row: GameRow, userId: string): RepertoireGame {
  const h = toHistoryItem(row, userId);
  return { gameId: h.gameId, endedAt: h.endedAt, color: h.color, opponent: h.opponent, outcome: h.outcome as RepertoireGame["outcome"], timeControl: h.timeControl, pgn: row.pgn };
}

interface GameRow {
  id: string; ended_at: Date | string; time_control: TimeControlId; currency: GameHistoryItem["currency"]; buy_in_cents: string | number;
  rated: boolean; white_id: string; black_id: string; result: GameHistoryItem["result"]; termination: GameHistoryItem["termination"];
  white_rating_before: number | null; white_rating_after: number | null; black_rating_before: number | null; black_rating_after: number | null;
  tournament_id: string | null; move_times_ms: number[]; pgn: string;
}

/** Une ligne de la table games, vue par l'un des deux joueurs. */
export function toHistoryItem(row: GameRow, userId: string): GameHistoryItem {
  const color = row.white_id === userId ? "w" : "b";
  const outcome: GameHistoryItem["outcome"] = row.termination === "aborted" ? "aborted"
    : row.result === "1/2-1/2" ? "draw" : (row.result === "1-0") === (color === "w") ? "win" : "loss";
  return {
    gameId: row.id,
    endedAt: new Date(row.ended_at).toISOString(),
    timeControl: row.time_control,
    currency: row.currency,
    buyInCents: Number(row.buy_in_cents),
    rated: row.rated,
    color,
    opponent: color === "w" ? row.black_id : row.white_id,
    result: row.result,
    outcome,
    termination: row.termination,
    ratingBefore: color === "w" ? row.white_rating_before : row.black_rating_before,
    ratingAfter: color === "w" ? row.white_rating_after : row.black_rating_after,
    opponentRating: color === "w" ? row.black_rating_before : row.white_rating_before,
    tournamentId: row.tournament_id,
    plies: row.move_times_ms?.length ?? 0,
  };
}

const HISTORY_COLS = `id, ended_at, time_control, currency, buy_in_cents, rated, white_id, black_id, result, termination,
  white_rating_before, white_rating_after, black_rating_before, black_rating_after, tournament_id, move_times_ms`;

const fresh = (): RatingState => ({ rating: DEFAULT_RATING, games: 0, peak: DEFAULT_RATING });
const TCS = Object.keys(TIME_CONTROLS) as TimeControlId[];

// ═════════════════════════════════════════════════════════════════════════════
export class PgGameRepository implements GameRepository {
  constructor(private readonly pool: pg.Pool) {}

  async ensureUser(userId: string): Promise<void> {
    await this.pool.query("INSERT INTO users (id, username) VALUES ($1, $1) ON CONFLICT (id) DO NOTHING", [userId]);
  }

  async getAccountState(userId: string): Promise<AccountState> {
    const r = await this.pool.query<{ state: AccountState }>("SELECT state FROM users WHERE id = $1", [userId]);
    return r.rows[0]?.state ?? "active";
  }

  async getRatings(userId: string): Promise<Record<TimeControlId, RatingState>> {
    const r = await this.pool.query<{ time_control: TimeControlId; rating: number; games: number; peak: number }>(
      "SELECT time_control, rating, games, peak FROM ratings WHERE user_id = $1", [userId],
    );
    const out = Object.fromEntries(TCS.map((tc) => [tc, fresh()])) as Record<TimeControlId, RatingState>;
    for (const row of r.rows) out[row.time_control] = { rating: row.rating, games: row.games, peak: row.peak };
    return out;
  }

  async recordGame(g: FinishedGame): Promise<RecordedGame> {
    const tc = g.timeControl.id;
    const w = g.white.userId;
    const b = g.black.userId;

    return withTx(this.pool, async (c) => {
      const existing = await c.query<{
        rated: boolean; white_rating_before: number | null; white_rating_after: number | null;
        black_rating_before: number | null; black_rating_after: number | null;
      }>("SELECT rated, white_rating_before, white_rating_after, black_rating_before, black_rating_after FROM games WHERE id = $1", [g.gameId]);
      if (existing.rows[0]) {
        const e = existing.rows[0];
        const hist = await c.query<{ user_id: string; k_factor: number }>(
          "SELECT user_id, k_factor FROM rating_history WHERE game_id = $1", [g.gameId],
        );
        const k = new Map(hist.rows.map((h) => [h.user_id, h.k_factor]));
        const mk = (before: number | null, after: number | null, id: string): RatingChange =>
          ({ before: before!, after: after!, delta: after! - before!, k: k.get(id) ?? 0, expected: NaN });
        return {
          gameId: g.gameId, rated: e.rated, duplicate: true,
          changes: e.rated ? { [w]: mk(e.white_rating_before, e.white_rating_after, w), [b]: mk(e.black_rating_before, e.black_rating_after, b) } : null,
        };
      }

      await c.query("INSERT INTO users (id, username) SELECT u, u FROM unnest($1::text[]) u ON CONFLICT (id) DO NOTHING", [[w, b]]);

      let changes: Record<string, RatingChange> | null = null;
      if (g.rated) {
        await c.query(
          `INSERT INTO ratings (user_id, time_control) SELECT u, $2 FROM unnest($1::text[]) u
           ON CONFLICT (user_id, time_control) DO NOTHING`, [[w, b], tc],
        );
        // verrouillage dans un ordre déterministe : pas d'interblocage entre deux parties
        const rows = await c.query<{ user_id: string; rating: number; games: number; peak: number }>(
          `SELECT user_id, rating, games, peak FROM ratings
            WHERE time_control = $2 AND user_id = ANY($1::text[]) ORDER BY user_id FOR UPDATE`, [[w, b], tc],
        );
        const st = new Map(rows.rows.map((r) => [r.user_id, { rating: r.rating, games: r.games, peak: r.peak }]));
        const ws = st.get(w)!;
        const bs = st.get(b)!;
        const res = computeGameRatings(ws, bs, scoreFromResult(g.result));
        for (const [uid, s, ch] of [[w, ws, res.white], [b, bs, res.black]] as const) {
          const n = nextState(s, ch);
          await c.query(
            "UPDATE ratings SET rating = $3, games = $4, peak = $5, updated_at = now() WHERE user_id = $1 AND time_control = $2",
            [uid, tc, n.rating, n.games, n.peak],
          );
        }
        changes = { [w]: res.white, [b]: res.black };
      }

      await c.query(
        `INSERT INTO games (id, tournament_id, white_id, black_id, time_control, currency, buy_in_cents, rated,
                            result, termination, aborted_by, pgn, move_times_ms,
                            white_rating_before, white_rating_after, black_rating_before, black_rating_after)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [g.gameId, g.tournament?.tournamentId ?? null, w, b, tc, g.stake.currency, g.stake.buyInCents, g.rated,
          g.result, g.termination, g.abortedBy, g.pgn, g.moveTimesMs.map((x) => Math.round(x)),
          changes?.[w]?.before ?? null, changes?.[w]?.after ?? null, changes?.[b]?.before ?? null, changes?.[b]?.after ?? null],
      );

      if (changes) {
        const ws = scoreFromResult(g.result);
        await c.query(
          `INSERT INTO rating_history (user_id, time_control, game_id, rating_before, rating_after, k_factor, score)
           VALUES ($1,$3,$4,$5,$6,$7,$8), ($2,$3,$4,$9,$10,$11,$12)`,
          [w, b, tc, g.gameId,
            changes[w]!.before, changes[w]!.after, changes[w]!.k, ws,
            changes[b]!.before, changes[b]!.after, changes[b]!.k, 1 - ws],
        );
      }
      return { gameId: g.gameId, rated: g.rated, changes, duplicate: false };
    });
  }

  async getProfile(pseudo: string): Promise<Omit<PlayerProfile, "liveGameId"> | null> {
    if (typeof pseudo !== "string" || pseudo.length < 1 || pseudo.length > 64) return null;
    const u = await this.pool.query<{ id: string; display_flag: string | null; created_at: Date; state: string }>(
      "SELECT id, display_flag, created_at, state FROM users WHERE lower(id) = lower($1) ORDER BY (id = $1) DESC LIMIT 1", [pseudo],
    );
    const row = u.rows[0];
    if (!row || HIDDEN_STATES.includes(row.state)) return null;
    const [ratings, totals, recent, history] = await Promise.all([
      this.getRatings(row.id),
      this.pool.query<{ games: string; wins: string; draws: string; losses: string }>(
        `SELECT count(*) AS games,
                count(*) FILTER (WHERE (result = '1-0' AND white_id = $1) OR (result = '0-1' AND black_id = $1)) AS wins,
                count(*) FILTER (WHERE result = '1/2-1/2') AS draws,
                count(*) FILTER (WHERE (result = '0-1' AND white_id = $1) OR (result = '1-0' AND black_id = $1)) AS losses
           FROM games WHERE (white_id = $1 OR black_id = $1) AND termination <> 'aborted'`, [row.id],
      ),
      this.listGames(row.id, 10),
      this.pool.query<{ time_control: string; rating_before: number; rating_after: number; created_at: Date }>(
        `SELECT time_control, rating_before, rating_after, created_at FROM (
           SELECT id, time_control, rating_before, rating_after, created_at, row_number() OVER (PARTITION BY time_control ORDER BY id DESC) AS rn
             FROM rating_history WHERE user_id = $1) h
          WHERE rn <= $2 ORDER BY id ASC`, [row.id, HISTORY_POINTS],
      ),
    ]);
    const t = totals.rows[0]!;
    const ratingHistory: Partial<Record<TimeControlId, RatingPoint[]>> = {};
    for (const h of history.rows) {
      if (!(TCS as readonly string[]).includes(h.time_control)) continue;
      const pts = (ratingHistory[h.time_control as TimeControlId] ??= []);
      // point de départ : l'Elo avant la première partie affichée
      if (!pts.length) pts.push({ at: h.created_at.toISOString(), rating: h.rating_before });
      pts.push({ at: h.created_at.toISOString(), rating: h.rating_after });
    }
    return {
      userId: row.id, flag: row.display_flag, memberSince: row.created_at.toISOString(), ratings,
      totals: { games: Number(t.games), wins: Number(t.wins), draws: Number(t.draws), losses: Number(t.losses) },
      recent: recent.filter((g) => g.outcome !== "aborted"),
      ratingHistory,
    };
  }

  async tournamentPgns(tournamentId: string): Promise<Array<{ gameId: string; pgn: string }>> {
    const r = await this.pool.query<{ id: string; pgn: string }>(
      "SELECT id, pgn FROM games WHERE tournament_id = $1 AND termination <> 'aborted' AND pgn <> '' ORDER BY ended_at ASC LIMIT 5000", [tournamentId]);
    return r.rows.map((x) => ({ gameId: x.id, pgn: x.pgn }));
  }

  async exportPgns(userId: string, max: number): Promise<string[]> {
    const r = await this.pool.query<{ pgn: string }>(
      `SELECT pgn FROM games WHERE (white_id = $1 OR black_id = $1) AND termination <> 'aborted' AND pgn <> ''
        ORDER BY ended_at ASC LIMIT $2`, [userId, Math.min(Math.max(1, max), 20_000)],
    );
    return r.rows.map((x) => x.pgn);
  }

  async leaderboard(tc: TimeControlId, limit: number, me?: string, country?: string): Promise<{ entries: LeaderboardEntry[]; me: LeaderboardEntry | null }> {
    const n = Math.min(Math.max(1, Math.floor(limit)), 200);
    const cc = country && /^[A-Z]{2}$/.test(country) ? country : null;
    const r = await this.pool.query<{ user_id: string; rating: number; games: number; peak: number; display_flag: string | null; rank: string }>(
      `SELECT r.user_id, r.rating, r.games, r.peak, u.display_flag,
              rank() OVER (ORDER BY r.rating DESC) AS rank
         FROM ratings r JOIN users u ON u.id = r.user_id
        WHERE r.time_control = $1 AND r.games > 0 AND u.state <> ALL($2::account_state[]) AND ($4::text IS NULL OR u.display_flag = $4)
        ORDER BY r.rating DESC, r.games DESC, r.user_id LIMIT $3`, [tc, HIDDEN_STATES, n, cc],
    );
    const entries = r.rows.map((x) => ({ rank: Number(x.rank), userId: x.user_id, flag: x.display_flag, rating: x.rating, games: x.games, peak: x.peak }));
    let mine = me ? entries.find((e) => e.userId === me) ?? null : null;
    if (me && !mine) {
      const m = await this.pool.query<{ rating: number; games: number; peak: number; display_flag: string | null; better: string }>(
        `SELECT r.rating, r.games, r.peak, u.display_flag,
                (SELECT count(*) FROM ratings o JOIN users ou ON ou.id = o.user_id
                  WHERE o.time_control = $2 AND o.games > 0 AND o.rating > r.rating AND ou.state <> ALL($3::account_state[])
                    AND ($4::text IS NULL OR ou.display_flag = $4)) AS better
           FROM ratings r JOIN users u ON u.id = r.user_id
          WHERE r.user_id = $1 AND r.time_control = $2 AND r.games > 0 AND ($4::text IS NULL OR u.display_flag = $4)`, [me, tc, HIDDEN_STATES, cc],
      );
      const x = m.rows[0];
      if (x) mine = { rank: Number(x.better) + 1, userId: me, flag: x.display_flag, rating: x.rating, games: x.games, peak: x.peak };
    }
    return { entries, me: mine };
  }

  async listGames(userId: string, limit: number, before?: string): Promise<GameHistoryItem[]> {
    const n = Math.min(Math.max(1, Math.floor(limit)), 100);
    const r = await this.pool.query<GameRow>(
      // deux index (white_id, ended_at) et (black_id, ended_at) : une sous-requête par couleur
      `SELECT ${HISTORY_COLS} FROM (
         (SELECT ${HISTORY_COLS} FROM games WHERE white_id = $1 AND ($3::timestamptz IS NULL OR ended_at < $3) ORDER BY ended_at DESC LIMIT $2)
         UNION ALL
         (SELECT ${HISTORY_COLS} FROM games WHERE black_id = $1 AND ($3::timestamptz IS NULL OR ended_at < $3) ORDER BY ended_at DESC LIMIT $2)
       ) g ORDER BY ended_at DESC LIMIT $2`,
      [userId, n, before ?? null],
    );
    return r.rows.map((row) => toHistoryItem(row, userId));
  }

  async getGame(userId: string, gameId: string): Promise<GameHistoryDetail | null> {
    if (!/^[0-9a-f-]{36}$/i.test(gameId)) return null;
    const r = await this.pool.query<GameRow>(
      `SELECT ${HISTORY_COLS}, pgn FROM games WHERE id = $1 AND (white_id = $2 OR black_id = $2)`, [gameId, userId],
    );
    const row = r.rows[0];
    return row ? { ...toHistoryItem(row, userId), pgn: row.pgn, moveTimesMs: row.move_times_ms ?? [] } : null;
  }

  async getGamePublic(gameId: string, viewer: string): Promise<GameHistoryDetail | null> {
    if (!/^[0-9a-f-]{36}$/i.test(gameId)) return null;
    const r = await this.pool.query<GameRow & { white_id: string; black_id: string }>(
      `SELECT ${HISTORY_COLS}, pgn FROM games WHERE id = $1`, [gameId]);
    const row = r.rows[0];
    if (!row) return null;
    const pov = viewer === row.black_id ? row.black_id : row.white_id;
    return { ...toHistoryItem(row, pov), player: pov, pgn: row.pgn, moveTimesMs: row.move_times_ms ?? [] };
  }

  async listRepertoireGames(userId: string, limit: number): Promise<RepertoireGame[]> {
    const n = Math.min(Math.max(1, Math.floor(limit)), 1000);
    const cols = `${HISTORY_COLS}, pgn`;
    const r = await this.pool.query<GameRow>(
      `SELECT ${cols} FROM (
         (SELECT ${cols} FROM games WHERE white_id = $1 AND termination <> 'aborted' ORDER BY ended_at DESC LIMIT $2)
         UNION ALL
         (SELECT ${cols} FROM games WHERE black_id = $1 AND termination <> 'aborted' ORDER BY ended_at DESC LIMIT $2)
       ) g ORDER BY ended_at DESC LIMIT $2`,
      [userId, n],
    );
    return r.rows.map((row) => toRepertoireGame(row, userId));
  }

  async getSettings(userId: string): Promise<unknown | null> {
    const r = await this.pool.query<{ data: unknown }>("SELECT data FROM user_settings WHERE user_id = $1", [userId]);
    return r.rows[0]?.data ?? null;
  }

  async saveSettings(userId: string, data: unknown): Promise<void> {
    await this.ensureUser(userId);
    await this.pool.query(
      `INSERT INTO user_settings (user_id, data) VALUES ($1, $2::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [userId, JSON.stringify(data)]);
  }

  async getRepertoire(userId: string): Promise<{ data: unknown; updatedAt: string } | null> {
    const r = await this.pool.query<{ data: unknown; updated_at: Date }>("SELECT data, updated_at FROM user_repertoire WHERE user_id = $1", [userId]);
    const row = r.rows[0];
    return row ? { data: row.data, updatedAt: row.updated_at.toISOString() } : null;
  }

  async listReminders(): Promise<Array<{ userId: string; reminder: unknown; days: unknown }>> {
    const r = await this.pool.query<{ user_id: string; r: unknown; d: unknown }>(
      "SELECT user_id, data->'reminder' AS r, data->'days' AS d FROM user_repertoire WHERE data ? 'reminder' AND (data->'reminder'->>'on') = 'true' LIMIT 20000");
    return r.rows.map((x) => ({ userId: x.user_id, reminder: x.r, days: x.d }));
  }
  async trainingDays(userIds: string[]): Promise<Map<string, { days: unknown; tz: unknown }>> {
    if (!userIds.length) return new Map();
    const r = await this.pool.query<{ user_id: string; d: unknown; tz: unknown }>(
      "SELECT user_id, data->'days' AS d, data->'reminder'->>'tz' AS tz FROM user_repertoire WHERE user_id = ANY($1::text[])", [userIds]);
    return new Map(r.rows.map((x) => [x.user_id, { days: x.d, tz: x.tz }]));
  }
  async friendedBy(userId: string): Promise<Set<string>> {
    const r = await this.pool.query<{ user_id: string }>("SELECT user_id FROM friendships WHERE friend_id = $1", [userId]);
    return new Set(r.rows.map((x) => x.user_id));
  }

  async getBases(userId: string): Promise<{ data: unknown; updatedAt: string } | null> {
    const r = await this.pool.query<{ data: unknown; updated_at: Date }>("SELECT data, updated_at FROM user_bases WHERE user_id = $1", [userId]);
    const row = r.rows[0];
    return row ? { data: row.data, updatedAt: row.updated_at.toISOString() } : null;
  }

  async saveBases(userId: string, data: unknown): Promise<{ updatedAt: string }> {
    await this.ensureUser(userId);
    const r = await this.pool.query<{ updated_at: Date }>(
      `INSERT INTO user_bases (user_id, data) VALUES ($1, $2::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now() RETURNING updated_at`,
      [userId, JSON.stringify(data)],
    );
    return { updatedAt: r.rows[0]!.updated_at.toISOString() };
  }

  async saveRepertoire(userId: string, data: unknown): Promise<{ updatedAt: string }> {
    await this.ensureUser(userId);
    const r = await this.pool.query<{ updated_at: Date }>(
      `INSERT INTO user_repertoire (user_id, data) VALUES ($1, $2::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now() RETURNING updated_at`,
      [userId, JSON.stringify(data)],
    );
    return { updatedAt: r.rows[0]!.updated_at.toISOString() };
  }

  async saveImportedGames(userId: string, games: ImportedGame[]): Promise<number> {
    if (!games.length) return 0;
    await this.ensureUser(userId);
    let added = 0;
    // par paquets de 100 lignes
    for (let i = 0; i < games.length; i += 100) {
      const part = games.slice(i, i + 100);
      const vals: unknown[] = [];
      const rows = part.map((g, k) => {
        vals.push(userId, g.source, g.extId, g.account, g.playedAt, g.color, g.opponent, g.outcome, g.speed, g.opening, g.pgn);
        const b = k * 11;
        return `(${Array.from({ length: 11 }, (_, j) => `$${b + j + 1}`).join(",")})`;
      });
      const r = await this.pool.query(
        `INSERT INTO imported_games (user_id, source, ext_id, account, played_at, color, opponent, outcome, speed, opening, pgn)
         VALUES ${rows.join(",")} ON CONFLICT DO NOTHING`, vals);
      added += r.rowCount ?? 0;
    }
    return added;
  }

  async listImportedGames(userId: string, limit: number): Promise<ImportedGame[]> {
    const r = await this.pool.query<{ source: "lichess" | "pgn" | "chesscom"; ext_id: string; account: string; played_at: Date; color: "w" | "b"; opponent: string; outcome: ImportedGame["outcome"]; speed: string; opening: string | null; pgn: string }>(
      `SELECT source, ext_id, account, played_at, color, opponent, outcome, speed, opening, pgn FROM imported_games
        WHERE user_id = $1 ORDER BY played_at DESC LIMIT $2`, [userId, Math.min(Math.max(1, Math.floor(limit)), 2000)]);
    return r.rows.map((x) => ({ source: x.source, extId: x.ext_id, account: x.account, playedAt: new Date(x.played_at).toISOString(), color: x.color, opponent: x.opponent, outcome: x.outcome, speed: x.speed, opening: x.opening, pgn: x.pgn }));
  }

  async deleteImportedGames(userId: string, source?: "lichess" | "pgn" | "chesscom"): Promise<number> {
    const r = source
      ? await this.pool.query("DELETE FROM imported_games WHERE user_id = $1 AND source = $2", [userId, source])
      : await this.pool.query("DELETE FROM imported_games WHERE user_id = $1", [userId]);
    return r.rowCount ?? 0;
  }
  async listFriends(userId: string): Promise<Array<{ userId: string; flag: string | null; rating: number }>> {
    const r = await this.pool.query<{ id: string; display_flag: string | null; rating: number | null }>(
      `SELECT u.id, u.display_flag, r.rating FROM friendships f
         JOIN users u ON u.id = f.friend_id
         LEFT JOIN ratings r ON r.user_id = u.id AND r.time_control = 'blitz_3_0'
       WHERE f.user_id = $1 AND u.state::text NOT IN ('suspended', 'closed')
       ORDER BY lower(u.id)`, [userId]);
    return r.rows.map((x) => ({ userId: x.id, flag: x.display_flag, rating: x.rating ?? DEFAULT_RATING }));
  }

  async addFriend(userId: string, friendId: string): Promise<"ok" | "full"> {
    await this.ensureUser(userId);
    const n = await this.pool.query<{ n: string }>("SELECT count(*) AS n FROM friendships WHERE user_id = $1", [userId]);
    if (Number(n.rows[0]!.n) >= FRIENDS_MAX) {
      const has = await this.pool.query("SELECT 1 FROM friendships WHERE user_id = $1 AND friend_id = $2", [userId, friendId]);
      if (!has.rowCount) return "full";
    }
    await this.pool.query("INSERT INTO friendships (user_id, friend_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [userId, friendId]);
    return "ok";
  }

  async removeFriend(userId: string, friendId: string): Promise<void> {
    await this.pool.query("DELETE FROM friendships WHERE user_id = $1 AND friend_id = $2", [userId, friendId]);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
export class InMemoryGameRepository implements GameRepository {
  readonly games = new Map<string, { game: FinishedGame; recorded: RecordedGame; endedAt?: Date }>();
  private ratings = new Map<string, RatingState>();

  async ensureUser(): Promise<void> {}
  readonly states = new Map<string, AccountState>();
  async getAccountState(userId: string): Promise<AccountState> {
    return this.states.get(userId) ?? "active";
  }

  async getRatings(userId: string): Promise<Record<TimeControlId, RatingState>> {
    return Object.fromEntries(TCS.map((tc) => [tc, { ...(this.ratings.get(`${userId}|${tc}`) ?? fresh()) }])) as Record<TimeControlId, RatingState>;
  }

  async recordGame(g: FinishedGame): Promise<RecordedGame> {
    const prev = this.games.get(g.gameId);
    if (prev) return { ...prev.recorded, duplicate: true };
    let changes: Record<string, RatingChange> | null = null;
    if (g.rated) {
      const kw = `${g.white.userId}|${g.timeControl.id}`;
      const kb = `${g.black.userId}|${g.timeControl.id}`;
      const ws = this.ratings.get(kw) ?? fresh();
      const bs = this.ratings.get(kb) ?? fresh();
      const res = computeGameRatings(ws, bs, scoreFromResult(g.result));
      this.ratings.set(kw, nextState(ws, res.white));
      this.ratings.set(kb, nextState(bs, res.black));
      changes = { [g.white.userId]: res.white, [g.black.userId]: res.black };
    }
    const recorded: RecordedGame = { gameId: g.gameId, rated: g.rated, changes, duplicate: false };
    this.games.set(g.gameId, { game: g, recorded, endedAt: new Date() });
    return recorded;
  }

  private row(e: { game: FinishedGame; recorded: RecordedGame; endedAt?: Date }): GameRow {
    const g = e.game;
    const ch = e.recorded.changes;
    return {
      id: g.gameId, ended_at: e.endedAt ?? new Date(), time_control: g.timeControl.id, currency: g.stake.currency,
      buy_in_cents: g.stake.buyInCents, rated: g.rated, white_id: g.white.userId, black_id: g.black.userId,
      result: g.result, termination: g.termination,
      white_rating_before: ch?.[g.white.userId]?.before ?? null, white_rating_after: ch?.[g.white.userId]?.after ?? null,
      black_rating_before: ch?.[g.black.userId]?.before ?? null, black_rating_after: ch?.[g.black.userId]?.after ?? null,
      tournament_id: g.tournament?.tournamentId ?? null, move_times_ms: g.moveTimesMs, pgn: g.pgn,
    };
  }

  async listGames(userId: string, limit: number, before?: string): Promise<GameHistoryItem[]> {
    return [...this.games.values()]
      .filter((e) => e.game.white.userId === userId || e.game.black.userId === userId)
      .map((e) => this.row(e))
      .filter((r) => !before || new Date(r.ended_at) < new Date(before))
      .sort((a, b) => +new Date(b.ended_at) - +new Date(a.ended_at))
      .slice(0, Math.min(Math.max(1, limit), 100))
      .map((r) => toHistoryItem(r, userId));
  }

  async getGame(userId: string, gameId: string): Promise<GameHistoryDetail | null> {
    const e = this.games.get(gameId);
    if (!e || (e.game.white.userId !== userId && e.game.black.userId !== userId)) return null;
    const r = this.row(e);
    return { ...toHistoryItem(r, userId), pgn: r.pgn, moveTimesMs: r.move_times_ms };
  }

  async getGamePublic(gameId: string, viewer: string): Promise<GameHistoryDetail | null> {
    const e = this.games.get(gameId);
    if (!e) return null;
    const pov = viewer === e.game.black.userId ? viewer : e.game.white.userId;
    const r = this.row(e);
    return { ...toHistoryItem(r, pov), player: pov, pgn: r.pgn, moveTimesMs: r.move_times_ms };
  }

  async listRepertoireGames(userId: string, limit: number): Promise<RepertoireGame[]> {
    return [...this.games.values()]
      .filter((e) => (e.game.white.userId === userId || e.game.black.userId === userId) && e.game.termination !== "aborted")
      .map((e) => this.row(e))
      .sort((a, b) => +new Date(b.ended_at) - +new Date(a.ended_at))
      .slice(0, Math.min(Math.max(1, limit), 1000))
      .map((r) => toRepertoireGame(r, userId));
  }

  private settings = new Map<string, unknown>();
  async getSettings(userId: string): Promise<unknown | null> {
    return this.settings.get(userId) ?? null;
  }
  async saveSettings(userId: string, data: unknown): Promise<void> {
    this.settings.set(userId, data);
  }

  private bases = new Map<string, { data: unknown; updatedAt: string }>();
  async getBases(userId: string): Promise<{ data: unknown; updatedAt: string } | null> {
    return this.bases.get(userId) ?? null;
  }
  async saveBases(userId: string, data: unknown): Promise<{ updatedAt: string }> {
    const updatedAt = new Date().toISOString();
    this.bases.set(userId, { data, updatedAt });
    return { updatedAt };
  }

  private repertoires = new Map<string, { data: unknown; updatedAt: string }>();
  async listReminders(): Promise<Array<{ userId: string; reminder: unknown; days: unknown }>> {
    const out: Array<{ userId: string; reminder: unknown; days: unknown }> = [];
    for (const [userId, { data }] of this.repertoires) {
      const d = data as { reminder?: { on?: unknown }; days?: unknown } | null;
      if (d?.reminder && d.reminder.on === true) out.push({ userId, reminder: d.reminder, days: d.days ?? [] });
    }
    return out;
  }
  async trainingDays(userIds: string[]): Promise<Map<string, { days: unknown; tz: unknown }>> {
    const out = new Map<string, { days: unknown; tz: unknown }>();
    for (const id of userIds) {
      const d = this.repertoires.get(id)?.data as { days?: unknown; reminder?: { tz?: unknown } } | undefined;
      if (d) out.set(id, { days: d.days ?? [], tz: d.reminder?.tz ?? null });
    }
    return out;
  }
  async friendedBy(userId: string): Promise<Set<string>> {
    return new Set([...this.friends].filter(([, set]) => set.has(userId)).map(([id]) => id));
  }
  async getRepertoire(userId: string): Promise<{ data: unknown; updatedAt: string } | null> {
    return this.repertoires.get(userId) ?? null;
  }
  async saveRepertoire(userId: string, data: unknown): Promise<{ updatedAt: string }> {
    const updatedAt = new Date().toISOString();
    this.repertoires.set(userId, { data: JSON.parse(JSON.stringify(data)), updatedAt });
    return { updatedAt };
  }

  private imported = new Map<string, Map<string, ImportedGame>>();
  async saveImportedGames(userId: string, games: ImportedGame[]): Promise<number> {
    const m = this.imported.get(userId) ?? new Map<string, ImportedGame>();
    this.imported.set(userId, m);
    let added = 0;
    for (const g of games) { const k = `${g.source}:${g.extId}`; if (!m.has(k)) { m.set(k, { ...g }); added++; } }
    return added;
  }
  async listImportedGames(userId: string, limit: number): Promise<ImportedGame[]> {
    return [...(this.imported.get(userId)?.values() ?? [])].sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, limit);
  }
  async deleteImportedGames(userId: string, source?: "lichess" | "pgn" | "chesscom"): Promise<number> {
    const m = this.imported.get(userId);
    if (!m) return 0;
    let n = 0;
    for (const [k, g] of m) if (!source || g.source === source) { m.delete(k); n++; }
    return n;
  }

  async getProfile(pseudo: string): Promise<Omit<PlayerProfile, "liveGameId"> | null> {
    const ids = new Set<string>();
    for (const e of this.games.values()) { ids.add(e.game.white.userId); ids.add(e.game.black.userId); }
    for (const k of this.ratings.keys()) ids.add(k.split("|")[0]!);
    const id = [...ids].find((x) => x === pseudo) ?? [...ids].find((x) => x.toLowerCase() === pseudo.toLowerCase());
    if (!id || HIDDEN_STATES.includes(this.states.get(id) ?? "active")) return null;
    const all = (await this.listGames(id, 100)).filter((g) => g.outcome !== "aborted");
    const ratingHistory: Partial<Record<TimeControlId, RatingPoint[]>> = {};
    for (const e of [...this.games.values()].sort((a, b) => +(a.endedAt ?? 0) - +(b.endedAt ?? 0))) {
      const ch = e.recorded.changes?.[id];
      if (!ch) continue;
      const tc = e.game.timeControl.id;
      const pts = (ratingHistory[tc] ??= []);
      if (!pts.length) pts.push({ at: (e.endedAt ?? new Date()).toISOString(), rating: ch.before });
      pts.push({ at: (e.endedAt ?? new Date()).toISOString(), rating: ch.after });
      if (pts.length > HISTORY_POINTS + 1) pts.shift();
    }
    return {
      userId: id, flag: null, memberSince: null, ratings: await this.getRatings(id),
      totals: { games: all.length, wins: all.filter((g) => g.outcome === "win").length, draws: all.filter((g) => g.outcome === "draw").length, losses: all.filter((g) => g.outcome === "loss").length },
      recent: all.slice(0, 10),
      ratingHistory,
    };
  }

  async tournamentPgns(tournamentId: string): Promise<Array<{ gameId: string; pgn: string }>> {
    return [...this.games.values()].filter((x) => x.game.tournament?.tournamentId === tournamentId && x.game.termination !== "aborted" && x.game.pgn)
      .map((x) => ({ gameId: x.game.gameId, pgn: x.game.pgn }));
  }

  async exportPgns(userId: string, max: number): Promise<string[]> {
    return [...this.games.values()]
      .filter((e) => (e.game.white.userId === userId || e.game.black.userId === userId) && e.game.termination !== "aborted")
      .sort((a, b) => +(a.endedAt ?? 0) - +(b.endedAt ?? 0))
      .slice(0, max).map((e) => e.game.pgn);
  }

  async leaderboard(tc: TimeControlId, limit: number, me?: string, country?: string): Promise<{ entries: LeaderboardEntry[]; me: LeaderboardEntry | null }> {
    if (country) return { entries: [], me: null }; // pas de drapeaux en mémoire
    const rows = [...this.ratings.entries()]
      .filter(([k, r]) => k.endsWith(`|${tc}`) && r.games > 0 && !HIDDEN_STATES.includes(this.states.get(k.split("|")[0]!) ?? "active"))
      .map(([k, r]) => ({ userId: k.split("|")[0]!, ...r }))
      .sort((a, b) => b.rating - a.rating || b.games - a.games || a.userId.localeCompare(b.userId));
    const ranked = rows.map((r) => ({ rank: rows.filter((o) => o.rating > r.rating).length + 1, userId: r.userId, flag: null, rating: r.rating, games: r.games, peak: r.peak }));
    return { entries: ranked.slice(0, Math.min(Math.max(1, limit), 200)), me: ranked.find((e) => e.userId === me) ?? null };
  }

  private friends = new Map<string, Set<string>>();
  async listFriends(userId: string): Promise<Array<{ userId: string; flag: string | null; rating: number }>> {
    const ids = [...(this.friends.get(userId) ?? [])].filter((id) => !HIDDEN_STATES.includes(this.states.get(id) ?? "active"));
    ids.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    return Promise.all(ids.map(async (id) => ({ userId: id, flag: null, rating: (await this.getRatings(id)).blitz_3_0.rating })));
  }
  async addFriend(userId: string, friendId: string): Promise<"ok" | "full"> {
    const set = this.friends.get(userId) ?? new Set<string>();
    if (!set.has(friendId) && set.size >= FRIENDS_MAX) return "full";
    set.add(friendId);
    this.friends.set(userId, set);
    return "ok";
  }
  async removeFriend(userId: string, friendId: string): Promise<void> {
    this.friends.get(userId)?.delete(friendId);
  }
}
