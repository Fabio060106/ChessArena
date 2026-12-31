import { describe, expect, it } from "vitest";
import { nextSync } from "./autoImport";

describe("synchro automatique des parties en ligne", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  const h = 3_600_000;
  it("relit le compte le plus en retard, s'il date de plus de 3 heures", () => {
    const d = { accounts: ["LeBaron"], chesscomAccounts: ["BabySchumi"] };
    expect(nextSync(d, {}, now)).toEqual({ site: "chesscom", account: "BabySchumi" });
    expect(nextSync(d, { "chesscom:babyschumi": now - h, "lichess:lebaron": now - 5 * h }, now)).toEqual({ site: "lichess", account: "LeBaron" });
    expect(nextSync(d, { "chesscom:babyschumi": now - h, "lichess:lebaron": now - 2 * h }, now)).toBeNull();
  });
  it("aucun compte importé : rien à faire", () => {
    expect(nextSync({ accounts: [] }, {}, now)).toBeNull();
  });
});
