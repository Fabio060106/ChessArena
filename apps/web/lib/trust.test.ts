import { describe, expect, it } from "vitest";
import { trustLabel } from "./trust";

describe("badge de confiance", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  it("identité vérifiée : ✓ avec ancienneté et nombre de parties", () => {
    expect(trustLabel({ verified: true, since: "2026-03-02T10:00:00Z", games: 140 }, now)).toEqual({ kind: "verified", title: "Identité vérifiée · membre depuis mars 2026 · 140 parties" });
  });
  it("compte récent : « nouveau », avec l'âge du compte s'il a moins d'un mois", () => {
    expect(trustLabel({ verified: false, since: "2026-12-09T10:00:00Z", games: 3 }, now)).toEqual({ kind: "new", title: "Compte récent : 3 parties, créé il y a 3 jours" });
    expect(trustLabel({ verified: false, since: null, games: 1 }, now)).toEqual({ kind: "new", title: "Compte récent : 1 partie" });
  });
  it("joueur établi non vérifié : pas de badge", () => {
    expect(trustLabel({ verified: false, since: "2026-01-01T00:00:00Z", games: 80 }, now)).toBeNull();
  });
});
