import { describe, expect, it } from "vitest";
import { classify, cost, diagnose, endgameKind, fmtPoints, trend } from "./diagnosis";
import type { TacticCard } from "./tactics";

const card = (game: string, extra: Partial<TacticCard> & Record<string, unknown> = {}): TacticCard => ({
  game, ply: 30, fen: "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", color: "w", last: null,
  played: "d3", best: ["Ng5"], line: ["Ng5"], before: 60, after: 30, opp: "x", date: "2026-12-10",
  streak: 0, due: "2026-12-10T00:00:00Z", ok: 0, fail: 0, seen: null, created: "2026-12-10T00:00:00Z", ...extra,
} as TacticCard);

const ROOK_END = "8/5pk1/8/8/r7/8/5PK1/R7 w - - 0 1";

describe("nature des finales", () => {
  it("pions, tours, mineures, dames, mixtes", () => {
    expect(endgameKind("8/5pk1/8/8/8/8/5PK1/8 w - - 0 1")).toBe("pions");
    expect(endgameKind(ROOK_END)).toBe("tours");
    expect(endgameKind("8/5pk1/8/8/b7/8/5PK1/N7 w - - 0 1")).toBe("mineures");
    expect(endgameKind("8/5pk1/8/8/q7/8/5PK1/Q7 w - - 0 1")).toBe("dames");
    expect(endgameKind("8/5pk1/8/8/r7/8/5PK1/B7 w - - 0 1")).toBe("mixtes");
  });
});

describe("classement des fautes", () => {
  it("ouverture avant le 10e coup, finale d'après le matériel, finale gâchée à part", () => {
    expect(classify(card("g", { ply: 12 })).area).toBe("ouverture");
    expect(classify(card("g", { fen: ROOK_END }))).toMatchObject({ key: "finale:tours", chapter: "tours" });
    const wasted = card("g", { fen: ROOK_END, kind: "endgame", result: "draw", before: 90 });
    expect(classify(wasted)).toMatchObject({ key: "conversion:tours", area: "conversion" });
    expect(cost(wasted)).toBeCloseTo(0.4);
  });
  it("milieu de partie : le thème tactique de ce que tu as manqué", () => {
    const c = classify(card("g", { mate: 2, best: ["Qxf7#"], line: ["Qxf7#"] }));
    expect(c.area).toBe("tactique");
    expect(c.key).toBe("tactique:Mat");
  });
  it("coût d'une faute : la baisse de tes chances", () => expect(cost(card("g", { before: 70, after: 20 }))).toBeCloseTo(0.5));
});

describe("diagnostic", () => {
  const scanned = Array.from({ length: 40 }, (_, i) => ({ gameId: `g${i}` }));
  it("fenêtre des 20 dernières parties, domaines triés par points perdus, comparaison avec les 20 d'avant", () => {
    const tactics: Record<string, TacticCard> = {
      a: card("g1", { fen: ROOK_END, before: 80, after: 20 }),
      b: card("g2", { fen: ROOK_END, before: 70, after: 40 }),
      c: card("g3", { ply: 10, before: 50, after: 30 }),
      // fenêtre précédente : 1,2 point en finale de tours
      d: card("g25", { fen: ROOK_END, before: 90, after: 30 }),
      e: card("g30", { fen: ROOK_END, before: 80, after: 20 }),
      // trop ancienne : ignorée
      f: card("g39x", { fen: ROOK_END }),
    };
    const d = diagnose(tactics, scanned);
    expect(d.games).toBe(20);
    expect(d.leaks[0]).toMatchObject({ key: "finale:tours", games: 2 });
    expect(d.leaks[0]!.points).toBeCloseTo(0.9);
    expect(d.leaks[0]!.before).toBeCloseTo(1.2);
    expect(trend(d.leaks[0]!)).toBe("mieux");
    expect(d.byArea.ouverture).toBeCloseTo(0.2);
    expect(d.points).toBeCloseTo(1.1);
  });
  it("une partie ne coûte jamais plus d'un point", () => {
    const d = diagnose({ a: card("g1", { before: 90, after: 10 }), b: card("g1", { ply: 40, before: 80, after: 20 }) }, scanned);
    expect(d.points).toBeCloseTo(1);
  });
  it("trop peu de parties pour comparer : pas de tendance", () => {
    const d = diagnose({ a: card("g1") }, scanned.slice(0, 5));
    expect(d.leaks[0]!.before).toBeNull();
    expect(trend(d.leaks[0]!)).toBeNull();
  });
  it("points en français", () => {
    expect(fmtPoints(0.42)).toBe("0,4 point");
    expect(fmtPoints(1.5)).toBe("1,5 point");
    expect(fmtPoints(3)).toBe("3 points");
  });
});
