import { describe, expect, it } from "vitest";
import type { MoveAnalysis } from "@chessarena/shared";
import { DEFAULT_V3, evaluateV3, expectedRates, moveClasses, zHard, type MoveClasses, type V3Game } from "./rulesV3.js";

const mv = (p: Partial<MoveAnalysis>): MoveAnalysis => ({
  ply: 20, color: "w", san: "e4", uci: "e2e4", bestUci: "e2e4", evalBeforeWhite: 0, evalAfterWhite: 0, mateBeforeWhite: null,
  cpLoss: 0, matched: true, timeMs: 1000, included: true, excludedBy: null, gapCp: 10, stableDepth: 3, critical: false, deep: false, ...p,
});

describe("classement des coups (v3)", () => {
  it("critique prime sur profond ; coups exclus et adverses ignorés", () => {
    const c = moveClasses([
      mv({ critical: true, deep: true }), mv({ critical: true, matched: false }), mv({ deep: true }), mv({}), mv({ matched: false }),
      mv({ included: false, critical: true }), mv({ color: "b", critical: true }),
    ], "w");
    expect(c).toEqual({ nOrd: 2, kOrd: 1, nCrit: 2, kCrit: 1, nDeep: 1, kDeep: 1 });
  });
  it("analyse ancienne (sans MultiPV 2) : rien à classer", () => {
    expect(moveClasses([mv({ gapCp: undefined, critical: undefined, deep: undefined })], "w")).toBeNull();
  });
});

let n = 0;
const game = (c: Partial<MoveClasses>, rating = 1500, depth = 14): V3Game => ({
  gameId: `g${++n}`, rating, depth, classes: { nOrd: 30, kOrd: 9, nCrit: 3, kCrit: 2, nDeep: 3, kDeep: 1, ...c },
});
const ten = (c: Partial<MoveClasses>, rating = 1500) => Array.from({ length: 10 }, () => game(c, rating));

describe("règle v3", () => {
  it("échantillon insuffisant : rien", () => {
    expect(evaluateV3([game({}), game({})]).verdict).toBe("CLEAN");
    expect(evaluateV3([game({})]).reasons[0]).toMatch(/insuffisant/);
  });

  it("joueur honnête moyen (30 % de meilleurs coups ordinaires, 2/3 critiques, 1/3 profonds) : rien", () => {
    const o = evaluateV3(ten({}));
    expect(o.verdict).toBe("CLEAN");
    expect(o.score).toBeLessThan(DEFAULT_V3.watchZ);
  });

  it("joueur honnête fort et cohérent (55 % ordinaires, 85 % critiques, 45 % profonds) : rien, même sous 2000 Elo", () => {
    expect(evaluateV3(ten({ kOrd: 17, nCrit: 4, kCrit: 3.4, nDeep: 3, kDeep: 1.35 }, 1500)).verdict).toBe("CLEAN");
  });

  it("tricheur sélectif : moyen partout, parfait quand ça compte → gel des retraits pour revue", () => {
    const o = evaluateV3(ten({ kOrd: 9, nCrit: 4, kCrit: 4, nDeep: 3, kDeep: 3 }));
    expect(o.verdict).toBe("HOLD");
    expect(o.zDiscordance!).toBeGreaterThan(DEFAULT_V3.holdZ);
    expect(o.reasons.join(" ")).toMatch(/discordance.*positions critiques 40\/40.*coups profonds 30\/30/);
    expect(o.windowGameIds).toHaveLength(10);
  });

  it("le plafond ne s'applique pas aux joueurs de 2000 Elo et plus (seule la discordance compte)", () => {
    const strong = ten({ kOrd: 20, nCrit: 4, kCrit: 4, nDeep: 3, kDeep: 2.4 }, 2300);
    const o = evaluateV3(strong);
    expect(o.zCeiling).toBeNull();
    expect(evaluateV3(ten({ kOrd: 20, nCrit: 4, kCrit: 4, nDeep: 3, kDeep: 2.4 }, 1500)).zCeiling).not.toBeNull();
  });

  it("seules les analyses assez profondes comptent, et seulement les 20 dernières parties", () => {
    const shallow = Array.from({ length: 10 }, () => game({ kOrd: 9, nCrit: 4, kCrit: 4, nDeep: 3, kDeep: 3 }, 1500, 12));
    expect(evaluateV3(shallow).reasons[0]).toMatch(/insuffisant/);
    const old = ten({ kOrd: 9, nCrit: 4, kCrit: 4, nDeep: 3, kDeep: 3 });
    const o = evaluateV3([...old, ...ten({}), ...ten({})]);
    expect(o.verdict).toBe("CLEAN");
  });

  it("le doute profite au joueur : le niveau ordinaire est pris à la borne haute", () => {
    const t: MoveClasses = { nOrd: 40, kOrd: 12, nCrit: 20, kCrit: 15, nDeep: 10, kDeep: 4 };
    const e = expectedRates(t);
    const point = { ...DEFAULT_V3, ordUpperZ: 0 };
    expect(e.crit).toBeGreaterThan(expectedRates(t, point).crit);
    expect(zHard(t, e.crit, e.deep)).toBeLessThan(zHard(t, expectedRates(t, point).crit, expectedRates(t, point).deep));
  });
});
