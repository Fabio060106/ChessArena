import { describe, expect, it } from "vitest";
import type { RepertoireGame } from "@chessarena/shared";
import { openingTree, sansOf } from "./openings.js";

const g = (color: "w" | "b", outcome: "win" | "loss" | "draw", moves: string): RepertoireGame => ({ gameId: moves, endedAt: "2026-01-01", color, opponent: "x", outcome, timeControl: "blitz_3_2", pgn: `[Event "x"]\n[White "a"]\n\n${moves} *` });

describe("ouvertures d'un joueur", () => {
  it("lit les coups d'un PGN (commentaires et variantes ignorés)", () => {
    expect(sansOf('[A "b"]\n\n1. e4 {bien} e5 (1... c5 2. Nf3) 2. Nf3 $1 Nc6 1-0')).toEqual(["e4", "e5", "Nf3", "Nc6"]);
  });
  it("arbre par couleur avec parties et points", () => {
    const t = openingTree("bob", [g("w", "win", "1. e4 e5 2. Nf3"), g("w", "loss", "1. e4 c5 2. Nf3"), g("b", "draw", "1. d4 Nf6")]);
    expect(t.games).toBe(3);
    expect(t.white[""]).toEqual([{ san: "e4", games: 2, points: 1 }]);
    expect(t.white["e4"]!.map((x) => x.san)).toEqual(["e5", "c5"]);
    expect(t.black["d4"]).toEqual([{ san: "Nf6", games: 1, points: 0.5 }]);
  });
});
