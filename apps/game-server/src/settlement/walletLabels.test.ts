import { describe, expect, it } from "vitest";
import { describeEntry } from "./walletLabels.js";

describe("portefeuille : libellés des mouvements", () => {
  const at = "2026-12-04T10:00:00.000Z";
  it("bienvenue, recharge, duel, tournoi, remboursements, avec le lien utile", () => {
    const d = (key: string, amountCents: number) => describeEntry({ key, amountCents, at });
    expect(d("faucet:ana:welcome", 10_000)).toMatchObject({ kind: "gift", label: "Jetons de bienvenue", href: null });
    expect(d("faucet:ana:daily:2026-12-04", 2_000).label).toBe("Recharge du jour (2026-12-04)");
    expect(d("lock:g1", -500)).toEqual({ kind: "duel", label: "Mise de duel", amountCents: -500, at, href: "/partie/g1" });
    expect(d("settle:g1", 950)).toMatchObject({ label: "Gain de duel", href: "/partie/g1" });
    expect(d("tlock:t9:ana:1", -500)).toMatchObject({ kind: "tournament", label: "Entrée de tournoi", href: "/tournoi/t9" });
    expect(d("settle:t-t9", 2_250)).toMatchObject({ label: "Gains de tournoi", href: "/tournoi/t9" });
    expect(d("tcancel:t9", 500)).toMatchObject({ kind: "refund", href: "/tournoi/t9" });
    expect(d("bizarre", 1).label).toBe("Mouvement");
  });
});
