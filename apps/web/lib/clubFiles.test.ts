import { describe, expect, it } from "vitest";
import { addClubFile, copyOf } from "./clubFiles";

describe("le fichier du club", () => {
  const f = { id: "f1", name: "Le Londres du club", side: "w" as const, lines: ["d4 d5 Bf4", "d4 Nf6 Bf4"], createdAt: "x" };
  it("s'ajoute une fois, puis se met à jour sans perdre tes lignes", () => {
    const a = addClubFile({ v: 1, bases: [] }, "fous", "prez", f);
    expect(a.created).toBe(true);
    expect(a.doc.bases[0]).toMatchObject({ name: "Le Londres du club", fromClub: { slug: "fous", by: "prez", id: "f1" } });
    // tu ajoutes une ligne à toi ; le club ajoute une ligne
    const mine = { v: 1 as const, bases: [{ ...a.doc.bases[0]!, lines: [...a.doc.bases[0]!.lines, "d4 e6 Bf4"] }] };
    const u = addClubFile(mine, "fous", "prez", { ...f, lines: [...f.lines, "d4 c5 d5"] });
    expect(u.created).toBe(false);
    expect(u.doc.bases).toHaveLength(1);
    expect(u.doc.bases[0]!.lines.sort()).toEqual(["d4 Nf6 Bf4", "d4 c5 d5", "d4 d5 Bf4", "d4 e6 Bf4"].sort());
    expect(copyOf(u.doc, "fous", f)?.id).toBe(a.doc.bases[0]!.id);
  });
});
