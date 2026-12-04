import { describe, expect, it } from "vitest";
import type { PlayerOpenings } from "@chessarena/shared";
import { numberedSans, probableLine } from "./prep";

const his: PlayerOpenings = {
  pseudo: "bob", games: 10,
  white: { "": [{ san: "d4", games: 6, points: 3 }] },
  black: {
    "": [{ san: "e4", games: 8, points: 0 }],
    "e4": [{ san: "c5", games: 6, points: 1 }, { san: "e5", games: 2, points: 2 }],
    "e4 c5 Nf3": [{ san: "d6", games: 5, points: 1.5 }],
  },
};

describe("préparer un adversaire", () => {
  it("ligne probable : mes coups habituels contre ses réponses les plus fréquentes, jusqu'à la sortie de préparation", () => {
    const mine = new Map([["", [{ san: "e4", count: 10 }]], ["e4 c5", [{ san: "Nf3", count: 7 }]], ["e4 c5 Nf3 d6", [{ san: "d4", count: 4 }]]]);
    const l = probableLine(mine, his, "w");
    expect(l.steps.map((s) => s.san)).toEqual(["e4", "c5", "Nf3", "d6", "d4"]);
    expect(l.steps[1]).toMatchObject({ by: "him", share: 75, games: 6 });
    expect(l.end).toBe("his-prep");
    expect(l.branches).toEqual([{ before: ["e4"], san: "e5", share: 25, games: 2 }]);
    expect(l.weak[0]).toMatchObject({ before: ["e4"], san: "c5", score: 17 });
    expect(l.hisGames).toBe(8);
  });
  it("s'arrête quand je n'ai plus de coup", () => {
    expect(probableLine(new Map(), his, "w").end).toBe("my-prep");
  });
  it("notation", () => expect(numberedSans(["Nf3", "d6"], 4)).toBe("3.Nf3 d6"));
});
