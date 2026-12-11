"use client";
import { useEffect, useState } from "react";
import { Logo } from "../../components/Logo";
import { START_NEW_KEY, StartList, useStart } from "../../components/StartGuide";
import { useMe } from "../../hooks/useMe";
import type { StartGoal } from "../../lib/settings";
import { GOALS } from "../../lib/start";

/**
 * Juste après l'inscription : une seule question (ce qui t'amène), puis ton plan « Bien démarrer » et l'étape
 * suivante en un bouton. On peut passer à tout moment : la liste reste accessible depuis l'en-tête.
 */
export default function Welcome() {
  const me = useMe();
  const s = useStart();
  const [picked, setPicked] = useState<StartGoal | null>(null);
  useEffect(() => { try { localStorage.setItem(START_NEW_KEY, "1"); } catch { /* rien */ } }, []);
  const choose = (g: StartGoal) => { s.setGoal(g); setPicked(g); s.refresh(true); window.scrollTo({ top: 0 }); };
  const skip = () => { if (!s.goal || !picked) s.setGoal(s.goal ?? "jouer"); window.location.href = "/play"; };
  const step = picked ? 2 : 1;
  const goal = GOALS.find((g) => g.id === picked);
  return (
    <main className="arena-app flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-2xl items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <span className="font-display text-lg font-bold"><Logo /></span>
        <span className="flex items-center gap-3">
          <span className="flex gap-1.5" aria-label={`Étape ${step} sur 2`}>{[1, 2].map((i) => <span key={i} className={`h-1.5 w-6 rounded-full ${i <= step ? "bg-neon" : "bg-surface-2"}`} />)}</span>
          <button type="button" onClick={skip} className="text-sm text-muted hover:text-text">Passer</button>
        </span>
      </header>
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6">
        {step === 1 ? (
          <>
            <div>
              <h1 className="font-display text-2xl font-bold leading-tight sm:text-3xl">Bienvenue{me ? `, ${me.userId}` : ""} 👋</h1>
              <p className="mt-1 text-muted">Qu&apos;est-ce qui t&apos;amène ? Tu pourras tout faire, c&apos;est juste pour te montrer le bon chemin.</p>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {GOALS.map((g) => (
                <button key={g.id} type="button" onClick={() => choose(g.id)}
                  className="panel group flex items-start gap-3 p-4 text-left transition hover:border-neon/60 hover:bg-neon/5 focus-visible:border-neon/60">
                  <span aria-hidden className="text-3xl leading-none">{g.icon}</span>
                  <span className="min-w-0 flex-1"><b className="block text-base group-hover:text-neon">{g.title}</b><span className="mt-0.5 block text-sm text-muted">{g.desc}</span></span>
                  <span aria-hidden className="self-center text-muted group-hover:text-neon">→</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="text-sm text-muted">{goal?.icon} {goal?.title} · <button type="button" onClick={() => setPicked(null)} className="text-neon hover:underline">changer</button></p>
              <h1 className="mt-1 font-display text-2xl font-bold leading-tight sm:text-3xl">Ton plan pour bien démarrer</h1>
              <p className="mt-1 text-muted">Chaque étape se coche toute seule dès que tu l&apos;as faite. Tu retrouves cette liste en haut de chaque page (🚀).</p>
            </div>
            {s.progress ? <StartList progress={s.progress} /> : <p className="text-sm text-muted" role="status">Préparation de ton plan…</p>}
            {s.progress?.next && (
              <div className="flex flex-wrap gap-2">
                {s.progress.next.id === "install" ? null : <a href={s.progress.next.href} className="neon-btn rounded-xl px-5 py-3 text-base font-semibold">{s.progress.next.title} →</a>}
                <a href="/play" className="rounded-xl border border-line px-4 py-3 text-sm font-semibold text-muted hover:text-text">Plus tard, aller à l&apos;accueil</a>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
