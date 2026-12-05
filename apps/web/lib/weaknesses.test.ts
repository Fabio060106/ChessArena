import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { baseToTree, basePaths } from "./bases";
import { byMove, engineTodo, findWeaknesses, line, reachMap } from "./weaknesses";
import type { MasterMove } from "./masterDb";

const k = (sans: string) => { const c = new Chess(); for (const s of sans.split(" ").filter(Boolean)) c.move(s); return c.fen().split(" ").slice(0, 4).join(" "); };
const mm = (fen: string, san: string, games: number, share: number, white: number, draw: number): MasterMove => {
  const c = new Chess(fen + " 0 1"); const m = c.move(san);
  return { uci: m.from + m.to + (m.promotion ?? ""), san: m.san, games, share, white, draw, black: 100 - white - draw, elo: 2500, year: 2025 };
};

const base = { id: "b1", name: "Blancs", side: "w" as const, createdAt: "2026-01-01", lines: ["e4 c5 Nf3 d6 d4", "e4 e5 Nf3 Nc6 Bb5"] };

describe("faiblesses du répertoire", () => {
  const tree = baseToTree(base);
  const paths = basePaths(base);

  it("une base devient un arbre", () => {
    expect(tree.games).toBe(2);
    expect(tree.nodes.get(k(""))?.moves.map((m) => m.san)).toEqual(["e4"]);
    expect(tree.nodes.get(k("e4"))?.moves.map((m) => m.san).sort()).toEqual(["c5", "e5"]);
  });

  it("repère une réponse fréquente non prévue, avec la probabilité d'y arriver", () => {
    const masters = new Map<string, MasterMove[]>([
      [k("e4"), [mm(k("e4"), "c5", 600, 50, 45, 30), mm(k("e4"), "e5", 400, 33, 45, 35), mm(k("e4"), "e6", 200, 17, 50, 30)]],
    ]);
    const reach = reachMap(tree, masters);
    expect(reach.get(k("e4 c5"))).toBeCloseTo(0.5, 2);
    const ws = findWeaknesses(tree, paths, masters);
    const hole = ws.find((w) => w.kind === "hole");
    expect(hole?.move).toBe("e6");
    expect(hole?.moveNo).toBe(1);
    expect(hole?.title).toContain("1.e4 e6");
    expect(byMove(ws)[0]).toBe(1);
  });

  it("signale un coup que Stockfish condamne, et un coup qui sous-performe chez les maîtres", () => {
    const at = k("e4 e5 Nf3 Nc6");
    const evals = {
      [at]: { cp: 40, best: "f1c4", bestSan: "Bc4", depth: 18 },
      [k("e4 e5 Nf3 Nc6 Bb5")]: { cp: -60, best: null, bestSan: null, depth: 18 },
    };
    const ws = findWeaknesses(tree, paths, new Map(), evals);
    const err = ws.find((w) => w.kind === "error");
    expect(err?.move).toBe("Bb5");
    expect(err?.fix).toContain("Bc4");

    const masters = new Map<string, MasterMove[]>([[at, [mm(at, "Bb5", 400, 40, 30, 30), mm(at, "Bc4", 600, 60, 50, 30)]]]);
    const ws2 = findWeaknesses(tree, paths, masters);
    expect(ws2.find((w) => w.kind === "underperforms")?.detail).toMatch(/45 %.*65 %/);
  });

  it("une ligne qui s'arrête tôt alors que la théorie continue", () => {
    const end = k("e4 c5 Nf3 d6 d4");
    const masters = new Map<string, MasterMove[]>([[end, [mm(end, "cxd4", 900, 95, 40, 30)]]]);
    const short = findWeaknesses({ ...tree, color: "b" }, paths, masters, {}, { checkShort: true }).find((w) => w.kind === "short");
    expect(short?.moveNo).toBe(3);
    expect(short?.fix).toContain("cxd4");
  });

  it("les positions à analyser : mes positions et celles après mes coups", () => {
    const todo = engineTodo(tree, {});
    expect(todo.length).toBeGreaterThan(3);
    expect(line(["e4", "c5"], "Nf3")).toBe("1.e4 c5 2.Nf3");
    expect(line(["e4"], "c5")).toBe("1.e4 c5");
    expect(line([], "e4")).toBe("1.e4");
  });
});
