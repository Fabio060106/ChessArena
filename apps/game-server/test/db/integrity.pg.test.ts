/**
 * Intégrité des compétitions à enjeu (multi-comptes, parties arrangées, sandbagging) sur PostgreSQL réel.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createTestDb, pgAvailable, type TestDb } from "@chessarena/testkit/testDb";
import { PgLedger } from "../../src/settlement/ledger.js";
import { WithdrawalService } from "../../src/settlement/withdrawals.js";
import { IntegrityService } from "../../src/fairplay/integrity.js";
import { checkClearance } from "../../src/fairplay/clearance.js";
import { seedEur } from "../helpers.js";

let db: TestDb;
let svc: IntegrityService;
const DEV_A = "0123456789abcdef0123456789abcdef";
const DEV_B = "fedcba9876543210fedcba9876543210";

async function user(id: string) {
  await db.pool.query("INSERT INTO users (id, username, kyc) VALUES ($1, $1, 'verified') ON CONFLICT DO NOTHING", [id]);
}

describe.skipIf(!pgAvailable())("intégrité des tournois payants", () => {
  beforeAll(async () => {
    db = await createTestDb();
    svc = new IntegrityService(db.pool, "secret-de-test-assez-long");
  });
  afterAll(async () => { await db?.drop(); });

  it("empreintes : condensats seulement, IP privées ignorées, appareil invalide ignoré", async () => {
    for (const u of ["a", "b", "c", "d"]) await user(u);
    await svc.record("a", "203.0.113.7", DEV_A);
    await svc.record("b", "::ffff:203.0.113.7", DEV_B);   // même box internet
    await svc.record("c", "10.0.0.5", DEV_A);             // même appareil ; IP interne de l'hébergeur ignorée
    await svc.record("d", "10.0.0.5", "pas-un-identifiant");
    const rows = (await db.pool.query("SELECT user_id, kind, hash FROM session_fingerprints ORDER BY user_id, kind")).rows;
    expect(rows.map((r) => `${r.user_id}:${r.kind}`)).toEqual(["a:device", "a:ip", "b:device", "b:ip", "c:device"]);
    // jamais en clair
    expect(JSON.stringify(rows)).not.toContain("203.0.113.7");
    expect(JSON.stringify(rows)).not.toContain(DEV_A);
    const pairs = await svc.sharedPairs(["a", "b", "c", "d"]);
    expect(pairs).toEqual(expect.arrayContaining([
      { a: "a", b: "b", kinds: ["ip"] },
      { a: "a", b: "c", kinds: ["device"] },
    ]));
    expect(pairs).toHaveLength(2);
  });

  it("départ d'un tournoi payant : une alerte par paire suspecte, sans doublon", async () => {
    const t = randomUUID();
    expect(await svc.checkTournament(t, ["a", "b", "c", "d"])).toBe(2);
    expect(await svc.checkTournament(t, ["a", "b", "c", "d"])).toBe(0);
    const open = await svc.list();
    const device = open.find((x) => x.users.join() === "a,c")!;
    expect(device).toMatchObject({ kind: "shared_fingerprint", tournamentId: t, score: 70 });
    expect(open.find((x) => x.users.join() === "a,b")!.score).toBe(35);
  });

  it("parties arrangées : nulle éclair, abandon précoce, abandon dans une position gagnante", async () => {
    for (const u of ["x", "y"]) await user(u);
    const g1 = randomUUID(), g2 = randomUUID(), g3 = randomUUID();
    expect(await svc.checkGame({ gameId: g1, tournamentId: null, white: "x", black: "y", result: "1/2-1/2", termination: "agreement", plies: 12 })).toBe(true);
    expect(await svc.checkGame({ gameId: g2, tournamentId: null, white: "x", black: "y", result: "1/2-1/2", termination: "agreement", plies: 60 })).toBe(false);
    // partenaires sur le même appareil : score relevé
    expect(await svc.checkGame({ gameId: g3, tournamentId: null, white: "a", black: "c", result: "0-1", termination: "resignation", plies: 14 })).toBe(true);
    const soft = (await svc.list()).filter((x) => x.kind === "soft_play");
    expect(soft.find((x) => x.gameIds[0] === g3)!.score).toBe(25 + 40);
    // abandon à +2 pour le perdant (après analyse moteur)
    expect(await svc.checkThrownGame({ gameId: randomUUID(), tournamentId: null, loser: "x", winner: "y", termination: "resignation", evalForLoser: 210, plies: 50 })).toBe(true);
    // abandon dans une position perdue : normal
    expect(await svc.checkThrownGame({ gameId: randomUUID(), tournamentId: null, loser: "x", winner: "y", termination: "resignation", evalForLoser: -450, plies: 50 })).toBe(false);
  });

  it("sandbagging : chute de 150 points en une semaine à coups de défaites expédiées", async () => {
    await user("sb"); await user("opp");
    let r = 1800;
    for (let i = 0; i < 8; i++) {
      await db.pool.query(
        `INSERT INTO games (id, white_id, black_id, time_control, currency, buy_in_cents, rated, result, termination, pgn, move_times_ms,
           white_rating_before, white_rating_after, black_rating_before, black_rating_after, ended_at)
         VALUES ($1,'sb','opp','blitz_3_2','PLAY',0,true,'0-1','resignation','1. e4 e5 *','{0,0,800,900,700,1000}',$2,$3,1500,1510, now() - make_interval(hours => $4))`,
        [randomUUID(), r, r - 25, 8 - i],
      );
      r -= 25;
    }
    expect(await svc.checkSandbagging("sb", "blitz_3_2")).toBe(true);
    expect((await svc.list()).find((x) => x.kind === "sandbagging")).toMatchObject({ users: ["sb"], details: { drop: 200, losses: 8, quickLosses: 8 } });
    // un joueur qui perd normalement (longues parties) n'est pas visé
    expect(await svc.checkSandbagging("opp", "blitz_3_2")).toBe(false);
  });

  it("alerte ouverte → retraits retenus pour revue ; écartée → retraits relancés", async () => {
    const ledger = new PgLedger(db.pool);
    await seedEur(db.pool, ledger, "a", 40_00);
    const wd = new WithdrawalService(db.pool, ledger, undefined, { check: (c, u) => checkClearance(c, u) });
    const w = await wd.request("a", 20_00);
    expect(await wd.processOne(w.id)).toBe("held");
    expect((await db.pool.query("SELECT hold_reason FROM withdrawal_requests WHERE id = $1", [w.id])).rows[0].hold_reason).toBe("fairplay_review");
    for (const alert of (await svc.list()).filter((x) => x.users.includes("a"))) {
      expect(await svc.review(alert.id, "dismissed", "fabio", "même club, deux personnes différentes")).toMatchObject({ status: "dismissed" });
    }
    expect((await db.pool.query("SELECT status FROM withdrawal_requests WHERE id = $1", [w.id])).rows[0].status).toBe("requested");
    expect(await wd.processOne(w.id)).toBe("sent");
    // une décision déjà prise ne se rejoue pas
    const done = (await svc.list("dismissed"))[0]!;
    expect(await svc.review(done.id, "confirmed", "fabio", "")).toBeNull();
  });
});
