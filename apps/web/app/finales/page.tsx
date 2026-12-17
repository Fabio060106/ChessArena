"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { StaticBoard } from "../../components/StaticBoard";
import { KeyMove, ProveIt, VerdictBlitz } from "../../components/finales/FinaleTrainers";
import { MinimalPair } from "../../components/finales/MinimalPair";
import { useMe } from "../../hooks/useMe";
import { asDoc, type RepertoireDoc } from "../../lib/repertoire";
import { getJson } from "../../lib/fetchRetry";
import { afterSave, saveRepertoire } from "../../lib/repertoireSync";
import { blitzSelection, cardState, chapterStats, CHAPTERS, dueLabel, FINALES, isCollected, nextCard, reviewCard, sideToMove, VERDICT_LABEL, type CardProgress, type CardState, type FinaleCard, type NextReason } from "../../lib/finales";

type From = "modal" | "session";
type Mode =
  | { kind: "blitz"; cards: FinaleCard[]; session?: string[] }
  | { kind: "key"; card: FinaleCard; from: From; session?: string[] }
  | { kind: "prove"; card: FinaleCard; from: From; session?: string[] }
  | { kind: "pair"; card: FinaleCard; from: From }
  | null;
type Filter = "all" | "due" | "new" | "collected";
const LEVEL = { 1: "club", 2: "confirmé", 3: "expert" } as const;
const WHY: Record<NextReason, string> = { due: "À revoir", new: "Nouvelle fiche", practice: "À consolider" };
const STATE_LABEL: Record<CardState, string> = { new: "nouvelle", due: "à revoir", learning: "en cours", collected: "obtenue ✦" };
const FILTERS: Array<[Filter, string]> = [["all", "Toutes"], ["due", "À revoir"], ["new", "À découvrir"], ["collected", "Obtenues"]];

/**
 * Culture des finales : les positions et les règles à connaître par cœur, en fiches à collectionner.
 * « Continuer » enchaîne les fiches dans le bon ordre (révisions dues, puis nouvelles du niveau le plus accessible).
 * Trois jeux : Verdict éclair (gagné, nulle ou perdu en 10 s), le Coup clé, et Démontre-le contre le meilleur jeu adverse.
 */
export default function FinalesPage() {
  const me = useMe();
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [open, setOpen] = useState<FinaleCard | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [notice, setNotice] = useState<string | null>(null);
  const dirty = useRef(false);
  const base = useRef<RepertoireDoc | null>(null);
  const scrollY = useRef(0);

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
  // lien vers un chapitre (/finales#ch-tours) : on y descend une fois la page affichée
  const jumped = useRef(false);
  useEffect(() => {
    if (!doc || jumped.current) return;
    jumped.current = true;
    const h = window.location.hash;
    if (/^#ch-[a-z]+$/.test(h)) requestAnimationFrame(() => document.querySelector(h)?.scrollIntoView({ block: "start" }));
  }, [doc]);
  // au retour d'un exercice, on retrouve la page là où on l'avait laissée
  useEffect(() => {
    if (mode) return;
    const y = scrollY.current;
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [mode]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const progress = useMemo(() => doc?.fcards ?? {}, [doc]);
  const record = (id: string, ok: boolean, extra: Partial<CardProgress> = {}) =>
    update((d) => ({ ...d, fcards: { ...(d.fcards ?? {}), [id]: reviewCard(d.fcards?.[id], ok, new Date(), extra) } }));
  const now = Date.now();
  const stats = useMemo(() => chapterStats(progress), [progress]);
  const collected = stats.reduce((a, x) => a + x.collected, 0);
  const counts: Record<Filter, number> = {
    all: FINALES.length,
    due: FINALES.filter((c) => cardState(c, progress[c.id], now) === "due").length,
    new: FINALES.filter((c) => !progress[c.id]).length,
    collected: FINALES.filter((c) => isCollected(c, progress[c.id])).length,
  };
  const next = doc ? nextCard(progress, now) : null;
  const matches = (c: FinaleCard) => filter === "all" || (filter === "collected" ? isCollected(c, progress[c.id]) : filter === "new" ? !progress[c.id] : cardState(c, progress[c.id], now) === "due");
  const visible = FINALES.filter(matches);

  const launch = (m: NonNullable<Mode>) => { if (!mode) scrollY.current = window.scrollY; setOpen(null); setMode(m); };
  /** Une fiche de la séance « Continuer » : le coup clé quand il existe, sinon le verdict. */
  const playInSession = (card: FinaleCard, session: string[]) =>
    launch(card.ideal ? { kind: "key", card, from: "session", session } : { kind: "blitz", cards: [card], session });
  const goNext = (session: string[]) => {
    const n = nextCard(progress, Date.now(), session);
    if (n) { playInSession(n.card, [...session, n.card.id]); return; }
    setMode(null);
    setNotice(`Séance terminée : ${session.length} fiche${session.length > 1 ? "s" : ""}. Tout est à jour ✦`);
  };
  const back = (card: FinaleCard, from: From) => { setMode(null); if (from === "modal") setOpen(card); };

  if (mode?.kind === "blitz") {
    const session = mode.session;
    return <main className="arena-app"><VerdictBlitz key={`b-${mode.cards.map((c) => c.id).join()}`} cards={mode.cards} onAnswer={(id, ok) => record(id, ok)} onDone={() => setMode(null)} onNext={session ? () => goNext(session) : undefined} /></main>;
  }
  if (mode?.kind === "key") {
    const { card, from, session } = mode;
    return <main className="arena-app"><KeyMove key={`k-${card.id}`} card={card} onResult={(ok) => record(card.id, ok, ok ? { key: true } : {})} onDone={() => back(card, from)}
      onProve={() => launch({ kind: "prove", card, from, session })} onNext={session ? () => goNext(session) : undefined} /></main>;
  }
  if (mode?.kind === "prove") {
    const { card, from, session } = mode;
    return <main className="arena-app"><ProveIt key={`p-${card.id}`} card={card} onResult={(ok) => record(card.id, ok, ok ? { proven: true } : {})} onDone={() => back(card, from)} onNext={session ? () => goNext(session) : undefined} /></main>;
  }
  if (mode?.kind === "pair") {
    const { card, from } = mode;
    return <main className="arena-app"><MinimalPair key={`m-${card.id}`} fen={card.fen} name={card.name} rule={card.rule} onResult={(ok) => record(card.id, ok)} onDone={() => back(card, from)} /></main>;
  }
  if (!me) return null;

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Culture des finales" active="/finales" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-3 sm:px-5">
        <section className="panel relative overflow-hidden p-4 sm:p-5" aria-label="Culture des finales">
          <div className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-neon/15 blur-3xl" />
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Culture des finales</h1>
          <p className="mt-1 max-w-[62ch] text-sm text-muted">Les positions et les règles qu&apos;un joueur fort connaît par cœur. Ici, on reconnaît, on ne calcule pas.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" disabled={!next} onClick={() => next && playInSession(next.card, [next.card.id])}
              className="neon-btn flex w-full min-w-0 flex-col items-start rounded-xl px-5 py-2.5 text-left disabled:opacity-50 sm:w-auto">
              <span className="text-base font-semibold">▶ Continuer</span>
              <span className="w-full truncate text-xs font-normal opacity-80 sm:max-w-[30ch]">{!doc ? "Chargement de ta progression…" : next ? `${WHY[next.why]} : ${next.card.name}` : "Tout est obtenu et à jour ✦"}</span>
            </button>
            <button type="button" onClick={() => launch({ kind: "blitz", cards: blitzSelection(progress) })} disabled={!doc}
              title="10 positions, 10 secondes chacune : gagné, nulle ou perdu ?"
              className="w-full rounded-xl border border-line px-4 py-3 text-sm font-semibold hover:border-neon/60 disabled:opacity-50 sm:w-auto">⚡ Verdict éclair <span className="font-normal text-muted">· 10 × 10 s</span></button>
          </div>
          <div className="mt-4 max-w-md">
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Fiches obtenues" aria-valuemin={0} aria-valuemax={FINALES.length} aria-valuenow={collected}>
              <div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${(100 * collected) / FINALES.length}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-muted"><b className="tabular text-gold">{collected}</b> / {FINALES.length} fiches obtenues{counts.due ? <> · <b className="text-neon">{counts.due}</b> à revoir aujourd&apos;hui</> : null}</p>
          </div>
          <p className="mt-3 text-xs text-muted">Tu étudies un livre de finales ? <a href="/bibliotheque" className="font-semibold text-gold hover:underline">📖 Ma bibliothèque</a> : recopie ses diagrammes, la forge en fait des exercices.</p>
          {notice && <p role="status" className="mt-3 rounded-lg bg-win/10 px-3 py-2 text-sm text-win">{notice}</p>}
          {err === "fail" ? <p className="mt-2 text-sm text-danger">Impossible de charger ta progression pour l&apos;instant.</p> : err ? <p className="mt-2 text-sm text-muted">{err}</p> : null}
        </section>

        <nav aria-label="Filtrer et parcourir les fiches" className="sticky top-0 z-20 -mx-3 border-b border-line/60 bg-ink/85 px-3 py-2 backdrop-blur sm:-mx-5 sm:px-5">
          <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none]">
            <div role="radiogroup" aria-label="Filtre" className="flex shrink-0 rounded-lg bg-surface-2/70 p-0.5">
              {FILTERS.map(([f, label]) => (
                <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} disabled={f !== "all" && counts[f] === 0}
                  className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold transition disabled:opacity-40 ${filter === f ? "bg-neon/20 text-neon" : "text-muted hover:text-text"}`}>
                  {label} <span className="tabular opacity-70">{counts[f]}</span>
                </button>
              ))}
            </div>
            <span className="h-5 w-px shrink-0 bg-line" aria-hidden />
            {stats.map((ch) => (
              <a key={ch.id} href={`#ch-${ch.id}`} className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs hover:border-neon/50">
                {ch.emoji} {ch.name.replace(/^(Les|Idées de) /, "").replace(/^./, (x) => x.toUpperCase())} <span className="tabular text-muted">{ch.collected}/{ch.total}</span>
              </a>
            ))}
          </div>
        </nav>

        {visible.length === 0 && (
          <p className="panel p-5 text-center text-sm text-muted">{filter === "due" ? "Rien à revoir aujourd'hui ✦ Les révisions reviennent au fil des jours." : "Aucune fiche ici pour l'instant."}</p>
        )}
        {CHAPTERS.map((ch) => {
          const st = stats.find((x) => x.id === ch.id)!;
          const cards = FINALES.filter((c) => c.chapter === ch.id && matches(c));
          if (!cards.length) return null;
          return (
            <section key={ch.id} id={`ch-${ch.id}`} aria-label={ch.name} className="panel scroll-mt-16 p-3 sm:p-4">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold">{ch.emoji} {ch.name}</h2>
                  <p className="text-xs text-muted">{ch.blurb}</p>
                </div>
                <div className="w-28 shrink-0">
                  <p className="text-right text-xs text-muted tabular">{st.collected} / {st.total} obtenues</p>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-gold" style={{ width: `${(100 * st.collected) / st.total}%` }} /></div>
                </div>
              </div>
              <ul className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-5">
                {cards.map((c) => {
                  const p = progress[c.id];
                  const got = isCollected(c, p);
                  const state = cardState(c, p, now);
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => setOpen(c)} className={`flex w-full min-w-0 flex-col gap-2 rounded-xl p-1.5 text-left transition sm:p-2 ${got ? "bg-gold/10 ring-1 ring-gold/40 hover:bg-gold/15" : "bg-surface-2/60 hover:bg-surface-2"}`}>
                        <StaticBoard fen={c.fen} orientation={sideToMove(c.fen)} label={c.name} />
                        <span className="min-w-0 px-0.5">
                          <span className="line-clamp-2 min-h-[2.5em] text-[13px] font-semibold leading-tight">{c.name}</span>
                          <span className="mt-0.5 flex items-center justify-between gap-1 text-[11px] text-muted">
                            <span>{LEVEL[c.level]}</span>
                            <span className={state === "due" ? "font-semibold text-neon" : state === "collected" ? "font-semibold text-gold" : ""}>{STATE_LABEL[state]}</span>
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

      {open && <CardSheet card={open} list={visible.some((c) => c.id === open.id) ? visible : FINALES} progress={progress[open.id]} now={now}
        onClose={() => setOpen(null)} onOpen={setOpen}
        onKey={() => launch({ kind: "key", card: open, from: "modal" })}
        onProve={() => launch({ kind: "prove", card: open, from: "modal" })}
        onVerdict={() => launch({ kind: "blitz", cards: [open] })}
        onPair={() => launch({ kind: "pair", card: open, from: "modal" })} />}
    </main>
  );
}

/** Fiche ouverte : règle, état de la révision, et les trois jeux. ← → pour feuilleter, Échap pour fermer. */
function CardSheet({ card, list, progress: p, now, onClose, onOpen, onKey, onProve, onVerdict, onPair }: {
  card: FinaleCard; list: FinaleCard[]; progress: CardProgress | undefined; now: number;
  onClose: () => void; onOpen: (c: FinaleCard) => void; onKey: () => void; onProve: () => void; onVerdict: () => void; onPair: () => void;
}) {
  const i = Math.max(0, list.findIndex((c) => c.id === card.id));
  const prev = list[(i - 1 + list.length) % list.length]!;
  const nxt = list[(i + 1) % list.length]!;
  const got = isCollected(card, p);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      else if (e.key === "ArrowLeft" && list.length > 1) { e.preventDefault(); onOpen(prev); }
      else if (e.key === "ArrowRight" && list.length > 1) { e.preventDefault(); onOpen(nxt); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [list, prev, nxt, onClose, onOpen]);
  const primaryKey = !!card.ideal && !p?.key;
  return (
    <div role="dialog" aria-modal="true" aria-label={card.name} className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:items-center" onClick={onClose}>
      <div className="panel flex max-h-[92dvh] w-full max-w-md flex-col gap-3 overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">{CHAPTERS.find((x) => x.id === card.chapter)?.name} · {LEVEL[card.level]}</p>
            <h2 className="font-display text-xl font-bold leading-tight">{card.name}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {list.length > 1 && <>
              <button type="button" onClick={() => onOpen(prev)} aria-label={`Fiche précédente : ${prev.name}`} title="Fiche précédente (←)" className="rounded-lg px-2 py-1 text-muted hover:text-text">‹</button>
              <span className="text-[11px] text-muted tabular">{i + 1}/{list.length}</span>
              <button type="button" onClick={() => onOpen(nxt)} aria-label={`Fiche suivante : ${nxt.name}`} title="Fiche suivante (→)" className="rounded-lg px-2 py-1 text-muted hover:text-text">›</button>
            </>}
            <button type="button" onClick={onClose} aria-label="Fermer" title="Fermer (Échap)" className="rounded-lg px-2 py-1 text-muted hover:text-text">✕</button>
          </div>
        </div>
        <StaticBoard fen={card.fen} orientation={sideToMove(card.fen)} label={card.name} />
        <p className="text-xs text-muted">{sideToMove(card.fen) === "w" ? "Les Blancs jouent" : "Les Noirs jouent"}{got ? ` · ${VERDICT_LABEL[card.verdict]}` : ""}</p>
        {card.story && <p className="text-xs text-muted">{card.story}</p>}
        <p className="text-sm"><b>À retenir : </b>{card.rule}</p>
        {card.theory && <p className="text-xs text-muted">Nulle théorique : les tables de finales la confirment, même quand un moteur affiche un avantage.</p>}
        {p && (
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
            {p.key && <span className="text-gold">🔑 coup clé trouvé</span>}
            {p.proven && <span className="text-gold">♟ démontrée</span>}
            <span>{p.ok} juste{p.ok > 1 ? "s" : ""} · {p.fail} erreur{p.fail > 1 ? "s" : ""}</span>
            <span>révision {Date.parse(p.due) <= now ? <b className="text-neon">aujourd&apos;hui</b> : dueLabel(p, now)}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {card.ideal && <button type="button" onClick={onKey} className={primaryKey ? "neon-btn rounded-lg px-4 py-2 text-sm font-semibold" : "rounded-lg border border-line px-4 py-2 text-sm hover:border-neon/50"}>🔑 Le coup clé</button>}
          {card.verdict !== "loss" && <button type="button" onClick={onProve} className={`rounded-lg px-4 py-2 text-sm font-semibold ${!primaryKey && !p?.proven ? "neon-btn" : "border border-gold/50 text-gold hover:bg-gold/10"}`}>♟ Démontre-le</button>}
          <button type="button" onClick={onVerdict} className="rounded-lg border border-line px-4 py-2 text-sm hover:border-neon/50">⚡ Verdict</button>
          <button type="button" onClick={onPair} title="La même position avec une pièce déplacée d'une case : laquelle est la bonne ?" className="rounded-lg border border-line px-4 py-2 text-sm hover:border-neon/50">⚖ Paire minimale</button>
        </div>
      </div>
    </div>
  );
}
