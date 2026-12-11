import { parseBasePgn, baseTreePgn, mergeBases, baseToCourse, baseOpening, baseTrunk, isGenericName, mergeLines, movesText, sameName, splitChapters } from "./bases";
import { OpeningBook } from "./openingBook";
import { chapters, courseLines, invalidMoves } from "./course";
import { describe, expect, it } from "vitest";
import { basePositions, guessSide, linesFromPgn, pgnInfo } from "./bases";

describe("bases d'ouvertures", () => {
  it("chaque fin de variante devient une ligne (variantes imbriquées, commentaires, plusieurs parties)", () => {
    const pgn = `[Event "Rép"]\n\n1. e4 e5 (1... c5 2. c3 (2. Nf3 d6) Nf6) 2. Nf3 {idée} Nc6 3. Bb5 *\n\n[Event "Rép 2"]\n\n1. d4 d5 2. c4 *\n`;
    const r = linesFromPgn(pgn);
    expect(r.games).toBe(2);
    expect(r.lines.map((l) => l.join(" ")).sort()).toEqual(["d4 d5 c4", "e4 c5 Nf3 d6", "e4 c5 c3 Nf6", "e4 e5 Nf3 Nc6 Bb5"].sort());
  });
  it("coup illégal : la variante est abandonnée, le reste est lu", () => {
    const r = linesFromPgn(`[Event "x"]\n\n1. e4 e5 (1... Ke3 2. d4) 2. Nf3 *`);
    expect(r.errors).toBe(1);
    expect(r.lines.map((l) => l.join(" "))).toEqual(["e4 e5 Nf3"]);
  });
  it("positions de la base avec mes coups", () => {
    const pos = basePositions({ id: "a", name: "x", side: "w", lines: ["e4 e5 Nf3", "e4 c5 c3"], createdAt: "" });
    const start = pos.find((p) => p.ply === 0)!;
    expect(start.total).toBe(2);
    expect(start.moves.map((m) => m.san)).toEqual(["e4"]);
    expect(pos.find((p) => p.ply === 1)!.moves.map((m) => m.san)).toEqual(["e5", "c5"]);
  });
});

describe("fichier ChessBase importé : annotations et cours", () => {
  const pgn = `[Event "Londres"]
[White "Moi"]
[Black "?"]

{Mon répertoire contre 1...d5.} 1. d4 d5 2. Bf4! {Le fou sort avant e3. [%cal Gc1f4,Ge2e3] [%csl Re5]} 2... Nf6 (2... c5 3. e3 $14 {Pyramide.}) 3. e3 c5 (3... e6 4. Nf3) 4. c3?! *

[Event "Londres 2"]

1. d4 Nf6 2. Bf4 g6 $5 3. e3 *`;
  it("garde commentaires, symboles, flèches et cases", () => {
    const r = parseBasePgn(pgn);
    expect(r.games).toBe(2);
    expect(r.lines.length).toBe(4);
    expect(r.notes["d4 d5 Bf4"]).toMatchObject({ n: "!", c: "Le fou sort avant e3.", a: ["Gc1f4", "Ge2e3"], h: { e5: "R" } });
    expect(r.notes["d4 d5 Bf4 c5 e3"]).toMatchObject({ s: "+=", c: "Pyramide." });
    expect(r.notes["d4 d5 Bf4 Nf6 e3 c5 c3"]).toMatchObject({ n: "?!" });
    expect(r.notes["d4 Nf6 Bf4 g6"]).toMatchObject({ n: "!?" });
    expect(r.notes[""]?.c).toContain("Mon répertoire");
  });
  it("devient un cours : chapitres au premier embranchement, flèches et diagramme", () => {
    const r = parseBasePgn(pgn);
    const c = baseToCourse({ id: "x1", name: "Ma prépa", side: "w", lines: r.lines.map((l) => l.join(" ")), createdAt: "2026-12-08", notes: r.notes });
    expect(c.id).toBe("base-x1");
    expect(c.intro).toContain("Mon répertoire");
    expect(courseLines(c).length).toBe(4);
    expect(chapters(c).map((x) => x.title)).toEqual(["Contre 1…d5", "Contre 1…Cf6"]);
    const bf4 = c.tree.k![0]!.k![0]!.k![0]!;
    expect(bf4.m).toBe("Bf4");
    expect(bf4.a).toEqual(["c1f4", "e2e3"]);
    expect(bf4.d).toBe(1);
    expect(invalidMoves(c)).toEqual([]);
  });
});

describe("fichier importé : ordre et camp", () => {
  const pgn = '[Event "?"]\n\n1. e4 c5 2. Nf3 d6 (2... e6 3. d4) (2... Nc6 3. Bb5) 3. d4 *';
  it("garde la ligne principale en premier", () => {
    expect(linesFromPgn(pgn).lines.map((l) => l.join(" "))).toEqual(["e4 c5 Nf3 d6 d4", "e4 c5 Nf3 e6 d4", "e4 c5 Nf3 Nc6 Bb5"]);
  });
  it("devine le camp du répertoire", () => {
    expect(guessSide(linesFromPgn(pgn).lines)).toBe("w");
    expect(guessSide([["e4", "c5", "Nf3", "e6"], ["d4", "Nf6", "c4", "c5"], ["c4", "Nf6"]])).toBe("b");
  });
});

describe("études Lichess", () => {
  const study = `[Event "Repertoire: Najdorf"]
[Site "https://lichess.org/study/AbCdEfGh/IjKlMnOp"]
[Result "*"]
[Variant "Standard"]
[StudyName "Mon répertoire"]
[ChapterName "Najdorf"]
[Orientation "white"]

1. e4 { [%cal Ge2e4] } 1... c5 2. Nf3 d6 (2... Nc6 3. d4) 3. d4 *

[Event "Repertoire: Position"]
[Result "*"]
[Variant "From Position"]
[FEN "8/8/8/8/8/8/8/K6k w - - 0 1"]
[SetUp "1"]
[Orientation "white"]

1. Kb2 *`;
  it("lit le nom, le camp et les chapitres ignorés", () => {
    expect(pgnInfo(study)).toEqual({ name: "Mon répertoire", side: "w", fromPosition: 1 });
    expect(linesFromPgn(study).lines.map((l) => l.join(" "))).toEqual(["e4 c5 Nf3 d6 d4", "e4 c5 Nf3 Nc6 d4"]);
  });
});

describe("reconnaître un fichier", () => {
  const book = new OpeningBook([
    ["rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -", "B20", "Sicilian Defense", 2],
    ["rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq -", "B90", "Sicilian Defense: Najdorf Variation", 10],
  ]);
  const najdorf = "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Qf3";
  const lines = [`${najdorf} e5 Nf5 g6`, `${najdorf} g6 h3 Bg7`, `${najdorf} Nbd7 g4`];
  it("nomme l'ouverture par son tronc commun et les coups qui la distinguent", () => {
    expect(baseTrunk(lines).join(" ")).toBe(najdorf);
    expect(baseOpening(lines, book).label).toBe("Défense sicilienne : variante Najdorf · 6.Df3");
    expect(movesText(najdorf.split(" "))).toBe("1.e4 c5 2.Cf3 d6 3.d4 cxd4 4.Cxd4 Cf6 5.Cc3 a6 6.Df3");
    expect(baseOpening(["e4 e5", "d4 d5"], book).label).toBeNull();
    // un système : nos coups sont les mêmes contre tout, ils complètent le nom
    expect(baseOpening(["e4 c5 Nf3 d6 Bb5+", "e4 c5 Nf3 Nc6 Bb5", "e4 c5 Nf3 e6 c3"], book, "w").label).toBe("Défense sicilienne · 2.Cf3");
    expect(baseOpening(["e4 c5 Nc3 d6 f4", "e4 c5 Nc3 Nc6 f4 g6"], book, "w").label).toBe("Défense sicilienne · 2.Cc3 … 3.f4");
  });
  it("repère les noms par défaut qui ne disent rien du contenu", () => {
    expect(isGenericName("Base transférable")).toBe(true);
    expect(isGenericName("Base Blancs")).toBe(true);
    expect(isGenericName("Najdorf Qf3")).toBe(false);
  });
});

describe("bases de chapitres", () => {
  const pgn = `[Event "?"]\n[White "Najdorf"]\n[Black "?"]\n[Result "*"]\n\n1. e4 c5 *\n\n[Event "?"]\n[White "Annexe au benko"]\n[Black "?"]\n[Result "*"]\n\n1. d4 Nf6 2. c4 c5 *\n`;
  it("un fichier par chapitre, nommé par le champ des Blancs", () => {
    const parts = splitChapters(pgn);
    expect(parts.map((p) => p.name)).toEqual(["Najdorf", "Annexe au benko"]);
    expect(linesFromPgn(parts[1]!.pgn).lines.map((l) => l.join(" "))).toEqual(["d4 Nf6 c4 c5"]);
  });
  it("une étude Lichess ou une base de vraies parties reste un seul fichier", () => {
    expect(splitChapters(`[StudyName "X"]\n${pgn}`)).toHaveLength(1);
    expect(splitChapters(pgn.replace(/\[Black "\?"\]/g, '[Black "Carlsen"]'))).toHaveLength(1);
    expect(sameName("Défense moderne", "defense  MODERNE")).toBe(true);
  });
});

describe("ajouter des lignes à un fichier", () => {
  it("prolonge sur place, ignore ce qui est déjà là, ajoute les nouvelles branches", () => {
    const r = mergeLines(["e4 e5 Nf3", "e4 c5"], ["e4 e5 Nf3 Nc6 Bb5", "e4 c5", "e4", "d4 d5"]);
    expect(r.lines).toEqual(["e4 e5 Nf3 Nc6 Bb5", "e4 c5", "d4 d5"]);
    expect([r.added, r.extended]).toEqual([1, 1]);
  });
});

describe("export PGN du fichier", () => {
  it("un seul PGN avec toutes les variantes et les annotations, qui se réimporte à l'identique", () => {
    const src = `[Event "Test"]\n\n1. e4 c5 {Sicilienne} 2. Nf3 (2. c3 d5 3. exd5 Qxd5) 2... d6 $1 {[%cal Gd2d4]} 3. d4 cxd4 (3... Nf6) 4. Nxd4 *`;
    const parsed = parseBasePgn(src);
    const b = { id: "x", name: "Sicilienne \"ouverte\"", side: "w" as const, lines: parsed.lines.map((l) => l.join(" ")), notes: parsed.notes, createdAt: "" };
    const out = baseTreePgn(b, new Date(2026, 11, 11));
    expect(out).toContain('[Event "Sicilienne \'ouverte\'"]');
    expect(out).toContain("(2.c3 d5 3.exd5 Qxd5) 2...d6 $1");
    expect(out).toContain("{Sicilienne}");
    expect(out).toContain("[%cal Gd2d4]");
    const again = parseBasePgn(out);
    expect(again.lines.map((l) => l.join(" ")).sort()).toEqual(b.lines.slice().sort());
    expect(again.notes["e4 c5"]?.c).toBe("Sicilienne");
    expect(again.notes["e4 c5 Nf3 d6"]?.n).toBe("!");
  });
});

describe("fusion des fichiers entre appareils", () => {
  const f = (id: string, name: string, lines = ["e4 e5"]) => ({ id, name, side: "w" as const, lines, createdAt: "" });
  it("garde l'import fait ailleurs, tes changements et tes suppressions", () => {
    const base = { v: 1 as const, bases: [f("a", "A"), f("b", "B"), f("c", "C")] };
    // ici : on renomme A et on supprime C
    const mine = { v: 1 as const, bases: [f("a", "A bis"), f("b", "B")] };
    // ailleurs : on importe D et on prolonge B
    const remote = { v: 1 as const, bases: [f("a", "A"), f("b", "B", ["e4 e5 Nf3"]), f("c", "C"), f("d", "D")] };
    const m = mergeBases(mine, remote, base);
    expect(m.bases.map((b) => `${b.id}:${b.name}:${b.lines.join("|")}`)).toEqual(["a:A bis:e4 e5", "b:B:e4 e5 Nf3", "d:D:e4 e5"]);
    expect(mergeBases(m, m, m)).toBe(m);
  });
});
