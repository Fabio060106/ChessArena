import { describe, expect, it } from "vitest";
import { dueLabel, reviewCard, sideToMove } from "./finales";

describe("révision espacée des fiches", () => {
  const now = new Date("2026-12-17T10:00:00Z");
  it("la série monte, les intervalles s'allongent ; une erreur fait revenir la fiche demain", () => {
    let p = reviewCard(undefined, true, now);
    expect(p).toMatchObject({ streak: 1, ok: 1, fail: 0 });
    expect(Date.parse(p.due) - now.getTime()).toBe(86_400_000);
    p = reviewCard(p, true, now);
    expect(Date.parse(p.due) - now.getTime()).toBe(3 * 86_400_000);
    p = reviewCard(p, false, now, { key: true });
    expect(p).toMatchObject({ streak: 0, ok: 2, fail: 1, key: true });
    expect(Date.parse(p.due) - now.getTime()).toBe(86_400_000);
  });
  it("échéance lisible et camp au trait", () => {
    const p = { streak: 1, due: new Date(now.getTime() + 6 * 86_400_000).toISOString(), ok: 1, fail: 0, seen: null };
    expect(dueLabel(p, now.getTime())).toBe("dans 6 j");
    expect(dueLabel({ ...p, due: now.toISOString() }, now.getTime())).toBe("aujourd'hui");
    expect(sideToMove("8/8/8/8/8/8/8/K6k b - - 0 1")).toBe("b");
  });
});
