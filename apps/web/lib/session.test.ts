import { describe, expect, it } from "vitest";
import { dailyPlan, failedSince } from "./session";
import { emptyDoc, recordDrillMistake, reviewLine } from "./repertoire";
import { addTactics, reviewTactic } from "./tactics";

describe("séance du jour", () => {
  const at = (x: string) => new Date(`${x}T12:00:00`);
  it("ce qui a été raté hier passe en premier, tactique comprise", () => {
    const files = [{ id: "base-a", name: "A", side: "w" as const, lines: [{ moves: "e4 e5", name: "1", note: "" }, { moves: "e4 c5", name: "2", note: "" }, { moves: "d4", name: "3", note: "" }] }];
    let doc = reviewLine(emptyDoc(), "base-a:e4 e5", true, at("2026-12-05"));        // réussie il y a longtemps : à revoir
    doc = reviewLine(doc, "base-a:e4 c5", false, at("2026-12-10"));                  // ratée hier
    doc = recordDrillMistake(doc, "base-a", ["e4"], "d5", "c5", at("2026-12-08"));   // erreur ancienne
    doc = recordDrillMistake(doc, "base-a", ["e4", "c5"], "", "Nf3", at("2026-12-10")); // erreur d'hier
    const card = { game: "g", ply: 9, fen: "", color: "w" as const, last: null, played: "a3", best: ["e4"], line: [], before: 50, after: 10, opp: "x", date: "2026-12-01" };
    doc = addTactics(doc, "g", [card, { ...card, ply: 11 }], at("2026-12-01"));
    doc = reviewTactic(doc, "g:11", false, at("2026-12-10"));
    const p = dailyPlan(doc, files, at("2026-12-11"));
    expect(p.lines.map((l) => l.key)).toEqual(["base-a:e4 c5", "base-a:e4 e5"]);
    expect(p.errors[0]!.before).toBe("e4 c5");
    expect(p.tactics.map((c) => c.key)).toEqual(["g:11", "g:9"]);
    expect(p.fromYesterday).toEqual({ errors: 1, lines: 1, tactics: 1 });
    expect(failedSince("2026-12-09T10:00:00Z", 0, at("2026-12-11"))).toBe(false);
  });
});
