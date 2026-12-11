"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { BasesDoc, Color } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { BasesManager } from "../../components/BasesManager";
import { asBases } from "../../lib/bases";
import { asDoc, progressOf, streakOf, todayOf, type RepertoireDoc } from "../../lib/repertoire";
import { getJson } from "../../lib/fetchRetry";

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
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Ton répertoire</h1>
            <p className="text-sm text-muted">Tes fichiers ChessBase et Lichess, toutes les variantes à rejouer jusqu&apos;à les savoir par cœur.</p>
          </div>
          <button type="button" onClick={() => setAdding(true)} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">+ Importer un fichier</button>
        </div>
        {(!started || empty) && bases && steps}

        {bases && !empty && (
          <section aria-label="Aujourd'hui" className="panel p-4">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-base font-semibold">Aujourd&apos;hui</h2>
              {doc && (() => { const st = streakOf(doc), td = todayOf(doc); return st.days > 0 || td.lines > 0 ? (
                <span className="text-sm"><b className="text-gold" title={st.today ? "Tu t'es entraîné aujourd'hui" : "Entraîne-toi aujourd'hui pour garder ta série"}>🔥 {st.days} jour{st.days > 1 ? "s" : ""} d&apos;affilée</b>{!st.today && st.days > 0 ? <span className="text-muted"> · à garder aujourd&apos;hui</span> : null}{td.lines > 0 ? <span className="text-muted"> · {td.lines} ligne{td.lines > 1 ? "s" : ""} aujourd&apos;hui</span> : null}</span>
              ) : null; })()}
            </div>
            {todo && todo.length > 0 && (() => {
              const e = todo.reduce((a, x) => a + x.err, 0), d = todo.reduce((a, x) => a + x.due, 0);
              return (
                <a href="/repertoire/seance" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-neon/50 bg-neon/10 px-4 py-3 transition hover:bg-neon/15">
                  <span className="font-display text-lg font-bold text-neon">▶ Tout réviser</span>
                  <span className="text-sm">{e > 0 && <><b className="text-danger">{e} erreur{e > 1 ? "s" : ""}</b>{d ? " puis " : ""}</>}{d > 0 && <b>{d} ligne{d > 1 ? "s" : ""}</b>} à revoir dans {todo.length} fichier{todo.length > 1 ? "s" : ""}, en une seule séance</span>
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
              <p className="text-sm"><b className="text-win">Rien à revoir aujourd&apos;hui ✓</b> <span className="text-muted">Continue un fichier pour apprendre de nouvelles lignes.</span></p>
            )}
          </section>
        )}

        <BasesManager doc={bases} onChange={setBases} progress={(id) => progressOf(doc, `base-${id}`)} adding={adding} setAdding={setAdding} status={status} />

        {started && !empty && <details className="text-sm"><summary className="cursor-pointer text-xs text-muted">Comment ça marche</summary><div className="mt-2">{steps}</div></details>}
      </div>
    </main>
  );
}
