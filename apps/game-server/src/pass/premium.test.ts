import { describe, expect, it } from "vitest";
import { InMemoryPassStore, validDays } from "./PassService.js";
import { InMemoryPremiumGate } from "./premiumGate.js";

const day = 86_400_000;
const now = new Date("2026-12-30T12:00:00Z");
const g = (userId: string, days: number, extra: Partial<Parameters<InMemoryPassStore["grant"]>[0]> = {}) =>
  ({ userId, days, source: "paid" as const, amountCents: 999, method: "lydia" as const, note: null, by: "Fabio060106", ...extra });

describe("Premium : activation à la main", () => {
  it("active un mois, puis un an qui s'enchaîne (rien n'est perdu)", async () => {
    const s = new InMemoryPassStore();
    expect((await s.grant(g("a", 31), now))).toMatchObject({ active: true, source: "paid", endsAt: new Date(now.getTime() + 31 * day).toISOString() });
    const st = await s.grant(g("a", 365, { amountCents: 7999 }), now);
    expect(st.endsAt).toBe(new Date(now.getTime() + 396 * day).toISOString());
    // au 40e jour, la deuxième période a pris le relais
    expect((await s.status("a", new Date(now.getTime() + 40 * day))).active).toBe(true);
    expect((await s.status("a", new Date(now.getTime() + 397 * day))).active).toBe(false);
  });

  it("un essai en cours n'est pas écrasé : l'activation commence à sa fin", async () => {
    const s = new InMemoryPassStore();
    await s.startTrial("a", 30, now);
    const st = await s.grant(g("a", 31), now);
    expect(st).toMatchObject({ active: true, source: "beta_trial", endsAt: new Date(now.getTime() + 61 * day).toISOString() });
  });

  it("retirer : plus d'accès, mais la ligne reste dans le livre des recettes", async () => {
    const s = new InMemoryPassStore();
    await s.grant(g("a", 31), now);
    await s.grant(g("a", 365), now);
    expect(await s.revoke("a", new Date(now.getTime() + day))).toBe(2);
    expect((await s.status("a", new Date(now.getTime() + 2 * day))).active).toBe(false);
    const book = await s.book();
    expect(book).toHaveLength(2);
    expect(book.every((x) => x.revokedAt && x.amountCents !== null && x.method === "lydia" && x.grantedBy === "Fabio060106")).toBe(true);
    // un compte retiré ne touche pas non plus de remise de tournoi
    expect([...(await s.activeAmong(["a"], "PLAY", new Date(now.getTime() + 2 * day)))]).toEqual([]);
  });

  it("une activation retirée puis refaite repart de maintenant", async () => {
    const s = new InMemoryPassStore();
    await s.grant(g("a", 365), now);
    await s.revoke("a", now);
    const later = new Date(now.getTime() + 10 * day);
    expect((await s.grant(g("a", 31), later)).endsAt).toBe(new Date(later.getTime() + 31 * day).toISOString());
  });

  it("durées acceptées : de 1 jour à 10 ans, en jours entiers", () => {
    expect([1, 31, 365, 3660].every(validDays)).toBe(true);
    expect([0, -1, 3661, 1.5, "31", null].some(validDays)).toBe(false);
  });

  it("interrupteur : coupé par défaut (l'entraînement reste ouvert)", async () => {
    const gate = new InMemoryPremiumGate();
    expect(await gate.enforced()).toBe(false);
    await gate.set(true, "Fabio060106");
    expect(await gate.enforced()).toBe(true);
  });
});
