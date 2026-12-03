import { describe, expect, it } from "vitest";
import { duelOutcome, prizePlan } from "./stakes";

describe("mises", () => {
  it("duel : 5 % du pot, comme le serveur", () => {
    expect(duelOutcome(200)).toEqual({ potCents: 400, rakeCents: 20, winCents: 380, drawCents: 190 });
    expect(duelOutcome(0)).toEqual({ potCents: 0, rakeCents: 0, winCents: 0, drawCents: 0 });
  });
  it("tournoi : 10 % des entrées, dotation ajoutée sans commission, reliquat au 1er", () => {
    expect(prizePlan(500, 8, [5000, 3000, 2000])).toEqual({ grossCents: 4000, rakeCents: 400, netCents: 3600, prizes: [1800, 1080, 720] });
    expect(prizePlan(100, 3, [6500, 3500], 1000, 1000).prizes).toEqual([826, 444]);
  });
});
