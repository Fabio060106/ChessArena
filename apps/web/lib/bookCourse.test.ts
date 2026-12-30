import { describe, expect, it } from "vitest";
import { bookCourse, chapterOf, chapterQueue, chapterStats, groupChapters, dailyBookSteps, keyQueue, pickGame, ruleKey, ruleState, ruleTitle, searchBook, studyQueue, exerciseSections, type CourseRule, type CourseSection } from "./bookCourse";
import { reviewCard, type CardProgress } from "./finales";
import type { Diagram } from "./library";

const KPK = "8/3k4/8/3K4/3P4/8/8/8 w - - 0 1";
const d = (id: string, extra: Partial<Diagram> = {}): Diagram => ({ id, book: "b", fen: KPK, created: `2026-12-23T00:00:${id.padStart(2, "0")}Z`, updated: "2026-12-23T00:00:00Z", ...extra });
const A = "Case clé : une case qui assure le gain.";
const B = "Opposition : deux rois face à face.";
const C = "Règle du carré : le roi rattrape le pion s'il est dans le carré.";
const book = [
  d("1", { chapter: "Cases clés", rule: A, key: true, line: "1. Kc5 Kc7" }),
  d("2", { chapter: "Cases clés", rule: A }),
  d("3", { chapter: "Cases clés", label: "exercice" }),
  d("4", { chapter: "Opposition", rule: B, key: true, line: "1. Ke5 Ke7" }),
  d("5", { chapter: "Carré", rule: C, line: "1. Kc5" }),
];
const now = Date.parse("2026-12-23T12:00:00Z");

describe("un livre devient un cours", () => {
  it("le nom de la propriété se lit avant les deux-points", () => {
    expect(ruleTitle(A)).toEqual({ title: "Case clé", body: "Une case qui assure le gain." });
    expect(ruleTitle("Une phrase sans nom qui continue longtemps avant les deux-points : la suite").title).toBeNull();
  });
  it("chapitres dans l'ordre du livre, propriétés numérotées, diagrammes sans propriété à part", () => {
    const c = bookCourse("b", book);
    expect(c.map((s) => s.name)).toEqual(["Cases clés", "Opposition", "Carré"]);
    expect(c[0]!.rules.map((r) => [r.n, r.title, r.diagrams.map((x) => x.id)])).toEqual([[1, "Case clé", ["1", "2"]]]);
    expect(c[0]!.others.map((x) => x.id)).toEqual(["3"]);
    expect(c[1]!.rules[0]!.n).toBe(2);
    expect(c[0]!.rules[0]!.main.id).toBe("1");
    expect(c[0]!.rules[0]!.key).toBe(ruleKey("b", A));
  });
  it("première séance : la propriété, puis l'exposé de son diagramme essentiel, trois propriétés au plus", () => {
    const s = studyQueue(bookCourse("b", book), {}, now);
    expect(s.map((x) => x.kind === "intro" ? `P${x.rule.n}` : `${x.kind}:${x.diagram.id}`)).toEqual(["P1", "learn:1", "P2", "learn:4", "P3", "learn:5"]);
  });
  it("ensuite : ce qui est dû d'abord, les nouvelles propriétés après, et les diagrammes d'une propriété vue", () => {
    const prog: Record<string, CardProgress> = {
      [ruleKey("b", A)]: reviewCard(undefined, true, new Date(now - 3 * 86_400_000)),
      "1": reviewCard(undefined, true, new Date(now - 3 * 86_400_000)),
    };
    const s = studyQueue(bookCourse("b", book), prog, now, { fresh: 2 });
    const names = s.map((x) => x.kind === "intro" ? `P${x.rule.n}` : `${x.kind}:${x.diagram.id}`);
    expect(names[0]).toBe("play:1");
    expect(names.slice(1, 5)).toEqual(["P2", "learn:4", "P3", "learn:5"]);
    expect(names).toContain("play:2");
    expect(ruleState(bookCourse("b", book)[0]!.rules[0]!, prog, now)).toBe("à revoir");
  });
  it("un diagramme avec des coups alterne rejouer et reconnaître la propriété", () => {
    const x = d("9", { rule: A, line: "1. Kc5" });
    const p = (n: number): CardProgress => ({ streak: 1, due: "", ok: n, fail: 0, seen: null });
    expect([0, 1, 2].map((n) => pickGame(x, n ? p(n) : undefined))).toEqual(["line", "rule", "line"]);
    expect(pickGame(d("8", { rule: A }), undefined)).toBe("rule");
  });
  it("la séance du jour prend dans chaque livre", () => {
    const steps = dailyBookSteps({ b: { id: "b", title: "Dvoretsky", created: "", updated: "2026-12-23" } }, Object.fromEntries(book.map((x) => [x.id, x])), {}, now, 10);
    expect(steps[0]!.kind).toBe("intro");
    expect(steps.filter((x) => x.kind === "intro")).toHaveLength(1);
  });
});

describe("positions clés", () => {
  it("seulement les essentiels : nouveaux en exposé, puis rejoués ; le plus en retard d'abord", () => {
    const c = bookCourse("b", book);
    expect(keyQueue(c, {}, now).map((x) => `${x.kind}:${x.kind === "intro" ? "" : x.diagram.id}`)).toEqual(["learn:1", "learn:4"]);
    const prog: Record<string, CardProgress> = {
      "1": reviewCard(undefined, true, new Date(now - 3 * 86_400_000)),
      "4": reviewCard(undefined, true, new Date(now - 9 * 86_400_000)),
    };
    expect(keyQueue(c, prog, now).map((x) => (x.kind === "play" ? `${x.game}:${x.diagram.id}` : x.kind))).toEqual(["line:4", "line:1"]);
  });
});

describe("naviguer dans le livre", () => {
  const withLabels = book.map((x, i) => ({ ...x, label: ["1-1", "1-2", "1-3", "2-1", "3-1"][i], page: String(10 + i) }));
  const c = bookCourse("b", withLabels);
  it("la progression d'un chapitre", () => {
    const prog: Record<string, CardProgress> = { [ruleKey("b", A)]: reviewCard(undefined, true, new Date(now - 3 * 86_400_000)), "1": reviewCard(undefined, true, new Date(now - 3 * 86_400_000)) };
    expect(chapterStats(c[0]!, prog, now)).toMatchObject({ rules: 1, seen: 1, acquired: 0, due: 1, practiced: 1 });
  });
  it("« Étudier ce chapitre » : la séance du chapitre seul, puis une révision quand tout est à jour", () => {
    const s = chapterQueue([c[1]!], {}, now);
    expect(s.map((x) => x.kind === "intro" ? `P${x.rule.n}` : `${x.kind}:${x.diagram.id}`)).toEqual(["P2", "learn:4"]);
    const done: Record<string, CardProgress> = { [ruleKey("b", B)]: reviewCard(undefined, true, new Date(now)), "4": reviewCard(undefined, true, new Date(now)) };
    expect(chapterQueue([c[1]!], done, now).map((x) => x.kind === "play" ? `${x.game}:${x.diagram.id}` : x.kind)).toEqual(["line:4"]);
  });
  it("« Aller à » : un numéro de diagramme, une page, ou des mots d'une propriété", () => {
    expect(searchBook(c, "2-1").map((h) => h.kind === "diagram" ? h.diagram.id : "")).toEqual(["4"]);
    expect(searchBook(c, "1-")).toHaveLength(3);
    expect(searchBook(c, "p. 14").map((h) => h.kind === "diagram" ? h.chapter : "")).toEqual(["Carré"]);
    expect(searchBook(c, "carre").map((h) => h.kind === "rule" ? h.rule.n : 0)).toEqual([3]);
    expect(searchBook(c, "opposition rois").map((h) => h.kind === "rule" ? h.rule.n : 0)).toEqual([2]);
  });
});

describe("les chapitres du livre", () => {
  it("les sections « Ch. N · … » se rangent sous leur chapitre", () => {
    expect(chapterOf("Ch. 15 · Zugzwang")).toEqual({ chapter: "Ch. 15", section: "Zugzwang" });
    expect(chapterOf("Finales de pions")).toEqual({ chapter: "Finales de pions", section: "Finales de pions" });
    const secs = bookCourse("b", [d("1", { chapter: "Ch. 1 · Cases clés", rule: A }), d("2", { chapter: "Ch. 1 · Opposition", rule: B }), d("3", { chapter: "Ch. 2 · Carré", rule: C })]);
    const g = groupChapters(secs);
    expect(g.map((c) => [c.name, c.sections.length])).toEqual([["Ch. 1", 2], ["Ch. 2", 1]]);
    expect(chapterStats(g[0]!.sections, {}, now).rules).toBe(2);
  });
});

describe("les exercices de fin de chapitre attendent tout le chapitre", () => {
  const rule = (key: string) => ({ key }) as unknown as CourseRule;
  const sec = (name: string, rules: string[]) => ({ name, rules: rules.map(rule), others: [] }) as unknown as CourseSection;
  const book = [sec("Ch. 9 · Lucena", ["a"]), sec("Ch. 9 · Philidor", ["b"]), sec("Ch. 9 · Exercices, tour sur le côté", []), sec("Ch. 10 · Exercices, cavalier seul", [])];
  it("une section d'exercices sans idée vient quand toutes les idées de son chapitre sont vues", () => {
    expect(exerciseSections(book, (r) => r.key === "a").map((s) => s.name)).toEqual(["Ch. 9 · Lucena"]);
    expect(exerciseSections(book, () => true).map((s) => s.name)).toEqual(["Ch. 9 · Lucena", "Ch. 9 · Philidor", "Ch. 9 · Exercices, tour sur le côté"]);
  });
});
