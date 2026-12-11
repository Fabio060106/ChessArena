import { describe, expect, it } from "vitest";
import { streakFromDays } from "@chessarena/shared";
import { streakRows } from "./friendStreaks";

describe("séries entre amis", () => {
  it("compte les jours d'affilée jusqu'à aujourd'hui ou hier", () => {
    expect(streakFromDays(["2026-12-09", "2026-12-10", "2026-12-11"], "2026-12-11")).toEqual({ days: 3, today: true });
    expect(streakFromDays(["2026-12-09", "2026-12-10"], "2026-12-11")).toEqual({ days: 2, today: false });
    expect(streakFromDays(["2026-12-09"], "2026-12-11")).toEqual({ days: 0, today: false });
    expect(streakFromDays(["2026-02-28", "2026-03-01"], "2026-03-01").days).toBe(2);
  });
  it("classe toi et tes amis réciproques, sans les autres", () => {
    const f = (userId: string, mutual: boolean, streak?: number, streakToday?: boolean) => ({ userId, flag: null, rating: 1500, online: false, liveGameId: null, mutual, streak, streakToday });
    const rows = streakRows([f("Raph", true, 12, true), f("Paul", true, 3), f("Inconnu", false)], { userId: "fabio", streak: 5, today: false });
    expect(rows.map((r) => [r.userId, r.streak])).toEqual([["Raph", 12], ["fabio", 5], ["Paul", 3]]);
  });
});
