"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { BasesDoc, Color } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { BasesManager } from "../../components/BasesManager";
import { RepertoireTabs } from "../../components/RepertoireTabs";
import { ReminderToggle } from "../../components/ReminderToggle";
import { asBases } from "../../lib/bases";
import { FriendStreaks } from "../../components/FriendStreaks";
import { asDoc, goalOf, GOALS, LINE_MASTERED, progressOf, streakOf, type RepertoireDoc } from "../../lib/repertoire";
import { filesOf, nextToLearn } from "../../lib/files";
import { dailyPlan } from "../../lib/session";
import { getJson } from "../../lib/fetchRetry";
import { saveRepertoire } from "../../lib/repertoireSync";

/**
 * Le répertoire : l'outil de mémorisation. Le joueur importe ses fichiers (ChessBase, études Lichess, PGN), chacun se
 * range en Blancs ou en Noirs, et le site lui fait rejouer toutes les variantes jusqu'à les savoir par cœur, avec des
 * révisions chaque jour. (Les répertoires tout faits sont dans « Arme secrète ».)
 */
export default function RepertoirePage() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [bases, setBases] = useState<BasesDoc | null>(null);
  const [basesErr, setBasesErr] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [adding, setAdding] = useState<Color | boolean>(false);

  useEffect(() => {
    const back = () => router.replace(`/?next=${encodeURIComponent("/repertoire")}`);
    fetch("/api/session", { cache: "no-store" })
      .then(async (r) => (r.ok ? setMe(((await r.json()) as { userId: string }).userId) : back()))
      .catch(back);
  }, [router]);
  useEffect(() => {
    if (!me) return;
    // le serveur peut dormir : on réessaie, et on n'affiche jamais une liste vide par erreur (un import l'écraserait)
    setBasesErr(null);
    void getJson<{ data: unknown }>("/api/bases", () => setBasesErr("Le serveur se réveille, tes fichiers arrivent (jusqu'à une minute)…")).then((r) => {
      if (r.ok) { setBases(asBases(r.data.data)); setBasesErr(null); } else setBasesErr("fail");
    });
    void getJson<{ data: unknown }>("/api/repertoire").then((r) => { if (r.ok) setDoc(asDoc(r.data.data)); });
  }, [me, retry]);

  const status = basesErr === "fail" ? (
    <span className="flex flex-col items-start gap-2">
      <span>Impossible de charger tes fichiers pour l&apos;instant. Ils sont bien gardés dans ton compte.</span>
      <button type="button" onClick={() => setRetry((n) => n + 1)} className="neon-btn rounded-lg px-3 py-1.5 font-semibold text-text">Réessayer</button>
    </span>
  ) : basesErr;
  // ce qu'il y a à revoir aujourd'hui dans tes fichiers
  const todo = useMemo(() => {
    if (!doc || !bases) return null;
    return bases.bases.map((b) => { const p = progressOf(doc, `base-${b.id}`); return { b, due: p.due, err: p.mistakes }; }).filter((x) => x.due > 0 || x.err > 0).sort((a, b) => b.err - a.err || b.due - a.due);
  }, [doc, bases]);
  const started = !!doc && Object.keys(doc.drills ?? {}).some((k) => k.startsWith("base-"));
  // où tu en es sur tous tes fichiers (lignes maîtrisées)
  const mastery = useMemo(() => {
    if (!doc || !bases || !bases.bases.length) return null;
    let total = 0, mastered = 0;
    const files = filesOf(bases);
    for (const f of files) for (const l of f.lines) { total++; if ((doc.drills?.[`${f.course.id}:${l.moves}`]?.streak ?? 0) >= LINE_MASTERED) mastered++; }
    const plan = dailyPlan(doc, files.map((f) => ({ id: f.course.id, name: f.base.name, side: f.base.side as Color, lines: f.lines })));
    return { total, mastered, next: nextToLearn(files, doc.drills ?? {}), plan };
  }, [doc, bases]);
  const [goalOpen, setGoalOpen] = useState(false);
  // l'objectif s'enregistre sur la progression la plus récente (une séance a pu avoir lieu dans un autre onglet)
  const setGoal = (n: number) => {
    if (!doc) return;
    setDoc({ ...doc, goal: n }); setGoalOpen(false);
    void saveRepertoire({ ...doc, goal: n }, doc).then((r) => { if (r.ok) setDoc(r.saved); });
  };
  const empty = !!bases && bases.bases.length === 0;
  const steps = (
    <ol className="grid gap-2 text-sm sm:grid-cols-3">
      {[["1", "Importe", "tes fichiers ChessBase (.cbv, .cbh), tes études Lichess ou un PGN : chaque ouverture devient un fichier, rangé en Blancs ou en Noirs."], ["2", "Lis puis rejoue", "chaque ligne : tu la lis une fois, puis tu joues tes coups de mémoire sur un grand échiquier, l'adversaire répond tout seul."], ["3", "Reviens chaque jour", "le site te redemande chaque ligne au bon moment, et d'abord celles que tu as ratées, jusqu'à les savoir par cœur."]].map(([n, t, d]) => (
        <li key={n} className="flex gap-2 rounded-xl bg-surface-2/60 p-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-neon/15 text-xs font-bold text-neon">{n}</span><span><b>{t}</b> <span className="text-muted">{d}</span></span></li>
      ))}
    </ol>
  );

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Répertoire" active="/repertoire" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-3 sm:px-5">
        {bases && !empty && <RepertoireTabs active="files" />}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Ton répertoire</h1>
            <p className="text-sm text-muted">Tes fichiers ChessBase et Lichess, toutes les variantes à rejouer jusqu&apos;à les savoir par cœur.</p>
          </div>
          <button type="button" onClick={() => setAdding(true)} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">+ Importer un fichier</button>
        </div>
        {empty && bases && steps}
        {empty && <p className="text-sm text-muted">Pas de fichier sous la main ? <a href="/arme-secrete" className="font-semibold text-neon hover:underline">Entraîne-toi tout de suite sur un répertoire tout fait →</a></p>}

        {bases && !empty && (
          <section aria-label="Aujourd'hui" className="panel p-4">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-base font-semibold">Aujourd&apos;hui</h2>
              {doc && (() => { const st = streakOf(doc), g = goalOf(doc); return (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  {st.days > 0 && <span><b className="text-gold" title={st.today ? "Tu t'es entraîné aujourd'hui" : "Entraîne-toi aujourd'hui pour garder ta série"}>🔥 {st.days} jour{st.days > 1 ? "s" : ""} d&apos;affilée</b>{!st.today ? <span className="text-muted"> · à garder aujourd&apos;hui</span> : null}</span>}
                  <span className="relative flex items-center gap-2">
                    <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2" aria-hidden><span className={`block h-full rounded-full ${g.reached ? "bg-win" : "bg-neon"}`} style={{ width: `${Math.min(100, (100 * g.done) / g.goal)}%` }} /></span>
                    <button type="button" onClick={() => setGoalOpen((o) => !o)} aria-expanded={goalOpen} title="Changer ton objectif du jour" className={`text-xs ${g.reached ? "font-semibold text-win" : "text-muted hover:text-text"}`}>{g.reached ? `objectif atteint ✓ (${g.done})` : `objectif ${g.done}/${g.goal} lignes`} ✎</button>
                    {goalOpen && (
                      <span className="absolute left-0 top-full z-20 mt-1 flex items-center gap-1 sm:left-auto sm:right-0 rounded-lg border border-line bg-surface p-1.5 shadow-xl">
                        <span className="whitespace-nowrap px-1 text-[11px] text-muted">Lignes par jour :</span>
                        {GOALS.map((n) => <button key={n} type="button" onClick={() => setGoal(n)} aria-pressed={g.goal === n} className={`rounded-md px-2.5 py-1 text-xs font-semibold tabular ${g.goal === n ? "bg-neon/15 text-neon" : "text-muted hover:bg-surface-2 hover:text-text"}`}>{n}</button>)}
                      </span>
                    )}
                  </span>
                  <ReminderToggle doc={doc} onSaved={setDoc} />
                </div>
              ); })()}
            </div>
            {doc && me && (() => { const st = streakOf(doc); return <div className="-mt-1 mb-2"><FriendStreaks compact me={{ userId: me, streak: st.days, today: st.today }} /></div>; })()}
            {mastery && (() => {
              const p = mastery.plan, y = p.fromYesterday.errors + p.fromYesterday.lines + p.fromYesterday.tactics;
              const parts = [p.errors.length ? <b key="e" className="text-danger">{p.errors.length} erreur{p.errors.length > 1 ? "s" : ""}</b> : null, p.lines.length ? <b key="l">{p.lines.length} ligne{p.lines.length > 1 ? "s" : ""}</b> : null, p.tactics.length ? <b key="t">{p.tactics.length} position{p.tactics.length > 1 ? "s" : ""} de tactique</b> : null].filter(Boolean);
              if (!parts.length) return null;
              return (
                <a href="/repertoire/seance" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-neon/50 bg-neon/10 px-4 py-3 transition hover:bg-neon/15">
                  <span className="font-display text-lg font-bold text-neon">▶ Séance du jour</span>
                  <span className="text-sm">{y > 0 ? <>D&apos;abord <b className="text-gold">{y} raté{y > 1 ? "s" : ""} hier</b>, puis </> : null}{parts.map((x, i) => <span key={i}>{i ? (i === parts.length - 1 ? " et " : ", ") : ""}{x}</span>)} à revoir, en une seule séance</span>
                </a>
              );
            })()}
            {!todo ? <p className="text-sm text-muted">Chargement de ta progression…</p> : todo.length ? (
              <ul className="divide-y divide-line/60">
                {todo.slice(0, 8).map(({ b, due, err }) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 text-sm"><b className="block truncate sm:inline">{b.name}</b><span className="hidden text-muted sm:inline"> · </span>
                      {err > 0 && <b className="text-danger">✗ {err} erreur{err > 1 ? "s" : ""} à revoir</b>}{err > 0 && due > 0 ? <span className="text-muted"> · </span> : null}{due > 0 && <span>{due} ligne{due > 1 ? "s" : ""} à revoir</span>}</span>
                    {err > 0 && <a href={`/repertoire/cours/base-${b.id}#erreurs`} className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold text-danger hover:bg-danger/10">Erreurs</a>}
                    {due > 0 && <a href={`/repertoire/cours/base-${b.id}#seance`} className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-muted hover:border-neon/60 hover:text-text">Ce fichier</a>}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col gap-3">
                {started && <p className="text-sm"><b className="text-win">Rien à revoir aujourd&apos;hui ✓</b> <span className="text-muted">Tout ce que tu as appris est à jour.</span></p>}
                {mastery?.next ? (
                  <a href={`/repertoire/cours/${mastery.next.file.course.id}#seance`} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-neon/50 bg-neon/10 px-4 py-3 transition hover:bg-neon/15">
                    <span className="font-display text-lg font-bold text-neon">▶ {started ? "Apprendre de nouvelles lignes" : "Commencer"}</span>
                    <span className="text-sm"><b>{mastery.next.file.base.name}</b> <span className="text-muted">· {mastery.next.fresh} ligne{mastery.next.fresh > 1 ? "s" : ""} jamais vue{mastery.next.fresh > 1 ? "s" : ""}</span></span>
                  </a>
                ) : started ? null : <p className="text-sm text-muted">Ouvre un fichier pour commencer.</p>}
              </div>
            )}
            {mastery && started && (
              <a href="/repertoire/progres" className="mt-3 flex items-center gap-3 border-t border-line/60 pt-3 text-sm hover:text-neon">
                <span className="h-2 w-16 shrink-0 overflow-hidden rounded-full bg-surface-2 sm:w-28"><span className="block h-full rounded-full bg-gold" style={{ width: `${Math.round((100 * mastery.mastered) / Math.max(1, mastery.total))}%` }} /></span>
                <span className="min-w-0"><b className="text-gold">{mastery.mastered}</b> <span className="text-muted">/ {mastery.total} maîtrisées</span></span>
                <span className="ml-auto whitespace-nowrap text-xs font-semibold text-muted">Mes progrès →</span>
              </a>
            )}
          </section>
        )}

        {/* des fichiers mais pas encore commencé : l'action d'abord, l'explication juste après */}
        {!started && !empty && bases && steps}

        <BasesManager doc={bases} onChange={setBases} progress={(id) => progressOf(doc, `base-${id}`)} adding={adding} setAdding={setAdding} status={status} />

        {started && !empty && <details className="text-sm"><summary className="cursor-pointer text-xs text-muted">Comment ça marche</summary><div className="mt-2">{steps}</div></details>}
      </div>
    </main>
  );
}
