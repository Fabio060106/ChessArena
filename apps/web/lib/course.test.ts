import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chapters, courseLines, invalidMoves, type Course } from "./course";
const c = JSON.parse(readFileSync(new URL("../public/courses/london.json", import.meta.url), "utf8")) as Course;
describe("cours du Londres", () => {
  it("tous les coups sont légaux", () => { expect(invalidMoves(c)).toEqual([]); });
  it("des dizaines de variantes, par chapitre", () => {
    const ls = courseLines(c);
    expect(ls.length).toBeGreaterThan(100);
    expect(new Set(ls.map((l) => l.key)).size).toBe(ls.length);
    expect(chapters(c).map((x) => x.title)).toContain("1…f5 (Hollandaise)");
  });
});
