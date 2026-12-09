import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import type { RepertoireGame } from "@chessarena/shared";
import { pickNewLines, buildTree, drillStart, emptyDoc, exportPgn, fenKey, isDue, judge, positionsToAnalyse, review, reviewLine, syncCards, START, type RepertoireDoc } from "./repertoire";

const g = (pgn: string, color: "w" | "b", outcome: RepertoireGame["outcome"], i = 0): RepertoireGame => ({
  gameId: `g${i}-${pgn.length}`, endedAt: new Date(2026, 10, 1 + i).toISOString(), color, opponent: "papa", outcome, timeControl: "blitz_3_0", pgn,
});
const fenAfter = (...sans: string[]) => { const c = new Chess(); for (const s of sans) c.move(s); return c.fen(); };
const BLUNDER = "1. e4 Nf6 2. e5 Nd5 3. Bc4 Nb6 4. Bxf7+ Kxf7";
const games = [
  g(BLUNDER + " 5. Qf3+ Kg8", "w", "loss", 1),
  g(BLUNDER + " 5. d4 d6", "w", "loss", 2),
  g(BLUNDER, "w", "draw", 3),
  g("1. e4 e5 2. Nf3 Nc6 3. Bb5", "w", "win", 4),
  g("1. d4 d5 2. c4", "b", "win", 5),
];

/** évaluations fictives : la position avant 4.Bxf7+ est égale, après elle est perdante pour les Blancs */
function evaluated(): RepertoireDoc {
  const doc = emptyDoc();
  const before = fenAfter("e4", "Nf6", "e5", "Nd5", "Bc4", "Nb6");
  doc.evals[fenKey(before)] = { cp: 20, best: "c4b3", bestSan: "Bb3", depth: 14 };
  doc.evals[fenKey(fenAfter("e4", "Nf6", "e5", "Nd5", "Bc4", "Nb6", "Bxf7+"))] = { cp: -350, best: "e8f7", bestSan: "Kxf7", depth: 14 };
  return doc;
}

describe("répertoire", () => {
  it("construit l'arbre d'une couleur avec fréquences et score", () => {
    const t = buildTree(games, "w");
    expect(t.games).toBe(4);
    const root = t.nodes.get(fenKey(START))!;
    expect(root.moves).toEqual([expect.objectContaining({ san: "e4", count: 4, points: 1.5 })]);
    const afterE4 = t.nodes.get(fenKey(fenAfter("e4")))!;
    expect(afterE4.moves.map((m) => [m.san, m.count])).toEqual([["Nf6", 3], ["e5", 1]]);
    expect(buildTree(games, "b").games).toBe(1);
  });

  it("liste les positions à analyser, les plus jouées d'abord, sans refaire celles en cache", () => {
    const t = buildTree(games, "w");
    const p = positionsToAnalyse(t, emptyDoc());
    expect(p[0]).toBe(START);
    expect(p).toContain(fenAfter("e4", "Nf6", "e5", "Nd5", "Bc4", "Nb6"));
    const doc = emptyDoc(); doc.evals[fenKey(START)] = { cp: 30, best: "e2e4", bestSan: "e4", depth: 14 };
    expect(positionsToAnalyse(t, doc)).not.toContain(START);
  });

  it("repère l'erreur répétée et en fait un exercice, dû tout de suite", () => {
    const t = buildTree(games, "w");
    const doc = syncCards(t, evaluated());
    const key = fenKey(fenAfter("e4", "Nf6", "e5", "Nd5", "Bc4", "Nb6"));
    expect(judge(fenAfter("e4", "Nf6", "e5", "Nd5", "Bc4", "Nb6"), "c4f7", doc, "w")!.mark).toBe("??");
    expect(doc.cards[key]).toMatchObject({ playedSan: "Bxf7+", times: 3, mark: "??", bestSan: "Bb3", streak: 0 });
    expect(isDue(doc.cards[key]!)).toBe(true);
    expect(Object.keys(doc.cards)).toHaveLength(1);
  });

  it("exercice réussi : le coup trouvé entre dans le répertoire, révision repoussée (1 j, 3 j, 7 j…)", () => {
    const t = buildTree(games, "w");
    const key = fenKey(fenAfter("e4", "Nf6", "e5", "Nd5", "Bc4", "Nb6"));
    const now = new Date("2026-11-04T12:00:00Z");
    let doc = review(syncCards(t, evaluated(), now), key, true, { uci: "c4b3", san: "Bb3" }, now);
    expect(doc.choices[key]).toMatchObject({ uci: "c4b3", san: "Bb3" });
    expect(doc.cards[key]!.due).toBe("2026-11-05T12:00:00.000Z");
    doc = review(doc, key, true, { uci: "c4b3", san: "Bb3" }, now);
    expect(doc.cards[key]!.due).toBe("2026-11-07T12:00:00.000Z");
    doc = review(doc, key, false, null, now);
    expect(doc.cards[key]).toMatchObject({ streak: 0, failed: 1 });
    // re-synchronisation (nouvelle partie) : la progression est conservée
    expect(syncCards(t, doc).cards[key]!.solved).toBe(2);
  });

  it("export PGN : coup corrigé en ligne principale, ancienne erreur en sous-variante, importable", () => {
    const t = buildTree(games, "w");
    const key = fenKey(fenAfter("e4", "Nf6", "e5", "Nd5", "Bc4", "Nb6"));
    const doc = review(syncCards(t, evaluated()), key, true, { uci: "c4b3", san: "Bb3" });
    const pgn = exportPgn(t, doc, "fabio", new Date("2026-11-04"));
    expect(pgn).toContain('[Event "Répertoire ChessAurum - Blancs"]');
    expect(pgn).toContain('[White "fabio"]');
    const flat = pgn.replace(/\s+/g, " ");
    expect(flat).toMatch(/4\. Bb3 \{coup de répertoire \(appris à l'entraînement\)\}/);
    expect(flat).toMatch(/\(4\. Bxf7\+ \$4 \{ton ancienne erreur - jouée 3 fois\}\)/);
    expect(flat).toMatch(/\(1\.\.\. e5/); // variante adverse 1…e5 (Espagnole)
    // le PGN se relit (chess.js suit la ligne principale)
    const c = new Chess();
    c.loadPgn(pgn);
    expect(c.history().slice(0, 7)).toEqual(["e4", "Nf6", "e5", "Nd5", "Bc4", "Nb6", "Bb3"]);
    expect(pgn.split("\n").every((l) => l.length <= 80)).toBe(true);
  });
});

describe("mémorisation : tronc commun et dernière erreur", () => {
  const L = (key: string, moves: string) => ({ key, moves });
  const a = L("a", "d4 Nf6 Bf4 d5 e3 c5 Nf3 Nc6 Nbd2 e6 c3 Bd6");
  const b = L("b", "d4 Nf6 Bf4 d5 e3 c5 Nf3 Nc6 Nbd2 cxd4 exd4 Bf5");
  const c = L("c", "d4 d5 Bf4 c5 e3 Nc6");
  it("saute le tronc déjà su, en rejouant le dernier coup adverse", () => {
    let doc = emptyDoc();
    expect(drillStart(b, [a, b, c], doc, "w")).toBe(0); // rien de su
    doc = reviewLine(doc, "a", true);
    // tronc commun : 9 demi-coups ; la ligne se sépare sur le 5e coup noir, qui se rejoue tout seul, puis à nous
    const s = drillStart(b, [a, b, c], doc, "w");
    expect(s).toBe(9);
    expect(b.moves.split(" ").slice(0, s).join(" ")).toBe("d4 Nf6 Bf4 d5 e3 c5 Nf3 Nc6 Nbd2");
  });
  it("reprend avant la dernière erreur de la ligne", () => {
    let doc = reviewLine(emptyDoc(), "a", true);
    doc = reviewLine(doc, "b", false, new Date(), 4);
    expect(doc.drills!.b!.miss).toBe(4);
    expect(drillStart(b, [a, b, c], doc, "w")).toBeLessThanOrEqual(2);
    doc = reviewLine(doc, "b", true);
    expect(doc.drills!.b!.miss).toBeUndefined();
  });
  it("côté noir : s'arrête sur un coup noir précédé du coup blanc", () => {
    const x = L("x", "e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3 Bc5");
    const y = L("y", "e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 c4 Nf6");
    const doc = reviewLine(emptyDoc(), "x", true);
    const s = drillStart(y, [x, y], doc, "b");
    expect(s % 2).toBe(0); // position où les Blancs ont le trait : leur coup se rejoue, puis à nous
    expect(s).toBe(8);
  });
});

describe("lignes nouvelles d'une séance", () => {
  const L = (moves: string) => ({ key: moves, moves });
  const lines = [L("e4 c5 Nf3 d6 d4 g6 h3"), L("e4 c5 Nf3 d6 d4 g6 Be3"), L("e4 c5 Nf3 d6 d4 e6 g4"), L("e4 c5 Nf3 d6 d4 e5 Bb5"), L("e4 c5 Nf3 d6 d4 g6 h3 Bg7 Be3")];
  it("fait passer chaque réponse adverse avant les sous-variantes de la ligne principale", () => {
    expect(pickNewLines(lines, [], 3).map((l) => l.moves)).toEqual(["e4 c5 Nf3 d6 d4 g6 h3", "e4 c5 Nf3 d6 d4 e6 g4", "e4 c5 Nf3 d6 d4 e5 Bb5"]);
  });
  it("tient compte des lignes déjà sues et du rang", () => {
    expect(pickNewLines(lines.slice(1), ["e4 c5 Nf3 d6 d4 g6 h3"], 1)[0]!.moves).toBe("e4 c5 Nf3 d6 d4 e6 g4");
    const rank = new Map(lines.map((l) => [l.key, l.moves.includes("e5") ? 1 : 2]));
    expect(pickNewLines(lines, [], 2, rank).map((l) => l.moves)).toEqual(["e4 c5 Nf3 d6 d4 e5 Bb5", "e4 c5 Nf3 d6 d4 g6 h3"]);
  });
});
