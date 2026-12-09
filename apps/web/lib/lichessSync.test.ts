import { afterEach, describe, expect, it, vi } from "vitest";
import type { UserBase } from "@chessarena/shared";
import { isStale, syncBase, syncStale } from "./lichessSync";

const base: UserBase = { id: "b1", name: "Étude", side: "w", lines: ["e4 c5 Nf3 d6 d4", "e4 c5 Nf3 Nc6 d4"], createdAt: "2026-12-01", source: { lichess: "https://lichess.org/study/AbCdEfGh", syncedAt: "2026-12-01T00:00:00Z" } };
const study = `[Event "x"]\n[Orientation "white"]\n\n1. e4 c5 2. Nf3 d6 (2... e6 3. d4) 3. d4 *`;

afterEach(() => vi.unstubAllGlobals());

describe("bases connectées à Lichess", () => {
  it("sait quand relire l'étude", () => {
    expect(isStale(base)).toBe(true);
    expect(isStale({ ...base, source: { ...base.source!, syncedAt: new Date().toISOString() } })).toBe(false);
    expect(isStale({ ...base, source: undefined })).toBe(false);
  });
  it("met les lignes à jour et compte les changements", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(study, { status: 200 })));
    const r = await syncBase(base);
    if ("error" in r) throw new Error(r.error);
    expect(r.base.lines).toEqual(["e4 c5 Nf3 d6 d4", "e4 c5 Nf3 e6 d4"]);
    expect([r.added, r.removed]).toEqual([1, 1]);
    expect(r.base.id).toBe("b1");
    const all = await syncStale({ v: 1, bases: [base] });
    expect(all?.summary).toContain("+1 ligne");
  });
  it("garde la base telle quelle si l'étude n'est plus lisible", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Étude privée" }), { status: 404 })));
    expect(await syncBase(base)).toEqual({ error: "Étude privée" });
  });
});
