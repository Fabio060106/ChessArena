import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type CourseNode, applyEdits, arrowsAt, branchDepth, chapters, courseLines, courseMistakes, followGame, promoteAt, removeAt, invalidMoves, searchMoves, linesThrough, nodeAt, type Course } from "./course";
const c = JSON.parse(readFileSync(new URL("../public/courses/london.json", import.meta.url), "utf8")) as Course;
describe("cours du Londres", () => {
  it("tous les coups sont légaux", () => { expect(invalidMoves(c)).toEqual([]); });
  it("des dizaines de variantes, par chapitre", () => {
    const ls = courseLines(c);
    expect(ls.length).toBeGreaterThan(100);
    expect(new Set(ls.map((l) => l.key)).size).toBe(ls.length);
    expect(chapters(c).map((x) => x.title)).toContain("1…f5 (Hollandaise)");
  });
  it("le niveau filtre les sous-variantes, du plus simple au plus complet", () => {
    const n = [1, 2, 3, 4].map((l) => courseLines(c, l).length);
    expect(n[0]).toBeGreaterThan(10);
    for (let i = 1; i < 4; i++) expect(n[i]).toBeGreaterThanOrEqual(n[i - 1]!);
    expect(n[3]).toBeGreaterThan(n[0]! * 2);
  });
  it("des flèches pour la suite du cours", () => {
    const a = arrowsAt(["d4"], nodeAt(c.tree, [0]), 4);
    expect(a.length).toBeGreaterThan(2);
    expect(a[0]!.color).toBe("#22c55e");
  });
  it("suit une partie dans le cours : oubli, sortie adverse, partie hors cours", () => {
    const oubli = followGame(c, "1. d4 Nf6 2. Bf4 d5 3. Nf3 e6", 4)!;
    expect(oubli.kind).toBe("oubli");
    expect(oubli.plies).toBe(4);
    expect(oubli.played).toBe("Nf3");
    expect(oubli.expected).toEqual(["e3"]);
    expect(linesThrough(courseLines(c), oubli.path).length).toBeGreaterThan(20);
    const top = linesThrough(courseLines(c), oubli.path, 5);
    expect(top.length).toBe(5);
    expect(top[0]!.path.slice(oubli.path.length).every((v) => v === 0)).toBe(true);
    const adv = followGame(c, "1. d4 Nf6 2. Bf4 a5", 4)!;
    expect(adv.kind).toBe("adverse");
    expect(adv.played).toBe("a5");
    expect(followGame(c, "1. e4 e5", 4)!.kind).toBe("hors");
    const loin = followGame(c, "1. d4 Nf6 2. Bf4 d5 3. e3 c5 4. Nf3 Nc6 5. Nbd2 e6 6. c3", 4)!;
    expect(loin.plies).toBe(11);
  });
  it("regroupe tes erreurs par position, le coup le plus joué en tête", () => {
    const g = (pgn: string, i: number) => ({ color: "w", pgn, endedAt: `2026-11-0${i}` });
    const m = courseMistakes(c, [g("1. d4 Nf6 2. Bf4 d5 3. Nf3 e6", 1), g("1. d4 Nf6 2. Bf4 d5 3. Nf3 c5", 2), g("1. d4 Nf6 2. Bf4 d5 3. c4 e6", 3), g("1. d4 d5 2. c4", 4), g("1. e4 e5", 5)], 4);
    expect(m.map((x) => [x.before.join(" "), x.played, x.times])).toEqual([["d4 Nf6 Bf4 d5", "Nf3", 3], ["d4 d5", "c4", 1]]);
    expect(m[0]!.expected).toEqual(["e3"]);
  });
});
describe("cours noir", () => {
  const b = JSON.parse(readFileSync(new URL("../public/courses/noirs.json", import.meta.url), "utf8")) as Course;
  it("coups légaux, plusieurs centaines de variantes, chapitres par premier coup blanc", () => {
    expect(b.side).toBe("b");
    expect(invalidMoves(b)).toEqual([]);
    expect(courseLines(b).length).toBeGreaterThan(200);
    expect(chapters(b).map((x) => x.title)).toContain("1.e4 : la Sicilienne …e6");
  });
  it("suit une partie noire : sortie adverse dès le premier coup", () => {
    expect(followGame(b, "1. b4 e5", 4)!.kind).toBe("adverse");
    expect(followGame(b, "1. e4 c5 2. Nf3 e6 3. d4 cxd4 4. Nxd4 Nc6", 4)!.kind).toBe("oubli");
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
