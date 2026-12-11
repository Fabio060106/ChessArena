import { describe, expect, it } from "vitest";
import { calmPage, dismiss, isIos, markShown, readInstall, shouldOffer } from "./install";

describe("installer l'application", () => {
  it("reconnaît l'iPhone et l'iPad récent", () => {
    expect(isIos("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe(true);
    expect(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(isIos("Mozilla/5.0 (Linux; Android 14)")).toBe(false);
  });
  it("ne dérange pas pendant une partie ou un exercice", () => {
    expect(calmPage("/repertoire")).toBe(true);
    expect(calmPage("/amis")).toBe(true);
    expect(calmPage("/play")).toBe(false);
    expect(calmPage("/partie/abc")).toBe(false);
    expect(calmPage("/repertoire/seance")).toBe(false);
    expect(calmPage("/repertoire/progres")).toBe(true);
    expect(calmPage("/tactique")).toBe(false);
  });
  it("à la 2e page, puis 14 jours de pause après « Plus tard »", () => {
    const now = Date.parse("2026-12-12T10:00:00Z");
    expect(shouldOffer({ views: 1 }, now)).toBe(false);
    expect(shouldOffer({ views: 2 }, now)).toBe(true);
    expect(shouldOffer({ views: 9, dismissedAt: now - 3 * 864e5 }, now)).toBe(false);
    expect(shouldOffer({ views: 9, dismissedAt: now - 15 * 864e5 }, now)).toBe(true);
    expect(shouldOffer({ views: 9, installed: true }, now)).toBe(false);
    expect(readInstall("pas du json")).toEqual({ views: 0 });
    expect(readInstall('{"views":3,"dismissedAt":5}')).toEqual({ views: 3, dismissedAt: 5 });
  });
  it("ne harcèle pas : 3 affichages sans réponse, puis pause", () => {
    const now = Date.parse("2026-12-12T10:00:00Z");
    let s = { views: 2 };
    s = markShown(s, now); s = markShown(s, now);
    expect(shouldOffer({ ...s, views: 4 }, now)).toBe(true);
    s = markShown(s, now);
    expect(shouldOffer({ ...s, views: 5 }, now + 864e5)).toBe(false);
    expect(shouldOffer({ ...s, views: 5 }, now + 15 * 864e5)).toBe(true);
    expect(dismiss({ views: 3, shown: 2 }, now)).toEqual({ views: 3, shown: 0, dismissedAt: now });
  });
});
