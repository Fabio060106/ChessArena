import { describe, expect, it } from "vitest";
import { bookCourse, ruleKey } from "./bookCourse";
import { coachBrief, coachNext, coachReact, mirrorComment, mirrorFen, mirrorLine, newMemory, shown, type CoachStep } from "./coach";
import { reviewCard, type CardProgress } from "./finales";
import type { Diagram } from "./library";

const KPK = "8/3k4/8/3K4/3P4/8/8/8 w - - 0 1";
const d = (id: string, extra: Partial<Diagram> = {}): Diagram => ({ id, book: "b", fen: KPK, created: `2026-12-23T00:00:${id.padStart(2, "0")}Z`, updated: "2026-12-23T00:00:00Z", ...extra });
const A = "Case clé : une case qui assure le gain.";
const B = "Opposition : deux rois face à face.";
const book = [
  d("1", { chapter: "Cases clés", rule: A, key: true, line: "1. Kc5 Kc7" }),
  d("2", { chapter: "Cases clés", rule: A }),
  d("3", { chapter: "Opposition", rule: B, key: true, line: "1. Ke5 Ke7" }),
  d("4", { chapter: "Opposition", rule: B }),
];
const now = Date.parse("2026-12-23T12:00:00Z");
const DAY = 86_400_000;
const c = bookCourse("b", book);
const label = (s: CoachStep | null) => !s ? "fin" : s.step.kind === "intro" ? `idée ${s.step.rule.n}` : `${s.step.kind === "learn" ? "exposé" : s.step.game}:${s.step.diagram.id}${s.mirror ? " (miroir)" : ""}`;

describe("le coach", () => {
  it("retourne une position et ses coups comme dans un miroir", () => {
    expect(mirrorFen(KPK)).toBe("8/4k3/8/4K3/4P3/8/8/8 w - - 0 1");
    expect(mirrorFen("r3k3/8/8/8/8/8/8/4K3 w q - 0 1")).toBeNull();
    expect(mirrorLine("1. Kc5 (1. Ke5 Ke7) 1... Kd7 2. exd5 *")).toBe("1. Kf5 (1. Kd5 Kd7) 1... Ke7 2. dxe5 *");
    // les commentaires restent du français lisible : seules les cases, les coups et les colonnes nommées se retournent
    expect(mirrorLine("1. d7 {la tour a besoin de e1 ; voir 13-10, 5...Te1 6 Dc8+.} 1... Kg8 *"))
      .toBe("1. e7 {la tour a besoin de d1 ; voir 13-10, 5...Td1 6 Df8+.} 1... Kb8 *");
    expect(mirrorComment("le pion a file à dame, le pion a franchi la ligne médiane")).toBe("le pion h file à dame, le pion a franchi la ligne médiane");
    expect(mirrorComment("les pions h et c, la colonne d, l'aile dame")).toBe("les pions a et f, la colonne e, l'aile roi");
    const m = shown(book[0]!, true);
    expect([m.id, m.fen, m.line]).toEqual(["1", mirrorFen(KPK), "1. Kf5 Kf7"]);
  });

  it("premier jour : la première idée et son exposé, puis ses autres positions, puis l'idée suivante", () => {
    const s = coachNext(c, {}, now, newMemory());
    expect(label(s)).toBe("idée 1");
    expect(s!.then!.map(label)).toEqual(["exposé:1"]);
    const prog: Record<string, CardProgress> = { [ruleKey("b", A)]: reviewCard(undefined, true, new Date(now)), "1": reviewCard(undefined, true, new Date(now)) };
    const mem = { done: [{ id: ruleKey("b", A), ok: null }, { id: "1", ok: true }], fresh: 1, early: 0 };
    expect(label(coachNext(c, prog, now, mem))).toBe("rule:2");
    prog["2"] = reviewCard(undefined, true, new Date(now));
    expect(label(coachNext(c, prog, now, { ...mem, done: [...mem.done, { id: "2", ok: true }] }))).toBe("idée 2");
  });

  it("trois idées nouvelles par jour au plus", () => {
    const prog: Record<string, CardProgress> = { [ruleKey("b", A)]: reviewCard(undefined, true, new Date(now)), "1": reviewCard(undefined, true, new Date(now)), "2": reviewCard(undefined, true, new Date(now)) };
    expect(label(coachNext(c, prog, now, { done: [], fresh: 3, early: 0 }))).not.toBe("idée 2");
    // à ton rythme : avec 5 idées par jour, la quatrième arrive encore
    expect(label(coachNext(c, prog, now, { done: [], fresh: 3, early: 0 }, 5))).toBe("idée 2");
  });

  it("ce qui est dû passe avant tout, en changeant de thème d'une étape à l'autre", () => {
    const past = new Date(now - 5 * DAY);
    const prog: Record<string, CardProgress> = {
      [ruleKey("b", A)]: reviewCard(undefined, true, past), [ruleKey("b", B)]: reviewCard(undefined, true, past),
      "1": reviewCard(undefined, true, past), "2": reviewCard(undefined, true, past), "3": reviewCard(undefined, true, past), "4": reviewCard(undefined, true, past),
    };
    const s = coachNext(c, prog, now, { done: [{ id: "1", ok: true }], fresh: 0, early: 0 });
    expect(s!.step.kind === "play" && s!.step.diagram.id).toBe("3");
    expect(s!.why).toMatch(/vue il y a 5 jours/);
  });

  it("une position ratée revient trois étapes plus tard", () => {
    const past = new Date(now - 5 * DAY);
    const prog: Record<string, CardProgress> = { [ruleKey("b", A)]: reviewCard(undefined, true, past), [ruleKey("b", B)]: reviewCard(undefined, true, past) };
    for (const id of ["1", "2", "3", "4"]) prog[id] = reviewCard(undefined, true, new Date(now));
    const mem = { done: [{ id: "1", ok: false }, { id: "2", ok: true }, { id: "3", ok: true }], fresh: 0, early: 0 };
    expect(label(coachNext(c, prog, now, mem))).not.toBe("line:1");
    expect(label(coachNext(c, prog, now, { ...mem, done: [...mem.done, { id: "4", ok: true }] }))).toBe("line:1");
  });

  it("une position bien sue revient parfois en miroir", () => {
    let p: CardProgress | undefined;
    for (let i = 0; i < 2; i++) p = reviewCard(p, true, new Date(now - 30 * DAY + i * DAY));
    p = { ...p!, ok: 5, streak: 3, due: new Date(now - DAY).toISOString() };
    const prog: Record<string, CardProgress> = { [ruleKey("b", A)]: reviewCard(undefined, true, new Date(now - 40 * DAY)), "1": p, "2": { ...p, ok: 3 } };
    const s = coachNext(c, prog, now, newMemory());
    expect(label(s)).toBe("rule:1 (miroir)");
  });

  it("annonce la séance et réagit à la réponse", () => {
    expect(coachBrief(c, {}, now).text).toMatch(/première idée du livre : « Case clé »/);
    expect(coachReact(undefined, true, undefined, new Date(now))).toBe("Juste. Je te la redonne dans 1 jour.");
    expect(coachReact(undefined, false, c[0]!.rules[0], new Date(now))).toMatch(/Retiens : « Case clé »/);
  });
});
