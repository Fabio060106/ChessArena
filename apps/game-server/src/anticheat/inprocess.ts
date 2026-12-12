import { createRequire } from "node:module";
import type pg from "pg";
import type { AnalysisRequest, AnalysisResult, Currency, TimeControlId, VerdictEvent } from "@chessarena/shared";
import { UciEngine } from "../../../../services/analysis/src/uci.js";
import { analyseGame, DEFAULT_METRICS } from "../../../../services/analysis/src/metrics.js";
import { PgAnalysisStore } from "../../../../services/analysis/src/store.js";
import { DEFAULT_RULES, type RuleConfig } from "../../../../services/analysis/src/rules.js";
import { PermanentJobError, processAnalysisJob, type JobOutcome } from "../../../../services/analysis/src/pipeline.js";

/**
 * Analyse anti-triche DANS le serveur de jeu (ANALYSIS_MODE=inprocess) : ni Redis, ni service séparé.
 *
 *   • file durable dans PostgreSQL (`analysis_jobs`) : une partie terminée n'est jamais perdue,
 *     même si le serveur redémarre ou s'endort ; les tâches abandonnées sont reprises ;
 *   • un seul moteur Stockfish, lancé à la demande avec une priorité système basse (nice 15) :
 *     les parties en cours passent toujours avant l'analyse ; arrêté après 5 min d'inactivité ;
 *   • même traitement que le service d'analyse (pipeline commun) : métriques, règle de décision,
 *     verdicts appliqués directement par le FairPlayEnforcer (le serveur de jeu reste le seul
 *     à modifier un compte).
 *
 * Priorités (plus petit = plus urgent) : contrôle avant retrait 0, argent réel 1, confirmation 2,
 * relance manuelle 3, jetons 10.
 */
export const JOB_PRIORITY = { clearance: 0, EUR: 1, confirm: 2, manual: 3, PLAY: 10 } as const;
const MAX_ATTEMPTS = 5;
/** une tâche « running » depuis plus longtemps est considérée comme abandonnée (crash) */
const STALE_MS = 20 * 60_000;

export type JobReason = "post_game" | "confirm" | "manual" | "clearance";

export interface QueuedJob {
  id: number;
  gameId: string;
  requestedDepth: number;
  reason: JobReason;
  request: AnalysisRequest | null;
  attempts: number;
}

export class PgAnalysisQueue {
  constructor(private readonly pool: pg.Pool) {}

  /** Fin de partie : une tâche par partie (rejouer la notification ne crée rien de plus). */
  async submit(req: AnalysisRequest): Promise<void> {
    await this.pool.query(
      `INSERT INTO analysis_jobs (game_id, requested_depth, reason, priority, request)
       VALUES ($1, 0, 'post_game', $2, $3) ON CONFLICT (game_id, requested_depth) DO NOTHING`,
      [req.gameId, req.currency === "EUR" ? JOB_PRIORITY.EUR : JOB_PRIORITY.PLAY, JSON.stringify(req)],
    );
  }

  /**
   * Réanalyse (confirmation, relance manuelle, contrôle avant retrait). Une tâche déjà en
   * file voit sa priorité relevée ; une tâche échouée est relancée.
   */
  async enqueue(gameId: string, depth: number, reason: Exclude<JobReason, "post_game">): Promise<void> {
    const priority = JOB_PRIORITY[reason];
    await this.pool.query(
      `INSERT INTO analysis_jobs (game_id, requested_depth, reason, priority)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (game_id, requested_depth) DO UPDATE
         SET priority = LEAST(analysis_jobs.priority, EXCLUDED.priority),
             status = CASE WHEN analysis_jobs.status = 'failed' THEN 'queued' ELSE analysis_jobs.status END,
             attempts = CASE WHEN analysis_jobs.status = 'failed' THEN 0 ELSE analysis_jobs.attempts END,
             run_after = CASE WHEN analysis_jobs.status = 'failed' THEN now() ELSE analysis_jobs.run_after END,
             updated_at = now()`,
      [gameId, depth, reason, priority],
    );
  }

  /** Prend la tâche la plus urgente (ou reprend une tâche abandonnée par un serveur arrêté). */
  async claim(): Promise<QueuedJob | null> {
    const r = await this.pool.query<{ id: string; game_id: string; requested_depth: number; reason: JobReason; request: AnalysisRequest | null; attempts: number }>(
      `UPDATE analysis_jobs SET status = 'running', locked_at = now(), attempts = attempts + 1, updated_at = now()
        WHERE id = (
          SELECT id FROM analysis_jobs
           WHERE (status = 'queued' AND run_after <= now())
              OR (status = 'running' AND locked_at < now() - make_interval(secs => $1))
           ORDER BY priority, created_at
           LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING id, game_id, requested_depth, reason, request, attempts`, [STALE_MS / 1000],
    );
    const x = r.rows[0];
    return x ? { id: Number(x.id), gameId: x.game_id, requestedDepth: x.requested_depth, reason: x.reason, request: x.request, attempts: x.attempts } : null;
  }

  async done(id: number): Promise<void> {
    await this.pool.query("UPDATE analysis_jobs SET status = 'done', last_error = NULL, updated_at = now() WHERE id = $1", [id]);
  }

  /** Échec : nouvel essai plus tard (attente exponentielle), abandon après 5 essais ou erreur définitive. */
  async fail(job: QueuedJob, err: Error, permanent: boolean): Promise<void> {
    const final = permanent || job.attempts >= MAX_ATTEMPTS;
    await this.pool.query(
      `UPDATE analysis_jobs SET status = $2, last_error = $3, run_after = now() + make_interval(secs => $4), updated_at = now() WHERE id = $1`,
      [job.id, final ? "failed" : "queued", err.message.slice(0, 500), Math.min(3600, 30 * 2 ** job.attempts)],
    );
  }

  async counts(): Promise<Record<"queued" | "running" | "done" | "failed", number>> {
    const r = await this.pool.query<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM analysis_jobs GROUP BY status");
    const out = { queued: 0, running: 0, done: 0, failed: 0 };
    for (const x of r.rows) out[x.status as keyof typeof out] = x.n;
    return out;
  }
}

/**
 * Requête d'analyse reconstruite depuis la partie enregistrée (partie jouée quand l'analyse
 * était désactivée, ou contrôle avant retrait). Les sorties d'onglet viennent des signaux de base.
 */
export async function requestFromGame(pool: pg.Pool, gameId: string): Promise<AnalysisRequest | null> {
  const g = await pool.query<{
    id: string; pgn: string; time_control: string; white_id: string; black_id: string; currency: Currency;
    white_rating_before: number | null; black_rating_before: number | null; move_times_ms: number[]; ended_at: Date;
  }>("SELECT * FROM games WHERE id = $1", [gameId]);
  const x = g.rows[0];
  if (!x) return null;
  const focus = await pool.query<{ user_id: string; focus_losses: number }>(
    "SELECT user_id, focus_losses FROM cheat_signals WHERE game_id = $1", [gameId],
  ).catch(() => ({ rows: [] as Array<{ user_id: string; focus_losses: number }> }));
  const lossOf = (u: string) => focus.rows.find((r) => r.user_id === u)?.focus_losses ?? 0;
  return {
    gameId: x.id, pgn: x.pgn, timeControl: x.time_control as TimeControlId, currency: x.currency,
    players: { w: { userId: x.white_id, rating: x.white_rating_before ?? 1500 }, b: { userId: x.black_id, rating: x.black_rating_before ?? 1500 } },
    moveTimesMs: x.move_times_ms ?? [], focusLoss: { w: lossOf(x.white_id), b: lossOf(x.black_id) }, endedAt: x.ended_at.toISOString(),
  };
}

/** Commande du moteur : STOCKFISH_CMD, sinon le build WASM complet du paquet npm `stockfish`. */
export function analysisEngineCommand(): string {
  if (process.env.STOCKFISH_CMD) return process.env.STOCKFISH_CMD;
  const require = createRequire(import.meta.url);
  return `${process.execPath} ${require.resolve("stockfish/bin/stockfish-19-single.js")}`;
}

export interface InProcessOptions {
  /** profondeur des analyses (jetons et argent réel) ; les règles v3 sont calibrées à 14 */
  depth: number;
  /** profondeur des confirmations avant blocage (règle v2) */
  confirmDepth: number;
  engineCommand: string;
  /** analyser aussi les parties en jetons (historique des joueurs avant l'argent réel) */
  includePlay: boolean;
  hashMb?: number;
  idleStopMs?: number;
  pollMs?: number;
  rules?: RuleConfig;
  onVerdict(v: VerdictEvent): Promise<unknown>;
  /** après chaque analyse (contrôles d'intégrité qui ont besoin des évaluations) */
  onAnalysed?(req: AnalysisRequest, r: AnalysisResult): Promise<void>;
  log?(msg: string): void;
}

export class InProcessAnalyser {
  private engine: UciEngine | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private stopped = true;
  private readonly store: PgAnalysisStore;
  processed = 0;

  constructor(private readonly pool: pg.Pool, readonly queue: PgAnalysisQueue, private readonly o: InProcessOptions) {
    this.store = new PgAnalysisStore(pool);
  }

  start(): void {
    this.stopped = false;
    this.schedule(1_000);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.engine?.quit();
    this.engine = null;
  }

  /** Réveil immédiat (nouvelle tâche urgente). */
  poke(): void {
    if (!this.stopped && !this.running) this.schedule(0);
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), ms);
    this.timer.unref?.();
  }

  /** Traite toutes les tâches prêtes, une à la fois, puis se rendort. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let n = 0;
    try {
      for (;;) {
        if (this.stopped && n > 0) break;
        const job = await this.queue.claim();
        if (!job) break;
        await this.runJob(job);
        n++;
      }
    } catch (e) {
      this.o.log?.(`[analyse] file indisponible : ${(e as Error).message}`);
    } finally {
      this.running = false;
      this.schedule(this.o.pollMs ?? 15_000);
    }
    return n;
  }

  private async runJob(job: QueuedJob): Promise<void> {
    try {
      const request = job.request ?? (await this.store.loadRequest(job.gameId)) ?? (await requestFromGame(this.pool, job.gameId));
      if (!request) throw new PermanentJobError(`partie ${job.gameId} introuvable`);
      if (request.currency !== "EUR" && !this.o.includePlay && job.reason === "post_game") {
        await this.queue.done(job.id);
        return;
      }
      const out = await this.process(job, request);
      await this.queue.done(job.id);
      this.processed++;
      if (out.verdicts.length) this.o.log?.(`[analyse] ${job.gameId} : ${out.verdicts.map((v) => `${v.userId} ${v.level}`).join(", ")}`);
    } catch (e) {
      const err = e as Error;
      this.o.log?.(`[analyse] ${job.gameId} en échec (essai ${job.attempts}) : ${err.message}`);
      await this.queue.fail(job, err, e instanceof PermanentJobError).catch(() => {});
    }
  }

  private process(job: QueuedJob, request: AnalysisRequest): Promise<JobOutcome> {
    return processAnalysisJob(
      { gameId: job.gameId, request, depth: job.requestedDepth || undefined, reason: job.reason === "post_game" ? "post_game" : job.reason === "confirm" ? "confirm" : "manual" },
      {
        store: this.store,
        analyse: (req, depth) => this.analyse(req, depth),
        enqueueConfirm: (gameId, depth) => this.queue.enqueue(gameId, depth, "confirm"),
        emitVerdict: (v) => this.o.onVerdict(v).then(() => {}),
        rules: { ...(this.o.rules ?? DEFAULT_RULES), confirmDepth: this.o.confirmDepth },
        depthTriage: this.o.depth,
        depthFull: this.o.depth,
        historyLimit: 20,
      },
    );
  }

  private async analyse(req: AnalysisRequest, depth: number): Promise<AnalysisResult> {
    const engine = await this.ensureEngine();
    const t = Date.now();
    await engine.newGame();
    const r = await analyseGame(req, (fen) => engine.evaluate(fen, depth, { multiPv: 2 }), DEFAULT_METRICS, depth);
    const out: AnalysisResult = { gameId: req.gameId, engine: engine.name, depth, players: r.players, moves: r.moves, durationMs: Date.now() - t };
    await this.o.onAnalysed?.(req, out).catch((e) => this.o.log?.(`[analyse] contrôle d'intégrité en échec : ${(e as Error).message}`));
    return out;
  }

  private async ensureEngine(): Promise<UciEngine> {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { this.engine?.quit(); this.engine = null; }, this.o.idleStopMs ?? 5 * 60_000);
    this.idleTimer.unref?.();
    if (this.engine?.alive) return this.engine;
    const e = new UciEngine({ command: this.o.engineCommand, hashMb: this.o.hashMb ?? 32, nice: 15, evalTimeoutMs: 120_000 });
    await e.init();
    this.engine = e;
    return e;
  }
}
