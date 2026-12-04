import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { candidatePositions, findWeapon, masterRarity, type Line } from "./personalWeapons";
import type { MasterMove } from "./masterDb";

const mm = (uci: string, games: number): MasterMove => ({ uci, san: uci, games, share: 0, white: 40, draw: 30, black: 30, elo: 2500, year: 2024 });
const after = (fen: string, ...ucis: string[]) => { const c = new Chess(fen); for (const u of ucis) c.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); return c.fen(); };

describe("armes sur mesure (navigateur)", () => {
  it("rareté : seulement sur assez de parties, et ≤ 2 % des maîtres", () => {
    expect(masterRarity([mm("f1b5", 20)], "f1c4")).toBeNull();
    expect(masterRarity([mm("f1b5", 100)], "f1c4")).toEqual({ kind: "inédit", masters: 0, total: 100 });
    expect(masterRarity([mm("f1b5", 90), mm("f1c4", 10)], "f1c4")).toBeNull();
  });

  it("positions candidates : mon trait, au moins 2 parties, pas déjà couvertes", () => {
    const nodes = [
      { key: "a", fen: "x w", ply: 4, total: 5, moves: [{ uci: "f1b5" }] },
      { key: "b", fen: "y b", ply: 5, total: 5, moves: [{ uci: "a7a6" }] },
      { key: "c", fen: "z w", ply: 6, total: 1, moves: [{ uci: "e1g1" }] },
    ];
    const r = candidatePositions(nodes, new Map([["a", ["e4", "e5", "Nf3", "Nc6"]], ["b", []], ["c", []]]), "w", new Set());
    expect(r.map((x) => x.key)).toEqual(["a"]);
  });

  it("trouve un coup rare, solide, avec un piège naturel", async () => {
    const start = after(new Chess().fen(), "e2e4", "e7e5", "g1f3", "b8c6");
    const p1 = after(start, "f1c4");
    const trapFen = after(p1, "d7d6");
    const table = new Map<string, Line[]>([
      [`${start}|14`, [{ uci: "f1c4", cp: 30, pv: ["f1c4"] }, { uci: "f1b5", cp: 30, pv: ["f1b5"] }]],
      [`${p1}|12`, [{ uci: "g8f6", cp: -30, pv: ["g8f6", "d2d3"] }]],
      [`${p1}|6`, [{ uci: "d7d6", cp: -20, pv: ["d7d6"] }, { uci: "g8f6", cp: -30, pv: ["g8f6"] }]],
      [`${trapFen}|11`, [{ uci: "f3g5", cp: 220, pv: ["f3g5"] }]],
    ]);
    const analyse = async (fen: string, depth: number) => table.get(`${fen}|${depth}`) ?? [];
    const w = await findWeapon({ key: "a", fen: start, before: ["e4", "e5", "Nf3", "Nc6"], played: ["f1b5"], games: 6 }, "w", analyse, [mm("f1b5", 100), mm("d2d4", 40)]);
    expect(w).not.toBeNull();
    expect(w!.move).toBe("Bc4");
    expect(w!.traps[0]).toMatchObject({ reply: "d6", gain: 190 });
    expect(w!.repMove).toBe("Bb5");
  });
});
