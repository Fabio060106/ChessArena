import { describe, expect, it } from "vitest";
import type { RepertoireGame } from "@chessarena/shared";
import type { Weapon } from "./weapons";
import { bandOf, playerLevel, weaponsForLevel } from "./playerLevel";

const g = (color: "w" | "b", we: number, be: number, at: string): RepertoireGame => ({ gameId: at, endedAt: at, color, opponent: "x", outcome: "win", timeControl: "blitz_3_2", pgn: `[WhiteElo "${we}"]\n[BlackElo "${be}"]\n\n1. e4 e5 *` } as RepertoireGame);
const trap = (by: Record<number, number>, gain = 300) => ({ reply: "x", why: "coup tentant", eval: 300, gain, punish: [], humanBy: by });
const w = (o: Partial<Weapon>): Weapon => ({ kind: "arme", traps: [], hard: false, holding: ["a", "b", "c"], ...o } as Weapon);

describe("niveau et armes sur mesure", () => {
  it("niveau du joueur et de ses adversaires d'après ses parties", () => {
    const l = playerLevel([g("w", 1400, 1500, "2026-01-02"), g("b", 1600, 1380, "2026-01-01")]);
    expect(l).toEqual({ player: 1390, opponents: 1550, games: 2 });
    expect(bandOf(l.opponents)).toBe(1500);
    expect(bandOf(null)).toBe(1500);
    expect(bandOf(1200)).toBe(1100);
  });
  it("un piège ne compte que si les adversaires de ce niveau y tombent vraiment", () => {
    const a = w({ move: "A", traps: [trap({ 1100: 35, 1500: 12, 1900: 4 })] });
    const b = w({ move: "B", traps: [trap({ 1100: 2, 1500: 5, 1900: 30 })] });
    const pos = w({ move: "P", style: "positionnel" });
    expect(weaponsForLevel([a, b, pos], 1100).map((x) => x.move)).toEqual(["A", "P"]);
    expect(weaponsForLevel([a, b, pos], 1900).map((x) => x.move)).toEqual(["B", "P"]);
  });
});
