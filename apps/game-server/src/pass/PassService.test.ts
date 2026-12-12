import { describe, expect, it } from "vitest";
import type { SngSnapshot } from "@chessarena/shared";
import { acct, InMemoryLedger } from "../settlement/ledger.js";
import { describeEntry } from "../settlement/walletLabels.js";
import { upcomingOfficial, OFFICIAL_SCHEDULE, parisTime } from "../tournaments/official.js";
import { InMemoryPassStore, payRakeback, rakebackCents } from "./PassService.js";

describe("Pass ChessAurum", () => {
  it("remise : la commission au-delà du taux Pass (10 % → 7 % : 15 centimes sur 5 €)", () => {
    expect(rakebackCents(500, 1000, 700)).toBe(15);
    expect(rakebackCents(1000, 1000, 700)).toBe(30);
    expect(rakebackCents(0, 1000, 700)).toBe(0);      // freeroll
    expect(rakebackCents(500, 700, 700)).toBe(0);     // aucune réduction possible
  });

  it("essai gratuit : une seule fois, 30 jours, prolonge une période en cours", async () => {
    const s = new InMemoryPassStore();
    const now = new Date("2026-12-12T10:00:00Z");
    expect(await s.status("a", now)).toEqual({ active: false, endsAt: null, source: null, trialAvailable: true });
    const st = await s.startTrial("a", 30, now);
    expect(st).toMatchObject({ active: true, source: "beta_trial", trialAvailable: false, endsAt: "2027-01-11T10:00:00.000Z" });
    expect(await s.startTrial("a", 30, now)).toBeNull();
    expect((await s.status("a", new Date("2027-01-12T00:00:00Z"))).active).toBe(false);
  });

  it("un essai ne donne jamais de remise en argent réel", async () => {
    const s = new InMemoryPassStore();
    await s.startTrial("a", 30);
    expect([...(await s.activeAmong(["a", "b"], "PLAY"))]).toEqual(["a"]);
    expect([...(await s.activeAmong(["a", "b"], "EUR"))]).toEqual([]);
  });

  it("fin de tournoi payant : remise aux seuls abonnés inscrits, une seule fois", async () => {
    const ledger = new InMemoryLedger();
    const passes = new InMemoryPassStore();
    await passes.startTrial("abonne", 30);
    await passes.startTrial("desinscrit", 30);
    // la commission du tournoi est déjà au compte de la maison
    await ledger.post("settle:t-T1", "PLAY", [{ account: acct.faucet(), amountCents: -100 }, { account: acct.rake("PLAY"), amountCents: 100 }]);
    const snap = {
      id: "T1", status: "finished", buyInCents: 500, rakeBps: 1000, currency: "PLAY",
      players: [{ userId: "abonne", status: "winner" }, { userId: "autre", status: "eliminated" }, { userId: "desinscrit", status: "unregistered" }],
    } as unknown as SngSnapshot;
    expect(await payRakeback(ledger, passes, snap, 700)).toBe(1);
    expect(await payRakeback(ledger, passes, snap, 700)).toBe(1); // rejouée : même clé, rien de plus
    expect(await ledger.balance(acct.user("abonne", "PLAY"), "PLAY")).toBe(15);
    expect(await ledger.balance(acct.user("autre", "PLAY"), "PLAY")).toBe(0);
    expect(await ledger.balance(acct.rake("PLAY"), "PLAY")).toBe(85);
    expect(await payRakeback(ledger, passes, { ...snap, status: "running" } as SngSnapshot, 700)).toBe(0);
  });

  it("portefeuille : la remise est lisible", () => {
    expect(describeEntry({ key: "rakeback:T1:abonne", amountCents: 15, at: "2026-12-12T10:00:00Z" } as never)).toMatchObject({ kind: "gift", label: "Remise Pass (commission réduite)", href: "/tournoi/T1" });
  });

  it("freerolls du Pass : le 1er et le 15 du mois seulement, entrée gratuite et dotation offerte", () => {
    const spec = OFFICIAL_SCHEDULE.find((x) => x.passOnly)!;
    expect(spec).toMatchObject({ buyInCents: 0, passOnly: true, monthDays: [1, 15] });
    const morning15 = parisTime(2026, 11, 15, 10, 0);   // 15 décembre, 10 h (créé 26 h à l'avance au plus)
    const days = upcomingOfficial(morning15, 0, [spec]).map((x) => x.startsAt);
    expect(days).toEqual([new Date(parisTime(2026, 11, 15, 19, 0)).toISOString()]);
    expect(upcomingOfficial(parisTime(2026, 11, 3, 12, 0), 0, [spec])).toEqual([]);
  });
});
