import type pg from "pg";

/**
 * Contrôle fair-play AVANT tout retrait d'argent réel (« gains retirables après contrôle »).
 *
 * Un retrait n'est exécuté que si :
 *   1. toutes les parties en argent réel du joueur sur la période (duels ET parties de tournois
 *      payants) ont été analysées par le moteur à la profondeur requise ;
 *   2. aucun dossier anti-triche n'est ouvert à son nom ;
 *   3. aucune alerte d'intégrité ouverte (multi-comptes, partie arrangée…) ne le concerne.
 *
 * Sinon le retrait reste en attente, discrètement (vue publique « en cours de traitement ») :
 *   • `fairplay_pending` — analyses manquantes : elles sont demandées en priorité, et le retrait
 *     repart tout seul dès qu'elles sont faites et propres ;
 *   • `fairplay_review`  — dossier ou alerte ouverts : seule une décision humaine le libère.
 *
 * Les parties trop courtes pour être jugées (moins de `minPlies` demi-coups) ne bloquent rien.
 */
export interface ClearanceOptions {
  minDepth: number;
  lookbackDays: number;
  minPlies: number;
}

export const DEFAULT_CLEARANCE: ClearanceOptions = { minDepth: 14, lookbackDays: 30, minPlies: 20 };

export type ClearanceResult =
  | { cleared: true }
  | { cleared: false; reason: "fairplay_pending"; pendingGameIds: string[] }
  | { cleared: false; reason: "fairplay_review"; pendingGameIds: string[] };

type Queryable = Pick<pg.Pool, "query"> | Pick<pg.PoolClient, "query">;

export async function checkClearance(db: Queryable, userId: string, o: ClearanceOptions = DEFAULT_CLEARANCE): Promise<ClearanceResult> {
  const review = await db.query(
    `SELECT 1 FROM anticheat_cases WHERE user_id = $1 AND status = 'open'
     UNION ALL SELECT 1 FROM integrity_alerts WHERE status = 'open' AND $1 = ANY(users)
     LIMIT 1`, [userId],
  );
  const pending = await db.query<{ id: string }>(
    `SELECT g.id FROM games g
      WHERE (g.white_id = $1 OR g.black_id = $1) AND g.currency = 'EUR' AND g.aborted_by IS NULL
        AND g.ended_at > now() - make_interval(days => $2)
        AND COALESCE(array_length(g.move_times_ms, 1), 0) >= $3
        AND NOT EXISTS (SELECT 1 FROM anticheat_analyses a WHERE a.game_id = g.id AND a.depth >= $4)
      ORDER BY g.ended_at`, [userId, o.lookbackDays, o.minPlies, o.minDepth],
  );
  const ids = pending.rows.map((r) => r.id);
  if ((review.rowCount ?? 0) > 0) return { cleared: false, reason: "fairplay_review", pendingGameIds: ids };
  if (ids.length) return { cleared: false, reason: "fairplay_pending", pendingGameIds: ids };
  return { cleared: true };
}
