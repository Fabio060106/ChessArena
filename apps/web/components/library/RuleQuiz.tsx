"use client";
import { useContext, useEffect, useRef, useState } from "react";
import { CoachBar, CoachNote, SessionStep, typing } from "../FocusShell";
import { StaticBoard } from "../StaticBoard";
import { sound } from "../../lib/sound";
import { ruleTitle } from "../../lib/bookCourse";

/** une propriété en une ligne pour le choix : son nom et sa première phrase (la règle entière vient après la réponse) */
export function ruleBrief(rule: string): { title: string | null; text: string } {
  const { title, body } = ruleTitle(rule);
  const m = body.match(/^.*?[.;!?](?=\s|$)/);
  const first = m ? m[0] : body;
  return { title, text: first.length < body.trim().length - 1 ? `${first.replace(/[.;]$/, "")} …` : body };
}

/**
 * La règle du livre, à savoir par cœur. Avec d'autres règles du même livre : « quelle règle s'applique ici ? »
 * (choix multiple, 1 à 4 au clavier). Seule règle du livre : carte à retourner, puis « je savais » / « à revoir ».
 */
export function RuleQuiz({ fen, title, rule, choices, onResult, onDone, onNext }: {
  fen: string; title: string; rule: string; choices: string[];
  onResult: (ok: boolean) => void; onDone: () => void; onNext?: () => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [shown, setShown] = useState(false);
  const graded = useRef(false);
  const mcq = choices.length >= 2;
  const grade = (ok: boolean) => { if (graded.current) return; graded.current = true; onResult(ok); sound.play(ok ? "right" : "wrong"); };
  const pick = (i: number) => { if (picked !== null) return; setPicked(i); grade(choices[i] === rule); };
  const done = mcq ? picked !== null : graded.current;
  const [, force] = useState(0);
  const selfGrade = (ok: boolean) => { grade(ok); force((n) => n + 1); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") { e.preventDefault(); onDone(); return; }
      if (mcq && picked === null && /^[1-4]$/.test(e.key) && Number(e.key) <= choices.length) { e.preventDefault(); pick(Number(e.key) - 1); }
      else if (!mcq && !shown && (e.key === " " || e.key === "Enter")) { e.preventDefault(); setShown(true); }
      else if (done && e.key === "Enter") { e.preventDefault(); (onNext ?? onDone)(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const orient = fen.split(" ")[1] === "b" ? "b" : "w";
  const ok = mcq ? picked !== null && choices[picked] === rule : null;
  const coach = useContext(CoachNote);
  const session = useContext(SessionStep);
  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-ink text-text" role="dialog" aria-label={`Règle : ${title}`}>
      <div className="flex h-11 shrink-0 items-center gap-3 px-3 pt-[env(safe-area-inset-top)]">
        <button type="button" onClick={onDone} aria-label="Quitter" title="Quitter (Échap)" className="grid size-8 place-items-center rounded-lg text-lg text-muted hover:bg-surface-2 hover:text-text">✕</button>
        {session && <span className="tabular shrink-0 rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted" title="Étape de la séance">{session}</span>}
        <p className="min-w-0 truncate text-sm font-semibold">{title}</p>
      </div>
      {coach ? <CoachBar>{coach}</CoachBar> : null}
      <div className="flex min-h-0 flex-1 flex-col items-center gap-4 overflow-y-auto px-3 pb-4 lg:flex-row lg:items-start lg:justify-center">
        <div className="w-full max-w-[min(100%,calc(100dvh_-_260px))] shrink-0 lg:w-[min(48vw,calc(100dvh_-_120px))] lg:max-w-none">
          <StaticBoard fen={fen} orientation={orient} label={title} />
          <p className="mt-1 text-center text-xs text-muted">{orient === "w" ? "Les Blancs jouent" : "Les Noirs jouent"}</p>
        </div>
        <section className="flex w-full max-w-lg flex-col gap-3" aria-label="La règle">
          <p className="font-display text-lg font-semibold">{mcq ? "Quelle règle du livre s'applique ici ?" : "La règle à retenir"}</p>
          {mcq ? (
            <ol className="flex flex-col gap-2">
              {choices.map((c, i) => {
                const right = c === rule;
                const state = picked === null ? "hover:border-neon/60" : right ? "border-win bg-win/10" : picked === i ? "border-danger bg-danger/10" : "opacity-50";
                return (
                  <li key={i}>
                    <button type="button" onClick={() => pick(i)} disabled={picked !== null}
                      className={`flex w-full gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-3 text-left text-sm ${state}`}>
                      <span className="tabular shrink-0 font-semibold text-muted">{i + 1}</span><span className="min-w-0">{(() => { const b = ruleBrief(c); return <>{b.title && <b className="font-semibold">{b.title} · </b>}{b.text}</>; })()}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : !shown ? (
            <button type="button" onClick={() => setShown(true)} className="neon-btn self-start rounded-lg px-4 py-2 font-semibold">Retourner la carte</button>
          ) : (
            <>
              <p className="rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 font-semibold">{rule}</p>
              {!graded.current && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => selfGrade(true)} className="rounded-lg bg-win/15 px-4 py-2 font-semibold text-win">Je savais</button>
                  <button type="button" onClick={() => selfGrade(false)} className="rounded-lg bg-danger/10 px-4 py-2 font-semibold text-danger">À revoir</button>
                </div>
              )}
            </>
          )}
          {mcq && picked !== null && <p className="rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm leading-relaxed">{rule}</p>}
          {done && (
            <div className="flex flex-wrap items-center gap-3">
              <span className={`text-sm font-semibold ${ok === false ? "text-danger" : "text-win"}`}>{ok === false ? "✗ C'était la règle en vert" : "✓ Règle retenue"}</span>
              <button type="button" onClick={onNext ?? onDone} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">{onNext ? "Suivante ▶" : "Retour"}</button>
            </div>
          )}
          <p className="text-xs text-muted pointer-coarse:hidden">{mcq ? "Touches 1 à 4 pour répondre, Entrée pour continuer." : "Espace pour retourner, Entrée pour continuer."}</p>
        </section>
      </div>
    </div>
  );
}
