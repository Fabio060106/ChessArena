import { describe, expect, it } from "vitest";
import { blindQuestions, CLASSICS, isKnightMove, knightDistance, knightTask, pieceName, piecesOf, seeded } from "./vision";
import { Chess } from "chess.js";

describe("vision", () => {
  it("trajets du cavalier : distance minimale", () => {
    expect(knightDistance("a1", "b3")).toBe(1);
    expect(knightDistance("a1", "h8")).toBe(6);
    expect(knightDistance("a1", "b2")).toBe(4);
    expect(isKnightMove("g1", "f3")).toBe(true);
    const r = seeded(7);
    for (let i = 0; i < 20; i++) { const t = knightTask(r); expect(t.min).toBeGreaterThanOrEqual(2); expect(t.min).toBeLessThanOrEqual(4); }
  });
  it("position à l'aveugle : pièces et questions justes", () => {
    const p = piecesOf("1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1");
    expect(p).toMatchObject({ b8: "wK", d8: "bK", b7: "wP", a2: "bR", c1: "wR" });
    expect(pieceName("bR")).toBe("la tour noire");
    expect(pieceName("wK")).toBe("le roi blanc");
    const qs = blindQuestions(p, seeded(3), 5);
    expect(qs).toHaveLength(5);
    for (const q of qs) {
      if (q.kind === "where") expect(p[q.answer]).toBe(q.code);
      else { expect(q.answer).toBe(p[q.square] ?? null); expect(q.options).toContain(q.answer); }
    }
  });
  it("les positions classiques sont légales", () => {
    for (const c of CLASSICS) expect(() => new Chess(c.fen)).not.toThrow();
  });
});
