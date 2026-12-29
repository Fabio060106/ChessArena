import { describe, expect, it } from "vitest";
import { plyOfView, replayPoint } from "./bookReplay";

describe("plyOfView", () => {
  const keys = ["a w - -", "b w - -", "c w - -", "b w - -", "d w - -"]; // une répétition (triangulation) : b après 1 et 3 demi-coups
  it("prend la correspondance exacte quand une position = un coup", () => {
    expect(plyOfView(keys, 4, "b w - -", 3)).toBe(1);
    expect(plyOfView(keys, 4, "b w - -", 1)).toBe(3);
  });
  it("retombe sur la dernière occurrence avant le coup actuel", () => {
    expect(plyOfView(keys, 4, "c w - -", 5)).toBe(2);
  });
  it("une position hors de la ligne (réfutation) ne se rejoue pas", () => {
    expect(plyOfView(keys, 4, "z w - -", 1)).toBeNull();
  });
});

describe("replayPoint", () => {
  // principale [0,0,0,0], variante partant au 2e demi-coup [0,1,0], sous-variante de la variante [0,1,1]
  const lines = [{ path: [0, 0, 0, 0], start: 0 }, { path: [0, 1, 0], start: 1 }, { path: [0, 1, 1], start: 2 }];
  it("après l'écart, on reste dans la variante", () => {
    expect(replayPoint(lines, 1, 2)).toEqual({ li: 1, ply: 2 });
  });
  it("avant l'écart, on retourne dans la ligne d'où elle part", () => {
    expect(replayPoint(lines, 1, 0)).toEqual({ li: 0, ply: 0 });
    // la sous-variante part de la variante : avant son écart, c'est la variante qui reprend
    expect(replayPoint(lines, 2, 1)).toEqual({ li: 1, ply: 1 });
  });
  it("sans ligne parente dans la liste, on reprend au début de la variante", () => {
    expect(replayPoint([{ path: [0, 1, 1], start: 2 }], 0, 1)).toEqual({ li: 0, ply: 2 });
  });
});
