import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arrowsAt, chapters, courseLines, invalidMoves, nodeAt, type Course } from "./course";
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
});
