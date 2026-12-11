import { describe, expect, it } from "vitest";
import { nextToLearn, testPositions } from "./files";

describe("test éclair", () => {
  const files = [
    { id: "base-w", side: "w" as const, lines: [{ moves: "e4 c5 Nf3 d6 d4 cxd4" }, { moves: "e4 c5 c3 d5 exd5" }, { moves: "e4 e5 Nf3 Nc6 Bb5" }] },
    { id: "base-b", side: "b" as const, lines: [{ moves: "d4 Nf6 c4 c5 d5 b5" }] },
  ];
  it("tire des positions où c'est à toi de jouer, tous les coups du fichier acceptés", () => {
    const { items, pool } = testPositions(files, () => true, { seenOnly: false, n: 100, rand: () => 0.5 });
    // Blancs : après 1.e4 c5 (Nf3 ou c3), après 1.e4 c5 2.Nf3 d6, 1.e4 c5 2.c3 d5, 1.e4 e5, 1.e4 e5 2.Nf3 Nc6 ; Noirs : 1.d4 Nf6 2.c4, 1.d4 Nf6 2.c4 c5 3.d5
    expect(pool).toBe(7);
    const afterC5 = items.find((i) => i.courseId === "base-w" && i.before.join(" ") === "e4 c5")!;
    expect(afterC5.expected.sort()).toEqual(["Nf3", "c3"]);
    expect(items.every((i) => (i.courseId === "base-w" ? i.before.length % 2 === 0 : i.before.length % 2 === 1))).toBe(true);
  });
  it("seulement les lignes déjà travaillées", () => {
    const { pool, items } = testPositions(files, (k) => k === "base-w:e4 e5 Nf3 Nc6 Bb5", { seenOnly: true, n: 1 });
    expect(pool).toBe(2);
    expect(items).toHaveLength(1);
  });
});

describe("où apprendre ensuite", () => {
  const f = (id: string, ...lines: string[]) => ({ course: { id }, lines: lines.map((moves) => ({ moves })) });
  it("le fichier travaillé en dernier s'il lui reste du neuf, sinon le premier qui en a", () => {
    const files = [f("a", "e4", "d4"), f("b", "c4", "Nf3"), f("c", "g3")];
    expect(nextToLearn(files, {})).toEqual({ file: files[0], fresh: 2 });
    const drills = { "b:c4": { last: "2026-12-10T10:00:00Z" }, "a:e4": { last: "2026-12-01T10:00:00Z" } };
    expect(nextToLearn(files, drills)?.file.course.id).toBe("b");
    expect(nextToLearn(files, { ...drills, "b:Nf3": { last: "2026-12-11T10:00:00Z" } })?.file.course.id).toBe("a");
  });
});
