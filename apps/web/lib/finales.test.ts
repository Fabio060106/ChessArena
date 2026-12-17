import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { blitzSelection, cardState, chapterStats, CHAPTERS, dueLabel, FINALES, isCollected, nextCard, reviewCard, sideToMove } from "./finales";

describe("cartes de finales : données", () => {
  it("identifiants uniques, chapitres connus", () => {
    expect(new Set(FINALES.map((c) => c.id)).size).toBe(FINALES.length);
    for (const c of FINALES) expect(CHAPTERS.map((x) => x.id)).toContain(c.chapter);
  });

  it.each(FINALES.map((c) => [c.id, c] as const))("%s : position légale, coups acceptés légaux, coup clé parmi eux", (_, c) => {
    const board = new Chess(c.fen);
    expect(board.isGameOver()).toBe(false);
    expect(sideToMove(c.fen)).toBe(board.turn());
    const legal = board.moves();
    for (const m of c.accepted ?? []) expect(legal).toContain(m);
    if (c.ideal) {
      expect(c.accepted).toContain(c.ideal);
      expect(c.idea?.length).toBeGreaterThan(20);
      expect(c.verdict).not.toBe("loss");
    }
    expect(c.rule.length).toBeGreaterThan(30);
  });
});

describe("progression", () => {
  const now = new Date("2026-12-17T10:00:00Z");
  it("révision espacée : la série monte, une erreur fait revenir la carte demain", () => {
    const a = reviewCard(undefined, true, now);
    expect(a).toMatchObject({ streak: 1, ok: 1, fail: 0, due: "2026-12-18T10:00:00.000Z" });
    const b = reviewCard(a, true, now);
    expect(b.due).toBe("2026-12-20T10:00:00.000Z");
    const c = reviewCard(b, false, now, { key: true });
    expect(c).toMatchObject({ streak: 0, fail: 1, key: true, due: "2026-12-18T10:00:00.000Z" });
  });

  it("carte obtenue : coup clé trouvé, position démontrée, ou deux verdicts justes pour une carte sans coup clé", () => {
    const withKey = FINALES.find((c) => c.ideal)!, verdictOnly = FINALES.find((c) => !c.ideal)!;
    expect(isCollected(withKey, { streak: 3, due: "", ok: 3, fail: 0, seen: null })).toBe(false);
    expect(isCollected(withKey, { streak: 1, due: "", ok: 1, fail: 0, seen: null, key: true })).toBe(true);
    expect(isCollected(verdictOnly, { streak: 2, due: "", ok: 2, fail: 0, seen: null })).toBe(true);
    expect(chapterStats({}).every((x) => x.collected === 0 && x.total > 0)).toBe(true);
  });

  it("verdict éclair : les cartes à revoir d'abord, puis des nouvelles, sans doublon", () => {
    const progress = { reti: reviewCard(undefined, false, new Date("2026-12-15T10:00:00Z")) };
    const pick = blitzSelection(progress, 10, now.getTime(), () => 0.4);
    expect(pick).toHaveLength(10);
    expect(new Set(pick.map((c) => c.id)).size).toBe(10);
    expect(pick.map((c) => c.id)).toContain("reti");
  });
});

describe("bouton Continuer", () => {
  const now = Date.parse("2026-12-17T10:00:00Z");
  const day = 86_400_000;
  const p = (dueIn: number, extra: object = {}) => ({ streak: 1, due: new Date(now + dueIn * day).toISOString(), ok: 1, fail: 0, seen: new Date(now - day).toISOString(), ...extra });
  it("débutant : la première nouvelle fiche du niveau club", () => {
    const n = nextCard({}, now)!;
    expect(n.why).toBe("new");
    expect(n.card.level).toBe(1);
    expect(n.card.id).toBe(FINALES.find((c) => c.level === 1)!.id);
  });
  it("une révision en retard passe avant les nouvelles, la plus en retard d'abord", () => {
    const n = nextCard({ lucena: p(-1), carre: p(-3) }, now)!;
    expect(n).toMatchObject({ why: "due" });
    expect(n.card.id).toBe("carre");
  });
  it("les fiches déjà faites dans la séance sont écartées", () => {
    const first = nextCard({}, now)!.card.id;
    expect(nextCard({}, now, [first])!.card.id).not.toBe(first);
  });
  it("tout vu : les fiches pas encore obtenues, puis rien quand tout est obtenu", () => {
    const all = Object.fromEntries(FINALES.map((c) => [c.id, p(5, { key: true, ok: 2 })]));
    expect(nextCard(all, now)).toBeNull();
    const n = nextCard({ ...all, reti: p(9) }, now)!;
    expect(n).toMatchObject({ why: "practice" });
    expect(n.card.id).toBe("reti");
  });
  it("état et échéance affichés", () => {
    const card = FINALES.find((c) => c.id === "lucena")!;
    expect(cardState(card, undefined, now)).toBe("new");
    expect(cardState(card, p(-1, { key: true }), now)).toBe("due");
    expect(cardState(card, p(3, { key: true }), now)).toBe("collected");
    expect(cardState(card, p(3), now)).toBe("learning");
    expect(dueLabel(p(0.5), now)).toBe("demain");
    expect(dueLabel(p(-2), now)).toBe("aujourd'hui");
    expect(dueLabel(p(6), now)).toBe("dans 6 j");
  });
});
