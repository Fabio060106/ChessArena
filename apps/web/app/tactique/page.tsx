"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { RepertoireGame } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { StaticBoard } from "../../components/StaticBoard";
import { TacticTrainer } from "../../components/TacticTrainer";
import { ReminderToggle } from "../../components/ReminderToggle";
import { asDoc, type RepertoireDoc } from "../../lib/repertoire";
import { addTactics, TACTIC_MASTERED, tacticThemes, tacticsOf, weakThemes, type TacticCard, type Theme } from "../../lib/tactics";
import { scanEndgame, scanGame } from "../../lib/tacticScan";
import { addEndgame, endgamesOf, isEndgameCard, type EndgameCard } from "../../lib/endgames";
import { EndgameTrainer } from "../../components/EndgameTrainer";
import { canUseThreads, Engine, ENGINE_MT_URL } from "../../lib/engine";
import { frSan, moveNumber } from "../../lib/course";
import { getJson } from "../../lib/fetchRetry";
import { diagnose, fmtPoints, trend, type Area, type Leak } from "../../lib/diagnosis";
import { ImportPgn } from "../../components/ImportPgn";
import { useAutoImport } from "../../lib/autoImport";
import { ImportLichess } from "../../components/ImportLichess";
import { afterSave, saveRepertoire } from "../../lib/repertoireSync";

type Item = TacticCard & { key: string };
const moveAt = (ply: number, san: string) => `${moveNumber(ply, true)}${frSan(san)}`;
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/**
 * Tactique : uniquement tes parties jouées sur ChessAurum, et uniquement les positions où tu as fauté. Le site analyse
 * tes parties avec Stockfish (dans ton navigateur), garde chaque faute comme un exercice « trouve le coup » et te les
 * redemande en répétition espacée. Personne d'autre ne voit tes parties ni tes exercices.
 */
export default function TactiquePage() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [games, setGames] = useState<RepertoireGame[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [training, setTraining] = useState<Item[] | null>(null);
  const [endTraining, setEndTraining] = useState<Array<EndgameCard & { key: string }> | null>(null);
  const [filter, setFilter] = useState<"due" | "all" | "done">("due");
  const [theme, setTheme] = useState<Theme | null>(null);
  const [shownN, setShownN] = useState(16);
  const dirty = useRef(false);
  const base = useRef<RepertoireDoc | null>(null);

  useEffect(() => {
    const back = () => router.replace(`/?next=${encodeURIComponent("/tactique")}`);
    fetch("/api/session", { cache: "no-store" }).then(async (r) => (r.ok ? setMe(((await r.json()) as { userId: string }).userId) : back())).catch(back);
  }, [router]);
  // « Corriger mes fautes » en fin de partie : /tactique?g=<partie> analyse d'abord cette partie et lance ses exercices
  const [focus, setFocus] = useState<string | null>(null);
  const [focusMsg, setFocusMsg] = useState<string | null>(null);
  useEffect(() => { const g = new URLSearchParams(window.location.search).get("g"); if (g && /^[0-9a-f-]{36}$/i.test(g)) setFocus(g); }, []);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!me) return;
    void getJson<{ data: unknown; games?: RepertoireGame[] }>("/api/repertoire", () => setErr("Le serveur se réveille, tes parties arrivent (jusqu'à une minute)…")).then((r) => {
      if (!r.ok) { setErr("fail"); return; }
      setErr(null);
      const d = asDoc(r.data.data); base.current = d; setDoc((cur) => cur ?? d);
      // toutes tes parties (jouées ici, importées de Lichess ou en PGN), les plus récentes d'abord
      const list = [...(r.data.games ?? [])].sort((a, b) => b.endedAt.localeCompare(a.endedAt));
      setGames(list);
      // la partie qui vient de se terminer peut mettre quelques secondes à être enregistrée : on réessaie
      const want = new URLSearchParams(window.location.search).get("g");
      if (want && !list.some((g) => g.gameId === want) && reload < 4) setTimeout(() => setReload((n) => n + 1), 2500);
    });
  }, [me, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // enregistrement (fusionné avec un autre appareil) au fil de l'analyse et des exercices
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
  useEffect(() => {
    const flush = () => { if (dirty.current && doc) void fetch("/api/repertoire", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: doc }), keepalive: true }).catch(() => {}); };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [doc]);

  // ——— analyse de tes parties (Stockfish dans le navigateur), une partie après l'autre ———
  const [paused, setPaused] = useState(false);
  const [scan, setScan] = useState<{ game: RepertoireGame; step: number; total: number; done: number; left: number } | null>(null);
  const todo = useMemo(() => {
    if (!doc || !games) return null;
    const seen = new Set(doc.tscan ?? []);
    // Stockfish relit tes RECENT_GAMES dernières parties (et celle que tu viens de jouer)
    const recent = games.slice(0, RECENT_GAMES);
    const left = [...recent, ...games.filter((g) => g.gameId === focus && !recent.includes(g))].filter((g) => !seen.has(g.gameId));
    return focus ? [...left.filter((g) => g.gameId === focus), ...left.filter((g) => g.gameId !== focus)] : left;
  }, [doc, games, focus]);
  const started = useRef(false);
  // la liste à jour (une partie peut arriver pendant l'analyse : celle qu'on vient de jouer passe devant)
  const todoRef = useRef(todo);
  todoRef.current = todo;
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!todo || paused || training || started.current || !todo.length) return;
    started.current = true;
    let stop = false;
    const mt = canUseThreads();
    const threads = mt ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
    let engine: Engine;
    try { engine = mt ? new Engine(ENGINE_MT_URL, 64, { threads }) : new Engine(undefined, 32); } catch { started.current = false; return; }
    const tried = new Set<string>();
    void (async () => {
      let n = 0;
      for (;;) {
        if (stop) break;
        const left = (todoRef.current ?? []).filter((x) => !tried.has(x.gameId));
        const g = left[0];
        if (!g) break;
        tried.add(g.gameId);
        setScan({ game: g, step: 0, total: 1, done: n, left: left.length });
        const cards = await scanGame(engine, g, { quick: mt ? 11 : 9, deep: mt ? 17 : 14, stopped: () => stop, onStep: (step, total) => setScan((s) => (s ? { ...s, step, total } : s)) });
        if (cards === null || stop) break;
        update((d) => addTactics(d, g.gameId, cards));
        n++;
        // laisse React prendre en compte la partie analysée avant de choisir la suivante
        await new Promise((r) => setTimeout(r, 50));
      }
      if (!stop) { setScan(null); started.current = false; engine.terminate(); setRound((x) => x + 1); }
    })();
    return () => { stop = true; started.current = false; engine.terminate(); setScan(null); };
  }, [todo === null, (todo?.length ?? 0) > 0, paused, training, round]); // eslint-disable-line react-hooks/exhaustive-deps

  // ——— finales gâchées : après la tactique, seulement les positions de finale des parties non gagnées ———
  const [escanning, setEscanning] = useState<string | null>(null);
  const etodo = useMemo(() => {
    if (!doc || !games) return null;
    const done = new Set(doc.escan ?? []), tdone = new Set(doc.tscan ?? []);
    return games.slice(0, RECENT_GAMES).filter((g) => !done.has(g.gameId) && tdone.has(g.gameId));
  }, [doc, games]);
  const estarted = useRef(false);
  useEffect(() => {
    if (!etodo || !etodo.length || (todo?.length ?? 0) > 0 || scan || paused || training || endTraining || estarted.current) return;
    estarted.current = true;
    let stop = false;
    let engine: Engine;
    try { engine = new Engine(undefined, 32); } catch { estarted.current = false; return; }
    void (async () => {
      for (const g of etodo) {
        if (stop) break;
        if (g.outcome === "win") { update((d) => addEndgame(d, null, g.gameId)); continue; }
        setEscanning(g.opponent);
        const card = await scanEndgame(engine, g, { stopped: () => stop });
        if (card === undefined || stop) break;
        update((d) => addEndgame(d, card, g.gameId));
      }
      setEscanning(null); estarted.current = false; engine.terminate();
    })();
    return () => { stop = true; estarted.current = false; engine.terminate(); setEscanning(null); };
  }, [etodo === null, (etodo?.length ?? 0) > 0, (todo?.length ?? 0) > 0, !!scan, paused, !!training, !!endTraining]); // eslint-disable-line react-hooks/exhaustive-deps
  const ends = useMemo(() => endgamesOf(doc), [doc]);

  const t = useMemo(() => tacticsOf(doc), [doc]);
  useEffect(() => {
    if (!focus || !doc || !games || !(doc.tscan ?? []).includes(focus)) return;
    const mine = t.all.filter((c) => c.game === focus).sort((a, b) => a.ply - b.ply);
    const g = games.find((x) => x.gameId === focus);
    setFocus(null);
    window.history.replaceState(null, "", "/tactique");
    if (mine.length) setTraining(mine);
    else setFocusMsg(`Aucune faute nette dans ta partie contre ${g?.opponent ?? "ton adversaire"} : rien à corriger ✓`);
  }, [focus, doc, games, t]);
  const themeOf = useMemo(() => new Map(t.all.map((c) => [c.key, tacticThemes(c)[0]!])), [t]);
  const weak = useMemo(() => weakThemes(t.all), [t]);
  const list = useMemo(() => {
    const all = [...t.all].sort((a, b) => b.date.localeCompare(a.date) || a.ply - b.ply);
    const l = filter === "due" ? t.due : filter === "done" ? all.filter((c) => c.streak >= TACTIC_MASTERED) : all;
    return theme ? l.filter((c) => themeOf.get(c.key) === theme) : l;
  }, [t, filter, theme, themeOf]);
  // la partie d'une position : pour remonter ses coups pendant l'exercice
  const pgnOf = useCallback((id: string) => games?.find((g) => g.gameId === id)?.pgn, [games]);

  if (endTraining && doc) {
    return <main className="arena-app"><EndgameTrainer key={endTraining.map((x) => x.key).join(",")} items={endTraining} update={update} onDone={() => setEndTraining(null)} /></main>;
  }
  if (training && doc) {
    return <main className="arena-app"><TacticTrainer key={training.map((x) => x.key).join(",")} items={training} update={update} pgnOf={pgnOf} onDone={() => setTraining(null)} /></main>;
  }
  const scanned = games && doc ? games.filter((g) => (doc.tscan ?? []).includes(g.gameId)).length : 0;
  return (
    <main className="arena-app pb-16">
      <PageHeader title="Mes erreurs" active="/tactique" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-3 sm:px-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="font-display text-2xl font-bold">Mes erreurs</h1>{doc && <ReminderToggle doc={doc} onSaved={(d) => { base.current = d; setDoc(d); }} />}</div>
          <p className="text-sm text-muted">Stockfish relit tes parties : chaque position où tu as fauté devient un exercice. Trouve le coup que tu n&apos;as pas vu ; le site te le redemande jusqu&apos;à ce que le réflexe soit acquis.</p>
        </div>
        {doc && games && <Diagnosis doc={doc} games={games} onTrain={(l) => {
          const items = [...l.cards].sort((a, b) => Date.parse(a.due) - Date.parse(b.due)).slice(0, 10);
          if (l.area === "conversion") setEndTraining(items.filter(isEndgameCard) as Array<EndgameCard & { key: string }>); else setTraining(items.filter((c) => !isEndgameCard(c)));
        }} onImported={() => setReload((n) => n + 1)} />}

        {!doc || !games ? (
          <div className="panel p-5 text-sm text-muted">{err === "fail" ? <span className="flex flex-col items-start gap-2"><span>Impossible de charger tes parties pour l&apos;instant.</span><button type="button" onClick={() => window.location.reload()} className="neon-btn rounded-lg px-3 py-1.5 font-semibold text-text">Réessayer</button></span> : err ?? "Chargement de tes parties…"}</div>
        ) : !games.length ? (
          <div className="panel flex flex-col items-start gap-3 p-5 text-sm">
            <span className="text-muted">Tu n&apos;as pas encore de partie. Joue sur ChessAurum, ou ajoute tes parties de tournoi (PGN) et de Lichess ci-dessus : chaque faute deviendra un exercice, rien qu&apos;à toi.</span>
            <a href="/play" className="neon-btn rounded-lg px-4 py-2 font-semibold">Jouer une partie</a>
          </div>
        ) : (
          <>
            <section className="panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center" aria-label="Ta séance">
              <div className="min-w-0 flex-1">
                <p className="font-display text-2xl font-bold tabular sm:text-3xl">{t.due.length ? <><span className="text-neon">{t.due.length}</span> position{t.due.length > 1 ? "s" : ""} à revoir</> : t.all.length ? "Tout est revu ✓" : scan ? "Analyse en cours…" : "Aucune faute trouvée"}</p>
                <p className="text-sm text-muted">{t.all.length ? `${plural(t.all.length, "exercice")} tiré${t.all.length > 1 ? "s" : ""} de ${plural(scanned, "partie")} · ${t.mastered} maîtrisé${t.mastered > 1 ? "s" : ""}` : `${plural(scanned, "partie")} analysée${scanned > 1 ? "s" : ""} sur ${Math.min(games.length, RECENT_GAMES)}${games.length > RECENT_GAMES ? ` (tes ${RECENT_GAMES} dernières)` : ""}`}{!t.due.length && t.all.length ? " · reviens demain, ou rejoue n'importe quelle position ci-dessous." : ""}</p>
              </div>
              <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
                {t.due.length > 0 && <button type="button" onClick={() => setTraining(t.due)} className="neon-btn w-full rounded-xl px-6 py-3 text-base font-semibold sm:w-auto">▶ S&apos;entraîner</button>}
                <a href="/repertoire/seance" className="text-center text-xs font-semibold text-muted hover:text-neon sm:text-right">Ma séance du jour (ouvertures, erreurs, livres) →</a>
              </div>
            </section>

            {focus && (
              <p className="rounded-xl border border-neon/40 bg-neon/10 px-4 py-3 text-sm" role="status">
                {games.some((g) => g.gameId === focus) ? "Analyse de la partie que tu viens de jouer… tes fautes arrivent dans quelques secondes." : "Ta partie est en cours d'enregistrement…"}
              </p>
            )}
            {focusMsg && <p className="rounded-xl border border-win/40 bg-win/10 px-4 py-3 text-sm" role="status">{focusMsg}</p>}

            {(ends.all.length > 0 || escanning) && (
              <section aria-label="Finales gâchées" className="panel p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-semibold">Finales gâchées</h2>
                    <p className="text-xs text-muted">Tu étais gagnant, la partie ne l&apos;a pas été : rejoue la finale contre Stockfish jusqu&apos;à la gagner.{escanning ? ` · recherche dans ta partie contre ${escanning}…` : ""}</p>
                  </div>
                  {ends.due.length > 0 && <button type="button" onClick={() => setEndTraining(ends.due)} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">▶ Gagner mes finales ({ends.due.length})</button>}
                </div>
                {ends.all.length > 0 && (
                  <ul className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
                    {[...ends.all].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map((c) => (
                      <li key={c.key}>
                        <button type="button" onClick={() => setEndTraining([c])} className="flex w-full min-w-0 flex-col gap-2 rounded-xl bg-surface-2/60 p-1.5 text-left transition hover:bg-surface-2 sm:p-2.5" title="Rejouer cette finale">
                          <StaticBoard fen={c.fen} orientation={c.color} marks={[]} label={`Finale contre ${c.opp}`} />
                          <span className="min-w-0 px-0.5 text-xs text-muted">
                            <span className="block truncate">contre {c.opp} · {day(c.date)}</span>
                            <span className="block text-[13px] text-text">{c.before} % de gain → {c.result === "draw" ? "nulle" : "défaite"}</span>
                            <span className="block">{c.streak >= 3 ? <span className="font-semibold text-win">maîtrisée ✓</span> : Date.parse(c.due) <= Date.now() ? <span className="font-semibold text-neon">à gagner</span> : `dans ${Math.max(1, Math.ceil((Date.parse(c.due) - Date.now()) / 86_400_000))} j`}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted" role="status">
              {scan ? (
                <>
                  <span className="inline-block size-2 animate-pulse rounded-full bg-neon" aria-hidden />
                  <span>Analyse de tes parties avec Stockfish : {scan.done + 1} / {scan.done + scan.left} · contre {scan.game.opponent} ({Math.round((100 * scan.step) / Math.max(1, scan.total))} %)</span>
                  <button type="button" onClick={() => setPaused(true)} className="rounded-md border border-line px-2 py-0.5 hover:text-text">Pause</button>
                </>
              ) : todo && todo.length ? (
                <><span>{plural(todo.length, "partie")} pas encore analysée{todo.length > 1 ? "s" : ""}.</span><button type="button" onClick={() => setPaused(false)} className="rounded-md border border-neon/50 px-2 py-0.5 font-semibold text-neon">Reprendre l&apos;analyse</button></>
              ) : <span>Toutes tes parties sont analysées ✓ Les prochaines le seront dès que tu reviens ici.</span>}
              <span className="basis-full">L&apos;analyse tourne dans ton navigateur pendant que la page est ouverte ; tes parties et tes exercices restent privés.</span>
            </div>

            {weak.length > 0 && t.all.length >= 3 && (
              <section aria-label="Tes points faibles" className="panel p-4">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-base font-semibold">Tes points faibles</h2>
                  <span className="text-xs text-muted">Les thèmes que tu rates le plus dans tes parties · clique pour t&apos;y entraîner</span>
                </div>
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {weak.slice(0, 8).map((w) => (
                    <li key={w.theme}>
                      <button type="button" onClick={() => { setTheme(theme === w.theme ? null : w.theme); setFilter("all"); setShownN(16); }} aria-pressed={theme === w.theme}
                        className={`flex w-full flex-col gap-1.5 rounded-xl p-3 text-left transition ${theme === w.theme ? "bg-neon/15 ring-1 ring-neon/60" : "bg-surface-2/60 hover:bg-surface-2"}`}>
                        <span className="flex items-baseline justify-between gap-2"><b className="text-sm">{w.theme}</b><span className="text-xs text-muted tabular">{w.total} position{w.total > 1 ? "s" : ""}</span></span>
                        <span className="flex h-1.5 overflow-hidden rounded-full bg-surface"><span className="bg-win" style={{ width: `${(100 * w.mastered) / w.total}%` }} /><span className="bg-danger/80" style={{ width: `${(100 * w.missed) / w.total}%` }} /></span>
                        <span className="text-xs text-muted">{w.missed ? <><b className="text-danger">{w.missed}</b> à travailler</> : <span className="text-win">maîtrisé ✓</span>}{w.mastered ? ` · ${w.mastered} maîtrisée${w.mastered > 1 ? "s" : ""}` : ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {theme && (() => { const items = t.all.filter((c) => themeOf.get(c.key) === theme); return (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                    <button type="button" onClick={() => setTraining(items)} className="neon-btn rounded-lg px-4 py-2 font-semibold">▶ S&apos;entraîner : {theme} ({items.length})</button>
                    <button type="button" onClick={() => setTheme(null)} className="text-xs text-muted hover:text-text">Tous les thèmes</button>
                  </div>
                ); })()}
              </section>
            )}

            {t.all.length > 0 && (
              <section aria-label="Tes positions" className="panel p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold">Tes positions</h2>
                  <div className="flex gap-1 text-xs" role="group" aria-label="Filtrer">
                    {([["due", `À revoir (${t.due.length})`], ["all", `Toutes (${t.all.length})`], ["done", `Maîtrisées (${t.mastered})`]] as const).map(([k, label]) => (
                      <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setShownN(16); }} className={`rounded-lg px-2.5 py-1 font-semibold ${filter === k ? "bg-neon/15 text-neon ring-1 ring-neon/50" : "text-muted hover:bg-surface-2 hover:text-text"}`}>{label}</button>
                    ))}
                  </div>
                </div>
                {list.length ? (
                  <ul className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
                    {list.slice(0, shownN).map((c) => {
                      const done = c.streak >= TACTIC_MASTERED, due = Date.parse(c.due) <= Date.now();
                      return (
                        <li key={c.key}>
                          <button type="button" onClick={() => setTraining([c])} className="flex w-full min-w-0 flex-col gap-2 rounded-xl bg-surface-2/60 p-1.5 text-left transition hover:bg-surface-2 sm:p-2.5" title="S'entraîner sur cette position">
                            <StaticBoard fen={c.fen} orientation={c.color} marks={c.last ? [{ square: c.last.slice(0, 2), color: "rgba(0,229,255,.35)" }, { square: c.last.slice(2, 4), color: "rgba(0,229,255,.35)" }] : []} label={`Position contre ${c.opp}`} />
                            <span className="min-w-0 px-0.5">
                              <span className="flex items-center justify-between gap-1 text-xs text-muted"><span className="truncate">contre {c.opp} · {day(c.date)}</span><span className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-text">{themeOf.get(c.key)}</span></span>
                              <span className="block text-[13px] sm:text-sm">Tu as joué <b className="text-danger">{moveAt(c.ply, c.played)}</b>{c.mate ? <span className="text-gold"> · mat en {c.mate}</span> : null}</span>
                              <span className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted">
                                <span className="tabular">{c.before} % → {c.after} %</span>
                                {done ? <span className="font-semibold text-win">maîtrisée ✓</span> : due ? <span className="font-semibold text-neon">à revoir</span> : <span>dans {Math.max(1, Math.ceil((Date.parse(c.due) - Date.now()) / 86_400_000))} j</span>}
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="text-sm text-muted">{filter === "due" ? "Rien à revoir pour l'instant ✓" : "Aucune position ici pour l'instant."}</p>}
                {list.length > shownN && <button type="button" onClick={() => setShownN((n) => n + 16)} className="mt-3 w-full rounded-lg border border-line px-3 py-2 text-sm text-muted hover:text-text">Voir plus ({list.length - shownN})</button>}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}

/** Parties relues par Stockfish : les plus récentes (le diagnostic compare les 20 dernières aux 20 d'avant). */
const RECENT_GAMES = 40;
const AREA: Record<Area, { label: string; color: string }> = {
  ouverture: { label: "Ouverture", color: "bg-neon-2" },
  tactique: { label: "Tactique", color: "bg-neon" },
  finale: { label: "Finales", color: "bg-gold" },
  conversion: { label: "Finales gagnantes gâchées", color: "bg-danger" },
};
const TREND = { mieux: ["↘ en progrès", "text-win"], pire: ["↗ en recul", "text-danger"], stable: ["→ stable", "text-muted"] } as const;

/**
 * Où partent tes points : sur tes 20 dernières parties relues, ce que t'ont coûté tes fautes, par domaine, et la
 * comparaison avec les 20 d'avant. Chaque domaine lance ses positions. En dessous : ajouter tes parties d'ailleurs.
 */
function Diagnosis({ doc, games, onTrain, onImported }: { doc: RepertoireDoc; games: RepertoireGame[]; onTrain: (l: Leak) => void; onImported: () => void }) {
  const [more, setMore] = useState(false);
  const [imp, setImp] = useState(false);
  const scannedGames = useMemo(() => { const t = new Set(doc.tscan ?? []); return games.filter((g) => t.has(g.gameId)); }, [doc, games]);
  const dx = useMemo(() => diagnose(doc.tactics, scannedGames, 20), [doc, scannedGames]);
  const maxArea = Math.max(0.01, ...Object.values(dx.byArea));
  const enough = dx.games >= 5;
  const pgnCount = games.filter((g) => g.source === "pgn").length;
  // tes nouvelles parties Chess.com / Lichess arrivent d'elles-mêmes
  const syncing = useAutoImport(() => onImported());
  return (
    <section className="panel flex flex-col gap-3 p-4 sm:p-5" aria-label="Où partent tes points">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold">Où partent tes points</h2>
          <p className="text-xs text-muted">{enough ? `Sur tes ${dx.games} dernières parties relues par Stockfish : une faute coûte la baisse de tes chances qu'elle provoque.` : `Il faut au moins 5 parties relues pour un diagnostic fiable (${scannedGames.length} pour l'instant).`}</p>
        </div>
        <button type="button" onClick={() => setImp((x) => !x)} aria-expanded={imp} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold hover:border-neon/50">{imp ? "Fermer" : "＋ Ajouter mes parties (Chess.com, Lichess, tournois)"}</button>
      </div>
      {syncing && <p role="status" className="text-xs text-muted">🔄 Tes nouvelles parties {syncing} arrivent : Stockfish les relira ensuite.</p>}
      {imp && (
        <div className="grid gap-3 md:grid-cols-2">
          <ImportPgn count={pgnCount} onImported={onImported} />
          <ImportLichess defaultOpen onImported={onImported} />
        </div>
      )}
      {enough && (
        <div className="grid gap-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] md:items-center">
          <div>
            <p className="font-display text-3xl font-bold tabular">{fmtPoints(dx.points)}</p>
            <p className="text-xs text-muted">perdus, soit {fmtPoints(dx.points / dx.games)} par partie</p>
          </div>
          <ul className="flex flex-col gap-1.5" aria-label="Par domaine">
            {(Object.keys(AREA) as Area[]).map((a) => (
              <li key={a} className="grid grid-cols-[9.5rem_1fr_4.5rem] items-center gap-2 text-xs">
                <span className="truncate text-muted">{AREA[a].label}</span>
                <span className="h-2 overflow-hidden rounded-full bg-surface-2"><span className={`block h-full rounded-full ${AREA[a].color}`} style={{ width: `${(100 * dx.byArea[a]) / maxArea}%` }} /></span>
                <span className="text-right tabular">{fmtPoints(dx.byArea[a])}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {enough && dx.leaks.length > 0 && (
        <ul className="flex flex-col gap-2">
          {dx.leaks.slice(0, more ? 6 : 3).map((l, i) => {
            const tr = trend(l);
            return (
              <li key={l.key} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl p-3 ${i === 0 ? "bg-gold/10 ring-1 ring-gold/40" : "bg-surface-2/50"}`}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{i === 0 ? "Ta priorité : " : ""}{l.label}</p>
                  <p className="text-xs text-muted">{fmtPoints(l.points)} sur {l.games} partie{l.games > 1 ? "s" : ""}{tr ? <> · <span className={TREND[tr][1]}>{TREND[tr][0]}</span></> : null} · {l.advice}</p>
                </div>
                <button type="button" onClick={() => onTrain(l)} className={i === 0 ? "neon-btn rounded-lg px-3.5 py-2 text-sm font-semibold" : "rounded-lg border border-line px-3.5 py-2 text-sm hover:border-neon/50"}>
                  ▶ {l.area === "conversion" ? "Rejouer ces finales" : `${l.cards.length} position${l.cards.length > 1 ? "s" : ""}`}
                </button>
                {l.area === "ouverture" && <a href="/repertoire" className="rounded-lg border border-line px-3 py-2 text-sm hover:border-neon/50">📖 Mes ouvertures</a>}
              </li>
            );
          })}
          {dx.leaks.length > 3 && <li><button type="button" onClick={() => setMore((x) => !x)} className="text-xs text-muted hover:text-text">{more ? "Moins" : `Voir les ${Math.min(6, dx.leaks.length) - 3} autres domaines`}</button></li>}
        </ul>
      )}
    </section>
  );
}
