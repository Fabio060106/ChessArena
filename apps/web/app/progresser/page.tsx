"use client";
import { useEffect, useMemo, useState } from "react";
import type { BasesDoc, Color } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { DemoDrill } from "../../components/DemoDrill";
import { Logo } from "../../components/Logo";
import { asBases } from "../../lib/bases";
import { getJson } from "../../lib/fetchRetry";
import { filesOf } from "../../lib/files";
import { dailyBookSteps } from "../../lib/bookCourse";
import { asDoc, streakOf, type RepertoireDoc } from "../../lib/repertoire";
import { dailyPlan } from "../../lib/session";

const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/**
 * Le pôle « Progresser » : un seul bouton, la séance du jour, qui pioche dans tes trois outils (tes ouvertures,
 * tes erreurs de partie, tes livres). Les outils restent accessibles un par un juste dessous.
 * Sans compte, la même page présente l'entraînement et le fait essayer sur l'échiquier.
 */
export default function ProgresserPage() {
  const [me, setMe] = useState<{ userId: string } | null | undefined>(undefined);
  useEffect(() => { fetch("/api/session", { cache: "no-store" }).then(async (r) => setMe(r.ok ? ((await r.json()) as { userId: string }) : null)).catch(() => setMe(null)); }, []);
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [bases, setBases] = useState<BasesDoc | null>(null);
  const [wait, setWait] = useState<string | null>(null);
  useEffect(() => {
    if (!me) return;
    const w = () => setWait("Le serveur se réveille (jusqu'à une minute)…");
    void Promise.all([getJson<{ data: unknown }>("/api/bases", w), getJson<{ data: unknown }>("/api/repertoire", w)]).then(([b, r]) => {
      setWait(null);
      if (b.ok) setBases(asBases(b.data.data));
      if (r.ok) setDoc(asDoc(r.data.data));
    });
  }, [me]);
  const files = useMemo(() => (bases ? filesOf(bases) : []), [bases]);
  const today = useMemo(() => {
    if (!doc) return null;
    const p = dailyPlan(doc, files.map((f) => ({ id: f.course.id, name: f.base.name, side: f.base.side as Color, lines: f.lines })));
    const books = dailyBookSteps(doc.books, doc.diagrams, doc.dprog, Date.now(), 10);
    return { lines: p.lines.length + p.errors.length, tactics: p.tactics.length, books: books.length };
  }, [doc, files]);
  if (me === undefined) return null;
  if (me === null) return <Visitor />;
  const total = today ? today.lines + today.tactics + today.books : 0;
  const streak = streakOf(doc);
  const diagrams = Object.keys(doc?.diagrams ?? {}).length;

  const tools = [
    { href: "/repertoire", icon: "📖", title: "Mes ouvertures", text: "Tes fichiers ChessBase, Lichess ou PGN, sus par cœur ligne après ligne.", due: today?.lines ?? 0, unit: "ligne", empty: files.length ? null : "Importe ton premier fichier" },
    { href: "/tactique", icon: "🎯", title: "Mes erreurs", text: "Les positions où tu as fauté dans tes parties, à retrouver jusqu'au bon réflexe.", due: today?.tactics ?? 0, unit: "position", empty: null },
    { href: "/bibliotheque", icon: "📚", title: "Mes livres", text: "Ton livre devient un cours : ses propriétés en français, ses diagrammes à rejouer de mémoire.", due: today?.books ?? 0, unit: "étape", empty: diagrams ? null : "Ajoute ton premier livre" },
  ];

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Progresser" active="/progresser" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-3 sm:px-5">
        <section className="panel relative overflow-hidden p-4 sm:p-5" aria-label="Ma séance du jour">
          <div className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-neon/15 blur-3xl" />
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Progresser</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-muted">Une séance par jour, quelques minutes : tes ouvertures, tes erreurs de partie et tes livres, au bon moment pour ne plus les oublier.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a href="/repertoire/seance" className="neon-btn flex flex-col rounded-xl px-6 py-3">
              <span className="text-lg font-semibold">▶ Ma séance du jour</span>
              <span className="text-xs opacity-80">{!today ? wait ?? "Préparation…" : total ? [today.lines ? plural(today.lines, "ligne") : "", today.tactics ? plural(today.tactics, "position") : "", today.books ? plural(today.books, "diagramme") : ""].filter(Boolean).join(" · ") : "Rien à revoir : apprends du nouveau"}</span>
            </a>
            {streak.days > 0 && <span className="text-sm text-muted">🔥 <b className="text-text">{plural(streak.days, "jour")}</b> d&apos;affilée{streak.today ? " · fait aujourd'hui ✓" : ""}</span>}
          </div>
        </section>

        <section className="grid gap-3 md:grid-cols-3" aria-label="Mes outils">
          {tools.map((t) => (
            <a key={t.href} href={t.href} className="panel flex flex-col gap-2 p-4 transition hover:border-neon/50">
              <span className="flex items-center justify-between gap-2">
                <span className="font-display text-lg font-semibold"><span aria-hidden className="mr-1.5">{t.icon}</span>{t.title}</span>
                {t.due > 0 && <span className="tabular rounded-full bg-neon/15 px-2 py-0.5 text-xs font-semibold text-neon">{plural(t.due, t.unit)}</span>}
              </span>
              <span className="text-sm text-muted">{t.text}</span>
              {t.empty && <span className="text-sm font-semibold text-neon">{t.empty} →</span>}
            </a>
          ))}
        </section>
        <a href="/progresser/sparring" className="panel flex items-center gap-3 p-3 text-sm hover:border-neon/50">
          <span aria-hidden className="text-xl">♟</span>
          <span className="min-w-0 flex-1"><b className="block">Sparring : un adversaire à ton niveau</b><span className="text-xs text-muted">1200 à 2200, l&apos;intuition humaine de Leela ou la défense parfaite, depuis le début ou ta position.</span></span>
          <span className="font-semibold text-neon">Jouer →</span>
        </a>
        <a href="/progresser/vision" className="panel flex items-center gap-3 p-3 text-sm hover:border-neon/50">
          <span aria-hidden className="text-xl">👁</span>
          <span className="min-w-0 flex-1"><b className="block">Vision : coordonnées, à l&apos;aveugle, cavalier</b><span className="text-xs text-muted">Trois exercices d&apos;une minute pour voir l&apos;échiquier dans ta tête. Parfait en échauffement.</span></span>
          <span className="font-semibold text-neon">Jouer →</span>
        </a>
        <a href="/analyse" className="panel flex items-center gap-3 p-3 text-sm hover:border-neon/50">
          <span aria-hidden className="text-xl">🔍</span>
          <span className="min-w-0 flex-1"><b className="block">Analyser une position</b><span className="text-xs text-muted">Un échiquier libre avec Stockfish : une position, un FEN ou une partie en PGN.</span></span>
          <span className="font-semibold text-neon">Ouvrir →</span>
        </a>
      </div>
    </main>
  );
}

/** Visiteur sans compte : ce que fait l'entraînement, un essai sur l'échiquier, l'inscription. */
function Visitor() {
  const join = "/?next=%2Fprogresser";
  return (
    <main className="arena-app pb-20">
      <header className="mx-auto flex h-14 max-w-[1240px] items-center gap-3 px-4">
        <a href="/" className="font-display text-lg font-bold tracking-tight"><Logo /></a>
        <span className="ml-auto flex items-center gap-2">
          <a href={join} className="whitespace-nowrap rounded-lg px-2 py-1.5 text-sm text-muted hover:text-text sm:px-3">Se connecter</a>
          <a href={join} className="neon-btn whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold">Créer un compte</a>
        </span>
      </header>
      <div className="mx-auto flex max-w-[1240px] flex-col gap-10 px-4 pt-6 sm:px-6">
        <section className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_460px]">
          <div className="flex min-w-0 flex-col gap-5">
            <p className="text-xs font-semibold uppercase tracking-[.16em] text-neon">Progresser avec ChessAurum</p>
            <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">Ce que tu travailles,<br />tu ne l&apos;oublies plus.</h1>
            <p className="max-w-[56ch] text-base text-muted">Une séance par jour : tes ouvertures (tes fichiers ChessBase ou Lichess), les positions où tu as fauté dans tes parties, et les diagrammes de tes livres, chacun revu au bon moment.</p>
            <a href={join} className="neon-btn w-fit rounded-xl px-5 py-3 font-semibold">Commencer gratuitement</a>
          </div>
          <div className="panel flex min-w-0 flex-col gap-2 p-4">
            <p className="flex items-baseline justify-between gap-2 text-sm"><b>Essaie : une ligne de Najdorf</b><span className="text-xs text-muted">tu as les Blancs</span></p>
            <DemoDrill />
          </div>
        </section>
        <section className="grid gap-3 md:grid-cols-3" aria-label="Les trois outils">
          {[
            ["📖", "Mes ouvertures", "Toutes les variantes de tes fichiers, rejouées de mémoire, en commençant par celles ratées la veille."],
            ["🎯", "Mes erreurs", "Stockfish relit tes parties : chaque faute devient une position à retrouver."],
            ["📚", "Mes livres", "Les diagrammes de tes livres deviennent des exercices, vérifiés par les tables de finales."],
          ].map(([i, t, x]) => (
            <div key={t} className="panel flex flex-col gap-1 p-5">
              <span className="text-2xl" aria-hidden>{i}</span>
              <b className="font-display text-lg">{t}</b>
              <span className="text-sm text-muted">{x}</span>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
