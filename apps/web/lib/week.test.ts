import { describe, expect, it } from "vitest";
import type { GameHistoryItem, RepertoireGame } from "@chessarena/shared";
import { emptyDoc } from "./repertoire";
import { diff, readWeekCard, weekCardOf, weekDays, weekHeadline, weekQuery, weekStart, weekSummary } from "./week";

const at = (s: string) => new Date(`${s}T12:00:00`);
const g = (id: string, day: string, outcome: GameHistoryItem["outcome"], d: number, opp = "x", oppR = 1500): GameHistoryItem => ({
  gameId: id, endedAt: at(day).toISOString(), timeControl: "blitz_3_0", currency: "PLAY", buyInCents: 0, rated: true, color: "w", opponent: opp,
  result: outcome === "win" ? "1-0" : outcome === "loss" ? "0-1" : "1/2-1/2", outcome, termination: "checkmate",
  ratingBefore: 1500, ratingAfter: 1500 + d, opponentRating: oppR, tournamentId: null, plies: 40,
} as GameHistoryItem);
const pgn = (id: string, day: string, outcome: RepertoireGame["outcome"], open: string): RepertoireGame => ({ gameId: id, endedAt: at(day).toISOString(), color: "w", opponent: "x", outcome, timeControl: "blitz_3_0", pgn: open });

describe("ma semaine", () => {
  it("du lundi au dimanche, en heure locale", () => {
    expect(weekDays(weekStart(at("2026-12-10")))).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(weekDays(weekStart(at("2026-12-13")))[0]).toBe("2026-12-07"); // dimanche : encore la même semaine
    expect(weekDays(weekStart(at("2026-12-14")))[0]).toBe("2026-12-14"); // lundi : nouvelle semaine
  });

  it("parties, Elo par cadence, jours, lignes, ouverture qui coûte, plus belle victoire", () => {
    const doc = { ...emptyDoc(), days: ["2026-12-06", "2026-12-07", "2026-12-09"], log: { "2026-12-07": { l: 6, ok: 5, e: 1, f: 0 }, "2026-12-09": { l: 4, ok: 3, e: 0, f: 2 }, "2026-12-12": { l: 0, ok: 0, e: 0, f: 1 } } };
    const history = [
      g("a", "2026-12-07", "win", 8, "marie", 1620), g("b", "2026-12-08", "loss", -9), g("c", "2026-12-08", "loss", -7), g("d", "2026-12-10", "draw", 0),
      g("z", "2026-12-01", "win", 10), // semaine d'avant
      { ...g("y", "2026-12-09", "aborted", 0) },
    ];
    const games = [pgn("a", "2026-12-07", "win", "ita"), pgn("b", "2026-12-08", "loss", "sic"), { ...pgn("c", "2026-12-08", "loss", "sic"), endedAt: new Date("2026-12-08T15:00:00").toISOString() }, pgn("d", "2026-12-10", "draw", "ita")];
    const s = weekSummary({ start: weekStart(at("2026-12-10")), history, games, doc, openingOf: (p) => (p === "sic" ? "Défense sicilienne" : "Partie italienne") });
    expect(s.games).toEqual({ n: 4, w: 1, d: 1, l: 2 });
    expect(s.elo).toEqual([{ tc: "blitz_3_0", delta: -8, games: 4, after: 1500 }]);
    expect(s.trained).toEqual([true, false, true, false, false, true, false]);
    expect(s.played).toEqual([true, true, false, true, false, false, false]);
    expect(s.lines).toBe(10);
    expect(s.clean).toBe(80);
    expect(s.fixed).toBe(3);
    expect(s.costly).toMatchObject({ name: "Défense sicilienne", games: 2, points: 0, elo: -16, lastGameId: "c" });
    expect(s.bestWin).toEqual({ opponent: "marie", rating: 1620, gameId: "a" });
    expect(weekHeadline(s, true)).toBe("Semaine en cours de route : 3 jours d'entraînement, 4 parties, −8 Elo en Blitz 3+0.");
  });

  it("une phrase qui encourage, et une semaine vide qui invite à commencer", () => {
    const empty = weekSummary({ start: weekStart(at("2026-12-10")), history: [], doc: null });
    expect(empty.active).toBe(false);
    expect(weekHeadline(empty, true)).toMatch(/^Ta semaine commence/);
    const doc = { ...emptyDoc(), days: ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"] };
    const good = weekSummary({ start: weekStart(at("2026-12-10")), history: [g("a", "2026-12-07", "win", 12)], doc });
    expect(weekHeadline(good, false)).toBe("Très belle semaine : 5 jours d'entraînement, 1 partie, +12 Elo en Blitz 3+0.");
    expect(diff(5, 3)).toBe("+2");
    expect(diff(1, 4)).toBe("−3");
    expect(diff(2, 2)).toBe("=");
  });

  it("image de partage : des chiffres bornés, jamais les adversaires", () => {
    const s = weekSummary({ start: weekStart(at("2026-12-10")), history: [g("a", "2026-12-07", "win", 12, "marie")], doc: null });
    const c = weekCardOf(s, "fabio");
    const q = weekQuery(c);
    expect(q).not.toContain("marie");
    expect(readWeekCard(new URLSearchParams(q))).toEqual(c);
    expect(readWeekCard(new URLSearchParams("n=99999&e=-5000&j=12&u=<script>&tc=evil!"))).toMatchObject({ n: 999, e: -999, j: 7, u: null, tc: null });
  });
});
