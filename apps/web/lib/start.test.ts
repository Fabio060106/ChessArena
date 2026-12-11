import { describe, expect, it } from "vitest";
import { parseSettings } from "./settings";
import { startProgress, type StartFacts } from "./start";

const none: StartFacts = { games: 0, tournament: false, friends: 0, clubs: 0, files: 0, trainedDays: 0, reminder: false, solved: 0, installed: false };

describe("premier passage guidé", () => {
  it("le compte est déjà coché, l'étape suivante est la première vraie action", () => {
    const p = startProgress("jouer", none, true);
    expect(p.steps.map((s) => s.id)).toEqual(["account", "game", "fix", "friend", "install"]);
    expect(p.done).toBe(1);
    expect(p.next?.id).toBe("game");
  });
  it("les étapes se cochent toutes seules, selon ce que le joueur a fait", () => {
    const p = startProgress("ouvertures", { ...none, files: 2, trainedDays: 1 }, false);
    expect(p.steps.map((s) => [s.id, s.done])).toEqual([["account", true], ["file", true], ["session", true], ["reminder", false]]);
    expect(p.next?.id).toBe("reminder");
    expect(startProgress("tournois", { ...none, clubs: 1, tournament: true, friends: 3 }, false).complete).toBe(true);
  });
  it("sur ordinateur, pas d'étape « installer »", () => {
    expect(startProgress("tactique", none, false).steps.some((s) => s.id === "install")).toBe(false);
    expect(startProgress("tactique", none, true).total).toBe(5);
  });
  it("le choix est gardé dans les réglages (et partagé entre appareils), et validé", () => {
    expect(parseSettings(JSON.stringify({ start: { goal: "tournois", closed: false } })).start).toEqual({ goal: "tournois", closed: false });
    expect(parseSettings(JSON.stringify({ start: { goal: "pirate", closed: true } })).start).toBeUndefined();
    expect(parseSettings(null).start).toBeUndefined();
  });
});
