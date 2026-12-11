import type { Color } from "@chessarena/shared";
import { dayOf, mistakesOf, type MistakeCard, type RepertoireDoc } from "./repertoire";
import { tacticsOf, type TacticCard } from "./tactics";

/** Une ligne de fichier à revoir pendant la séance (même forme que LineDrill). */
export interface PlanLine { key: string; rep: string; name: string; moves: string; note: string; side: Color }

/** Raté hier (ou plus tôt aujourd'hui) : dernière révision ratée datée d'hier ou d'aujourd'hui. */
export function failedSince(last: string | null | undefined, streak: number, now: Date): boolean {
  if (!last || streak > 0) return false;
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const d = dayOf(new Date(last));
  return d === dayOf(y) || d === dayOf(now);
}

/**
 * La séance du jour, calibrée sur tes erreurs de la veille : d'abord ce que tu as raté hier (erreurs de répertoire,
 * lignes ratées, positions de tactique), puis tout le reste à revoir aujourd'hui. Rien n'est limité : on s'arrête quand
 * on veut, tout est gardé.
 */
export function dailyPlan(doc: RepertoireDoc, files: ReadonlyArray<{ id: string; name: string; side: Color; lines: ReadonlyArray<{ moves: string; name: string; note: string }> }>, now = new Date()) {
  const t = now.getTime();
  const firstY = <T,>(xs: T[], y: (x: T) => boolean) => [...xs.filter(y), ...xs.filter((x) => !y(x))];
  const errors = firstY(files.flatMap((f) => mistakesOf(doc, f.id, now).due), (m: MistakeCard & { key: string }) => failedSince(m.last, m.streak, now));
  const lines: PlanLine[] = [];
  for (const f of files) for (const l of f.lines) {
    const key = `${f.id}:${l.moves}`;
    const d = doc.drills?.[key];
    if (d && Date.parse(d.due) <= t) lines.push({ key, rep: f.id, name: `${f.name} — ${l.name}`, moves: l.moves, note: l.note, side: f.side });
  }
  const yLine = (l: PlanLine) => { const d = doc.drills?.[l.key]; return !!d && d.fail > 0 && failedSince(d.last, d.streak, now); };
  const tactics = firstY(tacticsOf(doc, t).due, (c: TacticCard & { key: string }) => failedSince(c.seen, c.streak, now));
  return {
    errors, lines: firstY(lines, yLine), tactics,
    fromYesterday: { errors: errors.filter((m) => failedSince(m.last, m.streak, now)).length, lines: lines.filter(yLine).length, tactics: tactics.filter((c) => failedSince(c.seen, c.streak, now)).length },
  };
}
