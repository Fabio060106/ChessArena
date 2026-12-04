import { describe, expect, it } from "vitest";
import { basePositions, linesFromPgn } from "./bases";

describe("bases d'ouvertures", () => {
  it("chaque fin de variante devient une ligne (variantes imbriquées, commentaires, plusieurs parties)", () => {
    const pgn = `[Event "Rép"]\n\n1. e4 e5 (1... c5 2. c3 (2. Nf3 d6) Nf6) 2. Nf3 {idée} Nc6 3. Bb5 *\n\n[Event "Rép 2"]\n\n1. d4 d5 2. c4 *\n`;
    const r = linesFromPgn(pgn);
    expect(r.games).toBe(2);
    expect(r.lines.map((l) => l.join(" ")).sort()).toEqual(["d4 d5 c4", "e4 c5 Nf3 d6", "e4 c5 c3 Nf6", "e4 e5 Nf3 Nc6 Bb5"].sort());
  });
  it("coup illégal : la variante est abandonnée, le reste est lu", () => {
    const r = linesFromPgn(`[Event "x"]\n\n1. e4 e5 (1... Ke3 2. d4) 2. Nf3 *`);
    expect(r.errors).toBe(1);
    expect(r.lines.map((l) => l.join(" "))).toEqual(["e4 e5 Nf3"]);
  });
  it("positions de la base avec mes coups", () => {
    const pos = basePositions({ id: "a", name: "x", side: "w", lines: ["e4 e5 Nf3", "e4 c5 c3"], createdAt: "" });
    const start = pos.find((p) => p.ply === 0)!;
    expect(start.total).toBe(2);
    expect(start.moves.map((m) => m.san)).toEqual(["e4"]);
    expect(pos.find((p) => p.ply === 1)!.moves.map((m) => m.san)).toEqual(["e5", "c5"]);
  });
});
