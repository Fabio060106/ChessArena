import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import type { RepertoireGame } from "@chessarena/shared";
import { activityOf, bestStreakOf, curveOf, mergeDocs, recordTest, memoKey, setMemo, forecastOf, masteryOf, topMistakes, compareStudyOrder, migrateGrown, mistakesOf, recordDrillMistake, streakOf, todayOf, pickNewLines, reviewMistake, syncMistakes, buildTree, drillStart, emptyDoc, exportPgn, fenKey, isDue, judge, positionsToAnalyse, review, reviewLine, syncCards, START, type RepertoireDoc } from "./repertoire";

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
  it("une ligne travaillée avec une erreur fait gagner le tronc jusqu'à cette erreur", () => {
    // erreur au 8e demi-coup de a (dans le tronc commun) : on reprend juste avant, sur le coup adverse
    let doc = reviewLine(emptyDoc(), "a", false, new Date(), 8);
    expect(drillStart(b, [a, b, c], doc, "w")).toBe(7);
    // erreur après l'embranchement : tout le tronc est su
    doc = reviewLine(emptyDoc(), "a", false, new Date(), 11);
    expect(drillStart(b, [a, b, c], doc, "w")).toBe(9);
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
  // arbre : 6…g6 (principal, chemin 0) avec à 8… : Fd7 (0), O-O (1), Cc6 (2) ; et 6…e6 (1), 6…e5 (2)
  const L = (name: string, path: number[]) => ({ key: name, path });
  const lines = [L("g6 Fd7", [0, 0]), L("g6 O-O", [0, 1]), L("g6 Cc6", [0, 2]), L("e6", [1]), L("e5", [2])];
  it("travaille les sous-lignes avant de revenir au coup principal", () => {
    expect(pickNewLines(lines, 5).map((l) => l.key)).toEqual(["e6", "e5", "g6 O-O", "g6 Cc6", "g6 Fd7"]);
    expect(compareStudyOrder([0, 1, 0], [0, 1, 2])).toBeGreaterThan(0);
  });
  it("passe d'abord les lignes les plus importantes", () => {
    const rank = new Map([["g6 Fd7", 1], ["g6 O-O", 2], ["g6 Cc6", 2], ["e6", 2], ["e5", 1]]);
    expect(pickNewLines(lines, 2, rank).map((l) => l.key)).toEqual(["e5", "g6 Fd7"]);
  });
});

describe("erreurs de répertoire", () => {
  const now = new Date("2026-12-10T10:00:00Z");
  const found = [
    { before: ["e4"], played: "e5", expected: ["c5"], times: 23 },
    { before: ["e4", "c5", "Nf3", "e6", "d4"], played: "d5", expected: ["cxd4"], times: 2 },
  ];
  it("crée une carte par position, à revoir tout de suite, la plus fréquente d'abord", () => {
    const doc = syncMistakes(emptyDoc(), "noirs", found, now);
    const m = mistakesOf(doc, "noirs", now);
    expect(m.all).toHaveLength(2);
    expect(m.due.map((c) => c.played)).toEqual(["e5", "d5"]);
    expect(mistakesOf(doc, "london", now).all).toHaveLength(0);
  });
  it("garde la progression quand les parties sont relues, et ne change rien si rien n'a changé", () => {
    let doc = syncMistakes(emptyDoc(), "noirs", found, now);
    doc = reviewMistake(doc, "noirs|e4", true, now);
    const again = syncMistakes(doc, "noirs", found, now);
    expect(again).toBe(doc);
    const more = syncMistakes(doc, "noirs", [{ ...found[0]!, times: 24 }], now);
    expect(more.mistakes!["noirs|e4"]!.streak).toBe(1);
    expect(more.mistakes!["noirs|e4"]!.times).toBe(24);
  });
  it("revient le lendemain si ratée, de plus en plus tard si trouvée", () => {
    let doc = syncMistakes(emptyDoc(), "noirs", found, now);
    doc = reviewMistake(doc, "noirs|e4", false, now);
    expect(doc.mistakes!["noirs|e4"]!.due).toBe(new Date(now.getTime() + 86_400_000).toISOString());
    expect(mistakesOf(doc, "noirs", now).due.map((c) => c.played)).toEqual(["d5"]);
    const later = new Date(now.getTime() + 86_400_000);
    doc = reviewMistake(doc, "noirs|e4", true, later);
    doc = reviewMistake(doc, "noirs|e4", true, later);
    expect(doc.mistakes!["noirs|e4"]!.due).toBe(new Date(later.getTime() + 3 * 86_400_000).toISOString());
  });
});

describe("cours approfondi", () => {
  it("la progression d'une ligne passe à ses prolongements, et on reprend là où elle s'arrêtait", () => {
    const old = { streak: 2, due: "2026-12-20T00:00:00.000Z", ok: 2, fail: 0, last: "2026-12-01T00:00:00.000Z" };
    const doc: RepertoireDoc = { ...emptyDoc(), drills: { "noirs:e4 c5 Nf3 e6": old, "london:d4 d5": old } };
    const lines = [
      { key: "noirs:e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6", moves: "e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6" },
      { key: "noirs:e4 c5 Nf3 e6 c3 Nf6", moves: "e4 c5 Nf3 e6 c3 Nf6" },
      { key: "noirs:d4 Nf6", moves: "d4 Nf6" },
    ];
    const next = migrateGrown(doc, "noirs", lines);
    expect(Object.keys(next.drills!).sort()).toEqual(["london:d4 d5", "noirs:e4 c5 Nf3 e6 c3 Nf6", "noirs:e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6"]);
    expect(next.drills!["noirs:e4 c5 Nf3 e6 c3 Nf6"]).toMatchObject({ streak: 2, due: old.due, grown: 4 });
    expect(migrateGrown(next, "noirs", lines)).toBe(next);
    // reprise : pas depuis le début, mais à la fin de l'ancienne ligne (le coup adverse suivant se joue sous nos yeux)
    expect(drillStart(lines[0]!, lines, next, "b")).toBe(4);
    // une fois la ligne rejouée, elle redevient une ligne comme les autres
    expect(reviewLine(next, lines[0]!.key, true).drills![lines[0]!.key]!.grown).toBeUndefined();
  });
});

describe("fichier arrêté à un coup donné", () => {
  it("la progression d'une ligne longue passe à la ligne raccourcie", () => {
    const d = { streak: 3, due: "2026-12-20T00:00:00.000Z", ok: 3, fail: 0, last: "2026-12-01T00:00:00.000Z", miss: 30 };
    const doc: RepertoireDoc = { ...emptyDoc(), drills: { "base-x:e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6": d } };
    const next = migrateGrown(doc, "base-x", [{ key: "base-x:e4 e5 Nf3 Nc6", moves: "e4 e5 Nf3 Nc6" }]);
    expect(Object.keys(next.drills!)).toEqual(["base-x:e4 e5 Nf3 Nc6"]);
    expect(next.drills!["base-x:e4 e5 Nf3 Nc6"]).toEqual({ streak: 3, due: d.due, ok: 3, fail: 0, last: d.last });
  });
});

describe("erreurs à l'entraînement", () => {
  it("deviennent des cartes à revoir tout de suite, et s'additionnent", () => {
    const now = new Date("2026-12-11T10:00:00Z");
    let doc = recordDrillMistake(emptyDoc(), "base-x", ["e4", "e5"], "Bc4", "Nf3", now);
    doc = recordDrillMistake(doc, "base-x", ["e4", "e5"], "", "Nf3", now);
    const m = mistakesOf(doc, "base-x", now);
    expect(m.due).toHaveLength(1);
    expect(m.due[0]).toMatchObject({ before: "e4 e5", played: "Bc4", expected: ["Nf3"], times: 2, src: "drill", streak: 0 });
  });
});

describe("série de jours", () => {
  it("compte les jours d'affilée, et tient jusqu'au soir", () => {
    const at = (x: string) => new Date(`${x}T12:00:00`);
    let doc = emptyDoc();
    for (const d of ["2026-12-08", "2026-12-09", "2026-12-10"]) doc = reviewLine(doc, `x:${d}`, true, at(d));
    expect(streakOf(doc, at("2026-12-10"))).toEqual({ days: 3, today: true });
    expect(streakOf(doc, at("2026-12-11"))).toEqual({ days: 3, today: false });
    expect(streakOf(doc, at("2026-12-12")).days).toBe(0);
    expect(todayOf(doc, at("2026-12-10")).lines).toBe(1);
  });
});

describe("journal et statistiques", () => {
  const at = (x: string) => new Date(`${x}T12:00:00`);
  it("note chaque jour les lignes revues, les erreurs faites et corrigées", () => {
    let doc = reviewLine(emptyDoc(), "base-a:e4", true, at("2026-12-10"));
    doc = reviewLine(doc, "base-a:e4 e5", false, at("2026-12-10"));
    doc = recordDrillMistake(doc, "base-a", ["e4"], "d5", "e5", at("2026-12-10"));
    doc = reviewMistake(doc, "base-a|drill|e4", true, at("2026-12-11"));
    expect(doc.log).toEqual({ "2026-12-10": { l: 2, ok: 1, e: 1, f: 0, s: 2, m: 0 }, "2026-12-11": { l: 0, ok: 0, e: 0, f: 1 } });
    const act = activityOf(doc, 3, at("2026-12-11"));
    expect(act.map((d) => [d.day, d.l, d.active])).toEqual([["2026-12-09", 0, false], ["2026-12-10", 2, true], ["2026-12-11", 0, true]]);
  });
  it("meilleure série, maîtrise, prévisions et erreurs les plus fréquentes", () => {
    let doc = emptyDoc();
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-05"]) doc = reviewLine(doc, `x:${d}`, true, at(d));
    expect(bestStreakOf(doc)).toBe(3);
    const c = curveOf(doc, 6, at("2026-12-05"));
    expect(c.known).toBe(4);
    expect(c.points.map((p) => p.seen)).toEqual([0, 1, 2, 3, 3, 4]);
    const now = at("2026-12-05");
    doc = { ...doc, drills: { ...doc.drills, "base-a:1": { streak: 3, ok: 3, fail: 0, due: at("2026-12-20").toISOString(), last: null }, "base-a:2": { streak: 0, ok: 1, fail: 1, due: at("2026-12-04").toISOString(), last: null }, "base-a:3": { streak: 1, ok: 1, fail: 0, due: at("2026-12-07").toISOString(), last: null } } };
    const m = masteryOf(doc, ["base-a:1", "base-a:2", "base-a:3", "base-a:4"], now.getTime());
    expect(m).toMatchObject({ total: 4, fresh: 1, learning: 2, mastered: 1, shaky: 1, due: 1 });
    expect(forecastOf(doc, ["base-a:1", "base-a:2", "base-a:3"], 3, now)).toEqual([1, 0, 1]);
    doc = recordDrillMistake(doc, "base-a", ["e4"], "d5", "e5", now);
    doc = recordDrillMistake(doc, "base-a", ["e4"], "c5", "e5", now);
    doc = recordDrillMistake(doc, "base-b", ["d4"], "f5", "d5", now);
    const top = topMistakes(doc, (id) => id.startsWith("base-"));
    expect(top.map((t) => [t.courseId, t.weight])).toEqual([["base-a", 2], ["base-b", 1]]);
  });
});

describe("fusion entre appareils", () => {
  const at = (x: string) => new Date(`${x}T12:00:00`);
  it("garde les révisions des deux côtés, la plus récente gagne, les suppressions restent", () => {
    let base = reviewLine(emptyDoc(), "base-a:e4", true, at("2026-12-01"));
    base = reviewLine(base, "base-a:d4", true, at("2026-12-01"));
    // ici : on revoit e4 le 10, et on supprime d4 (ligne retirée du fichier)
    let mine = reviewLine(base, "base-a:e4", false, at("2026-12-10"));
    const { "base-a:d4": _gone, ...rest } = mine.drills!; mine = { ...mine, drills: rest };
    // ailleurs : on revoit e4 le 9 et une nouvelle ligne c4 le 9, puis un test éclair
    let remote = reviewLine(base, "base-a:e4", true, at("2026-12-09"));
    remote = reviewLine(remote, "base-a:c4", true, at("2026-12-09"));
    remote = recordTest(remote, { n: 10, ok: 7, ms: 1000 }, at("2026-12-09"));
    const m = mergeDocs(mine, remote, base);
    expect(Object.keys(m.drills!).sort()).toEqual(["base-a:c4", "base-a:e4"]);
    expect(m.drills!["base-a:e4"]!.streak).toBe(0);
    expect(m.days).toEqual(["2026-12-01", "2026-12-09", "2026-12-10"]);
    expect(m.tests).toHaveLength(1);
    expect(m.log!["2026-12-09"]!.l).toBe(2);
    // rien de neuf de l'autre côté : le même document
    expect(mergeDocs(m, m, m)).toBe(m);
  });
});

describe("rappel : abonnements de plusieurs appareils", () => {
  it("le téléphone et l'ordinateur gardent chacun leur abonnement", () => {
    const sub = (e: string) => ({ endpoint: `https://push.example/${e}`, keys: { p256dh: "k", auth: "a" } });
    const base = emptyDoc();
    const pc = { ...base, reminder: { on: true, tz: "Europe/Paris", subs: { pc: sub("pc") } } };
    const tel = { ...base, reminder: { on: true, tz: "Europe/Paris", subs: { tel: sub("tel") } } };
    const m = mergeDocs(pc, tel, base);
    expect(Object.keys(m.reminder!.subs).sort()).toEqual(["pc", "tel"]);
    // désactivé ici ensuite : on garde ce choix, l'autre appareil reste abonné
    const off = { ...m, reminder: { ...m.reminder!, on: false } };
    expect(mergeDocs(off, m, m).reminder!.on).toBe(false);
  });
});

describe("pense-bêtes", () => {
  it("s'écrivent, s'effacent et se fusionnent entre appareils", () => {
    const k = memoKey("base-a", ["e4", "c5"]);
    expect(k).toBe("base-a|e4 c5");
    let doc = setMemo(emptyDoc(), k, "  attention   au clouage  ");
    expect(doc.memos).toEqual({ [k]: "attention au clouage" });
    const other = setMemo(emptyDoc(), memoKey("base-a", ["d4"]), "Fg5 d'abord");
    const m = mergeDocs(doc, other, emptyDoc());
    expect(Object.keys(m.memos!).sort()).toEqual(["base-a|d4", k]);
    doc = setMemo(m, k, "");
    expect(doc.memos![k]).toBeUndefined();
    expect(mergeDocs(doc, m, m).memos![k]).toBeUndefined();
  });
});

describe("les livres comptent dans la série", () => {
  it("une position du livre ajoute le jour et l'activité ; une propriété lue ajoute seulement le jour", async () => {
    const { recordBook, asDoc, streakOf } = await import("./repertoire");
    const now = new Date("2026-12-29T18:00:00");
    let d = recordBook(asDoc({}), "diag1", true, now);
    d = recordBook(d, "diag2", false, now);
    d = recordBook(d, "r:b:abc", true, now);
    expect(d.dprog?.diag1?.ok).toBe(1);
    expect(d.log?.["2026-12-29"]).toMatchObject({ b: 2, bok: 1 });
    expect(streakOf(d, now)).toEqual({ days: 1, today: true });
  });
});
