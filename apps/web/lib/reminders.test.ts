import { describe, expect, it } from "vitest";
import { localDay, planReminders, subId } from "./reminders";

describe("rappel quotidien", () => {
  const sub = { endpoint: "https://push.example/abc", keys: { p256dh: "k", auth: "a" } };
  const now = new Date("2026-12-11T18:05:00Z"); // 19 h 05 à Paris
  it("seulement ceux qui ne se sont pas entraînés aujourd'hui, avec leur série", () => {
    const users = [
      { userId: "fait", reminder: { on: true, tz: "Europe/Paris", subs: { a: sub } }, days: ["2026-12-10", "2026-12-11"] },
      { userId: "serie", reminder: { on: true, tz: "Europe/Paris", subs: { a: sub } }, days: ["2026-12-08", "2026-12-09", "2026-12-10"] },
      { userId: "neuf", reminder: { on: true, tz: "Europe/Paris", subs: { a: sub } }, days: [] },
      { userId: "off", reminder: { on: false, tz: "Europe/Paris", subs: { a: sub } }, days: [] },
      { userId: "sansappareil", reminder: { on: true, tz: "Europe/Paris", subs: {} }, days: [] },
    ];
    const p = planReminders(users, now);
    expect(p.map((x) => x.userId)).toEqual(["serie", "neuf"]);
    expect(p[0]!.title).toBe("🔥 Ta série de 3 jours est en jeu");
    expect(p[1]!.title).toBe("Ta séance du jour t'attend");
  });
  it("le jour dépend du fuseau du joueur", () => {
    // à Singapour il est déjà le 12 décembre à 2 h 05
    expect(localDay(now, "Asia/Singapore")).toBe("2026-12-12");
    expect(localDay(now, "Nimporte/Quoi")).toBe("2026-12-11");
    expect(subId("https://a")).not.toBe(subId("https://b"));
  });
});
