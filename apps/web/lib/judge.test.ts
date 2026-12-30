import { describe, expect, it } from "vitest";
import { forgives, judgeMove, judgementShort, judgementText } from "./judge";
import type { Oracle, OracleResult } from "./forge";

// roi et pion contre roi : 1-2 du livre (Ka6 gagne, Kc5 annule)
const FEN = "1k6/8/1K6/1P6/8/8/8/8 w - - 0 1";
const fake = (table: Record<string, OracleResult>): Oracle => async (fen) => table[fen.split(" ").slice(0, 2).join(" ")] ?? null;

describe("l'ordi juge un coup hors du livre", () => {
  it("un coup qui garde le gain n'est pas une faute", async () => {
    const o = fake({
      "1k6/8/K7/1P6/8/8/8/8 b": { category: "loss", moves: null, best: "b8a8", source: "tables" },
      "1k6/8/2K5/1P6/8/8/8/8 b": { category: "loss", moves: null, best: "b8a7", source: "tables" },
    });
    const j = await judgeMove(o, FEN, { from: "b6", to: "c6" }, "Ka6");
    expect(j).toMatchObject({ kind: "same", mine: "win", book: "win", source: "tables" });
    expect(judgementText(j)).toMatch(/^gagne aussi, d'après les tables/);
    expect(forgives(j)).toBe(true);
  });
  it("un coup qui laisse filer le gain, avec la réponse qui le prouve", async () => {
    const o = fake({
      "1k6/8/K7/1P6/8/8/8/8 b": { category: "loss", moves: null, best: "b8a8", source: "tables" },
      "1k6/8/8/1PK5/8/8/8/8 b": { category: "draw", moves: null, best: "b8b7", source: "tables" },
    });
    const j = await judgeMove(o, FEN, { from: "b6", to: "c5" }, "Ka6");
    expect(j).toMatchObject({ kind: "worse", mine: "draw", book: "win", reply: "Kb7" });
    expect(judgementText(j)).toBe("laisse filer le gain : c'est nulle après Kb7, d'après les tables de finales.");
  });
  it("au-delà de 7 pièces, l'avis de Stockfish est montré mais ne pardonne pas la faute", async () => {
    const o = fake({
      "1k6/8/K7/1P6/8/8/8/8 b": { category: "loss", moves: null, best: "b8a8", source: "moteur", cp: -600 },
      "1k6/8/2K5/1P6/8/8/8/8 b": { category: "loss", moves: null, best: "b8a7", source: "moteur", cp: -600 },
    });
    const j = await judgeMove(o, FEN, { from: "b6", to: "c6" }, "Ka6");
    expect(j).toMatchObject({ kind: "same", source: "moteur" });
    expect(forgives(j)).toBe(false);
    expect(judgementText(j)).toMatch(/d'après Stockfish.*retiens la voie du livre/);
    expect(judgementShort(j)).toMatch(/le livre fait foi/);
  });
  it("sans réponse de l'ordi, pas de jugement", async () => {
    const j = await judgeMove(async () => null, FEN, { from: "b6", to: "c5" }, "Ka6");
    expect(j.kind).toBe("unknown");
    expect(judgementText(j)).toBeNull();
  });
});
