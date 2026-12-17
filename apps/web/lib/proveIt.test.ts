import { describe, expect, it } from "vitest";
import { categoryFromCp, moveKeeps, proofDone } from "./proveIt";
import { normalizeTablebase, keeps, pieceCount } from "./tablebase";

describe("tables de finales", () => {
  it("normalise le point de vue des coups (l'API le donne pour l'adversaire)", () => {
    const r = normalizeTablebase({ category: "win", dtm: 19, moves: [
      { uci: "b8c8", san: "Kc8", category: "loss", dtm: -18 },
      { uci: "d1d2", san: "Rd2", category: "draw" },
      { uci: "b8a7", san: "Ka7", category: "cursed-win" },
    ] });
    expect(r.category).toBe("win");
    expect(r.moves.map((m) => [m.san, m.category])).toEqual([["Kc8", "win"], ["Rd2", "draw"], ["Ka7", "draw"]]);
  });
  it("garde-fou si l'API donnait déjà notre point de vue", () => {
    const r = normalizeTablebase({ category: "win", moves: [{ uci: "a", san: "A", category: "win" }, { uci: "b", san: "B", category: "draw" }] });
    expect(r.moves[0]!.category).toBe("win");
  });
  it("comptage des pièces et verdicts gardés", () => {
    expect(pieceCount("1K6/1P2k3/8/8/8/8/r7/3R4 w - - 0 1")).toBe(5);
    expect(keeps("win", "draw")).toBe(true);
    expect(keeps("draw", "win")).toBe(false);
    expect(categoryFromCp(320)).toBe("win");
    expect(categoryFromCp(-40)).toBe("draw");
    expect(moveKeeps("draw", "win")).toBe(true);
    expect(moveKeeps("win", "draw")).toBe(false);
  });
});

describe("démonstration réussie ?", () => {
  it("gagner : mat, roi seul face à une tour, pion promu, ou 15 coups tenus", () => {
    expect(proofDone("win", { fen: "6k1/5R2/6K1/8/8/8/8/8 b - - 0 1", myColor: "w", myMoves: 3, promoted: false }, "win")).toBe("won");
    expect(proofDone("win", { fen: "R5k1/8/6K1/8/8/8/8/8 b - - 0 1", myColor: "w", myMoves: 5, promoted: false }, null)).toBe("won");
    expect(proofDone("win", { fen: "1K6/1P2k3/8/8/3R4/8/r7/8 b - - 0 1", myColor: "w", myMoves: 2, promoted: false }, "win")).toBeNull();
    expect(proofDone("win", { fen: "1K6/1P2k3/8/8/3R4/8/r7/8 b - - 0 1", myColor: "w", myMoves: 15, promoted: false }, "win")).toBe("won");
  });
  it("annuler : pat, 8 coups tenus, adversaire sans matériel", () => {
    expect(proofDone("draw", { fen: "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", myColor: "b", myMoves: 2, promoted: false }, null)).toBe("held");
    expect(proofDone("draw", { fen: "4k3/7R/r3P3/4K3/8/8/8/8 w - - 0 1", myColor: "b", myMoves: 8, promoted: false }, "draw")).toBe("held");
    expect(proofDone("draw", { fen: "4k3/7R/r3P3/4K3/8/8/8/8 w - - 0 1", myColor: "b", myMoves: 3, promoted: false }, "draw")).toBeNull();
  });
});
