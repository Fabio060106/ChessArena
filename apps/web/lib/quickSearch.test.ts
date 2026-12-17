import { describe, expect, it } from "vitest";
import { PAGES, norm, scoreItem, searchItems, type SearchItem } from "./quickSearch";

const mine: SearchItem[] = [
  ...PAGES,
  { kind: "file", label: "Le Londres", href: "/repertoire/cours/base-lon1", sub: "Blancs · 12 lignes" },
  { kind: "file", label: "Sicilienne Najdorf", href: "/repertoire/cours/base-naj", sub: "Noirs · 40 lignes" },
  { kind: "friend", label: "raphael", href: "/profil/raphael" },
  { kind: "club", label: "Les Fous du Roi", href: "/club/les-fous-du-roi" },
  { kind: "tournament", label: "Arena du dimanche", href: "/tournoi/x" },
];

describe("recherche rapide", () => {
  it("ignore accents et majuscules", () => {
    expect(norm("Séance du Jour")).toBe("seance du jour");
    expect(searchItems(mine, "seance")[0]!.href).toBe("/repertoire/seance");
    expect(searchItems(mine, "SICIL")[0]!.label).toBe("Sicilienne Najdorf");
  });
  it("trouve un fichier, un ami, un club, un tournoi", () => {
    expect(searchItems(mine, "londres")[0]!.href).toBe("/repertoire/cours/base-lon1");
    expect(searchItems(mine, "raph")[0]!.kind).toBe("friend");
    expect(searchItems(mine, "fous roi")[0]!.kind).toBe("club");
    expect(searchItems(mine, "dimanche")[0]!.kind).toBe("tournament");
  });
  it("par mots-clés : « elo » mène au classement", () => {
    expect(searchItems(mine, "elo")[0]!.href).toBe("/classement");
    expect(searchItems(mine, "stockfish")[0]!.href).toBe("/analyse");
  });
  it("chaque mot doit correspondre ; un pseudo propose toujours un profil", () => {
    expect(scoreItem(mine.find((x) => x.label === "Le Londres")!, "londres najdorf")).toBe(0);
    const r = searchItems(mine, "MagnusC");
    expect(r[r.length - 1]).toMatchObject({ kind: "player", href: "/profil/MagnusC" });
    expect(searchItems(mine, "raphael").filter((x) => x.kind === "player")).toHaveLength(0);
    const e = searchItems(mine, "erreurs");
    expect(e[0]!.href).toBe("/tactique");
    expect(e.some((x) => x.kind === "player")).toBe(false);
  });
  it("sans recherche : des raccourcis et tes fichiers", () => {
    const r = searchItems(mine, "");
    expect(r[0]!.href).toBe("/play");
    expect(r.some((x) => x.kind === "file")).toBe(true);
  });
});
