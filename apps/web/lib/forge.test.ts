import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { confident, findPair, outcome, pairQuestion, tweakLabel, tweaks, uniqueMove, type Oracle, type OracleResult } from "./forge";

/**
 * Oracle de test : roi blanc contre roi noir et pion noir qui descend. Règle du carré simplifiée :
 * nulle si le roi blanc est dans le carré du pion (compte tenu du trait), sinon les Noirs gagnent.
 */
const squareOracle: Oracle = async (fen) => {
  const c = new Chess(fen);
  let wk = "", pawn = "";
  for (const row of c.board()) for (const s of row) {
    if (s?.type === "k" && s.color === "w") wk = s.square;
    if (s?.type === "p" && s.color === "b") pawn = s.square;
  }
  if (!pawn) return { category: "draw", moves: null, best: null, source: "tables" };
  const pf = pawn.charCodeAt(0), pr = Number(pawn[1]);
  const kf = wk.charCodeAt(0), kr = Number(wk[1]);
  const limit = c.turn() === "w" ? pr : pr - 1; // le roi peut être une colonne dehors s'il a le trait
  const inside = Math.abs(kf - pf) <= limit && kr <= pr + 1;
  const blackWins = !inside;
  const category = blackWins ? (c.turn() === "b" ? "win" : "loss") : "draw";
  return { category, moves: null, best: null, source: "tables" };
};

describe("forge : voisines d'une position", () => {
  it("chaque pièce bouge d'une case, positions légales seulement, trait inversé en dernier", () => {
    const fen = "7k/8/8/8/p3K3/8/8/8 w - - 0 1";
    const t = tweaks(fen);
    expect(t.length).toBeGreaterThan(10);
    for (const x of t) {
      expect(() => new Chess(x.fen)).not.toThrow();
      expect(x.fen.split(" ")[0] !== fen.split(" ")[0] || x.tweak.kind === "turn").toBe(true);
      // l'autre camp n'est jamais en échec
      const parts = x.fen.split(" "); parts[1] = parts[1] === "w" ? "b" : "w";
      expect(new Chess(parts.join(" "), { skipValidation: true }).inCheck()).toBe(false);
    }
    expect(t[0]!.tweak).toMatchObject({ kind: "move", piece: "k" });
    expect(t.at(-1)!.tweak).toEqual({ kind: "turn", to: "b" });
    // pas de pion sur la première rangée : a4→a3 possible, mais jamais a1
    expect(t.some((x) => x.tweak.kind === "move" && x.tweak.to.endsWith("1") && x.tweak.piece === "p")).toBe(false);
  });
  it("rois jamais côte à côte", () => {
    for (const x of tweaks("8/8/8/3k4/8/3K4/8/8 w - - 0 1")) {
      const c = new Chess(x.fen);
      const ks = c.board().flat().filter((s) => s?.type === "k").map((s) => s!.square);
      const [a, b] = ks;
      const far = Math.max(Math.abs(a!.charCodeAt(0) - b!.charCodeAt(0)), Math.abs(Number(a![1]) - Number(b![1])));
      expect(far).toBeGreaterThan(1);
    }
  });
  it("ordre stable pour une même position", () => {
    const f = "8/2k5/8/8/3P4/3K4/8/8 w - - 0 1";
    expect(tweaks(f)).toEqual(tweaks(f));
  });
});

describe("forge : paires minimales", () => {
  it("trouve une voisine au verdict différent et la décrit en français", async () => {
    const fen = "7k/8/8/8/p3K3/8/8/8 w - - 0 1"; // Rd4 rattrape : nulle
    const p = await findPair(fen, squareOracle);
    expect(p).not.toBeNull();
    expect(p!.a.outcome).toBe("draw");
    expect(p!.b.outcome).toBe("b");
    expect(p!.source).toBe("tables");
    expect(tweakLabel(p!.tweak)).toMatch(/^(Roi blanc : e4 → [a-h][1-8]|Trait aux Noirs au lieu des Blancs)$/);
    const q = pairQuestion(p!);
    expect(q.answer).toBe("a");
    expect(q.question).toMatch(/nulle/);
  });
  it("« une autre paire » : la voisine déjà vue est écartée", async () => {
    const fen = "7k/8/8/8/p3K3/8/8/8 w - - 0 1";
    const first = (await findPair(fen, squareOracle))!;
    const second = await findPair(fen, squareOracle, { exclude: [first.b.fen] });
    expect(second?.b.fen).not.toBe(first.b.fen);
  });
  it("oracle incertain (moteur sans marge nette) : pas de paire", async () => {
    const vague: Oracle = async () => ({ category: "win", moves: null, best: null, source: "moteur", cp: 260 });
    expect(await findPair("7k/8/8/8/p3K3/8/8/8 w - - 0 1", vague)).toBeNull();
  });
  it("étiquettes : genre des pièces et trait", () => {
    expect(tweakLabel({ kind: "move", piece: "r", color: "b", from: "a6", to: "a5" })).toBe("Tour noire : a6 → a5");
    expect(tweakLabel({ kind: "move", piece: "k", color: "w", from: "e4", to: "d4" })).toBe("Roi blanc : e4 → d4");
    expect(tweakLabel({ kind: "turn", to: "w" })).toBe("Trait aux Blancs au lieu des Noirs");
  });
});

describe("forge : verdicts et coup unique", () => {
  it("résultat vu des Blancs selon le trait", () => {
    expect(outcome("8/8/8/8/8/8/8/K6k w - - 0 1", "win")).toBe("w");
    expect(outcome("8/8/8/8/8/8/8/K6k b - - 0 1", "win")).toBe("b");
    expect(outcome("8/8/8/8/8/8/8/K6k b - - 0 1", "loss")).toBe("w");
    expect(outcome("8/8/8/8/8/8/8/K6k b - - 0 1", "draw")).toBe("draw");
  });
  it("moteur cru seulement quand il est net", () => {
    const m = (category: OracleResult["category"], cp: number): OracleResult => ({ category, moves: null, best: null, source: "moteur", cp });
    expect(confident(m("win", 450))).toBe(true);
    expect(confident(m("win", 300))).toBe(false);
    expect(confident(m("draw", 40))).toBe(true);
    expect(confident(m("draw", 120))).toBe(false);
  });
  it("coup unique : un seul coup garde le gain", () => {
    const o: OracleResult = { category: "win", source: "tables", best: "a1a2", moves: [
      { uci: "d1d4", san: "Rd4", category: "win" }, { uci: "d1d2", san: "Rd2", category: "draw" }, { uci: "b8c8", san: "Kc8", category: "draw" },
    ] };
    expect(uniqueMove(o)?.san).toBe("Rd4");
    expect(uniqueMove({ ...o, moves: [...o.moves!, { uci: "d1d5", san: "Rd5", category: "win" }] })).toBeNull();
    expect(uniqueMove({ ...o, source: "moteur" })).toBeNull();
  });
});
