"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RepertoireGame } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { StaticBoard } from "../../components/StaticBoard";
import { TacticTrainer } from "../../components/TacticTrainer";
import { EndgameTrainer } from "../../components/EndgameTrainer";
import { ImportPgn } from "../../components/ImportPgn";
import { ImportLichess } from "../../components/ImportLichess";
import { useMe } from "../../hooks/useMe";
import { frSan, moveNumber } from "../../lib/course";
import { diagnose, fmtPoints, trend, type Area, type Leak } from "../../lib/diagnosis";
import { addEndgame, isEndgameCard, type EndgameCard } from "../../lib/endgames";
import { canUseThreads, Engine, ENGINE_MT_URL } from "../../lib/engine";
import { getJson } from "../../lib/fetchRetry";
import { asDoc, type RepertoireDoc } from "../../lib/repertoire";
import { afterSave, saveRepertoire } from "../../lib/repertoireSync";
import { addTactics, type TacticCard } from "../../lib/tactics";
import { scanEndgame, scanGame } from "../../lib/tacticScan";

/** Parties prises en compte : les 20 dernières, comparées aux 20 d'avant. */
const WINDOW = 20;
const AREA: Record<Area, { label: string; color: string }> = {
  ouverture: { label: "Ouverture", color: "bg-neon-2" },
  tactique: { label: "Tactique", color: "bg-neon" },
  finale: { label: "Finales", color: "bg-gold" },
  conversion: { label: "Finales gagnantes gâchées", color: "bg-danger" },
};
const TREND = { mieux: ["↘ en progrès", "text-win"], pire: ["↗ en recul", "text-danger"], stable: ["→ stable", "text-muted"] } as const;
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

type Run = { kind: "tactic"; items: Array<TacticCard & { key: string }> } | { kind: "endgame"; items: Array<EndgameCard & { key: string }> } | null;

/**
 * Mon diagnostic : où tu perds tes points (d'après Stockfish sur tes parties), ce qu'il faut travailler en premier,
 * l'ordonnance (tes propres positions + la théorie qui va avec), et la preuve : la même mesure sur les parties d'avant.
 */
export default function DiagnosticPage() {
  const me = useMe();
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [games, setGames] = useState<RepertoireGame[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [run, setRun] = useState<Run>(null);
  const [openLeak, setOpenLeak] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [showImport, setShowImport] = useState(false);
  const dirty = useRef(false);
  const base = useRef<RepertoireDoc | null>(null);

  useEffect(() => {
    if (!me) return;
    void getJson<{ data: unknown; games?: RepertoireGame[] }>("/api/repertoire", () => setErr("Le serveur se réveille, tes parties arrivent (jusqu'à une minute)…")).then((r) => {
      if (!r.ok) { setErr("fail"); return; }
      setErr(null);
      const d = asDoc(r.data.data); base.current = d; setDoc((cur) => cur ?? d);
      // toutes tes parties : jouées ici, importées de Lichess ou en PGN ; les plus récentes d'abord
      setGames([...(r.data.games ?? [])].sort((a, b) => b.endedAt.localeCompare(a.endedAt)));
    });
  }, [me, reload]);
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

  // ——— analyse des parties récentes pas encore vues par Stockfish (dans le navigateur), une à la fois ———
  const recentGames = useMemo(() => (games ?? []).slice(0, WINDOW * 2), [games]);
  const todo = useMemo(() => {
    if (!doc) return null;
    const t = new Set(doc.tscan ?? []), e = new Set(doc.escan ?? []);
    return recentGames.filter((g) => !t.has(g.gameId) || !e.has(g.gameId));
  }, [doc, recentGames]);
  const todoRef = useRef(todo);
  todoRef.current = todo;
  const docRef = useRef(doc);
  docRef.current = doc;
  const [scan, setScan] = useState<{ opp: string; step: number; total: number; left: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (!todo?.length || paused || run || started.current) return;
    started.current = true;
    let stop = false;
    const mt = canUseThreads();
    let engine: Engine;
    try { engine = mt ? new Engine(ENGINE_MT_URL, 64, { threads: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) }) : new Engine(undefined, 32); } catch { started.current = false; return; }
    const tried = new Set<string>();
    void (async () => {
      for (;;) {
        if (stop) break;
        const left = (todoRef.current ?? []).filter((g) => !tried.has(g.gameId));
        const g = left[0];
        if (!g) break;
        tried.add(g.gameId);
        setScan({ opp: g.opponent, step: 0, total: 1, left: left.length });
        if (!(docRef.current?.tscan ?? []).includes(g.gameId)) {
          const cards = await scanGame(engine, g, { quick: mt ? 11 : 9, deep: mt ? 17 : 14, stopped: () => stop, onStep: (step, total) => setScan((s) => (s ? { ...s, step, total } : s)) });
          if (cards === null || stop) break;
          update((d) => addTactics(d, g.gameId, cards));
        }
        if (g.outcome === "win") update((d) => addEndgame(d, null, g.gameId));
        else {
          const card = await scanEndgame(engine, g, { stopped: () => stop });
          if (card === undefined || stop) break;
          update((d) => addEndgame(d, card, g.gameId));
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      if (!stop) { setScan(null); started.current = false; engine.terminate(); }
    })();
    return () => { stop = true; started.current = false; engine.terminate(); setScan(null); };
  }, [todo === null, (todo?.length ?? 0) > 0, paused, !!run]); // eslint-disable-line react-hooks/exhaustive-deps

  const scanned = useMemo(() => {
    const t = new Set(doc?.tscan ?? []);
    return (games ?? []).filter((g) => t.has(g.gameId));
  }, [doc, games]);
  const dx = useMemo(() => diagnose(doc?.tactics, scanned, WINDOW), [doc, scanned]);
  const top = dx.leaks[0] ?? null;

  const prescribe = (l: Leak) => {
    const due = [...l.cards].sort((a, b) => Date.parse(a.due) - Date.parse(b.due)).slice(0, 10);
    if (l.area === "conversion") setRun({ kind: "endgame", items: due.filter(isEndgameCard) as Array<EndgameCard & { key: string }> });
    else setRun({ kind: "tactic", items: due });
  };

  if (run && doc) {
    return (
      <main className="arena-app">
        {run.kind === "tactic"
          ? <TacticTrainer key={run.items.map((x) => x.key).join(",")} items={run.items} update={update} onDone={() => setRun(null)} />
          : <EndgameTrainer key={run.items.map((x) => x.key).join(",")} items={run.items} update={update} onDone={() => setRun(null)} />}
      </main>
    );
  }
  if (!me) return null;

  const maxArea = Math.max(0.01, ...Object.values(dx.byArea));
  const enough = dx.games >= 5;
  const leakCard = (l: Leak, i: number) => {
    const tr = trend(l);
    const isOpen = openLeak === l.key;
    return (
      <li key={l.key} className={`flex flex-col gap-2 rounded-xl p-3 ${i === 0 ? "bg-gold/10 ring-1 ring-gold/40" : "bg-surface-2/50"}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-muted">{AREA[l.area].label}{i === 0 ? " · ta priorité" : ""}</p>
            <p className="font-display text-base font-semibold">{l.label}</p>
            <p className="text-xs text-muted">{fmtPoints(l.points)} perdu{l.points >= 2 ? "s" : ""} sur {l.games} partie{l.games > 1 ? "s" : ""}{tr ? <> · <span className={TREND[tr][1]}>{TREND[tr][0]}</span> <span className="opacity-70">(avant : {fmtPoints(l.before!)})</span></> : null}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => prescribe(l)} className={i === 0 ? "neon-btn rounded-lg px-3.5 py-2 text-sm font-semibold" : "rounded-lg border border-line px-3.5 py-2 text-sm hover:border-neon/50"}>
              ▶ {l.area === "conversion" ? "Rejouer ces finales" : `Mes ${l.cards.length} position${l.cards.length > 1 ? "s" : ""}`}
            </button>
            {l.chapter && <a href={`/finales#ch-${l.chapter}`} className="rounded-lg border border-gold/50 px-3.5 py-2 text-sm font-semibold text-gold hover:bg-gold/10">📚 La théorie</a>}
            {l.area === "ouverture" && <a href="/repertoire/seance" className="rounded-lg border border-line px-3.5 py-2 text-sm hover:border-neon/50">📖 Mes lignes</a>}
          </div>
        </div>
        <p className="text-sm">{l.advice}</p>
        <button type="button" onClick={() => setOpenLeak(isOpen ? null : l.key)} aria-expanded={isOpen} className="self-start text-xs text-muted hover:text-text">{isOpen ? "▾" : "▸"} Les moments de tes parties</button>
        {isOpen && (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {l.cards.slice(0, 12).map((c) => (
              <li key={c.key} className="flex flex-col gap-1 text-[11px]">
                <StaticBoard fen={c.fen} orientation={c.color} label={`Contre ${c.opp}, coup ${moveNumber(c.ply, true)}`} />
                <span className="truncate"><b>{moveNumber(c.ply, true)}{frSan(c.played)}</b> <span className="text-muted">({Math.round(c.before)} % → {Math.round(c.after)} %)</span></span>
                <span className="truncate text-muted">{c.opp} · {day(c.date)}</span>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Mon diagnostic" active="/diagnostic" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-3 sm:px-5">
        <section className="panel relative overflow-hidden p-4 sm:p-5" aria-label="Mon diagnostic">
          <div className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-neon/15 blur-3xl" />
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Mon diagnostic</h1>
          <p className="mt-1 max-w-[64ch] text-sm text-muted">Stockfish relit tes parties et chiffre ce que te coûte chaque faute. Tu vois où partent tes points, tu travailles ce qui compte, et la comparaison avec tes parties d&apos;avant montre si ça marche.</p>
          {enough ? (
            <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div>
                <p className="font-display text-4xl font-bold tabular">{fmtPoints(dx.points)}</p>
                <p className="text-sm text-muted">laissés filer sur tes {dx.games} dernières parties analysées, soit {fmtPoints(dx.points / dx.games)} par partie.</p>
              </div>
              <ul className="flex flex-col gap-2" aria-label="Par domaine">
                {(Object.keys(AREA) as Area[]).map((a) => (
                  <li key={a} className="grid grid-cols-[9.5rem_1fr_4.5rem] items-center gap-2 text-xs">
                    <span className="truncate text-muted">{AREA[a].label}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-surface-2"><span className={`block h-full rounded-full ${AREA[a].color}`} style={{ width: `${(100 * dx.byArea[a]) / maxArea}%` }} /></span>
                    <span className="text-right tabular">{fmtPoints(dx.byArea[a])}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : games && doc ? (
            <p className="mt-4 rounded-lg bg-surface-2/60 px-3 py-2 text-sm">Il faut au moins 5 parties analysées pour un diagnostic fiable ({scanned.length} pour l&apos;instant). Joue quelques parties, ou ajoute les tiennes (tournois en PGN, Lichess) avec « ＋ Ajouter mes parties » plus bas : Stockfish les relit ici automatiquement.</p>
          ) : null}
          {scan && (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted" role="status">
              <span className="size-3 animate-spin rounded-full border-2 border-neon border-t-transparent" aria-hidden />
              Stockfish relit ta partie contre {scan.opp} ({Math.round((100 * scan.step) / Math.max(1, scan.total))} %) · encore {scan.left} partie{scan.left > 1 ? "s" : ""}
              <button type="button" onClick={() => setPaused(true)} className="rounded px-1.5 text-muted underline hover:text-text">pause</button>
            </p>
          )}
          {paused && !!todo?.length && <p className="mt-3 text-xs text-muted">Analyse en pause ({todo.length} partie{todo.length > 1 ? "s" : ""} en attente). <button type="button" onClick={() => setPaused(false)} className="font-semibold text-neon underline">Reprendre</button></p>}
          {err === "fail" ? <p className="mt-2 text-sm text-danger">Impossible de charger tes parties pour l&apos;instant.</p> : err ? <p className="mt-2 text-sm text-muted">{err}</p> : null}
        </section>

        {enough && top && (
          <section className="panel flex flex-col gap-3 p-3 sm:p-4" aria-label="Ton ordonnance">
            <div>
              <h2 className="font-display text-lg font-semibold">Ton ordonnance</h2>
              <p className="text-xs text-muted">Du domaine qui te coûte le plus au moins coûteux. Chaque bouton lance tes propres positions, celles où tu as perdu ces points.</p>
            </div>
            <ul className="flex flex-col gap-2">{dx.leaks.slice(0, 6).map(leakCard)}</ul>
          </section>
        )}
        <section className="panel flex flex-col gap-3 p-3 sm:p-4" aria-label="Mes parties">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold">Mes parties</h2>
              <p className="text-xs text-muted">{games ? `${games.length} partie${games.length > 1 ? "s" : ""} · ${scanned.length} relue${scanned.length > 1 ? "s" : ""} par Stockfish` : "…"} · tes parties jouées ici comptent automatiquement ; ajoute celles de tes tournois et de Lichess pour un diagnostic complet.</p>
            </div>
            <button type="button" onClick={() => setShowImport((x) => !x)} aria-expanded={showImport} className="rounded-lg border border-line px-3.5 py-2 text-sm hover:border-neon/50">{showImport ? "Fermer" : "＋ Ajouter mes parties"}</button>
          </div>
          {showImport && (
            <div className="grid gap-3 md:grid-cols-2">
              <ImportPgn count={(games ?? []).filter((g) => g.source === "pgn").length} onImported={() => setReload((n) => n + 1)} />
              <ImportLichess defaultOpen onImported={() => setReload((n) => n + 1)} />
            </div>
          )}
        </section>
        {enough && !top && <p className="panel p-5 text-center text-sm text-muted">Aucune faute nette sur tes dernières parties : bravo. Continue, le diagnostic se met à jour à chaque partie.</p>}
        <p className="text-xs text-muted">Une faute « coûte » la baisse de tes chances de gain qu&apos;elle provoque (passer de 70 % à 20 % = 0,5 point). Les 10 premiers coups comptent pour l&apos;ouverture ; une finale gagnante (plus de 85 %) qui finit nulle ou perdue compte à part.</p>
      </div>
    </main>
  );
}
