"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { StaticBoard } from "../../components/StaticBoard";
import { KeyMove, ProveIt, VerdictBlitz } from "../../components/finales/FinaleTrainers";
import { useMe } from "../../hooks/useMe";
import { asDoc, type RepertoireDoc } from "../../lib/repertoire";
import { getJson } from "../../lib/fetchRetry";
import { afterSave, saveRepertoire } from "../../lib/repertoireSync";
import { blitzSelection, chapterStats, CHAPTERS, FINALES, isCollected, reviewCard, sideToMove, VERDICT_LABEL, type CardProgress, type FinaleCard } from "../../lib/finales";

type Mode = { kind: "blitz"; cards: FinaleCard[] } | { kind: "key"; card: FinaleCard } | { kind: "prove"; card: FinaleCard } | null;
const LEVEL = { 1: "club", 2: "confirmé", 3: "expert" } as const;

/**
 * Culture des finales : les positions et les règles à connaître par cœur, en cartes à collectionner.
 * Trois jeux : Verdict éclair (gagné, nulle ou perdu en 10 s), le Coup clé, et Démontre-le contre la défense parfaite.
 */
export default function FinalesPage() {
  const me = useMe();
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [open, setOpen] = useState<FinaleCard | null>(null);
  const dirty = useRef(false);
  const base = useRef<RepertoireDoc | null>(null);

  useEffect(() => {
    if (!me) return;
    void getJson<{ data: unknown }>("/api/repertoire", () => setErr("Le serveur se réveille…")).then((r) => {
      if (!r.ok) { setErr("fail"); return; }
      setErr(null);
      const d = asDoc(r.data.data); base.current = d; setDoc((cur) => cur ?? d);
    });
  }, [me]);
  const update = useCallback((f: (d: RepertoireDoc) => RepertoireDoc) => { dirty.current = true; setDoc((d) => (d ? f(d) : d)); }, []);
  useEffect(() => {
    if (!dirty.current || !doc) return;
    const t = setTimeout(() => {
      dirty.current = false;
      const snap = doc;
      void saveRepertoire(snap, base.current).then((r) => { if (!r.ok) { dirty.current = true; return; } base.current = r.saved; setDoc((cur) => afterSave(cur, snap, r.saved)); });
    }, 800);
    return () => clearTimeout(t);
  }, [doc]);

  const progress = doc?.fcards ?? {};
  const record = (id: string, ok: boolean, extra: Partial<CardProgress> = {}) =>
    update((d) => ({ ...d, fcards: { ...(d.fcards ?? {}), [id]: reviewCard(d.fcards?.[id], ok, new Date(), extra) } }));
  const stats = useMemo(() => chapterStats(progress), [progress]);
  const collected = stats.reduce((a, x) => a + x.collected, 0);
  const due = FINALES.filter((c) => progress[c.id] && Date.parse(progress[c.id]!.due) <= Date.now()).length;

  if (mode?.kind === "blitz") return <main className="arena-app"><VerdictBlitz key="blitz" cards={mode.cards} onAnswer={(id, ok) => record(id, ok)} onDone={() => setMode(null)} /></main>;
  if (mode?.kind === "key") return <main className="arena-app"><KeyMove key={`k-${mode.card.id}`} card={mode.card} onResult={(ok) => record(mode.card.id, ok, ok ? { key: true } : {})} onDone={() => setMode(null)} onProve={() => setMode({ kind: "prove", card: mode.card })} /></main>;
  if (mode?.kind === "prove") return <main className="arena-app"><ProveIt key={`p-${mode.card.id}`} card={mode.card} onResult={(ok) => record(mode.card.id, ok, ok ? { proven: true } : {})} onDone={() => setMode(null)} /></main>;
  if (!me) return null;

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Culture des finales" active="/finales" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-3 sm:px-5">
        <section className="panel relative overflow-hidden p-5" aria-label="Culture des finales">
          <div className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-neon/15 blur-3xl" />
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Culture des finales</h1>
          <p className="mt-1 max-w-[62ch] text-sm text-muted">Les positions et les règles qu&apos;un joueur fort connaît par cœur. Ici, on reconnaît, on ne calcule pas : la culture qui sauve les demi-points quand la pendule tourne.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => setMode({ kind: "blitz", cards: blitzSelection(progress) })} disabled={!doc}
              className="neon-btn rounded-xl px-5 py-3 text-base font-semibold disabled:opacity-50">⚡ Verdict éclair</button>
            <span className="text-sm text-muted">10 positions, 10 secondes chacune : gagné, nulle ou perdu ?</span>
          </div>
          <p className="mt-3 text-sm"><b className="tabular text-gold">{collected}</b> carte{collected > 1 ? "s" : ""} obtenue{collected > 1 ? "s" : ""} sur {FINALES.length}{due ? <> · <b className="text-neon">{due}</b> à revoir</> : null}</p>
          {err === "fail" && <p className="mt-2 text-sm text-danger">Impossible de charger ta progression pour l&apos;instant.</p>}
        </section>

        {CHAPTERS.map((ch) => {
          const st = stats.find((x) => x.id === ch.id)!;
          const cards = FINALES.filter((c) => c.chapter === ch.id);
          return (
            <section key={ch.id} aria-label={ch.name} className="panel p-4">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-semibold">{ch.emoji} {ch.name}</h2>
                  <p className="text-xs text-muted">{ch.blurb}</p>
                </div>
                <span className="text-xs text-muted tabular">{st.collected} / {st.total} obtenues</span>
              </div>
              <ul className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-5">
                {cards.map((c) => {
                  const p = progress[c.id];
                  const got = isCollected(c, p);
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => setOpen(c)} className={`flex w-full min-w-0 flex-col gap-2 rounded-xl p-1.5 text-left transition sm:p-2 ${got ? "bg-gold/10 ring-1 ring-gold/40 hover:bg-gold/15" : "bg-surface-2/60 hover:bg-surface-2"}`}>
                        <StaticBoard fen={c.fen} orientation={sideToMove(c.fen)} label={c.name} />
                        <span className="min-w-0 px-0.5">
                          <span className="block truncate text-[13px] font-semibold">{c.name}</span>
                          <span className="flex items-center justify-between gap-1 text-[11px] text-muted">
                            <span>{LEVEL[c.level]}</span>
                            {got ? <span className="font-semibold text-gold">obtenue ✦</span> : p && Date.parse(p.due) <= Date.now() ? <span className="font-semibold text-neon">à revoir</span> : !p ? <span>nouvelle</span> : <span>en cours</span>}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        <p className="text-xs text-muted">Positions de la théorie classique (Philidor, Salvio, Saavedra, Réti, Vančura…) et exemples construits pour l&apos;entraînement, vérifiés avec Stockfish et les tables de finales. Textes originaux ChessAurum.</p>
      </div>

      {open && (
        <div role="dialog" aria-modal="true" aria-label={open.name} className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={() => setOpen(null)}>
          <div className="panel flex max-h-[92dvh] w-full max-w-md flex-col gap-3 overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">{CHAPTERS.find((x) => x.id === open.chapter)?.name} · {LEVEL[open.level]}</p>
                <h2 className="font-display text-xl font-bold">{open.name}</h2>
              </div>
              <button type="button" onClick={() => setOpen(null)} aria-label="Fermer" className="rounded-lg px-2 py-1 text-muted hover:text-text">✕</button>
            </div>
            <StaticBoard fen={open.fen} orientation={sideToMove(open.fen)} label={open.name} />
            <p className="text-xs text-muted">{sideToMove(open.fen) === "w" ? "Les Blancs jouent" : "Les Noirs jouent"}{isCollected(open, progress[open.id]) ? ` · ${VERDICT_LABEL[open.verdict]}` : ""}</p>
            {open.story && <p className="text-xs text-muted">{open.story}</p>}
            <p className="text-sm"><b>À retenir : </b>{open.rule}</p>
            {open.theory && <p className="text-xs text-muted">Nulle théorique : les tables de finales la confirment, même quand un moteur affiche un avantage.</p>}
            <div className="flex flex-wrap gap-2">
              {open.ideal && <button type="button" onClick={() => { setMode({ kind: "key", card: open }); setOpen(null); }} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">🔑 Le coup clé</button>}
              {open.verdict !== "loss" && <button type="button" onClick={() => { setMode({ kind: "prove", card: open }); setOpen(null); }} className="rounded-lg border border-gold/50 px-4 py-2 text-sm font-semibold text-gold hover:bg-gold/10">♟ Démontre-le</button>}
              <button type="button" onClick={() => { setMode({ kind: "blitz", cards: [open] }); setOpen(null); }} className="rounded-lg border border-line px-4 py-2 text-sm hover:border-neon/50">⚡ Verdict</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
