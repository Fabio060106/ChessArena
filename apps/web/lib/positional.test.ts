import { describe, expect, it } from "vitest";
import { analysePosition, portrait, positionalGains } from "./positional";

describe("analyse positionnelle", () => {
  it("Française d'avance : les deux « mauvais » fous classiques (c8 noir derrière e6-d5, c1 blanc derrière d4-e5)", () => {
    const F = analysePosition("rnbqkbnr/ppp2ppp/4p3/3pP3/3P4/8/PPP2PPP/RNBQKBNR b KQkq - 0 3");
    expect(F.b.badBishops).toEqual(["c8"]);
    expect(F.w.badBishops).toEqual(["c1"]);
    // Londres : le fou f4 est sorti avant e3, il n'est pas enfermé
    expect(analysePosition("rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/2P1P3/PP3PPP/RN1QKBNR b KQkq - 0 4").w.badBishops).toEqual([]);
    // position de départ : personne
    expect(analysePosition("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1").w.badBishops).toEqual([]);
  });

  it("avant-poste : cavalier en d5 protégé par e4, plus de pion noir pour le chasser", () => {
    const F = analysePosition("4k3/5ppp/3p4/3Np3/4P3/8/5PPP/4K3 w - - 0 1");
    expect(F.w.outpostsHeld).toEqual(["Nd5"]);
    expect(F.b.backward).toEqual(["d6"]);
  });

  it("pas d'avant-poste si un pion adverse peut encore chasser la pièce", () => {
    const F = analysePosition("4k3/2p2ppp/3p4/3Np3/4P3/8/5PPP/4K3 w - - 0 1");
    expect(F.w.outpostsHeld).toEqual([]);
  });

  it("pion isolé, pion passé, colonne ouverte, paire de fous", () => {
    const F = analysePosition("2r3k1/pp3ppp/8/8/3P4/8/PP3PPP/2R1BBK1 w - - 0 1");
    expect(F.w.isolated).toEqual(["d4"]);
    expect(F.w.passed).toEqual(["d4"]);
    expect(F.w.openFiles).toEqual(["c"]);
    expect(F.b.openFiles).toEqual(["c"]);
    expect(F.w.bishopPair).toBe(true);
  });

  it("gains positionnels : le cavalier va en d5", () => {
    const before = "4k3/5ppp/3p4/4p3/4P3/5N2/5PPP/4K3 w - - 0 1";
    const after = "4k3/5ppp/3p4/3Np3/4P3/8/5PPP/4K3 b - - 1 1";
    const g = positionalGains(before, after, "w");
    expect(g[0]!.key).toBe("outpost");
    expect(g[0]!.text).toMatch(/cavalier blanc installé en d5/);
  });

  it("complexe de couleur : plus de fou noir, pions sur cases blanches", () => {
    // Noirs : fou sur cases blanches seulement, pions sur cases blanches ; Blancs gardent un fou de cases noires
    const F = analysePosition("4k3/1p1b1p2/p1p1p3/3p4/3P4/2P1P3/PP1B1PPP/4K3 w - - 0 1");
    expect(F.b.weakColor).toBe("dark");
    expect(portrait("4k3/1p1b1p2/p1p1p3/3p4/3P4/2P1P3/PP1B1PPP/4K3 w - - 0 1").w.some((t) => t.key === "color")).toBe(true);
  });
});
