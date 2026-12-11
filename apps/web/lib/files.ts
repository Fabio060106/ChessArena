import type { BasesDoc, UserBase } from "@chessarena/shared";
import { baseToCourse } from "./bases";
import { courseLines, type Course, type CourseLine } from "./course";

/** Le coup où s'arrêtent les lignes des fichiers (réglage « S'arrêter au coup », 20 par défaut, 0 = jusqu'au bout). */
export function fileCap(): number {
  try { const v = localStorage.getItem("arena.fileCap"); if (v !== null && !Number.isNaN(Number(v))) return Number(v); } catch { /* rien */ }
  return 20;
}

export interface FileLines { base: UserBase; course: Course; lines: CourseLine[] }

/** Chaque fichier devient un cours ; ses lignes s'arrêtent au coup choisi, comme dans le fichier. */
export function filesOf(bases: BasesDoc, cap = fileCap()): FileLines[] {
  return bases.bases.map((b) => {
    const course = baseToCourse(b);
    const maxPly = cap > 0 ? (b.side === "w" ? 2 * cap - 1 : 2 * cap) : undefined;
    return { base: b, course, lines: courseLines(course, 4, maxPly) };
  });
}

export interface TestItem { courseId: string; before: string[]; expected: string[]; line: string }

/**
 * Le test éclair : des positions tirées au hasard dans tes fichiers, où c'est à toi de jouer. Tous les coups de ton
 * fichier dans la position sont acceptés. `seenOnly` : seulement les lignes déjà travaillées. On saute ton premier coup
 * (trop facile).
 */
export function testPositions(files: ReadonlyArray<{ id: string; side: "w" | "b"; lines: ReadonlyArray<{ moves: string }> }>, seen: (lineKey: string) => boolean, opts: { seenOnly: boolean; n: number; rand?: () => number }): { items: TestItem[]; pool: number } {
  const rand = opts.rand ?? Math.random;
  const all = new Map<string, TestItem>();
  const ok = new Set<string>();
  for (const f of files) for (const l of f.lines) {
    const moves = l.moves.split(" ").filter(Boolean);
    const line = `${f.id}:${l.moves}`;
    const use = !opts.seenOnly || seen(line);
    for (let i = f.side === "w" ? 2 : 3; i < moves.length; i += 2) {
      const before = moves.slice(0, i);
      const key = `${f.id}|${before.join(" ")}`;
      const cur = all.get(key);
      if (cur) { if (!cur.expected.includes(moves[i]!)) cur.expected.push(moves[i]!); }
      else all.set(key, { courseId: f.id, before, expected: [moves[i]!], line });
      if (use) ok.add(key);
    }
  }
  const pool = [...ok].map((k) => all.get(k)!);
  // mélange (Fisher-Yates) puis on prend les n premières
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  return { items: pool.slice(0, opts.n), pool: pool.length };
}

/**
 * Le fichier où apprendre de nouvelles lignes : celui que tu travailles en ce moment (le plus récemment révisé) s'il
 * lui reste des lignes jamais vues, sinon le premier fichier qui en a.
 */
export function nextToLearn<F extends { course: { id: string }; lines: ReadonlyArray<{ moves: string }> }>(files: readonly F[], drills: Readonly<Record<string, { last: string | null }>>): { file: F; fresh: number } | null {
  let best: { file: F; fresh: number; last: number } | null = null;
  for (const f of files) {
    let fresh = 0, last = 0;
    for (const l of f.lines) { const d = drills[`${f.course.id}:${l.moves}`]; if (!d) fresh++; else if (d.last) last = Math.max(last, Date.parse(d.last)); }
    if (!fresh) continue;
    if (!best || last > best.last) best = { file: f, fresh, last };
  }
  return best ? { file: best.file, fresh: best.fresh } : null;
}
