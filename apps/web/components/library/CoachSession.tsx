"use client";
import { useRef, useState } from "react";
import { CoachNote, SessionStep } from "../FocusShell";
import { DiagramPlayer } from "./DiagramPlayer";
import { RuleIntro } from "./BookStudy";
import { ruleKey, type CourseSection } from "../../lib/bookCourse";
import { coachNext, coachReact, freshToday, FRESH_PER_DAY, newMemory, shown, type CoachMemory, type CoachStep } from "../../lib/coach";
import type { Diagram } from "../../lib/library";
import type { CardProgress } from "../../lib/finales";

const where = (d: Diagram) => [d.chapter, d.page ? `p. ${d.page}` : "", d.label].filter(Boolean).join(" · ");
const DAY = 86_400_000;

/**
 * Une séance avec le coach : il choisit chaque étape (voir lib/coach), dit pourquoi au-dessus de l'échiquier, réagit
 * à la réponse, et fait le bilan quand on s'arrête. Pas de compteur d'étapes : on travaille tant qu'on veut.
 */
export function CoachSession({ sections, bookTitle, diagramsOf, prog, onRecord, onExit, pace = FRESH_PER_DAY }: {
  /** idées nouvelles par jour */
  pace?: number;
  sections: readonly CourseSection[];
  bookTitle: string;
  diagramsOf: () => Diagram[];
  prog: Record<string, CardProgress> | undefined;
  onRecord: (key: string, ok: boolean) => void;
  onExit: () => void;
}) {
  const [mem, setMem] = useState<CoachMemory>(newMemory);
  const [cur, setCur] = useState<CoachStep | null>(() => coachNext(sections, prog, Date.now(), newMemory(), pace));
  const [queue, setQueue] = useState<CoachStep[]>(() => cur?.then ?? []);
  const [react, setReact] = useState<string | null>(null);
  const [ended, setEnded] = useState<"done" | "pause" | null>(cur ? null : "done");
  const answered = useRef(false);
  const [n, setN] = useState(0);

  const advance = (m: CoachMemory) => {
    setReact(null); answered.current = false; setN((x) => x + 1);
    if (queue.length) { setCur(queue[0]!); setQueue(queue.slice(1)); return; }
    const next = coachNext(sections, prog, Date.now(), m, pace);
    if (next) { setCur(next); setQueue(next.then ?? []); } else setEnded("done");
  };

  if (ended || !cur) {
    return <Debrief sections={sections} prog={prog} mem={mem} pace={pace} paused={ended === "pause" && !!cur} onResume={() => setEnded(null)} onClose={onExit} />;
  }

  const step = cur.step;
  if (step.kind === "intro") {
    return <RuleIntro key={`i-${n}`} rule={step.rule} book={bookTitle} progress="" coach={cur.why}
      then={queue[0]?.step.kind === "learn" ? "Comprendre l'exposé" : "Continuer"}
      onOk={() => { onRecord(step.rule.key, true); const m = { ...mem, fresh: mem.fresh + 1, done: [...mem.done, { id: step.rule.key, ok: null }] }; setMem(m); advance(m); }}
      onQuit={() => setEnded("pause")} />;
  }

  const real = step.diagram;
  const d = shown(real, cur.mirror);
  const title = [bookTitle, where(d)].filter(Boolean).join(" · ");
  const rule = sections.flatMap((s) => s.rules).find((r) => r.diagrams.some((x) => x.id === real.id));
  const record = (ok: boolean) => {
    if (answered.current) return;
    answered.current = true;
    setReact(coachReact(prog?.[real.id], ok, rule));
    onRecord(real.id, ok);
    setMem((m) => ({ ...m, done: [...m.done, { id: real.id, ok }] }));
  };
  const next = () => advance(answered.current ? mem : { ...mem, done: [...mem.done, { id: real.id, ok: null }] });
  const note = react ?? cur.why;
  // s'arrêter après avoir répondu : à la reprise, on passe à la suite
  const pause = () => { if (answered.current) advance(mem); setEnded((e) => (e === "done" ? "done" : "pause")); };

  const game = step.kind === "learn" ? "learn" : step.game;
  // pour « quelle règle ? » : seulement les idées déjà présentées
  const book = diagramsOf();
  const others = book.filter((x) => x.id === real.id || (x.rule && prog?.[ruleKey(x.book, x.rule.trim())]));
  const worked = mem.done.filter((x) => x.ok !== null).length;
  const right = mem.done.filter((x) => x.ok).length;
  return (
    <CoachNote.Provider value={note}>
      <SessionStep.Provider value={worked ? `♔ ${right}/${worked} juste${right > 1 ? "s" : ""}` : "♔ Coach"}>
        <DiagramPlayer key={`p-${n}`} diagram={d} bookTitle={bookTitle} game={game} others={others.length >= 4 ? others : book}
          onResult={record} onDone={pause} onNext={next} />
      </SessionStep.Provider>
    </CoachNote.Provider>
  );
}

/** le bilan du coach : ce qui a été fait, ce qui revient, et la suite */
function Debrief({ sections, prog, mem, pace, paused, onResume, onClose }: {
  sections: readonly CourseSection[]; prog: Record<string, CardProgress> | undefined; mem: CoachMemory; pace: number; paused: boolean; onResume: () => void; onClose: () => void;
}) {
  const answers = mem.done.filter((x) => x.ok !== null);
  const ok = answers.filter((x) => x.ok).length;
  const failed = new Set(answers.filter((x) => !x.ok).map((x) => x.id));
  const fixed = [...failed].filter((id) => answers.filter((x) => x.id === id).at(-1)?.ok).length;
  const now = Date.now();
  const all = sections.flatMap((s) => [...s.rules.flatMap((r) => r.diagrams), ...s.others]);
  const tomorrow = all.filter((d) => { const p = prog?.[d.id]; return p && Date.parse(p.due) <= now + DAY; }).length;
  const enough = freshToday(sections, prog, now) >= pace;
  const lines: string[] = [];
  if (!answers.length && !mem.fresh) lines.push(paused ? "On n'a encore rien fait : reprends quand tu veux." : "Tout est à jour pour aujourd'hui. Reviens demain : ce que tu sais commence à s'oublier, c'est le bon moment pour le revoir.");
  else {
    lines.push(`${answers.length} position${answers.length > 1 ? "s" : ""} travaillée${answers.length > 1 ? "s" : ""}, ${ok} juste${ok > 1 ? "s" : ""}${mem.fresh ? `, et ${mem.fresh} idée${mem.fresh > 1 ? "s" : ""} nouvelle${mem.fresh > 1 ? "s" : ""}` : ""}.`);
    if (failed.size) lines.push(fixed === failed.size ? "Tes erreurs du jour sont déjà corrigées ; elles reviendront quand même demain pour vérifier." : "Ce que tu as raté revient demain en premier.");
    if (enough) lines.push(pace <= 3 ? "Trois idées nouvelles aujourd'hui : c'est le bon dosage pour bien les retenir. La suite demain." : `${pace} idées nouvelles aujourd'hui, ton rythme. Les révisions de demain diront si elles tiennent.`);
    if (!paused) lines.push(tomorrow ? `Demain : ${tomorrow} position${tomorrow > 1 ? "s" : ""} à revoir.` : "Rien de prévu demain : la mémoire travaille toute seule.");
  }
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-ink px-5 text-text" role="dialog" aria-label="Bilan de la séance">
      <p className="text-xs font-semibold uppercase tracking-[.14em] text-gold">♔ Le coach</p>
      <h1 className="font-display text-2xl font-bold">{paused ? "Pause" : "Séance terminée"}</h1>
      <div className="flex max-w-md flex-col gap-2 text-center text-base leading-relaxed">{lines.map((l) => <p key={l}>{l}</p>)}</div>
      <div className="flex gap-3">
        {paused && <button type="button" onClick={onResume} className="neon-btn rounded-xl px-5 py-2.5 font-semibold">Reprendre ▶</button>}
        <button type="button" onClick={onClose} className={paused ? "rounded-xl border border-line px-5 py-2.5" : "neon-btn rounded-xl px-5 py-2.5 font-semibold"}>{paused ? "J'arrête là" : "Fermer"}</button>
      </div>
    </div>
  );
}
