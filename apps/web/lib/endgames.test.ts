import { describe, expect, it } from "vitest";
import { addEndgame, endgameKey, endgamesOf, findWastedEndgame, isEndgameFen, judgeEndgame } from "./endgames";
import { tacticsOf } from "./tactics";
import { emptyDoc, mergeDocs, asDoc } from "./repertoire";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const ROOK_END = "8/5k2/8/3R4/8/4K3/5p2/8 w - - 0 50";      // tour contre pion
const QUEENS = "8/5kq1/8/8/8/4K3/3Q4/8 w - - 0 50";         // dames seules
const MIDDLE = "r3k2r/8/8/8/8/8/8/R2QK2R w KQkq - 0 30";    // dames + tours : pas une finale

describe("finales gâchées", () => {
  it("reconnaît une finale", () => {
    expect(isEndgameFen(START)).toBe(false);
    expect(isEndgameFen(ROOK_END)).toBe(true);
    expect(isEndgameFen(QUEENS)).toBe(true);
    expect(isEndgameFen(MIDDLE)).toBe(false);
  });

  it("première finale nettement gagnante, seulement dans une partie non gagnée, à toi de jouer", () => {
    const fens = Array.from({ length: 40 }, (_, i) => (i < 24 ? START : ROOK_END));
    const cps = fens.map((_, i) => (i >= 26 ? 600 : 50));   // +6 pour les Blancs à partir du demi-coup 26
    expect(findWastedEndgame(fens, cps, "w", "draw")).toEqual({ ply: 26, before: expect.any(Number) });
    expect(findWastedEndgame(fens, cps, "w", "draw")!.before).toBeGreaterThanOrEqual(85);
    expect(findWastedEndgame(fens, cps, "w", "win")).toBeNull();
    // aux Noirs : position perdante pour eux, rien
    expect(findWastedEndgame(fens, cps, "b", "loss")).toBeNull();
  });

  it("carte rangée avec la tactique, mais hors des exercices de tactique ; partie notée comme analysée", () => {
    let doc = addEndgame(emptyDoc(), {
      game: "G1", ply: 26, fen: ROOK_END, color: "w", last: null, played: "Rd1", best: [], line: ["Kxf2"], before: 92, after: 50,
      opp: "papa", date: "2026-12-10", kind: "endgame", result: "draw",
    }, "G1", new Date("2026-12-11T10:00:00Z"));
    doc = addEndgame(doc, null, "G2");
    expect(Object.keys(doc.tactics!)).toEqual([endgameKey("G1", 26)]);
    expect(doc.escan).toEqual(["G1", "G2"]);
    expect(tacticsOf(doc).all).toHaveLength(0);
    expect(endgamesOf(doc, Date.parse("2026-12-12T00:00:00Z")).due.map((c) => c.key)).toEqual(["G1:26:fin"]);
    // relu et fusionné entre deux appareils sans perte
    const other = { ...asDoc(JSON.parse(JSON.stringify(emptyDoc()))), escan: ["G3"] };
    expect(mergeDocs(asDoc(JSON.parse(JSON.stringify(doc))), other, null).escan).toEqual(["G1", "G2", "G3"]);
  });

  it("jugement pendant l'entraînement", () => {
    expect(judgeEndgame({ win: 99, checkmateByMe: false, drawn: false, myMoves: 1 })).toBe("playing");
    expect(judgeEndgame({ win: 99, checkmateByMe: false, drawn: false, myMoves: 3 })).toBe("won");
    expect(judgeEndgame({ win: null, checkmateByMe: true, drawn: false, myMoves: 2 })).toBe("won");
    expect(judgeEndgame({ win: 55, checkmateByMe: false, drawn: false, myMoves: 4 })).toBe("lost");
    expect(judgeEndgame({ win: null, checkmateByMe: false, drawn: true, myMoves: 9 })).toBe("lost");
    expect(judgeEndgame({ win: 80, checkmateByMe: false, drawn: false, myMoves: 60 })).toBe("lost");
  });
});
