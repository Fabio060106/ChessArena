import { describe, expect, it } from "vitest";
import type { RepertoireDef } from "./repertoireBook";
import type { MasterMove } from "./masterDb";
import { auditPositions, auditRepertoire, movesLabel } from "./masterAudit";

const rep: RepertoireDef = { id: "t", title: "t", side: "w", summary: "", ideas: [], lines: [{ name: "L", moves: "e4 e5 Nf3 Nc6 Bc4" } as never] };
const mm = (uci: string, san: string, games: number, share: number, white: number, draw: number, black: number): MasterMove => ({ uci, san, games, share, white, draw, black, elo: 2600, year: 2024 });

describe("bilan face aux maîtres", () => {
  const pos = auditPositions([rep], "w");
  const at = (n: number) => pos.find((p) => p.before.length === n)!;

  it("relève les positions et les coups prévus", () => {
    expect(pos).toHaveLength(5);
    expect(at(0).mine).toBe(true);
    expect([...at(1).rep.values()]).toEqual(["e5"]);
  });

  it("trou : réponse adverse fréquente non prévue ; coup confirmé ; coup qui score moins bien", () => {
    const masters = new Map<string, MasterMove[]>([
      [at(1).epd, [mm("e7e5", "e5", 300, 60, 35, 40, 25), mm("c7c5", "c5", 150, 30, 33, 37, 30), mm("e7e6", "e6", 10, 2, 40, 30, 30)]],
      [at(0).epd, [mm("e2e4", "e4", 500, 50, 38, 34, 28), mm("d2d4", "d4", 500, 50, 38, 34, 28)]],
      [at(4).epd, [mm("f1b5", "Bb5", 400, 80, 40, 40, 20), mm("f1c4", "Bc4", 100, 20, 30, 35, 35)]],
    ]);
    const a = auditRepertoire(pos, masters, "w");
    expect(a.gaps).toEqual([{ before: ["e4"], move: "c5", share: 30, games: 150, score: 49 }]);
    expect(a.confirmed).toBe(1);
    expect(a.doubts).toHaveLength(1);
    expect(a.doubts[0]).toMatchObject({ move: "Bc4", reason: "score", score: 48, alt: "Bb5", altScore: 60 });
  });

  it("pas de constat sur trop peu de parties", () => {
    const a = auditRepertoire(pos, new Map([[at(1).epd, [mm("c7c5", "c5", 30, 100, 30, 40, 30)]]]), "w");
    expect(a.gaps).toEqual([]);
  });

  it("notation", () => {
    expect(movesLabel(["e4", "e5", "Nf3"], "Nc6")).toBe("1.e4 e5 2.Nf3 Nc6");
  });
});

describe("bilan du répertoire personnel", () => {
  it("à mon trait : mon coup ; au trait adverse : tout ce que j'ai rencontré ; lignes trop rares ignorées", async () => {
    const { auditPositionsFromTree } = await import("./masterAudit");
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const afterE4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const nodes = [
      { key: "s", fen: start, ply: 0, total: 5, moves: [{ uci: "e2e4", san: "e4" }, { uci: "d2d4", san: "d4" }] },
      { key: "e4", fen: afterE4, ply: 1, total: 4, moves: [{ uci: "e7e5", san: "e5" }, { uci: "c7c5", san: "c5" }] },
      { key: "d4", fen: "x b", ply: 1, total: 1, moves: [{ uci: "d7d5", san: "d5" }] },
    ];
    const paths = new Map<string, string[]>([["s", []], ["e4", ["e4"]], ["d4", ["d4"]]]);
    const pos = auditPositionsFromTree(nodes, paths, "w", () => null);
    expect(pos).toHaveLength(2);
    expect([...pos[0]!.rep.values()]).toEqual(["e4"]);
    expect(pos[1]!.mine).toBe(false);
    expect([...pos[1]!.rep.values()]).toEqual(["e5", "c5"]);
  });
});
