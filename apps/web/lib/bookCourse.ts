import type { CardProgress } from "./finales";
import { diagramsOf, gamesOf, lineOf, type Book, type Diagram, type Game } from "./library";

/**
 * Un livre devient un cours : ses chapitres dans l'ordre du livre, et dans chaque chapitre ses propriétés (les règles
 * en gras, reformulées en français), chacune avec les diagrammes qui l'illustrent. Le bouton « Étudier » en tire une
 * séance : la propriété nouvelle d'abord, puis son exposé et « rejouer de mémoire », puis ce qui est à revoir.
 */

export interface CourseRule {
  /** numéro dans le livre (1, 2, 3…) */
  n: number;
  /** clé de progression : la propriété est « présentée » quand elle a été lue une fois */
  key: string;
  rule: string;
  /** le nom de la propriété (« Opposition à distance »), s'il est donné avant les deux-points */
  title: string | null;
  /** l'énoncé, sans le nom */
  body: string;
  chapter: string;
  diagrams: Diagram[];
  /** le diagramme qui la montre le mieux : essentiel avec ses coups, sinon le premier avec des coups */
  main: Diagram;
}
export interface CourseSection { name: string; rules: CourseRule[]; others: Diagram[] }

export type Step =
  | { kind: "intro"; rule: CourseRule }
  | { kind: "learn"; diagram: Diagram }
  | { kind: "play"; diagram: Diagram; game: Game };

const NO_CHAPTER = "Sans chapitre";

/** « Opposition à distance : on l'exploite… » → nom + énoncé ; sans nom court devant les deux-points, pas de nom. */
export function ruleTitle(rule: string): { title: string | null; body: string } {
  const i = rule.indexOf(" : ");
  if (i < 3 || i > 48) return { title: null, body: rule };
  const body = rule.slice(i + 3).trim();
  return { title: rule.slice(0, i).trim(), body: body.charAt(0).toUpperCase() + body.slice(1) };
}

/** clé stable d'une propriété dans un livre (le texte peut être long : on le résume) */
export function ruleKey(book: string, rule: string): string {
  let h = 5381;
  for (let i = 0; i < rule.length; i++) h = ((h * 33) ^ rule.charCodeAt(i)) >>> 0;
  return `r:${book}:${h.toString(36)}`;
}

export function bookCourse(book: string, diagrams: readonly Diagram[]): CourseSection[] {
  const sections: CourseSection[] = [];
  const section = (name: string) => {
    let s = sections.find((x) => x.name === name);
    if (!s) { s = { name, rules: [], others: [] }; sections.push(s); }
    return s;
  };
  const byRule = new Map<string, CourseRule>();
  let n = 0;
  for (const d of diagrams) {
    const name = d.chapter?.trim() || NO_CHAPTER;
    const r = d.rule?.trim();
    if (!r) { section(name).others.push(d); continue; }
    let cr = byRule.get(r);
    if (!cr) {
      const { title, body } = ruleTitle(r);
      cr = { n: ++n, key: ruleKey(book, r), rule: r, title, body, chapter: name, diagrams: [], main: d };
      byRule.set(r, cr);
      section(name).rules.push(cr);
    }
    cr.diagrams.push(d);
  }
  for (const cr of byRule.values()) {
    cr.main = cr.diagrams.find((d) => d.key && lineOf(d)) ?? cr.diagrams.find((d) => lineOf(d)) ?? cr.diagrams.find((d) => d.key) ?? cr.diagrams[0]!;
  }
  return sections;
}

/**
 * L'exercice du jour pour un diagramme du cours. Ceux qui ont des coups : une fois sur deux on rejoue l'exposé de
 * mémoire, sinon on reconnaît sa propriété, et de temps en temps un exercice de la forge (verdict, coup unique…).
 * Sans coups : la propriété, et la forge une fois sur trois. Sans propriété (exercices) : la forge, à tour de rôle.
 */
export function pickGame(d: Diagram, p: CardProgress | undefined): Game | null {
  const g = gamesOf(d);
  if (!g.length) return null;
  const n = p ? p.ok + p.fail : 0;
  const extra = g.filter((x) => x !== "line" && x !== "rule");
  const hasLine = g.includes("line"), hasRule = g.includes("rule");
  if (hasLine) {
    if (extra.length && n % 4 === 3) return extra[(n >> 2) % extra.length]!;
    return n % 2 === 0 || !hasRule ? "line" : "rule";
  }
  if (hasRule) return extra.length && n % 3 === 2 ? extra[Math.floor(n / 3) % extra.length]! : "rule";
  return extra[n % extra.length]!;
}

export type RuleState = "nouvelle" | "à revoir" | "en cours" | "acquise";

/** où en est une propriété : présentée ou non, puis d'après les exercices de ses diagrammes */
export function ruleState(r: CourseRule, prog: Record<string, CardProgress> | undefined, now = Date.now()): RuleState {
  if (!prog?.[r.key]) return "nouvelle";
  const ps = r.diagrams.filter((d) => gamesOf(d).length).map((d) => prog[d.id]);
  if (ps.some((p) => p && Date.parse(p.due) <= now)) return "à revoir";
  if (ps.length && ps.every((p) => p && p.streak >= 3)) return "acquise";
  return "en cours";
}

/** un diagramme essentiel est maîtrisé quand il a été réussi trois fois de suite, à des jours différents */
export const mastered = (d: Diagram, prog: Record<string, CardProgress> | undefined) => (prog?.[d.id]?.streak ?? 0) >= 3;

/**
 * La séance « Étudier » d'un livre, dans l'ordre du livre :
 *  1. ce qui est à revoir dans les propriétés déjà présentées (les plus en retard d'abord) ;
 *  2. jusqu'à `fresh` propriétés nouvelles (3 par défaut) : la propriété, puis l'exposé de ses diagrammes essentiels à rejouer ;
 *  3. le reste à revoir (exercices, positions sans propriété), puis les diagrammes nouveaux déjà accessibles.
 * Un diagramme dont la propriété n'a pas encore été présentée attend son tour.
 */
export function studyQueue(sections: readonly CourseSection[], prog: Record<string, CardProgress> | undefined, now = Date.now(), opts: { limit?: number; fresh?: number } = {}): Step[] {
  const limit = opts.limit ?? 14, freshMax = opts.fresh ?? 3;
  const steps: Step[] = [];
  const used = new Set<string>();
  const full = () => steps.length >= limit;
  const rules = sections.flatMap((s) => s.rules);
  const introduced = new Set(rules.filter((r) => prog?.[r.key]).map((r) => r.key));
  const ruleOf = new Map(rules.flatMap((r) => r.diagrams.map((d) => [d.id, r] as const)));
  const play = (d: Diagram) => {
    if (used.has(d.id) || full()) return;
    const g = pickGame(d, prog?.[d.id]);
    if (!g) return;
    used.add(d.id);
    steps.push({ kind: "play", diagram: d, game: g });
  };
  const due = (d: Diagram) => { const p = prog?.[d.id]; return !!p && Date.parse(p.due) <= now; };
  const dueAt = (d: Diagram) => Date.parse(prog?.[d.id]?.due ?? "") || 0;

  // 1. à revoir, propriété par propriété (la plus en retard d'abord), essentiels en tête
  const dueRules = rules.filter((r) => introduced.has(r.key) && r.diagrams.some(due))
    .sort((a, b) => Math.min(...a.diagrams.filter(due).map(dueAt)) - Math.min(...b.diagrams.filter(due).map(dueAt)));
  for (const r of dueRules) for (const d of [...r.diagrams.filter(due)].sort((a, b) => Number(!!b.key) - Number(!!a.key))) play(d);

  // 2. les propriétés nouvelles, dans l'ordre du livre
  let fresh = 0;
  for (const r of rules) {
    if (full() || fresh >= freshMax) break;
    if (introduced.has(r.key)) continue;
    fresh++;
    steps.push({ kind: "intro", rule: r });
    const firsts = [r.main, ...r.diagrams.filter((d) => d.key && d !== r.main)].filter((d, i, a) => a.indexOf(d) === i && !prog?.[d.id]).slice(0, 2);
    for (const d of firsts) {
      if (full()) break;
      used.add(d.id);
      steps.push(lineOf(d) ? { kind: "learn", diagram: d } : { kind: "play", diagram: d, game: pickGame(d, undefined) ?? "verdict" });
    }
  }

  // 3. le reste à revoir, puis les nouveaux diagrammes dont la propriété est présentée (ou qui n'en ont pas)
  const all = sections.flatMap((s) => [...s.rules.flatMap((r) => r.diagrams), ...s.others]);
  // un exercice du livre attend que les idées de sa section aient été présentées
  const ready = new Set(exerciseSections(sections, (r) => introduced.has(r.key)).flatMap((s) => s.others.map((d) => d.id)));
  for (const d of all.filter(due).sort((a, b) => dueAt(a) - dueAt(b))) play(d);
  for (const d of all) {
    if (full()) break;
    const r = ruleOf.get(d.id);
    if (prog?.[d.id] || used.has(d.id) || (r && !introduced.has(r.key)) || (!r && !ready.has(d.id))) continue;
    if (lineOf(d)) { used.add(d.id); steps.push({ kind: "learn", diagram: d }); } else play(d);
  }
  return steps;
}

/** La part « livres » de la séance du jour : la séance « Étudier » de chaque livre, le plus récent d'abord. */
export function dailyBookSteps(books: Record<string, Book> | undefined, diagrams: Record<string, Diagram> | undefined, prog: Record<string, CardProgress> | undefined, now = Date.now(), limit = 10): Step[] {
  const out: Step[] = [];
  for (const b of Object.values(books ?? {}).sort((x, y) => y.updated.localeCompare(x.updated))) {
    if (out.length >= limit) break;
    out.push(...studyQueue(bookCourse(b.id, diagramsOf(diagrams, b.id)), prog, now, { limit: limit - out.length, fresh: 1 }));
  }
  return out;
}

/**
 * « Positions clés » : les diagrammes essentiels du livre, à savoir rejouer par cœur. Ce qui est à revoir d'abord
 * (le plus en retard en tête), puis les nouveaux dans l'ordre du livre (exposé puis rejouer), puis les autres pour
 * réviser d'avance. Un diagramme essentiel sans coups se travaille avec ses exercices.
 */
export function keyQueue(sections: readonly CourseSection[], prog: Record<string, CardProgress> | undefined, now = Date.now(), limit = 12): Step[] {
  const all = sections.flatMap((s) => [...s.rules.flatMap((r) => r.diagrams), ...s.others]).filter((d) => d.key);
  const p = (d: Diagram) => prog?.[d.id];
  const due = all.filter((d) => p(d) && Date.parse(p(d)!.due) <= now).sort((a, b) => Date.parse(p(a)!.due) - Date.parse(p(b)!.due));
  const fresh = all.filter((d) => !p(d));
  const rest = all.filter((d) => p(d) && Date.parse(p(d)!.due) > now).sort((a, b) => Date.parse(p(a)!.due) - Date.parse(p(b)!.due));
  const out: Step[] = [];
  for (const d of [...due, ...fresh, ...rest]) {
    if (out.length >= limit) break;
    if (lineOf(d)) out.push(p(d) ? { kind: "play", diagram: d, game: "line" } : { kind: "learn", diagram: d });
    else { const g = pickGame(d, p(d)); if (g) out.push({ kind: "play", diagram: d, game: g }); }
  }
  return out;
}

/** la propriété d'un diagramme, découpée pour l'affichage (nom + énoncé) */
export function ruleOfDiagram(d: Diagram): { title: string | null; body: string } | null {
  const r = d.rule?.trim();
  return r ? ruleTitle(r) : null;
}

/**
 * Les chapitres du livre : les sections « Ch. 1 · Cases clés », « Ch. 1 · Opposition »… se rangent sous « Ch. 1 ».
 * Une section sans numéro de chapitre forme son propre chapitre.
 */
export interface CourseChapter { name: string; sections: CourseSection[] }
const CHAP = /^(ch(?:ap(?:itre)?)?\.?\s*\d+[a-z]?)\s*·\s*(.+)$/i;
export function chapterOf(section: string): { chapter: string; section: string } {
  const m = CHAP.exec(section.trim());
  return m ? { chapter: m[1]!.replace(/\s+/g, " "), section: m[2]!.trim() } : { chapter: section, section };
}
/**
 * Les sections dont les exercices peuvent venir : toutes les idées de la section ont été présentées ; une section
 * sans idée (les exercices de fin de chapitre) attend que tout son chapitre l'ait été.
 */
export function exerciseSections(sections: readonly CourseSection[], introduced: (r: CourseRule) => boolean): CourseSection[] {
  return sections.filter((s) => {
    if (s.rules.length) return s.rules.every(introduced);
    const ch = chapterOf(s.name).chapter;
    const mine = sections.filter((x) => chapterOf(x.name).chapter === ch).flatMap((x) => x.rules);
    return mine.length > 0 && mine.every(introduced);
  });
}

export function groupChapters(sections: readonly CourseSection[]): CourseChapter[] {
  const out: CourseChapter[] = [];
  for (const s of sections) {
    const { chapter } = chapterOf(s.name);
    const last = out.find((c) => c.name === chapter);
    if (last) last.sections.push(s); else out.push({ name: chapter, sections: [s] });
  }
  return out;
}

/** Où en est un chapitre : propriétés vues et acquises, diagrammes à revoir, et ce qui reste à découvrir. */
export interface ChapterStats { rules: number; seen: number; acquired: number; due: number; fresh: number; diagrams: number; practiced: number }
export function chapterStats(secs: CourseSection | readonly CourseSection[], prog: Record<string, CardProgress> | undefined, now = Date.now()): ChapterStats {
  const list: readonly CourseSection[] = Array.isArray(secs) ? secs : [secs as CourseSection];
  const rules = list.flatMap((s) => s.rules);
  const all = list.flatMap((sec) => [...sec.rules.flatMap((r) => r.diagrams), ...sec.others]).filter((d) => gamesOf(d).length);
  return {
    rules: rules.length,
    seen: rules.filter((r) => prog?.[r.key]).length,
    acquired: rules.filter((r) => ruleState(r, prog, now) === "acquise").length,
    due: all.filter((d) => { const p = prog?.[d.id]; return !!p && Date.parse(p.due) <= now; }).length,
    fresh: all.filter((d) => !prog?.[d.id]).length,
    diagrams: all.length,
    practiced: all.filter((d) => prog?.[d.id]).length,
  };
}

/**
 * « Étudier ce chapitre » : la séance du coach limitée au chapitre (ce qui est à revoir, les propriétés nouvelles,
 * puis les diagrammes pas encore travaillés). Quand tout est à jour, on révise d'avance : les diagrammes les moins
 * sûrs d'abord (les exposés de mémoire, les autres avec leurs exercices).
 */
export function chapterQueue(secs: readonly CourseSection[], prog: Record<string, CardProgress> | undefined, now = Date.now(), limit = 15): Step[] {
  const q = studyQueue(secs, prog, now, { limit, fresh: 3 });
  if (q.length) return q;
  const all = secs.flatMap((sec) => [...sec.rules.flatMap((r) => r.diagrams), ...sec.others]).filter((d) => gamesOf(d).length);
  const streak = (d: Diagram) => prog?.[d.id]?.streak ?? 0;
  const due = (d: Diagram) => Date.parse(prog?.[d.id]?.due ?? "") || 0;
  const out: Step[] = [];
  for (const d of [...all].sort((a, b) => streak(a) - streak(b) || due(a) - due(b))) {
    if (out.length >= limit) break;
    const g = lineOf(d) ? "line" : pickGame(d, prog?.[d.id]);
    if (g) out.push({ kind: "play", diagram: d, game: g });
  }
  return out;
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Ce que trouve la recherche du livre : un diagramme (par son numéro ou sa page), ou une propriété (par ses mots). */
export type BookHit = { kind: "diagram"; diagram: Diagram; chapter: string } | { kind: "rule"; rule: CourseRule };

/**
 * « Aller à… » : « 15-37 » ouvre le diagramme, « p. 340 » (ou « 340 ») les diagrammes de la page, des mots
 * (« zugzwang », « roi au bord ») les propriétés qui en parlent, le nom d'abord.
 */
export function searchBook(sections: readonly CourseSection[], query: string, max = 8): BookHit[] {
  const q = query.trim();
  if (!q) return [];
  const chapterOf = new Map<string, string>();
  const all: Diagram[] = [];
  for (const s of sections) for (const d of [...s.rules.flatMap((r) => r.diagrams), ...s.others]) { if (!chapterOf.has(d.id)) { chapterOf.set(d.id, s.name); all.push(d); } }
  const hitD = (d: Diagram): BookHit => ({ kind: "diagram", diagram: d, chapter: chapterOf.get(d.id) ?? "" });
  // un numéro de diagramme : « 15-37 », « 15-37a », « 13-7 (trait aux Blancs) »
  if (/^\d+-\d*[a-z]?$/i.test(q)) {
    const num = (d: Diagram) => (d.label ?? "").split(" · ")[0]!.split(" (")[0]!.toLowerCase();
    const exact = all.filter((d) => num(d) === q.toLowerCase());
    const starts = all.filter((d) => !exact.includes(d) && num(d).startsWith(q.toLowerCase()));
    return [...exact, ...starts].slice(0, max).map(hitD);
  }
  // une page : « p. 340 », « p340 », « 340 »
  const page = /^(?:p\.?\s*)?(\d{1,4})$/i.exec(q)?.[1];
  if (page) return all.filter((d) => String(d.page ?? "").trim() === page).slice(0, max).map(hitD);
  const words = fold(q).split(/\s+/).filter((w) => w.length >= 2);
  if (!words.length) return [];
  const rules = sections.flatMap((s) => s.rules);
  const scored = rules.map((r) => {
    const t = fold(r.title ?? ""), b = fold(r.body);
    if (!words.every((w) => t.includes(w) || b.includes(w))) return null;
    return { r, s: words.filter((w) => t.includes(w)).length * 10 - r.n / 1000 };
  }).filter((x): x is { r: CourseRule; s: number } => !!x).sort((a, b) => b.s - a.s);
  return scored.slice(0, max).map((x) => ({ kind: "rule", rule: x.r }));
}
