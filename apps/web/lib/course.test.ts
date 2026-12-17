import { describe, expect, it } from "vitest";
import { type CourseNode, applyEdits, branchDepth, chapters, courseLines, promoteAt, removeAt, invalidMoves, searchMoves } from "./course";
import { baseToCourse } from "./bases";

// un fichier du joueur (ses lignes SAN depuis le départ), comme ceux importés de ChessBase ou de Lichess
const base = {
  id: "t1", name: "Sicilienne", side: "b" as const, createdAt: "2026-12-17T00:00:00Z",
  lines: [
    "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6",
    "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6",
    "e4 c5 c3 Nf6 e5 Nd5",
    "e4 c5 Nc3 Nc6 g3 g6",
  ],
};

describe("ton fichier vu comme un cours", () => {
  const c = baseToCourse(base);
  it("tous les coups sont légaux, une ligne par fin de variante", () => {
    expect(invalidMoves(c)).toEqual([]);
    expect(courseLines(c).map((l) => l.moves)).toEqual(base.lines);
  });
  it("des chapitres par grande branche", () => {
    expect(chapters(c).reduce((a, x) => a + x.lines, 0)).toBe(base.lines.length);
  });
});

describe("promouvoir ou supprimer une variante", () => {
  const t: CourseNode = { m: "", k: [{ m: "e4", k: [{ m: "e5", k: [{ m: "Nf3" }] }, { m: "c5", k: [{ m: "Nf3" }, { m: "c3" }] }] }] };
  it("promouvoir : la variante passe en tête à son dernier embranchement", () => {
    expect(branchDepth(t, [0, 1, 1])).toBe(2);
    const r = promoteAt(t, [0, 1, 1])!;
    expect(r.tree.k![0]!.k![1]!.k!.map((k) => k.m)).toEqual(["c3", "Nf3"]);
    expect(r.path).toEqual([0, 1, 0]);
    expect(r.sans).toBe("e4 c5 c3");
    expect(promoteAt(t, [0, 0, 0])).toBeNull();
  });
  it("supprimer : le coup et sa suite disparaissent", () => {
    const r = removeAt(t, [0, 1])!;
    expect(r.tree.k![0]!.k!.map((k) => k.m)).toEqual(["e5"]);
    expect(r.path).toEqual([0]);
  });
  it("les changements se rejouent par coups sur un cours reconstruit", () => {
    const e = applyEdits(t, { promote: ["e4 c5"], hide: ["e4 c5 c3"] });
    expect(e.k![0]!.k!.map((k) => k.m)).toEqual(["c5", "e5"]);
    expect(e.k![0]!.k![0]!.k!.map((k) => k.m)).toEqual(["Nf3"]);
  });
});

describe("chercher un coup dans un fichier", () => {
  const lines = [
    { moves: "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6", path: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { moves: "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 Nbd7", path: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] },
    { moves: "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5", path: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0] },
  ];
  it("en français, avec ou sans numéro de coup", () => {
    expect(searchMoves(lines, "Fg5")).toEqual([{ path: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], sans: lines[0]!.moves.split(" ").slice(0, 11), count: 2 }]);
    expect(searchMoves(lines, "6.Fg5")).toHaveLength(1);
    expect(searchMoves(lines, "7.Fg5")).toHaveLength(0);
    expect(searchMoves(lines, "6…e5")[0]!.sans.at(-1)).toBe("e5");
    expect(searchMoves(lines, "Cxd4 Cf6")[0]!.count).toBe(3);
    expect(searchMoves(lines, "Bg5 e6")[0]!.sans).toHaveLength(12);
  });
});
