import { describe, expect, it } from "vitest";
import { chesscomArchivesUrl, chesscomGames, openingFromEcoUrl, parseArchives, parseChesscomMonth, validChesscomName } from "./chesscomImport.js";
import { ImportService, type ImportedGame } from "./lichessImport.js";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const pgn = (white: string, black: string, moves: string, result: string) =>
  `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n[ECO "B90"]\n[ECOUrl "https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation-6.Be3"]\n[TimeControl "180+2"]\n\n${moves} ${result}`;
const game = (o: Record<string, unknown>) => ({
  url: "https://www.chess.com/game/live/111", time_class: "blitz", rules: "chess", initial_setup: START, end_time: 1767139200,
  eco: "https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation-6.Be3", ...o,
});
const month = JSON.stringify({
  games: [
    // gagnée avec les Blancs (les commentaires d'horloge sont ignorés)
    game({ white: { username: "BabySchumi", rating: 1850, result: "win" }, black: { username: "Rival", rating: 1800, result: "resigned" },
      pgn: pgn("BabySchumi", "Rival", "1. e4 {[%clk 0:03:00]} 1... c5 {[%clk 0:02:59]} 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6", "1-0") }),
    // perdue avec les Noirs, en rapide
    game({ url: "https://www.chess.com/game/live/222", time_class: "rapid", white: { username: "Autre", rating: 1900, result: "win" }, black: { username: "babyschumi", rating: 1840, result: "checkmated" },
      pgn: pgn("Autre", "babyschumi", "1. d4 d5 2. c4 e6 3. Nc3 Nf6", "1-0") }),
    // nulle par accord, en partie par correspondance
    game({ url: "https://www.chess.com/game/daily/333", time_class: "daily", white: { username: "babyschumi", result: "agreed" }, black: { username: "X", result: "agreed" },
      pgn: pgn("babyschumi", "X", "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6", "1/2-1/2") }),
    // ignorées : Chess960, position de départ personnalisée, bullet non demandé, partie d'un autre joueur
    game({ url: "https://www.chess.com/game/live/444", rules: "chess960", white: { username: "babyschumi", result: "win" }, black: { username: "Y", result: "resigned" }, pgn: pgn("babyschumi", "Y", "1. e4 e5 2. Nf3 Nc6", "1-0") }),
    game({ url: "https://www.chess.com/game/live/555", initial_setup: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", white: { username: "babyschumi", result: "win" }, black: { username: "Y", result: "resigned" }, pgn: pgn("babyschumi", "Y", "1. e4 Kd7", "1-0") }),
    game({ url: "https://www.chess.com/game/live/666", time_class: "bullet", white: { username: "babyschumi", result: "win" }, black: { username: "Y", result: "timeout" }, pgn: pgn("babyschumi", "Y", "1. e4 e5 2. Nf3 Nc6", "1-0") }),
    game({ url: "https://www.chess.com/game/live/777", white: { username: "A", result: "win" }, black: { username: "B", result: "resigned" }, pgn: pgn("A", "B", "1. e4 e5 2. Nf3 Nc6", "1-0") }),
  ],
});

describe("import Chess.com", () => {
  it("pseudos valides", () => {
    expect(validChesscomName("babyschumi")).toBe(true);
    expect(validChesscomName("ab")).toBe(false);
    expect(validChesscomName("a b c")).toBe(false);
  });
  it("archives : de la plus récente à la plus ancienne, seulement l'API", () => {
    const j = JSON.stringify({ archives: ["https://api.chess.com/pub/player/babyschumi/games/2026/11", "https://api.chess.com/pub/player/babyschumi/games/2026/12", "https://evil.example/x"] });
    expect(parseArchives(j)).toEqual(["https://api.chess.com/pub/player/babyschumi/games/2026/12", "https://api.chess.com/pub/player/babyschumi/games/2026/11"]);
    expect(chesscomArchivesUrl("https://api.chess.com", "BabySchumi")).toBe("https://api.chess.com/pub/player/babyschumi/games/archives");
  });
  it("une archive mensuelle : les parties du joueur, en échecs standard, dans les cadences choisies", () => {
    const g = parseChesscomMonth(month, "babyschumi", ["blitz", "rapid", "classical"]);
    expect(g.map((x) => [x.extId, x.color, x.outcome, x.speed])).toEqual([
      ["live-111", "w", "win", "blitz"], ["live-222", "b", "loss", "rapid"], ["daily-333", "w", "draw", "classical"],
    ]);
    expect(g[0]).toMatchObject({ source: "chesscom", account: "BabySchumi", opponent: "Rival (1800)", opening: "Sicilian Defense Najdorf Variation" });
    expect(g[0]!.pgn).toContain("1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 1-0");
    expect(g[0]!.pgn).not.toContain("%clk");
  });
  it("nom d'ouverture tiré de l'adresse Chess.com", () => {
    expect(openingFromEcoUrl("https://www.chess.com/openings/Sicilian-Defense-Open-2...Nc6-3.d4")).toBe("Sicilian Defense Open");
    expect(openingFromEcoUrl(undefined)).toBeNull();
  });
  it("on remonte les mois jusqu'au nombre de parties voulu ; compte inconnu : null", async () => {
    const pages: Record<string, string> = {
      "https://api.chess.com/pub/player/babyschumi/games/archives": JSON.stringify({ archives: ["https://api.chess.com/pub/player/babyschumi/games/2026/11", "https://api.chess.com/pub/player/babyschumi/games/2026/12"] }),
      "https://api.chess.com/pub/player/babyschumi/games/2026/12": month,
      "https://api.chess.com/pub/player/babyschumi/games/2026/11": month,
    };
    const asked: string[] = [];
    const fetchText = async (u: string) => { asked.push(u); return pages[u] ?? null; };
    const g = await chesscomGames(fetchText, "https://api.chess.com", "babyschumi", 2, ["blitz", "rapid"]);
    expect(g).toHaveLength(2);
    expect(asked).toHaveLength(2); // le mois le plus récent suffisait
    expect(await chesscomGames(fetchText, "https://api.chess.com", "inconnu", 10, ["blitz"])).toBeNull();
  });
  it("le service d'import va chercher sur Chess.com quand on le demande", async () => {
    const saved: ImportedGame[] = [];
    const svc = new ImportService({
      fetchText: async () => { throw new Error("pas Lichess"); },
      fetchChesscom: async (u) => (u.endsWith("/archives") ? JSON.stringify({ archives: ["https://api.chess.com/pub/player/babyschumi/games/2026/12"] }) : month),
      save: async (_u, g) => { saved.push(...g); return g.length; },
    });
    const st = svc.start("fabio", "babyschumi", 50, ["blitz", "rapid"], "chesscom");
    expect(st).toMatchObject({ state: "running", site: "chesscom" });
    await new Promise((r) => setTimeout(r, 20));
    expect(svc.status("fabio")).toMatchObject({ state: "done", found: 2, added: 2 });
    expect(saved.every((x) => x.source === "chesscom")).toBe(true);
  });
});
