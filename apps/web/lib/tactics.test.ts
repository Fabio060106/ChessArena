import { describe, expect, it } from "vitest";
import { tacticThemes, weakThemes, acceptedMoves, addTactics, findMistakes, reviewTactic, tacticKey, tacticsOf, winOf } from "./tactics";
import { emptyDoc, mergeDocs } from "./repertoire";

describe("tactique : trouver tes fautes", () => {
  it("garde tes gros basculements, pas ceux de l'adversaire, ni l'ouverture, ni les parties déjà jouées", () => {
    // évaluations après chaque demi-coup (Blancs) : au 9e demi-coup, les Blancs (toi) passent de +0,3 à −3 ; au 12e, les Noirs gaffent ; au 15e, tu rates le gain
    const cps = [20, 30, 20, 30, 25, 30, 20, 30, 30, -300, -300, -300, 600, 600, 600, 50, 50];
    const w = findMistakes(cps, "w");
    expect(w.map((m) => m.ply)).toEqual([8, 14]);
    expect(Math.round(w[0]!.before)).toBe(53);
    // vu des Noirs : leur gaffe (position 11 → 12)
    expect(findMistakes(cps, "b").map((m) => m.ply)).toEqual([11]);
    // déjà perdu avant : pas d'exercice
    expect(findMistakes([0, 0, 0, 0, 0, 0, -900, -900, -900, -1500], "w")).toEqual([]);
  });
  it("les bons coups : le meilleur et ceux qui en sont tout proches, jamais celui joué", () => {
    expect(acceptedMoves([{ san: "Nxe5", win: 80 }, { san: "Qh5", win: 76 }, { san: "Bc4", win: 50 }], "Bc4")).toEqual(["Nxe5", "Qh5"]);
    expect(acceptedMoves([{ san: "Rf1", win: 60 }, { san: "Kg1", win: 58 }], "Rf1")).toEqual(["Kg1"]);
    expect(winOf(0)).toBe(50);
  });
  it("répétition espacée, ajout sans doublon, fusion entre appareils", () => {
    const now = new Date("2026-12-11T10:00:00Z");
    const card = { game: "g1", ply: 20, fen: "8/8/8/8/8/8/8/8 w - - 0 1", color: "w" as const, last: null, played: "Rf1", best: ["Nxe5"], line: ["Nxe5", "dxe5"], before: 55, after: 20, opp: "papa", date: "2026-12-10" };
    let doc = addTactics(emptyDoc(), "g1", [card], now);
    doc = addTactics(doc, "g1", [card], now);
    expect(Object.keys(doc.tactics!)).toEqual([tacticKey("g1", 20)]);
    expect(doc.tscan).toEqual(["g1"]);
    expect(tacticsOf(doc, now.getTime()).due).toHaveLength(1);
    const ok = reviewTactic(doc, "g1:20", true, now);
    expect(ok.tactics!["g1:20"]).toMatchObject({ streak: 1, ok: 1 });
    expect(tacticsOf(ok, now.getTime()).due).toHaveLength(0);
    // un autre appareil a analysé une autre partie entre-temps : les deux sont gardées
    const other = addTactics(doc, "g2", [{ ...card, game: "g2" }], now);
    const m = mergeDocs(ok, other, doc);
    expect(Object.keys(m.tactics!).sort()).toEqual(["g1:20", "g2:20"]);
    expect(m.tactics!["g1:20"]!.streak).toBe(1);
    expect(m.tscan!.sort()).toEqual(["g1", "g2"]);
  });
});

describe("tactique : taille limitée", () => {
  it("au-delà du maximum, les plus anciennes maîtrisées partent d'abord", () => {
    const now = new Date("2026-12-11T10:00:00Z");
    const mk = (i: number) => ({ game: `g${i}`, ply: 10, fen: "", color: "w" as const, last: null, played: "a3", best: ["e4"], line: [], before: 50, after: 10, opp: "x", date: `2026-${String(1 + (i % 12)).padStart(2, "0")}-01` });
    let doc = emptyDoc();
    for (let i = 0; i < 302; i++) doc = addTactics(doc, `g${i}`, [mk(i)], now);
    expect(Object.keys(doc.tactics!)).toHaveLength(300);
  });
});

describe("thèmes tactiques", () => {
  const c = (fen: string, line: string[], extra: Partial<{ mate: number; before: number; color: "w" | "b" }> = {}) => ({ fen, line, best: [line[0]!], before: 50, color: "w" as const, ...extra });
  it("fourchette, pièce en prise, clouage, mat, défense", () => {
    expect(tacticThemes(c("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", ["Nc7+", "Kd7", "Nxa8"]))[0]).toBe("Fourchette");
    expect(tacticThemes(c("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", ["Rxd5"]))[0]).toBe("Pièce en prise");
    expect(tacticThemes(c("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", ["Bb5"]))).toContain("Clouage");
    expect(tacticThemes(c("6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1", ["Ra8#"], { mate: 1 }))[0]).toBe("Mat");
    expect(tacticThemes(c("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3", ["g6", "Qf3", "Nf6"], { color: "b", before: 54 }))[0]).toBe("Défense");
    const w = weakThemes([{ ...c("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", ["Rxd5"]), streak: 0 } as never, { ...c("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", ["Rxd5"]), streak: 3 } as never]);
    expect(w).toEqual([{ theme: "Pièce en prise", total: 2, missed: 1, mastered: 1 }]);
  });
});

describe("tactique : gaffes dès l'ouverture", () => {
  it("une gaffe énorme dans les premiers coups compte (1.e4 f6 2.d4 g5 ?? 3.Dh5#)", () => {
    // Noirs : position 3 (après 2.d4) à peu près égale, puis mat en 1 après 2…g5
    expect(findMistakes([20, 60, 90, 100, 10000, 10000], "b").map((m) => m.ply)).toEqual([3]);
    // une petite imprécision au 1er coup reste ignorée
    expect(findMistakes([20, 30, 120, 130, 140], "b")).toEqual([]);
  });
});
