"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { BasesDoc, Color } from "@chessarena/shared";
import { PageHeader } from "../../../components/PageHeader";
import { RepertoireTabs } from "../../../components/RepertoireTabs";
import { QuickTest } from "../../../components/QuickTest";
import { MistakeTrainer } from "../../../components/MistakeTrainer";
import { asBases } from "../../../lib/bases";
import { filesOf, testPositions, type TestItem } from "../../../lib/files";
import { asDoc, type RepertoireDoc } from "../../../lib/repertoire";
import { getJson } from "../../../lib/fetchRetry";
import { afterSave, saveRepertoire } from "../../../lib/repertoireSync";

const SIZES = [10, 20, 30] as const;
const OPT_KEY = "arena.quickTest";

/**
 * Le test éclair : des positions tirées au hasard dans tes fichiers, à toi de trouver ton coup du premier coup, sans
 * indice. Le meilleur moyen de vérifier ce qui tient vraiment, avant un tournoi ou après une semaine de révisions.
 */
export default function TestPage() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [bases, setBases] = useState<BasesDoc | null>(null);
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState<number>(20);
  const [off, setOff] = useState<string[]>([]);
  const [seenOnly, setSeenOnly] = useState(true);
  const [run, setRun] = useState<{ items: TestItem[]; id: number; best: number | null } | null>(null);
  const [review, setReview] = useState<TestItem[] | null>(null);
  const dirty = useRef(false);
  // la dernière version de ta progression que l'on sait enregistrée (pour fusionner avec un autre appareil)
  const base = useRef<RepertoireDoc | null>(null);

  useEffect(() => {
    const back = () => router.replace(`/?next=${encodeURIComponent("/repertoire/test")}`);
    fetch("/api/session", { cache: "no-store" }).then(async (r) => (r.ok ? setMe(((await r.json()) as { userId: string }).userId) : back())).catch(back);
    try { const o = JSON.parse(localStorage.getItem(OPT_KEY) ?? "{}") as { n?: number; off?: string[]; seenOnly?: boolean }; if (o.n) setN(o.n); if (o.off) setOff(o.off); if (o.seenOnly !== undefined) setSeenOnly(o.seenOnly); } catch { /* rien */ }
  }, [router]);
  // (un test lancé depuis un fichier ne change pas tes fichiers choisis d'habitude)
  useEffect(() => { try { const prev = JSON.parse(localStorage.getItem(OPT_KEY) ?? "{}") as { off?: string[] }; const fromFile = new URLSearchParams(window.location.search).has("f"); localStorage.setItem(OPT_KEY, JSON.stringify({ n, off: fromFile ? prev.off ?? [] : off, seenOnly })); } catch { /* rien */ } }, [n, off, seenOnly]);
  useEffect(() => {
    if (!me) return;
    const wait = () => setErr("Le serveur se réveille (jusqu'à une minute)…");
    void Promise.all([getJson<{ data: unknown }>("/api/bases", wait), getJson<{ data: unknown }>("/api/repertoire", wait)]).then(([b, r]) => {
      if (!b.ok || !r.ok) { setErr("fail"); return; }
      setErr(null);
      const all = asBases(b.data.data);
      // lancé depuis un fichier : le test porte sur ce fichier seulement
      const only = new URLSearchParams(window.location.search).get("f");
      if (only && all.bases.some((x) => x.id === only)) setOff(all.bases.filter((x) => x.id !== only).map((x) => x.id));
      setBases(all); const d = asDoc(r.data.data); base.current = d; setDoc(d);
    });
  }, [me]);

  // la progression s'enregistre au fil du test (et en quittant la page)
  const update = useCallback((f: (d: RepertoireDoc) => RepertoireDoc) => { dirty.current = true; setDoc((d) => (d ? f(d) : d)); }, []);
  useEffect(() => {
    if (!dirty.current || !doc) return;
    const t = setTimeout(() => {
      dirty.current = false;
      const snap = doc;
      void saveRepertoire(snap, base.current).then((r) => { if (!r.ok) { dirty.current = true; return; } base.current = r.saved; setDoc((cur) => afterSave(cur, snap, r.saved)); });
    }, 600);
    return () => clearTimeout(t);
  }, [doc]);
  useEffect(() => {
    const flush = () => { if (dirty.current && doc) void fetch("/api/repertoire", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: doc }), keepalive: true }).catch(() => {}); };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [doc]);

  const files = useMemo(() => (bases ? filesOf(bases) : []), [bases]);
  const byId = useMemo(() => new Map(files.map((f) => [f.course.id, f])), [files]);
  const chosen = useMemo(() => files.filter((f) => !off.includes(f.base.id)), [files, off]);
  const anySeen = useMemo(() => !!doc && chosen.some((f) => f.lines.some((l) => doc.drills?.[`${f.course.id}:${l.moves}`])), [doc, chosen]);
  const pick = useCallback(() => {
    if (!doc) return { items: [], pool: 0 };
    return testPositions(chosen.map((f) => ({ id: f.course.id, side: f.base.side, lines: f.lines })), (k) => !!doc.drills?.[k], { seenOnly: seenOnly && anySeen, n });
  }, [doc, chosen, seenOnly, anySeen, n]);
  const pool = useMemo(() => pick().pool, [pick]);
  const tests = doc?.tests ?? [];
  const best = tests.filter((t) => t.n >= 5).reduce<number | null>((a, t) => Math.max(a ?? 0, Math.round((100 * t.ok) / t.n)), null);
  // le record d'avant le test (pour annoncer un nouveau record à la fin)
  const start = () => { const p = pick(); if (p.items.length) setRun({ items: p.items, id: Date.now(), best }); };

  if (review && doc) {
    const items = review.map((it) => { const key = `${it.courseId}|drill|${it.before.join(" ")}`; const c = doc.mistakes?.[key]; return c ? { key, ...c } : null; }).filter((x): x is NonNullable<typeof x> => !!x);
    return <main className="arena-app"><MistakeTrainer memos={doc?.memos} items={items} color="w" resolve={(key) => { const f = byId.get(key.split("|")[0]!); return f ? { course: f.course, color: f.base.side as Color } : null; }} update={update} onDone={() => setReview(null)} /></main>;
  }
  if (run && doc) {
    return (
      <main className="arena-app">
        <QuickTest key={run.id} items={run.items} best={run.best} sideOf={(id) => (byId.get(id)?.base.side ?? "w") as Color} nameOf={(id) => byId.get(id)?.base.name ?? ""} update={update}
          onExit={() => setRun(null)} onAgain={start}
          onReviewErrors={(missed) => { setRun(null); setReview(missed); }} />
      </main>
    );
  }
  return (
    <main className="arena-app pb-16">
      <PageHeader title="Test éclair" active="/repertoire" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-3 sm:px-5">
        <RepertoireTabs active="test" />
        <div>
          <h1 className="font-display text-2xl font-bold">Test éclair</h1>
          <p className="text-sm text-muted">Des positions tirées au hasard dans tes fichiers : trouve ton coup du premier coup, sans indice. Ce que tu rates part dans tes erreurs à revoir.</p>
        </div>
        {!doc || !bases ? (
          <div className="panel p-5 text-sm text-muted">{err === "fail" ? <span className="flex flex-col items-start gap-2"><span>Impossible de charger tes fichiers pour l&apos;instant.</span><button type="button" onClick={() => window.location.reload()} className="neon-btn rounded-lg px-3 py-1.5 font-semibold text-text">Réessayer</button></span> : err ?? "Chargement…"}</div>
        ) : !files.length ? (
          <div className="panel flex flex-col items-start gap-3 p-5 text-sm"><span className="text-muted">Importe d&apos;abord un fichier : le test pioche dans tes propres variantes.</span><a href="/repertoire" className="neon-btn rounded-lg px-4 py-2 font-semibold">Importer un fichier</a></div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <section className="panel flex flex-col gap-4 p-5" aria-label="Préparer le test">
              <div>
                <p className="mb-2 text-sm font-semibold">Nombre de positions</p>
                <div className="flex gap-2">{SIZES.map((s) => <button key={s} type="button" aria-pressed={n === s} onClick={() => setN(s)} className={`rounded-lg px-4 py-2 text-sm font-semibold tabular ${n === s ? "bg-neon/15 text-neon ring-1 ring-neon/60" : "bg-surface-2 text-muted hover:text-text"}`}>{s}</button>)}</div>
              </div>
              <div>
                <p className="mb-2 text-sm font-semibold">Fichiers</p>
                <div className="flex flex-wrap gap-2">
                  {files.map((f) => { const on = !off.includes(f.base.id); return (
                    <button key={f.base.id} type="button" aria-pressed={on} onClick={() => setOff((o) => (on ? [...o, f.base.id] : o.filter((x) => x !== f.base.id)))}
                      className={`max-w-full truncate rounded-full px-3 py-1.5 text-xs font-semibold ${on ? "bg-neon/15 text-text ring-1 ring-neon/50" : "bg-surface-2 text-muted line-through decoration-muted/60"}`}>
                      {f.base.side === "w" ? "♔" : "♚"} {f.base.name}
                    </button>
                  ); })}
                </div>
              </div>
              <label className={`flex items-start gap-2 text-sm ${anySeen ? "" : "opacity-50"}`}>
                <input type="checkbox" checked={seenOnly && anySeen} disabled={!anySeen} onChange={(e) => setSeenOnly(e.target.checked)} className="mt-0.5 accent-[var(--color-neon)]" />
                <span>Seulement les lignes déjà travaillées{!anySeen && <span className="block text-xs text-muted">Tu n&apos;as encore travaillé aucune ligne de ces fichiers : le test pioche dans tout le fichier.</span>}</span>
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={start} disabled={!pool} className="neon-btn rounded-lg px-5 py-2.5 font-semibold">▶ Lancer le test</button>
                <span className="text-xs text-muted">{pool ? `${Math.min(n, pool)} positions tirées parmi ${pool}` : "Aucune position : choisis au moins un fichier."}</span>
              </div>
              <p className="hidden text-xs text-muted sm:block">Clavier : <b>?</b> = je ne sais pas · <b>Entrée</b> = position suivante.</p>
            </section>
            <section className="panel p-5" aria-label="Tes derniers tests">
              <div className="mb-3 flex items-baseline justify-between gap-2"><h2 className="font-display text-base font-semibold">Tes derniers tests</h2>{best !== null && <span className="text-xs text-muted">record <b className="text-gold">{best} %</b></span>}</div>
              {tests.length ? (
                <ul className="flex flex-col gap-2">
                  {[...tests].reverse().slice(0, 8).map((t) => { const p = Math.round((100 * t.ok) / t.n); return (
                    <li key={t.d} className="grid grid-cols-[5.5rem_1fr_3rem] items-center gap-2 text-sm">
                      <span className="text-xs text-muted">{new Date(t.d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span>
                      <span className="h-2 overflow-hidden rounded-full bg-surface-2"><span className={`block h-full rounded-full ${p >= 80 ? "bg-win" : p >= 50 ? "bg-gold" : "bg-danger"}`} style={{ width: `${p}%` }} /></span>
                      <span className="text-right font-semibold tabular">{t.ok}/{t.n}</span>
                    </li>
                  ); })}
                </ul>
              ) : <p className="text-sm text-muted">Ton premier test s&apos;affichera ici. Refais-le chaque semaine pour voir ce qui tient.</p>}
              <p className="mt-4 text-xs text-muted">{files.length} fichier{files.length > 1 ? "s" : ""} : {(() => { const w = files.filter((f) => f.base.side === "w").length, bl = files.length - w; return `${w} avec les Blancs, ${bl} avec les Noirs`; })()}.</p>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
