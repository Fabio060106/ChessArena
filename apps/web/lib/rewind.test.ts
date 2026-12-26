import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { leadUp } from "../components/Rewind";

describe("leadUp (revoir les coups de la partie)", () => {
  const pgn = '[White "A"]\n[Black "B"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qe7 1-0';
  it("donne les positions qui mènent à la position de l'exercice", () => {
    const c = new Chess(); for (const s of ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nd4", "Nxe5"]) c.move(s);
    const l = leadUp(pgn, c.fen());
    expect(l).toHaveLength(7);
    expect(l[0]!.last).toBeNull();
    expect(l[6]!.last).toBe("c6d4");
  });
  it("rien si la position n'est pas dans la partie", () => {
    expect(leadUp(pgn, "8/8/8/8/8/8/8/K6k w - - 0 1")).toEqual([]);
  });
});
