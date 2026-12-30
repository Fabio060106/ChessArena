import { reviewCard, type CardProgress } from "./finales";
import { exerciseSections, pickGame, type CourseRule, type CourseSection, type Step } from "./bookCourse";
import { gamesOf, lineOf, type Diagram, type Game } from "./library";

/**
 * Le coach d'un livre : à chaque étape il choisit ce qu'il y a de plus utile à travailler maintenant, dit en une
 * phrase pourquoi, et réagit à la réponse. Pas de durée imposée : on s'arrête quand on veut, rien n'est perdu.
 *
 * Son ordre de priorité, comme un entraîneur :
 *  1. reprendre une position ratée pendant la séance (quelques étapes plus tard, tant qu'elle est fraîche) ;
 *  2. ce qui est à revoir aujourd'hui, le plus en retard d'abord, en changeant de thème d'une étape à l'autre ;
 *     une fois sur trois, une position déjà bien sue revient retournée en miroir : on reconnaît l'idée, pas l'image ;
 *  3. les autres positions des idées déjà vues : on fixe une idée avant de passer à la suivante ;
 *  4. une idée nouvelle, seulement quand les révisions sont presque faites, et trois au plus par jour ; puis
 *     « démontre-le » sur les positions clés sues par cœur, puis les exercices du livre ;
 *  5. s'il ne reste rien : renforcer ce qui est encore fragile, un peu, puis c'est fini pour aujourd'hui.
 */

export interface CoachStep {
  step: Step;
  /** la phrase du coach : pourquoi cette position maintenant */
  why: string;
  /** la position est montrée retournée (a↔h) */
  mirror?: boolean;
  /** ce qui suit forcément (après une idée nouvelle : son exposé) */
  then?: CoachStep[];
}

export interface CoachDone { id: string; ok: boolean | null }

/** ce que le coach retient de la séance en cours */
export interface CoachMemory {
  done: CoachDone[];
  /** idées nouvelles présentées pendant la séance */
  fresh: number;
  /** révisions d'avance déjà faites */
  early: number;
}

export const newMemory = (): CoachMemory => ({ done: [], fresh: 0, early: 0 });

const DAY = 86_400_000;
/** au plus trois idées nouvelles par jour : au-delà, on retient mal */
export const FRESH_PER_DAY = 3;
const EARLY_MAX = 6;
/** positions d'une idée travaillées avant de passer à la suivante (les autres exemples viennent ensuite) */
const FIX = 3;

const FILES = "abcdefgh";
const flipFile = (c: string) => FILES[7 - FILES.indexOf(c)]!;

/** la position retournée comme dans un miroir (colonne a ↔ colonne h) ; impossible avec des droits de roque */
export function mirrorFen(fen: string): string | null {
  const [board, side = "w", castle = "-", ep = "-", half = "0", full = "1"] = fen.trim().split(/\s+/);
  if (!board || castle !== "-") return null;
  const rows = board.split("/").map((r) => r.replace(/\d/g, (d) => "1".repeat(Number(d))).split("").reverse().join("").replace(/1+/g, (m) => String(m.length)));
  return [rows.join("/"), side, "-", ep === "-" ? "-" : flipFile(ep[0]!) + ep.slice(1), half, full].join(" ");
}

const flipFiles = (s: string) => s.replace(/[a-h]/g, flipFile);
const NOT_WORD = "(?![A-Za-zÀ-ÿ'’\\d])";
/** coup ou case dans un commentaire (figurines anglaises ou françaises) : « Te1 », « 6 Dc8+ », « cxd5 », « en h8 » */
const SAN_IN_TEXT = new RegExp(`(?<![A-Za-zÀ-ÿ'’\\d])[KQRBNDTFC]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBNDTFC])?${NOT_WORD}`, "g");
/** « pion h », « colonnes c et f » ; « le pion a franchi… » est le verbe avoir, pas la colonne a */
const FILE_IN_TEXT = new RegExp(`(?<![A-Za-zÀ-ÿ])(pions?|colonnes?)(\\s+)([a-h](?:\\s*(?:,|et|ou)\\s*[a-h]${NOT_WORD})*)${NOT_WORD}(\\s+[a-zà-ÿ]+)?`, "g");
const HAS = /^\s+(franchi|rattrapé|quitté|fini|atteint|avancé|gagné|perdu|été|pu|dû|besoin|deux|trois|dans|déjà|encore|toujours|plus|le|la|les|un|une|du|des|son|sa|ses)$/;

/** un commentaire retourné : les cases, les coups, les colonnes nommées et les ailes ; le reste du français ne bouge pas */
export function mirrorComment(text: string): string {
  return text
    .replace(SAN_IN_TEXT, flipFiles)
    .replace(FILE_IN_TEXT, (all, word: string, sp: string, files: string, next?: string) =>
      files === "a" && next && HAS.test(next) ? all : `${word}${sp}${files.replace(/(?<![A-Za-zÀ-ÿ])[a-h](?![A-Za-zÀ-ÿ])/g, flipFile)}${next ?? ""}`)
    .replace(/(aile|côté|flanc)(s?)([- ])(dame|roi)/gi, (_m, w: string, pl: string, sep: string, side: string) =>
      `${w}${pl}${sep}${side.toLowerCase() === "dame" ? (side[0] === "D" ? "Roi" : "roi") : (side[0] === "R" ? "Dame" : "dame")}`);
}

/** les coups d'un exposé retournés de la même façon (hors commentaires, les colonnes sont les seules minuscules a à h
 * du SAN) ; dans les commentaires, seules les cases, les coups et les colonnes nommées changent */
export const mirrorLine = (line: string) => line.split(/(\{[^}]*\})/).map((part) => (part.startsWith("{") ? mirrorComment(part) : flipFiles(part))).join("");

/** le diagramme tel que le coach le montre (retourné ou non) ; la progression reste celle du diagramme */
export function shown(d: Diagram, mirror?: boolean): Diagram {
  if (!mirror) return d;
  const fen = mirrorFen(d.fen);
  if (!fen) return d;
  const f = d.forged && d.forged !== "unsure" ? { ...d.forged, unique: undefined, pair: null } : d.forged;
  return { ...d, fen, ...(d.line ? { line: mirrorLine(d.line) } : {}), forged: f, label: d.label ? `${d.label} (miroir)` : "(miroir)" };
}

const sameDay = (iso: string | null | undefined, now: number) => !!iso && new Date(iso).toDateString() === new Date(now).toDateString();
const ago = (iso: string | null | undefined, now: number) => (iso ? Math.max(1, Math.round((now - Date.parse(iso)) / DAY)) : 0);
const days = (n: number) => `${n} jour${n > 1 ? "s" : ""}`;
const nameOf = (r: CourseRule) => r.title ?? r.body.split(/[.;:]/)[0]!.slice(0, 60);

/** idées nouvelles déjà présentées aujourd'hui (séances précédentes comprises) */
export function freshToday(sections: readonly CourseSection[], prog: Record<string, CardProgress> | undefined, now = Date.now()): number {
  return sections.flatMap((s) => s.rules).filter((r) => { const p = prog?.[r.key]; return p && p.ok + p.fail === 1 && sameDay(p.seen, now); }).length;
}

const playable = (d: Diagram) => gamesOf(d).length > 0 || !!lineOf(d);

/** l'exercice d'une position déjà vue : rejouer l'exposé, reconnaître l'idée, ou ceux de la forge, à tour de rôle */
function practice(d: Diagram, p: CardProgress | undefined): Step | null {
  const g = pickGame(d, p);
  return g ? { kind: "play", diagram: d, game: g } : null;
}

const MIRRORABLE: readonly Game[] = ["line", "rule", "verdict"];

/** Les rythmes proposés : idées nouvelles par jour (3 conseillé pour bien retenir). */
export const PACES = [3, 5, 8, 12] as const;

export function coachNext(sections: readonly CourseSection[], prog: Record<string, CardProgress> | undefined, now: number, mem: CoachMemory, pace: number = FRESH_PER_DAY): CoachStep | null {
  const rules = sections.flatMap((s) => s.rules);
  const ruleOf = new Map(rules.flatMap((r) => r.diagrams.map((d) => [d.id, r] as const)));
  const all = sections.flatMap((s) => [...s.rules.flatMap((r) => r.diagrams), ...s.others]);
  const introduced = (r: CourseRule | undefined) => !r || !!prog?.[r.key];
  const doneIds = new Set(mem.done.map((x) => x.id));
  const last = mem.done.at(-1);
  const lastRule = last ? ruleOf.get(last.id)?.key : undefined;
  const p = (d: Diagram) => prog?.[d.id];

  // 1. une position ratée pendant la séance revient, trois étapes plus tard
  for (let i = 0; i < mem.done.length - 3; i++) {
    const f = mem.done[i]!;
    if (f.ok !== false || mem.done.slice(i + 1).some((x) => x.id === f.id)) continue;
    const d = all.find((x) => x.id === f.id);
    if (!d) continue;
    const step: Step | null = lineOf(d) ? { kind: "play", diagram: d, game: "line" } : practice(d, p(d));
    if (step) return { step, why: "Tu t'es trompé tout à l'heure sur cette position. On la reprend tant qu'elle est fraîche." };
  }

  // 2. à revoir aujourd'hui
  const due = all.filter((d) => { const x = p(d); return x && Date.parse(x.due) <= now && !doneIds.has(d.id) && introduced(ruleOf.get(d.id)) && playable(d); })
    .sort((a, b) => Date.parse(p(a)!.due) - Date.parse(p(b)!.due));
  const pick = due.find((d) => ruleOf.get(d.id)?.key !== lastRule) ?? due[0];
  if (pick) {
    const x = p(pick)!;
    const step = practice(pick, x);
    if (step) {
      const game = step.kind === "play" ? step.game : null;
      const mirror = x.streak >= 2 && x.ok % 3 === 2 && !!game && MIRRORABLE.includes(game) && !!mirrorFen(pick.fen);
      const n = ago(x.seen, now);
      const why = mirror ? "Une position que tu connais, retournée comme dans un miroir. Ne te fie pas à l'image : retrouve l'idée."
        : x.streak === 0 && x.fail > 0 ? "Ratée la dernière fois. On vérifie que c'est réglé."
        : x.streak >= 4 ? `Vue il y a ${days(n)}. Si tu t'en souviens encore, elle est bien installée.`
        : `À revoir aujourd'hui : vue il y a ${days(n)}.`;
      return { step, why, ...(mirror ? { mirror } : {}) };
    }
  }

  // 3. les autres positions des idées déjà vues : trois par idée pour la fixer, le reste plus tard (mélangé)
  const seenOf = (r: CourseRule) => r.diagrams.filter((x) => p(x) || doneIds.has(x.id)).length;
  const consolidate = (cap: number): CoachStep | null => {
    for (const d of all) {
      const r = ruleOf.get(d.id);
      if (!r || !introduced(r) || p(d) || doneIds.has(d.id) || !playable(d) || seenOf(r) >= cap) continue;
      const step: Step | null = lineOf(d) ? { kind: "learn", diagram: d } : practice(d, undefined);
      if (step) return { step, why: `Une autre position sur « ${nameOf(r)} », pour fixer l'idée.` };
    }
    return null;
  };
  const fix = consolidate(FIX);
  if (fix) return fix;
  // 4a. une idée nouvelle, quand les révisions sont presque faites
  if (due.length <= 3 && mem.fresh < pace && freshToday(sections, prog, now) < pace) {
    const r = rules.find((x) => !prog?.[x.key]);
    if (r) {
      const firsts = [r.main, ...r.diagrams.filter((d) => d.key && d !== r.main)].filter((d, i, a) => a.indexOf(d) === i && !p(d) && playable(d)).slice(0, 2);
      const then: CoachStep[] = firsts.map((d) => lineOf(d)
        ? { step: { kind: "learn", diagram: d }, why: "Comprends l'exposé : tu réfléchis sur les coups qui comptent, le livre t'explique le reste." }
        : { step: practice(d, undefined) ?? { kind: "play", diagram: d, game: "rule" }, why: `Une position qui illustre « ${nameOf(r)} ».` });
      return { step: { kind: "intro", rule: r }, why: `Nouvelle idée : « ${nameOf(r)} ». Lis-la, puis je te montre comment le livre l'applique.`, then };
    }
  }

  // 4a bis. les autres exemples des idées déjà vues
  const more = consolidate(Infinity);
  if (more) return more;
  // 4b. démontre-le : les positions clés sues par cœur, contre la défense parfaite
  for (const d of all) {
    const x = p(d);
    if (!d.key || !x || x.streak < 2 || x.proven || doneIds.has(d.id) || !gamesOf(d).includes("prove")) continue;
    const win = d.forged && d.forged !== "unsure" && d.forged.category === "win";
    return { step: { kind: "play", diagram: d, game: "prove" }, why: `Tu connais cette position par cœur. Maintenant ${win ? "gagne-la" : "tiens la nulle"} contre la défense parfaite.` };
  }
  // 4c. les exercices du livre, quand toutes les idées de leur chapitre ont été vues
  for (const s of exerciseSections(sections, (r) => introduced(r))) {
    for (const d of s.others) {
      if (p(d) || doneIds.has(d.id)) continue;
      const step = practice(d, undefined);
      if (step) return { step, why: "Un exercice du livre, sans indice. À toi de trouver." };
    }
  }

  // 5. renforcer ce qui est encore fragile, un peu
  if (mem.early < EARLY_MAX) {
    const fragile = all.filter((d) => { const x = p(d); return x && !doneIds.has(d.id) && introduced(ruleOf.get(d.id)) && x.streak < 3 && playable(d); })
      .sort((a, b) => p(a)!.streak - p(b)!.streak || Date.parse(p(a)!.due) - Date.parse(p(b)!.due));
    const d = fragile[0];
    const step = d && practice(d, p(d));
    if (step) return { step, why: "Tout est à jour. On renforce ce qui est encore fragile." };
  }
  return null;
}

/** la réaction du coach à une réponse */
export function coachReact(prev: CardProgress | undefined, ok: boolean, rule: CourseRule | undefined, now = new Date()): string {
  if (!ok) return `Pas grave, c'est pour ça qu'on s'entraîne. Je te la redonne dans quelques minutes, puis demain.${rule ? ` Retiens : « ${nameOf(rule)} ».` : ""}`;
  const next = reviewCard(prev, true, now);
  const n = Math.round((Date.parse(next.due) - now.getTime()) / DAY);
  return n >= 30 ? `Juste. Tu ne la reverras pas avant ${days(n)} : elle est bien installée.` : `Juste. Je te la redonne dans ${days(n)}.`;
}

/** ce que le coach annonce sur la page du livre, avant la séance */
export function coachBrief(sections: readonly CourseSection[], prog: Record<string, CardProgress> | undefined, now = Date.now(), pace: number = FRESH_PER_DAY): { text: string; work: boolean } {
  const rules = sections.flatMap((s) => s.rules);
  const ruleOf = new Map(rules.flatMap((r) => r.diagrams.map((d) => [d.id, r] as const)));
  const all = sections.flatMap((s) => [...s.rules.flatMap((r) => r.diagrams), ...s.others]);
  if (!all.length) return { text: "", work: false };
  const due = all.filter((d) => { const x = prog?.[d.id]; const r = ruleOf.get(d.id); return x && Date.parse(x.due) <= now && (!r || prog?.[r.key]) && playable(d); }).length;
  const fixing = rules.filter((r) => prog?.[r.key] && r.diagrams.filter((x) => prog?.[x.id]).length < FIX && r.diagrams.some((x) => !prog?.[x.id] && playable(x)));
  const next = freshToday(sections, prog, now) < pace ? rules.find((r) => !prog?.[r.key]) : undefined;
  if (!rules.some((r) => prog?.[r.key]) && next) return { text: `On commence par la première idée du livre : « ${nameOf(next)} ».`, work: true };
  const parts = [
    due ? `${due} position${due > 1 ? "s" : ""} à revoir` : "",
    fixing.length ? `d'autres exemples de « ${nameOf(fixing[0]!)} »${fixing.length > 1 ? ` et de ${fixing.length - 1} autre${fixing.length > 2 ? "s" : ""} idée${fixing.length > 2 ? "s" : ""}` : ""} pour ${fixing.length > 1 ? "les" : "la"} fixer` : "",
    next ? `une idée nouvelle, « ${nameOf(next)} »` : "",
  ].filter(Boolean);
  if (parts.length) return { text: `Aujourd'hui : ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, puis ${parts.at(-1)}` : parts[0]}.`, work: true };
  return { text: "Tout est à jour. Tu peux t'arrêter là, ou renforcer ce qui est encore fragile.", work: !!coachNext(sections, prog, now, newMemory(), pace) };
}
