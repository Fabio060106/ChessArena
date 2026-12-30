import { describe, expect, it } from "vitest";
import type { Oracle } from "./forge";
import { bookNote, bookStats, diagramCard, fenFromPlacement, forgeDiagram, formatPieces, gameFor, gamesOf, importPlan, lineOf, parseDiagramPgn, parsePieces, placementFromFen, positionProblem, reviewQueue, ruleChoices, rulesOf, type Diagram, type Placement } from "./library";

const LUCENA = "1K6/1P2k3/8/8/8/8/r7/3R4 w - - 0 1";

describe("saisie rapide en notation française", () => {
  it("« Rb8 Td1 b7 » : roi, tour, pion sans lettre", () => {
    const { pieces, bad } = parsePieces("Rb8, Td1 b7", "w");
    expect(bad).toEqual([]);
    expect(pieces).toEqual([{ square: "b8", code: "wk" }, { square: "d1", code: "wr" }, { square: "b7", code: "wp" }]);
  });
  it("D, F, C et P ; les morceaux incompris sont signalés", () => {
    const { pieces, bad } = parsePieces("Dd4 Ff5 Cg3 Ph2 Xz9 e9", "b");
    expect(pieces.map((p) => p.code)).toEqual(["bq", "bb", "bn", "bp"]);
    expect(bad).toEqual(["Xz9", "e9"]);
  });
  it("aller-retour position ↔ listes ↔ FEN", () => {
    const board = placementFromFen(LUCENA);
    expect(formatPieces(board, "w")).toBe("Rb8 Td1 b7");
    expect(formatPieces(board, "b")).toBe("Re7 Ta2");
    const rebuilt: Placement = new Map();
    for (const c of ["w", "b"] as const) for (const p of parsePieces(formatPieces(board, c), c).pieces) rebuilt.set(p.square, p.code);
    expect(fenFromPlacement(rebuilt, "w")).toBe(LUCENA);
  });
});

describe("contrôle de la position saisie", () => {
  it("position jouable", () => expect(positionProblem(LUCENA)).toBeNull());
  it("rois manquants ou en trop, pion mal placé, échec au mauvais camp", () => {
    expect(positionProblem("8/8/8/8/8/8/8/K7 w - - 0 1")).toMatch(/roi noir/);
    expect(positionProblem("k7/8/8/8/8/8/8/8 w - - 0 1")).toMatch(/roi blanc/);
    expect(positionProblem("k7/8/8/8/8/8/8/KK6 w - - 0 1")).toMatch(/Un seul roi blanc/);
    expect(positionProblem("k6P/8/8/8/8/8/8/K7 w - - 0 1")).toMatch(/h8/);
    expect(positionProblem("k7/8/8/8/8/8/8/K6r w - - 0 1")).toBeNull();
    expect(positionProblem("k7/8/8/8/8/8/8/K6r b - - 0 1")).toMatch(/change le trait/);
  });
});

const tables = (category: "win" | "draw" | "loss", moves: Array<{ uci: string; san: string; category: "win" | "draw" | "loss" }> = []): Oracle =>
  async (fen) => ({ category: fen === LUCENA ? category : "draw", moves: fen === LUCENA ? moves : [], best: null, source: "tables" });

describe("forge d'un diagramme", () => {
  it("verdict, coup unique et paire quand les tables les donnent", async () => {
    const f = await forgeDiagram(LUCENA, tables("win", [{ uci: "d1d4", san: "Rd4", category: "win" }, { uci: "d1d2", san: "Rd2", category: "draw" }]), new Date("2026-12-17T00:00:00Z"));
    expect(f).not.toBe("unsure");
    if (!f || f === "unsure") return;
    expect(f).toMatchObject({ category: "win", outcome: "w", source: "tables", unique: { san: "Rd4" } });
    // toutes les voisines sont nulles dans cet oracle : la première fait la paire
    expect(f.pair?.outcome).toBe("draw");
  });
  it("moteur pas sûr de lui : « unsure » ; tables injoignables : on réessaiera (null)", async () => {
    const vague: Oracle = async () => ({ category: "win", moves: null, best: null, source: "moteur", cp: 180 });
    expect(await forgeDiagram(LUCENA, vague)).toBe("unsure");
    const down: Oracle = async () => ({ category: "win", moves: null, best: null, source: "moteur", cp: 180, fallback: true });
    expect(await forgeDiagram(LUCENA, down)).toBeNull();
  });
  it("au-delà de 7 pièces, le livre fait foi : un gain du moteur seulement si la suite du livre le confirme", async () => {
    // position à 9 pièces (fictive pour l'oracle) ; la suite du livre fait 4 demi-coups
    const START = "8/5k2/8/8/8/8/1PPP4/1K2R3 w - - 0 1";
    const END = { fen: "8/5k2/8/8/8/8/1PPP4/1K2R3 w - - 0 3", plies: 4 };
    const engine = (start: number, end: number): Oracle => async (fen) => {
      const cp = fen === START ? start : end;
      return { category: cp >= 250 ? "win" : cp <= -250 ? "loss" : "draw", moves: null, best: null, source: "moteur", cp };
    };
    const ok = await forgeDiagram(START, engine(600, 700), new Date(), END);
    expect(ok).toMatchObject({ source: "moteur", category: "win", pair: null, v: 2 });
    expect(ok && ok !== "unsure" && ok.unique).toBeUndefined();
    // forteresse : le moteur dit gagné au départ, la fin du livre est nulle
    expect(await forgeDiagram(START, engine(600, 10), new Date(), END)).toBe("unsure");
    // une « nulle » du moteur n'est jamais prise (les études gagnent là où il voit 0,00)
    expect(await forgeDiagram(START, engine(0, 0), new Date(), END)).toBe("unsure");
    // sans suite du livre assez longue : pas de verdict
    expect(await forgeDiagram(START, engine(600, 700), new Date(), null)).toBe("unsure");
    expect(await forgeDiagram(START, engine(600, 700), new Date(), { ...END, plies: 2 })).toBe("unsure");
  });
});

const diag = (id: string, extra: Partial<Diagram> = {}): Diagram => ({
  id, book: "b1", fen: LUCENA, created: `2026-12-1${id.length}T00:00:00Z`, updated: "2026-12-17T00:00:00Z",
  forged: { at: "2026-12-17T00:00:00Z", source: "tables", category: "win", outcome: "w", unique: { uci: "d1d4", san: "Rd4" }, pair: { fen: "x", tweak: { kind: "turn", to: "b" }, category: "draw", outcome: "draw" } },
  ...extra,
});

describe("révision d'un livre", () => {
  it("les jeux tournent d'une révision à l'autre", () => {
    const d = diag("a");
    expect(gamesOf(d)).toEqual(["verdict", "key", "pair", "prove", "spar"]);
    expect(gameFor(d, undefined)).toBe("verdict");
    expect(gameFor(d, { streak: 1, due: "", ok: 1, fail: 0, seen: null })).toBe("key");
    expect(gameFor(d, { streak: 0, due: "", ok: 1, fail: 2, seen: null })).toBe("prove");
    // un exercice pas encore forgé se joue déjà contre l'ordi
    expect(gameFor(diag("b", { forged: "unsure" }), undefined)).toBe("spar");
    expect(gameFor(diag("c", { forged: "unsure", line: "1. Rd4" }), undefined)).toBe("line");
  });
  it("file : dues d'abord (essentielles en tête), puis nouvelles ; les exercices non forgés se jouent contre l'ordi", () => {
    const now = Date.parse("2026-12-17T12:00:00Z");
    const ds = [diag("a"), diag("bb", { key: true }), diag("ccc"), diag("dddd", { forged: "unsure" })];
    const prog = { a: { streak: 1, due: "2026-12-16T00:00:00Z", ok: 1, fail: 0, seen: null }, bb: { streak: 1, due: "2026-12-17T00:00:00Z", ok: 1, fail: 0, seen: null } };
    expect(reviewQueue(ds, prog, now).map((d) => d.id)).toEqual(["bb", "a", "ccc", "dddd"]);
    expect(bookStats(ds, prog, now)).toEqual({ total: 4, due: 2, fresh: 2 });
  });
  it("le diagramme devient une fiche jouable", () => {
    const c = diagramCard(diag("a", { chapter: "1.1", page: "12", label: "1-3", note: "Le pont !" }), "Dvoretsky");
    expect(c).toMatchObject({ name: "Dvoretsky · 1.1 · p. 12 · 1-3", verdict: "win", ideal: "Rd4", accepted: ["Rd4"], rule: "Le pont !" });
  });
});

describe("import d'un PGN de diagrammes", () => {
  const pgn = `[Event "Manuel"]
[Chapitre "1. Finales de pions"]
[Page "12"]
[Diagramme "1-3"]
[Essentiel "1"]
[SetUp "1"]
[FEN "7k/8/8/8/p3K3/8/8/8 w - - 0 1"]

*

[Event "Finales de tours"]
[Round "4-1"]
[FEN "1K6/1P2k3/8/8/8/8/r7/3R4 w - - 0 1"]

1. Rd4 *

[Event "?"]
[FEN "8/8/8/8/8/8/8/K7 w - - 0 1"]

*
`;
  it("positions, chapitre, page, numéro, essentiel ; positions impossibles signalées", () => {
    const items = parseDiagramPgn(pgn);
    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({ fen: "7k/8/8/8/p3K3/8/8/8 w - - 0 1", chapter: "1. Finales de pions", page: "12", label: "1-3", key: true });
    expect(items[1]).toMatchObject({ chapter: "Finales de tours", label: "4-1" });
    expect(items[2]!.problem).toMatch(/roi noir/);
  });
  it("plan d'import : les doublons et les positions impossibles sont écartés", () => {
    const items = parseDiagramPgn(pgn);
    const plan = importPlan([...items, items[0]!], [diag("x", { fen: "1K6/1P2k3/8/8/8/8/r7/3R4 w - - 0 1" })]);
    expect(plan.add).toHaveLength(1);
    expect(plan.dup).toHaveLength(2);
    expect(plan.bad).toHaveLength(1);
  });
  it("une position expliquée sans coups garde le commentaire du livre", () => {
    const [d] = parseDiagramPgn(`[Diagramme "14-23"]\n[FEN "5B2/1n6/1k6/3K4/B7/8/8/8 w - - 0 1"]\n\n{Le cavalier tient en b7 ; le gain dure plus de 50 coups.} *\n`);
    expect(lineOf(d!)).toBeNull();
    expect(bookNote(d!)).toBe("Le cavalier tient en b7 ; le gain dure plus de 50 coups.");
    expect(bookNote({ fen: d!.fen, line: "1. Bc7+ Kc6 *" })).toBeNull();
  });
  it("une propriété longue (cas, exceptions, plan) arrive entière", () => {
    const rule = "Tour contre pion : " + "le roi fort coupe le roi faible et la tour se place derrière le pion. ".repeat(14);
    const [it0] = parseDiagramPgn(`[Diagramme "9-1"]\n[Regle "${rule}"]\n[FEN "8/8/8/4k3/8/8/4P3/4K2R w - - 0 1"]\n\n*\n`);
    expect(rule.length).toBeGreaterThan(900);
    expect(it0!.rule).toBe(rule.trim());
  });
});

describe("les règles du livre", () => {
  const A = "Le roi défenseur se place devant le pion.";
  const B = "La tour coupe le roi adverse sur une colonne.";
  const C = "On construit un pont avec la tour.";
  const D = "Le roi actif vaut une pièce.";
  const E = "Les pions passés doivent avancer.";
  const all = [
    diag("a1", { chapter: "Pions", rule: A }), diag("a2", { chapter: "Pions", rule: A }),
    diag("b", { chapter: "Tours", rule: B }), diag("c", { chapter: "Tours", rule: C }),
    diag("d", { chapter: "Pions", rule: D }), diag("e", { chapter: "Pions", rule: E }), diag("z", {}),
  ];
  it("une règle par entrée, dans l'ordre du livre, avec ses diagrammes", () => {
    const r = rulesOf(all);
    expect(r.map((x) => x.rule)).toEqual([A, B, C, D, E]);
    expect(r[0]!.diagrams.map((d) => d.id)).toEqual(["a1", "a2"]);
    expect(r[1]!.chapter).toBe("Tours");
  });
  it("« quelle règle ? » : la bonne et trois autres, du même chapitre d'abord, ordre stable", () => {
    const ch = ruleChoices(all[0]!, all);
    expect(ch).toHaveLength(4);
    expect(new Set(ch).size).toBe(4);
    expect(ch).toContain(A);
    expect(ch).toEqual(expect.arrayContaining([D, E]));
    expect(ruleChoices(all[0]!, all)).toEqual(ch);
    expect(ruleChoices(all[6]!, all)).toEqual([]);
  });
  it("« quelle règle ? » : les leurres voisins (même section, puis même chapitre), de préférence déjà vus", () => {
    const R = (n: number) => `Règle ${n} : une idée du livre.`;
    const book = [
      diag("k1", { chapter: "Ch. 1 · Cases clés", rule: R(1) }), diag("k2", { chapter: "Ch. 1 · Cases clés", rule: R(2) }),
      diag("o1", { chapter: "Ch. 1 · Opposition", rule: R(3) }), diag("o2", { chapter: "Ch. 1 · Opposition", rule: R(4) }),
      diag("t1", { chapter: "Ch. 9 · Tours", rule: R(5) }), diag("t2", { chapter: "Ch. 9 · Tours", rule: R(6) }),
    ];
    // rien de vu : la même section, puis le même chapitre (jamais les tours pour une finale de pions)
    expect(new Set(ruleChoices(book[0]!, book))).toEqual(new Set([R(1), R(2), R(3), R(4)]));
    // une règle de tour déjà vue ne passe pas devant une voisine du chapitre
    const seen = (r: string) => r === R(5) || r === R(4);
    const ch = ruleChoices(book[0]!, book, seen);
    expect(ch).toHaveLength(4);
    expect(ch).not.toContain(R(5));
  });
  it("le jeu « quelle règle ? » vient en premier quand le diagramme porte une règle", () => {
    expect(gamesOf(all[0]!)[0]).toBe("rule");
    expect(gamesOf(all[6]!)).not.toContain("rule");
  });
  it("import : la balise [Regle] porte la règle en français", () => {
    const items = parseDiagramPgn(`[Chapitre "Pions"]\n[Regle "Le roi se place devant son pion."]\n[FEN "7k/8/8/8/p3K3/8/8/8 w - - 0 1"]\n\n*\n`);
    expect(items[0]!.rule).toBe("Le roi se place devant son pion.");
  });
});
