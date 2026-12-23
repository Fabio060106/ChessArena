"use client";
import { useEffect, useState } from "react";
import { StaticBoard } from "../StaticBoard";
import { DiagramPlayer } from "./DiagramPlayer";
import { ExposeViewer } from "./Expose";
import { CoachBar, typing } from "../FocusShell";
import { ruleKey, type CourseRule, type Step } from "../../lib/bookCourse";
import { lineOf, type Diagram } from "../../lib/library";
import type { CardProgress } from "../../lib/finales";

const where = (d: Diagram) => [d.chapter, d.page ? `p. ${d.page}` : "", d.label].filter(Boolean).join(" · ");

/**
 * La séance « Étudier » d'un livre, étape par étape : une propriété nouvelle se lit, l'exposé de son diagramme se
 * regarde puis se rejoue de mémoire, et ce qui est à revoir revient (rejouer, reconnaître la propriété, forge).
 */
export function BookStudy({ steps, bookTitle, diagramsOf, prog, onRecord, onExit }: {
  steps: Step[];
  bookTitle: (book: string) => string;
  /** les diagrammes d'un livre, pour les choix de « quelle règle ? » */
  diagramsOf: (book: string) => Diagram[];
  prog: Record<string, CardProgress> | undefined;
  onRecord: (key: string, ok: boolean) => void;
  /** fin ou abandon : le nombre d'étapes faites */
  onExit: (done: number) => void;
}) {
  const [i, setI] = useState(0);
  const [training, setTraining] = useState(false);
  const step = steps[i];
  const next = () => { setTraining(false); if (i + 1 < steps.length) setI(i + 1); else onExit(steps.length); };
  const quit = () => onExit(i);
  if (!step) return null;
  const progress = `${i + 1} / ${steps.length}`;

  if (step.kind === "intro") return <RuleIntro key={`i-${i}`} rule={step.rule} book={bookTitle(step.rule.main.book)} progress={progress}
    then={steps[i + 1]?.kind === "learn" ? "Voir l'exposé" : steps[i + 1] ? "Continuer" : "Terminer"}
    onOk={() => { onRecord(step.rule.key, true); next(); }} onQuit={quit} />;

  const d = step.diagram;
  const title = [bookTitle(d.book), where(d)].filter(Boolean).join(" · ");
  // pour « quelle règle ? » : seulement les propriétés déjà présentées (sinon on devinerait au hasard)
  const others = diagramsOf(d.book).filter((x) => x.id === d.id || (x.rule && prog?.[ruleKey(x.book, x.rule.trim())]));
  if (step.kind === "learn" && !training) {
    const tree = lineOf(d);
    if (tree) return <ExposeViewer key={`v-${i}`} fen={d.fen} tree={tree} title={`${progress} · ${title}`} diagram={d} onDone={quit} onTrain={() => setTraining(true)} />;
  }
  const game = step.kind === "learn" ? "line" : step.game;
  return <DiagramPlayer key={`p-${i}`} diagram={d} bookTitle={bookTitle(d.book)} game={game} others={others.length >= 4 ? others : diagramsOf(d.book)}
    onResult={(ok) => onRecord(d.id, ok)} onDone={quit} onNext={next} />;
}

/** Une propriété nouvelle : on la lit avec le diagramme qui la montre, avant de rejouer son exposé. */
export function RuleIntro({ rule, book, progress, then, onOk, onQuit, coach }: { rule: CourseRule; book: string; progress: string; then: string; onOk: () => void; onQuit: () => void; coach?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOk(); }
      else if (e.key === "Escape") { e.preventDefault(); onQuit(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const d = rule.main;
  const orient = d.fen.split(" ")[1] === "b" ? "b" : "w";
  const others = rule.diagrams.filter((x) => x !== d);
  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-ink text-text" role="dialog" aria-label={`Propriété ${rule.n}`}>
      <div className="flex h-11 shrink-0 items-center gap-3 px-3 pt-[env(safe-area-inset-top)]">
        <button type="button" onClick={onQuit} aria-label="Quitter" title="Quitter (Échap)" className="grid size-8 place-items-center rounded-lg text-lg text-muted hover:bg-surface-2 hover:text-text">✕</button>
        <p className="min-w-0 truncate text-sm font-semibold">{[progress, book, rule.chapter].filter(Boolean).join(" · ")}</p>
      </div>
      {coach ? <CoachBar>{coach}</CoachBar> : null}
      <div className="flex min-h-0 flex-1 flex-col items-center gap-5 overflow-y-auto px-3 pb-6 lg:flex-row lg:items-start lg:justify-center lg:pt-4">
        <section className="order-1 flex w-full max-w-lg flex-col gap-3 lg:order-2" aria-label="La propriété">
          <p className="text-xs font-semibold uppercase tracking-[.14em] text-gold">Nouvelle propriété</p>
          <h1 className="font-display text-2xl font-bold leading-tight sm:text-3xl">Propriété {rule.n}{rule.title ? <> · {rule.title}</> : null}</h1>
          <p className="rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-base leading-relaxed sm:text-lg">{rule.body}</p>
          <p className="text-sm text-muted">
            Illustrée par le diagramme {d.label?.split(" · ")[0] ?? (d.page ? `de la page ${d.page}` : "ci-contre")}{others.length ? ` et ${others.length} autre${others.length > 1 ? "s" : ""} (${others.map((x) => x.label?.split(" · ")[0] ?? `p. ${x.page ?? "?"}`).join(", ")})` : ""}.
            Tu la reconnaîtras ensuite dans les positions du livre.
          </p>
          <button type="button" onClick={onOk} className="neon-btn self-start rounded-xl px-5 py-2.5 font-semibold">Compris · {then} ▶</button>
        </section>
        <div className="order-2 w-full max-w-[min(100%,calc(100dvh_-_320px))] shrink-0 lg:order-1 lg:w-[min(42vw,calc(100dvh_-_120px))] lg:max-w-none">
          <StaticBoard fen={d.fen} orientation={orient} label={d.label ?? "Diagramme"} />
          <p className="mt-1 text-center text-xs text-muted">{d.label?.split(" · ")[0] ?? ""}{d.label ? " · " : ""}{orient === "w" ? "les Blancs jouent" : "les Noirs jouent"}</p>
        </div>
      </div>
    </div>
  );
}
