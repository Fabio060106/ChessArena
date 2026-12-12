import { createHmac } from "node:crypto";
import type pg from "pg";
import { parseIp } from "../net/geoFilter.js";

/**
 * Intégrité des compétitions à enjeu — ce que l'analyse des coups ne voit pas :
 *
 *   • MULTI-COMPTES : deux comptes vus sur la même connexion ou le même appareil, inscrits
 *     au même tournoi payant (une personne qui joue deux places, ou deux complices) ;
 *   • PARTIES ARRANGÉES (soft play) : nulle éclair par accord, abandon dans une position
 *     qui n'était pas perdue ;
 *   • SANDBAGGING : chute d'Elo volontaire (défaites expédiées) pour viser des tournois
 *     plus faibles.
 *
 * Rien n'est automatique : chaque signal ouvre une ALERTE pour revue humaine. Tant qu'une
 * alerte est ouverte, les retraits des joueurs concernés attendent (voir clearance.ts).
 *
 * VIE PRIVÉE : ni adresse IP ni identifiant d'appareil en clair — un condensat HMAC salé par
 * une clé serveur, purgé après 90 jours. Les adresses privées (réseau interne de l'hébergeur,
 * proxy non déclaré) sont ignorées : sinon tous les joueurs « partageraient » la même IP.
 */
export type AlertKind = "shared_fingerprint" | "soft_play" | "sandbagging" | "chip_dumping";

export interface IntegrityAlertView {
  id: number;
  kind: AlertKind;
  users: string[];
  gameIds: string[];
  tournamentId: string | null;
  score: number;
  details: Record<string, unknown>;
  status: "open" | "dismissed" | "confirmed";
  createdAt: string;
}

/** Plages non routables : jamais retenues comme « adresse du joueur ». */
export function isPublicIp(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const ip = raw.startsWith("::ffff:") ? raw.slice(7) : raw;
  const p = parseIp(ip);
  if (!p) return false;
  if (p.v === 4) {
    const n = Number(p.n);
    const inRange = (base: string, bits: number) => {
      const b = Number(parseIp(base)!.n);
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return ((n & mask) >>> 0) === ((b & mask) >>> 0);
    };
    return !(inRange("10.0.0.0", 8) || inRange("172.16.0.0", 12) || inRange("192.168.0.0", 16) || inRange("127.0.0.0", 8)
      || inRange("100.64.0.0", 10) || inRange("169.254.0.0", 16) || inRange("0.0.0.0", 8));
  }
  const top = Number(p.n >> 112n);
  return !(p.n === 1n || p.n === 0n || (top & 0xfe00) === 0xfc00 || (top & 0xffc0) === 0xfe80);
}

export const DEVICE_ID = /^[a-f0-9]{32}$/;

export class IntegrityService {
  private recent = new Map<string, number>();

  constructor(private readonly pool: pg.Pool, private readonly secret: string) {
    if (secret.length < 16) throw new Error("clé d'empreinte trop courte");
  }

  hash(kind: "ip" | "device", value: string): string {
    return createHmac("sha256", this.secret).update(`${kind}:${value}`).digest("hex");
  }

  /** Enregistre la connexion d'un joueur (au plus une écriture par empreinte et par 10 min). */
  async record(userId: string, ip: string | null, device: string | null): Promise<void> {
    const now = Date.now();
    const items: Array<["ip" | "device", string]> = [];
    if (isPublicIp(ip)) items.push(["ip", this.hash("ip", ip!.replace(/^::ffff:/, ""))]);
    if (device && DEVICE_ID.test(device)) items.push(["device", this.hash("device", device)]);
    for (const [kind, h] of items) {
      const key = `${userId}|${kind}|${h}`;
      if ((this.recent.get(key) ?? 0) > now - 10 * 60_000) continue;
      this.recent.set(key, now);
      await this.pool.query(
        `INSERT INTO session_fingerprints (user_id, kind, hash) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, kind, hash) DO UPDATE SET last_seen = now(), hits = session_fingerprints.hits + 1`,
        [userId, kind, h],
      );
    }
    if (this.recent.size > 50_000) this.recent.clear();
  }

  /** Paires de joueurs (parmi `users`) vues sur la même connexion ou le même appareil (30 derniers jours). */
  async sharedPairs(users: string[], days = 30): Promise<Array<{ a: string; b: string; kinds: Array<"ip" | "device"> }>> {
    if (users.length < 2) return [];
    const r = await this.pool.query<{ a: string; b: string; kind: "ip" | "device" }>(
      `SELECT DISTINCT x.user_id AS a, y.user_id AS b, x.kind
         FROM session_fingerprints x
         JOIN session_fingerprints y ON y.kind = x.kind AND y.hash = x.hash AND y.user_id > x.user_id
        WHERE x.user_id = ANY($1) AND y.user_id = ANY($1)
          AND x.last_seen > now() - make_interval(days => $2) AND y.last_seen > now() - make_interval(days => $2)`,
      [users, days],
    );
    const pairs = new Map<string, { a: string; b: string; kinds: Array<"ip" | "device"> }>();
    for (const x of r.rows) {
      const k = `${x.a}|${x.b}`;
      const p = pairs.get(k) ?? { a: x.a, b: x.b, kinds: [] };
      if (!p.kinds.includes(x.kind)) p.kinds.push(x.kind);
      pairs.set(k, p);
    }
    return [...pairs.values()];
  }

  /** Ouvre une alerte (idempotent : une même situation ne crée qu'une alerte). */
  async alert(a: { kind: AlertKind; users: string[]; gameIds?: string[]; tournamentId?: string | null; score: number; details: Record<string, unknown>; dedupeKey: string }): Promise<boolean> {
    const r = await this.pool.query(
      `INSERT INTO integrity_alerts (kind, users, game_ids, tournament_id, score, details, dedupe_key)
       VALUES ($1, $2, $3::uuid[], $4, $5, $6, $7) ON CONFLICT (dedupe_key) DO NOTHING`,
      [a.kind, [...a.users].sort(), a.gameIds ?? [], a.tournamentId ?? null, a.score, JSON.stringify(a.details), a.dedupeKey],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /** Départ d'un tournoi payant : inscrits partageant une connexion ou un appareil. */
  async checkTournament(tournamentId: string, users: string[]): Promise<number> {
    let n = 0;
    for (const p of await this.sharedPairs(users)) {
      const device = p.kinds.includes("device");
      if (await this.alert({
        kind: "shared_fingerprint", users: [p.a, p.b], tournamentId, score: device ? 70 : 35,
        details: { kinds: p.kinds, note: device ? "même appareil" : "même connexion (foyer, club ou même personne)" },
        dedupeKey: `fp:${tournamentId}:${p.a}:${p.b}`,
      })) n++;
    }
    return n;
  }

  /**
   * Fin d'une partie en argent réel (duel ou tournoi). Signaux sans moteur :
   *   — nulle par accord en moins de 30 demi-coups ;
   *   — abandon avant le 20e demi-coup ;
   * le score monte si les deux joueurs partagent une connexion ou un appareil.
   */
  async checkGame(g: { gameId: string; tournamentId: string | null; white: string; black: string; result: string; termination: string; plies: number }): Promise<boolean> {
    let reason: string | null = null;
    let score = 0;
    if (g.result === "1/2-1/2" && g.termination === "agreement" && g.plies < 30) { reason = `nulle par accord après ${g.plies} demi-coups`; score = 30; }
    else if (g.termination === "resignation" && g.plies < 20) { reason = `abandon après ${g.plies} demi-coups`; score = 25; }
    if (!reason) return false;
    const shared = (await this.sharedPairs([g.white, g.black]))[0];
    if (shared) score += shared.kinds.includes("device") ? 40 : 20;
    return this.alert({
      kind: "soft_play", users: [g.white, g.black], gameIds: [g.gameId], tournamentId: g.tournamentId, score,
      details: { reason, sharedFingerprint: shared?.kinds ?? [] }, dedupeKey: `soft:${g.gameId}`,
    });
  }

  /**
   * Après analyse moteur : abandon (ou défaite au temps sans jouer) dans une position qui
   * n'était PAS perdue — le joueur offre la victoire (transfert d'argent entre complices).
   * `evalForLoser` : dernière évaluation du point de vue du perdant, en centipions.
   */
  async checkThrownGame(g: { gameId: string; tournamentId: string | null; loser: string; winner: string; termination: string; evalForLoser: number; plies: number }): Promise<boolean> {
    if (g.termination !== "resignation" || g.evalForLoser < -100) return false;
    const shared = (await this.sharedPairs([g.loser, g.winner]))[0];
    const score = (g.evalForLoser >= 150 ? 60 : 40) + (shared ? 20 : 0);
    return this.alert({
      kind: "chip_dumping", users: [g.loser, g.winner], gameIds: [g.gameId], tournamentId: g.tournamentId, score,
      details: { reason: `abandon dans une position à ${(g.evalForLoser / 100).toFixed(1)} pour le perdant`, plies: g.plies, sharedFingerprint: shared?.kinds ?? [] },
      dedupeKey: `thrown:${g.gameId}`,
    });
  }

  /**
   * Sandbagging : Elo en chute d'au moins 150 points sur 7 jours, avec une majorité de
   * défaites expédiées (abandon ou temps avant le 20e demi-coup).
   */
  async checkSandbagging(userId: string, timeControl: string): Promise<boolean> {
    const r = await this.pool.query<{ drop: number; losses: number; quick: number; game_ids: string[] }>(
      `WITH mine AS (
         SELECT id, ended_at, termination, COALESCE(array_length(move_times_ms, 1), 0) AS plies,
                CASE WHEN white_id = $1 THEN white_rating_before ELSE black_rating_before END AS before,
                CASE WHEN white_id = $1 THEN white_rating_after ELSE black_rating_after END AS after,
                (white_id = $1 AND result = '0-1') OR (black_id = $1 AND result = '1-0') AS lost
           FROM games
          WHERE (white_id = $1 OR black_id = $1) AND time_control = $2 AND rated AND aborted_by IS NULL
            AND ended_at > now() - interval '7 days')
       SELECT COALESCE(max(before) - (SELECT after FROM mine WHERE after IS NOT NULL ORDER BY ended_at DESC LIMIT 1), 0)::int AS drop,
              count(*) FILTER (WHERE lost)::int AS losses,
              count(*) FILTER (WHERE lost AND termination IN ('resignation', 'timeout') AND plies < 20)::int AS quick,
              COALESCE(array_agg(id) FILTER (WHERE lost AND termination IN ('resignation', 'timeout') AND plies < 20), '{}') AS game_ids
         FROM mine`, [userId, timeControl],
    );
    const x = r.rows[0];
    if (!x || x.drop < 150 || x.losses < 5 || x.quick / x.losses < 0.6) return false;
    const week = Math.floor(Date.now() / (7 * 24 * 3600_000));
    return this.alert({
      kind: "sandbagging", users: [userId], gameIds: x.game_ids.slice(0, 50), score: Math.min(90, 30 + Math.round(x.drop / 10)),
      details: { timeControl, drop: x.drop, losses: x.losses, quickLosses: x.quick }, dedupeKey: `sandbag:${userId}:${timeControl}:${week}`,
    });
  }

  async list(status: "open" | "dismissed" | "confirmed" = "open", limit = 100): Promise<IntegrityAlertView[]> {
    const r = await this.pool.query(
      "SELECT * FROM integrity_alerts WHERE status = $1 ORDER BY score DESC, created_at DESC LIMIT $2", [status, limit],
    );
    return r.rows.map((x) => ({
      id: Number(x.id), kind: x.kind, users: x.users, gameIds: x.game_ids, tournamentId: x.tournament_id, score: x.score,
      details: x.details, status: x.status, createdAt: x.created_at.toISOString(),
    }));
  }

  /**
   * Décision humaine. « Écartée » : les retraits retenus pour revue repartent dans la file
   * d'exécution (le contrôle fair-play est refait au passage suivant ; un autre dossier
   * ouvert les retiendrait encore). « Confirmée » : les retraits restent retenus — la suite
   * (bannissement, remboursements) passe par un dossier anti-triche.
   */
  async review(id: number, decision: "dismissed" | "confirmed", by: string, note: string): Promise<IntegrityAlertView | null> {
    const r = await this.pool.query(
      `UPDATE integrity_alerts SET status = $2, reviewed_by = $3, note = $4, reviewed_at = now()
        WHERE id = $1 AND status = 'open' RETURNING *`, [id, decision, by, note.trim().slice(0, 500)],
    );
    const x = r.rows[0];
    if (!x) return null;
    if (decision === "dismissed") {
      await this.pool.query(
        "UPDATE withdrawal_requests SET status = 'requested', hold_reason = NULL, updated_at = now() WHERE user_id = ANY($1) AND status = 'on_hold' AND hold_reason = 'fairplay_review'",
        [x.users],
      );
    }
    return { id: Number(x.id), kind: x.kind, users: x.users, gameIds: x.game_ids, tournamentId: x.tournament_id, score: x.score, details: x.details, status: x.status, createdAt: x.created_at.toISOString() };
  }

  /** Purge des empreintes de plus de 90 jours (vie privée). */
  async purge(): Promise<number> {
    const r = await this.pool.query("DELETE FROM session_fingerprints WHERE last_seen < now() - interval '90 days'");
    return r.rowCount ?? 0;
  }
}
