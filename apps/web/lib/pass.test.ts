import { describe, expect, it } from "vitest";
import { monthlySavingsCents, passLabel } from "./pass";

describe("Pass ChessAurum", () => {
  it("économie : 3 % de chaque entrée quand la commission passe de 10 à 7 %", () => {
    expect(monthlySavingsCents(20, 500, 1000, 700)).toBe(300);   // 20 tournois à 5 € → 3 €
    expect(monthlySavingsCents(8, 2000, 1000, 700)).toBe(480);   // 8 tournois à 20 € → 4,80 €
    expect(monthlySavingsCents(0, 500, 1000, 700)).toBe(0);
    expect(monthlySavingsCents(10, 500, 700, 700)).toBe(0);
  });
  it("libellé de l'état", () => {
    expect(passLabel({ active: false, endsAt: null, source: null })).toBe("Pas de Pass actif");
    expect(passLabel({ active: true, endsAt: "2027-01-11T10:00:00Z", source: "beta_trial" })).toBe("Essai gratuit jusqu'au 11 janvier");
    expect(passLabel({ active: true, endsAt: "2027-01-11T10:00:00Z", source: "paid" })).toBe("Actif jusqu'au 11 janvier");
  });
});
