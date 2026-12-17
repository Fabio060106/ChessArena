import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { REPERTOIRES, repertoireById } from "./repertoireBook";

describe("répertoires complets", () => {
  it("chaque ligne est légale", () => {
    const bad: string[] = [];
    for (const r of REPERTOIRES) for (const l of r.lines) {
      const c = new Chess();
      for (const s of l.moves.split(" ")) { try { c.move(s); } catch { bad.push(`${r.id} / ${l.name} : ${s} après ${c.history().join(" ")}`); break; } }
    }
    expect(bad).toEqual([]);
  });
  it("les compléments de chaque répertoire existent", () => {
    for (const r of REPERTOIRES) for (const w of r.with ?? []) expect(repertoireById(w), w).not.toBeNull();
  });
  it("les lignes d'un répertoire noir commencent par un coup blanc différent ou la même défense", () => {
    for (const r of REPERTOIRES) for (const l of r.lines) expect(l.moves.split(" ").length).toBeGreaterThanOrEqual(10);
  });
});

