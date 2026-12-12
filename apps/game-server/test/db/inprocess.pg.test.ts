/**
 * Anti-triche intégré au serveur de jeu (ANALYSIS_MODE=inprocess) et contrôle des gains
 * avant retrait, sur PostgreSQL réel et avec un vrai moteur (Stockfish WASM, profondeur réduite).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { Chess } from "chess.js";
import type { AnalysisRequest, VerdictEvent } from "@chessarena/shared";
import { createTestDb, pgAvailable, type TestDb } from "@chessarena/testkit/testDb";
import { PgLedger } from "../../src/settlement/ledger.js";
import { WithdrawalService } from "../../src/settlement/withdrawals.js";
import { InProcessAnalyser, PgAnalysisQueue, requestFromGame } from "../../src/anticheat/inprocess.js";
import { checkClearance } from "../../src/fairplay/clearance.js";
import { seedEur } from "../helpers.js";

let db: TestDb;
let ledger: PgLedger;
let queue: PgAnalysisQueue;
const verdicts: VerdictEvent[] = [];
const engine = `${process.execPath} ${createRequire(import.meta.url).resolve("stockfish/bin/stockfish-19-lite-single.js")}`;

// partie réelle de 30 demi-coups (assez pour être analysée)
const SAN = "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7 c4 c6 cxb5 axb5 Nc3 Bb7 Bg5 b4 Nb1 h6".split(" ");
const pgnOf = () => { const c = new Chess(); for (const m of SAN) c.move(m); return c.pgn(); };

async function user(id: string) {
  await db.pool.query("INSERT INTO users (id, username, kyc) VALUES ($1, $1, 'verified') ON CONFLICT DO NOTHING", [id]);
}
async function game(white: string, black: string, currency: "EUR" | "PLAY" = "EUR"): Promise<string> {
  const id = randomUUID();
  await db.pool.query(
    `INSERT INTO games (id, white_id, black_id, time_control, currency, buy_in_cents, rated, result, termination, pgn, move_times_ms, white_rating_before, black_rating_before)
     VALUES ($1,$2,$3,'blitz_3_2',$4,0,true,'1-0','resignation',$5,$6,1600,1550)`,
    [id, white, black, currency, pgnOf(), SAN.map((_, i) => 1500 + (i % 7) * 400)],
  );
  return id;
}

describe.skipIf(!pgAvailable())("anti-triche intégré : file PostgreSQL, analyse, contrôle avant retrait", () => {
  beforeAll(async () => {
    db = await createTestDb();
    ledger = new PgLedger(db.pool);
    queue = new PgAnalysisQueue(db.pool);
  });
  afterAll(async () => { await db?.drop(); });

  it("file : une tâche par partie, priorité relevée par un contrôle, reprise d'une tâche abandonnée, abandon après 5 essais", async () => {
    await user("q1"); await user("q2");
    const id = await game("q1", "q2", "PLAY");
    const req = (await requestFromGame(db.pool, id))!;
    expect(req).toMatchObject({ gameId: id, currency: "PLAY", players: { w: { userId: "q1", rating: 1600 }, b: { userId: "q2", rating: 1550 } } });
    expect(req.moveTimesMs).toHaveLength(30);
    await queue.submit(req);
    await queue.submit(req); // rejeu de la notification de fin de partie
    expect((await queue.counts()).queued).toBe(1);

    // un contrôle avant retrait passe devant une partie en jetons
    const other = await game("q1", "q2", "PLAY");
    await queue.submit((await requestFromGame(db.pool, other))!);
    await queue.enqueue(other, 14, "clearance");
    const first = (await queue.claim())!;
    expect(first).toMatchObject({ gameId: other, requestedDepth: 14, reason: "clearance" });

    // tâche « abandonnée » par un serveur arrêté : reprise
    await db.pool.query("UPDATE analysis_jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", [first.id]);
    const again = (await queue.claim())!;
    expect(again.id).toBe(first.id);
    expect(again.attempts).toBe(2);

    // échecs : nouvel essai différé, puis abandon définitif au 5e
    let j = again;
    for (let i = 0; i < 4; i++) {
      await queue.fail(j, new Error("moteur indisponible"), false);
      await db.pool.query("UPDATE analysis_jobs SET run_after = now() WHERE id = $1 AND status = 'queued'", [j.id]);
      const next = await queue.claim();
      if (!next || next.id !== j.id) break;
      j = next;
    }
    await queue.fail(j, new Error("moteur indisponible"), false);
    expect((await db.pool.query("SELECT status, attempts FROM analysis_jobs WHERE id = $1", [first.id])).rows[0]).toMatchObject({ status: "failed", attempts: 5 });
    // un contrôle la relance
    await queue.enqueue(other, 14, "clearance");
    expect((await db.pool.query("SELECT status, attempts FROM analysis_jobs WHERE id = $1", [first.id])).rows[0]).toMatchObject({ status: "queued", attempts: 0 });
    await db.pool.query("DELETE FROM analysis_jobs");
  });

  it("analyseur intégré : vraie analyse Stockfish MultiPV 2, signaux v3 enregistrés, tâche terminée", async () => {
    await user("a1"); await user("a2");
    const id = await game("a1", "a2", "EUR");
    await queue.submit((await requestFromGame(db.pool, id))!);
    const analyser = new InProcessAnalyser(db.pool, queue, {
      depth: 8, confirmDepth: 18, engineCommand: engine, includePlay: true, pollMs: 60_000,
      onVerdict: async (v) => { verdicts.push(v); },
    });
    const n = await analyser.tick();
    await analyser.stop();
    expect(n).toBe(1);
    const a = await db.pool.query("SELECT depth, engine FROM anticheat_analyses WHERE game_id = $1", [id]);
    expect(a.rows[0]).toMatchObject({ depth: 8 });
    expect(a.rows[0].engine).toMatch(/Stockfish/);
    const s = await db.pool.query("SELECT user_id, analysed_moves, critical_moves, deep_moves, top2_matched, blunders FROM anticheat_player_stats WHERE game_id = $1 ORDER BY color DESC", [id]);
    expect(s.rows).toHaveLength(2);
    for (const r of s.rows) {
      expect(r.analysed_moves).toBeGreaterThan(0);
      expect(r.critical_moves).not.toBeNull();
      expect(r.top2_matched).toBeGreaterThanOrEqual(0);
    }
    expect((await db.pool.query("SELECT status FROM analysis_jobs WHERE game_id = $1", [id])).rows[0].status).toBe("done");
    expect(verdicts).toHaveLength(0); // une seule partie : échantillon insuffisant, aucun verdict
  }, 180_000);

  it("parties en jetons ignorées si l'analyse est limitée à l'argent réel", async () => {
    await user("p1"); await user("p2");
    const id = await game("p1", "p2", "PLAY");
    await queue.submit((await requestFromGame(db.pool, id))!);
    const analyser = new InProcessAnalyser(db.pool, queue, { depth: 8, confirmDepth: 18, engineCommand: engine, includePlay: false, pollMs: 60_000, onVerdict: async () => {} });
    await analyser.tick();
    await analyser.stop();
    expect((await db.pool.query("SELECT count(*)::int AS n FROM anticheat_analyses WHERE game_id = $1", [id])).rows[0].n).toBe(0);
    expect((await db.pool.query("SELECT status FROM analysis_jobs WHERE game_id = $1", [id])).rows[0].status).toBe("done");
  });

  it("gains retirables après contrôle : analyse manquante → retenu puis libéré tout seul ; dossier ouvert → décision humaine", async () => {
    await seedEur(db.pool, ledger, "w1", 100_00);
    await user("w2");
    const g1 = await game("w1", "w2", "EUR");
    const pending: string[][] = [];
    const svc = new WithdrawalService(db.pool, ledger, undefined, {
      check: (c, u) => checkClearance(c, u, { minDepth: 8, lookbackDays: 30, minPlies: 20 }),
      onPending: (ids) => { pending.push(ids); },
    });
    const w = await svc.request("w1", 50_00);
    expect(await svc.processOne(w.id)).toBe("held");
    expect(pending).toEqual([[g1]]);
    const row = async () => (await db.pool.query("SELECT status, hold_reason FROM withdrawal_requests WHERE id = $1", [w.id])).rows[0];
    expect(await row()).toEqual({ status: "on_hold", hold_reason: "fairplay_pending" });
    // vue publique : rien ne trahit la vérification
    expect((await svc.list("w1"))[0]!.status).toBe("processing");
    // la tâche périodique ne l'envoie pas tant que l'analyse manque
    expect((await svc.process()).sent).toBe(0);

    // l'analyse arrive (analyseur intégré, vrai moteur) → libéré au passage suivant
    await queue.enqueue(g1, 8, "clearance");
    const analyser = new InProcessAnalyser(db.pool, queue, { depth: 8, confirmDepth: 18, engineCommand: engine, includePlay: true, pollMs: 60_000, onVerdict: async () => {} });
    await analyser.tick();
    await analyser.stop();
    expect((await svc.process()).sent).toBe(1);
    expect((await row()).status).toBe("sent");

    // dossier anti-triche ouvert : retenu, et PAS libéré automatiquement
    await db.pool.query("INSERT INTO anticheat_cases (user_id, status, level, score, reasons, trigger_game_ids) VALUES ('w1', 'open', 'watch', 45, '{}', $1::uuid[])", [[g1]]);
    const w2 = await svc.request("w1", 20_00);
    expect(await svc.processOne(w2.id)).toBe("held");
    expect((await db.pool.query("SELECT hold_reason FROM withdrawal_requests WHERE id = $1", [w2.id])).rows[0].hold_reason).toBe("fairplay_review");
    expect((await svc.process()).sent).toBe(0);
    expect(await checkClearance(db.pool, "w1", { minDepth: 8, lookbackDays: 30, minPlies: 20 })).toMatchObject({ cleared: false, reason: "fairplay_review" });

    // une partie trop courte ne bloque rien
    await seedEur(db.pool, ledger, "s1", 30_00);
    await db.pool.query(
      `INSERT INTO games (id, white_id, black_id, time_control, currency, buy_in_cents, rated, result, termination, pgn, move_times_ms)
       VALUES ($1,'s1','w2','blitz_3_2','EUR',0,true,'0-1','resignation','1. e4 e5 *','{1000,1000}')`, [randomUUID()],
    );
    expect(await checkClearance(db.pool, "s1", { minDepth: 8, lookbackDays: 30, minPlies: 20 })).toEqual({ cleared: true });
  }, 180_000);
});

export type { AnalysisRequest };
