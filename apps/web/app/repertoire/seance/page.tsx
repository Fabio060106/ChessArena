"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { BasesDoc, Color } from "@chessarena/shared";
import { PageHeader } from "../../../components/PageHeader";
import { LineDrill, type DrillLine } from "../../../components/LineDrill";
import { MistakeTrainer } from "../../../components/MistakeTrainer";
import { TacticTrainer } from "../../../components/TacticTrainer";
import { DiagramPlayer } from "../../../components/library/DiagramPlayer";
import { gameFor, reviewQueue } from "../../../lib/library";
import { reviewCard } from "../../../lib/finales";
import { dailyPlan } from "../../../lib/session";
import { asBases, sideLabel } from "../../../lib/bases";
import { frSan } from "../../../lib/course";
import { filesOf, nextToLearn } from "../../../lib/files";
import { asDoc, mistakesOf, type RepertoireDoc } from "../../../lib/repertoire";
import { getJson } from "../../../lib/fetchRetry";
import { afterSave, saveRepertoire } from "../../../lib/repertoireSync";

/**
 * « Séance du jour » : une seule séance pour tous tes fichiers et ta tactique, calibrée sur tes erreurs d'hier
 * (ce que tu as raté hier passe en premier). D'abord tes erreurs (les positions où tu t'es trompé),
 * puis toutes les lignes à revoir aujourd'hui, Blancs et Noirs mêlés (l'échiquier se tourne selon la ligne), les
 * lignes ratées en tête, puis ta tactique, puis les diagrammes de tes livres. On s'arrête quand on veut, tout est gardé.
 */
export default function SeancePage() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [bases, setBases] = useState<BasesDoc | null>(null);
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [phase, setPhase] = useState<"loading" | "errors" | "lines" | "tactics" | "books" | "done">("loading");
  // diagrammes de tes livres à revoir (figés au début de la séance), et celui en cours
  const [books, setBooks] = useState<ReturnType<typeof reviewQueue> | null>(null);
  const [bookIdx, setBookIdx] = useState(0);
  const dirty = useRef(false);
  // la dernière version de ta progression que l'on sait enregistrée (pour fusionner avec un autre appareil)
  const base = useRef<RepertoireDoc | null>(null);

  useEffect(() => {
    const back = () => router.replace(`/?next=${encodeURIComponent("/repertoire/seance")}`);
    fetch("/api/session", { cache: "no-store" }).then(async (r) => (r.ok ? setMe(((await r.json()) as { userId: string }).userId) : back())).catch(back);
  }, [router]);
  useEffect(() => {
    if (!me) return;
    const wait = () => setErr("Le serveur se réveille, ta séance arrive (jusqu'à une minute)…");
    void Promise.all([getJson<{ data: unknown }>("/api/bases", wait), getJson<{ data: unknown }>("/api/repertoire", wait)]).then(([b, r]) => {
      if (!b.ok || !r.ok) { setErr("fail"); return; }
      setErr(null); setBases(asBases(b.data.data)); const d = asDoc(r.data.data); base.current = d; setDoc(d);
    });
  }, [me]);

  // chaque fichier devient un cours ; ses lignes s'arrêtent au coup choisi (20 par défaut), comme dans le fichier
  const files = useMemo(() => (bases ? filesOf(bases) : []), [bases]);
  const byId = useMemo(() => new Map(files.map((f) => [f.course.id, f])), [files]);
  // la séance du jour, calibrée sur tes erreurs d'hier (figée au début) : erreurs, lignes, puis tactique
  const [plan, setPlan] = useState<ReturnType<typeof dailyPlan> | null>(null);
  useEffect(() => {
    if (!doc || !bases || plan) return;
    const p = dailyPlan(doc, files.map((f) => ({ id: f.course.id, name: f.base.name, side: f.base.side as Color, lines: f.lines })));
    const b = reviewQueue(Object.values(doc.diagrams ?? {}), doc.dprog, Date.now(), 10);
    setPlan(p); setBooks(b);
    setPhase(p.errors.length ? "errors" : p.lines.length ? "lines" : p.tactics.length ? "tactics" : b.length ? "books" : "done");
  }, [doc, bases, files, plan]);
  const afterTactics = () => setPhase(books?.length ? "books" : "done");
  const afterLines = () => (plan?.tactics.length ? setPhase("tactics") : afterTactics());

  // la progression s'enregistre au fil de la séance (et en quittant la page)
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

  const resolve = useCallback((key: string) => {
    const id = key.split("|")[0]!;
    const f = byId.get(id);
    return f ? { course: f.course, color: f.base.side as Color } : null;
  }, [byId]);
  const context = useMemo(() => files.flatMap((f) => f.lines.map((l) => ({ key: `${f.course.id}:${l.moves}`, rep: f.course.id, moves: l.moves }))), [files]);
  const leave = () => { window.location.href = "/progresser"; };
  // en fin de séance de lignes : revoir tout de suite les erreurs qu'on vient de faire
  const reviewNow = () => { if (!doc) return; const errors = files.flatMap((f) => mistakesOf(doc, f.course.id).due); setPlan((p) => (p ? { ...p, errors } : p)); setPhase(errors.length ? "errors" : plan?.tactics.length ? "tactics" : "done"); };

  if (plan && phase === "errors") {
    return <main className="arena-app"><MistakeTrainer memos={doc?.memos} key={`e-${plan.errors.length}`} items={plan.errors} color="w" resolve={resolve} update={update} autoFinish onDone={() => (plan.lines.length ? setPhase("lines") : afterLines())} /></main>;
  }
  if (plan && phase === "tactics" && doc) {
    return <main className="arena-app"><TacticTrainer items={plan.tactics} update={update} onDone={afterTactics} /></main>;
  }
  if (phase === "books" && doc && books?.[bookIdx]) {
    const d = books[bookIdx]!;
    const game = gameFor(d, doc.dprog?.[d.id]) ?? "verdict";
    const next = () => (bookIdx + 1 < books.length ? setBookIdx(bookIdx + 1) : setPhase("done"));
    return (
      <main className="arena-app">
        <DiagramPlayer key={d.id} diagram={d} bookTitle={doc.books?.[d.book]?.title ?? "Mon livre"} game={game} others={Object.values(doc.diagrams ?? {}).filter((x) => x.book === d.book)}
          onResult={(ok) => update((x) => ({ ...x, dprog: { ...(x.dprog ?? {}), [d.id]: reviewCard(x.dprog?.[d.id], ok, new Date()) } }))}
          onDone={() => setPhase("done")} onNext={next} />
      </main>
    );
  }
  if (plan && phase === "lines" && doc) {
    return <main className="arena-app"><LineDrill lines={plan.lines} context={context} color="w" doc={doc} update={update} onDone={afterLines} fmt={frSan} onReviewErrors={reviewNow} doneLabel={plan.tactics.length ? `Continuer : ${plan.tactics.length} position${plan.tactics.length > 1 ? "s" : ""} de tactique →` : books?.length ? `Continuer : ${books.length} diagramme${books.length > 1 ? "s" : ""} de tes livres →` : undefined} /></main>;
  }
  const filesDue = plan ? new Set([...plan.lines.map((l) => l.rep), ...plan.errors.map((e) => e.key.split("|")[0])]).size : 0;
  return (
    <main className="arena-app pb-16">
      <PageHeader title="Ma séance du jour" active="/progresser" />
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-3 pt-6 sm:px-5">
        {phase === "loading" ? (
          <div className="panel p-5 text-sm text-muted">
            {err === "fail" ? <span className="flex flex-col items-start gap-2"><span>Impossible de charger ta séance pour l&apos;instant.</span><button type="button" onClick={() => window.location.reload()} className="neon-btn rounded-lg px-3 py-1.5 font-semibold text-text">Réessayer</button></span> : err ?? "Préparation de ta séance…"}
            {bases && !bases.bases.length && <p className="mt-2">Tu n&apos;as pas encore de fichier. <a href="/repertoire" className="font-semibold text-neon hover:underline">Importer un fichier →</a></p>}
          </div>
        ) : (
          <div className="panel flex flex-col items-center gap-3 p-6 text-center">
            <p className="font-display text-2xl font-semibold">{plan && (plan.errors.length || plan.lines.length || plan.tactics.length || books?.length) ? "Séance terminée" : "Rien à revoir aujourd'hui ✓"}</p>
            <p className="text-sm text-muted">{plan && (plan.errors.length || plan.lines.length || plan.tactics.length || books?.length) ? `Au programme : ${[plan.errors.length ? `${plan.errors.length} erreur${plan.errors.length > 1 ? "s" : ""}` : "", plan.lines.length ? `${plan.lines.length} ligne${plan.lines.length > 1 ? "s" : ""} dans ${filesDue} fichier${filesDue > 1 ? "s" : ""}` : "", plan.tactics.length ? `${plan.tactics.length} position${plan.tactics.length > 1 ? "s" : ""} de tes parties` : "", books?.length ? `${books.length} diagramme${books.length > 1 ? "s" : ""} de tes livres` : ""].filter(Boolean).join(", ")}, en commençant par tes erreurs d'hier. Ce que tu as raté revient dès demain.` : "Tout ce que tu as appris est à jour. Continue un fichier ou un livre pour apprendre du nouveau."}</p>
            {doc && (() => { const n = nextToLearn(files, doc.drills ?? {}); return n ? (
              <a href={`/repertoire/cours/${n.file.course.id}#seance`} className="w-full rounded-xl border border-neon/50 bg-neon/10 px-4 py-3 text-sm transition hover:bg-neon/15">
                <b className="text-neon">▶ Apprendre de nouvelles lignes</b> <span className="text-muted">· {n.file.base.name}, {n.fresh} jamais vue{n.fresh > 1 ? "s" : ""}</span>
              </a>
            ) : null; })()}
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={leave} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Retour : Progresser</button>
              <a href="/repertoire/progres" className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-muted hover:border-neon/60 hover:text-text">Voir mes progrès</a>
              <a href="/repertoire/test" className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-muted hover:border-neon/60 hover:text-text">Test éclair</a>
            </div>
            {plan && files.length > 0 && (
              <ul className="mt-2 w-full text-left text-xs text-muted">
                {files.filter((f) => plan.lines.some((l) => l.rep === f.course.id)).map((f) => <li key={f.course.id}>{f.base.name} ({sideLabel(f.base.side)}) : {plan.lines.filter((l) => l.rep === f.course.id).length} ligne(s)</li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
