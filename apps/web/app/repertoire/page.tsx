"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { PageHeader } from "../../components/PageHeader";
import { useRouter } from "next/navigation";
import type { Color, RepertoireResponse } from "@chessarena/shared";
import { GameBoard } from "../../components/GameBoard";
import { ImportLichess } from "../../components/ImportLichess";
import { PrepPanel } from "../../components/PrepPanel";
import { ImportPgn } from "../../components/ImportPgn";
import { OwnGamesList } from "../../components/OwnGamesList";
import { OpeningAdvice } from "../../components/OpeningAdvice";
import { useSettings } from "../../lib/settings";
import { Engine, ENGINE_NAME, pvToSan, scoreToCp, terminalScore, winPct } from "../../lib/engine";
import {
  ACCEPT_LOSS, asDoc, buildTree, emptyDoc, exportPgn, fenKey, isDue, judge, lineLabel, pathsTo, playUci, positionsToAnalyse,
  repertoireMove, review, START, syncCards, turnOf, type Card, type RepertoireDoc, type RepNode, type Tree,
  drillKey, drillOrder, reviewLine,
} from "../../lib/repertoire";
import { coachAt, rankRepertoires, refRepertoire, type RefRepertoire } from "../../lib/coach";
import { loadOpeningBook, type OpeningBook } from "../../lib/openingBook";
import { loadWeapons, type Weapon } from "../../lib/weapons";
import { loadMasterMeta, masterMoves, type MasterMeta, type MasterMove } from "../../lib/masterDb";
import { MasterTable } from "../../components/MasterTable";
import { WeaknessPanel } from "../../components/WeaknessPanel";
import { analysisLink } from "../../lib/bot";
import { WeaponCard } from "../../components/WeaponCard";
import { candidatePositions, findWeapon, type Line } from "../../lib/personalWeapons";
import { asBases, basePgn, baseToTree, linesFromPgn, sideLabel, BASE_LIMITS } from "../../lib/bases";
import type { BasesDoc, UserBase } from "@chessarena/shared";
import { epdOf } from "../../lib/openingBook";

const ANALYSIS_DEPTH = 14;
const MARK_CLS: Record<string, string> = { "??": "text-danger", "?": "text-[#fb923c]", "?!": "text-gold" };
const COLOR_NAME = { w: "Blancs", b: "Noirs" } as const;

/**
 * Mon répertoire : une seule source à la fois (tes parties avec les Blancs ou les Noirs, ou une base importée de
 * ChessBase), et cinq rubriques claires : l'explorer (avec la base de maîtres à chaque position), les faiblesses
 * du 1er au 15e coup, les armes, l'entraînement, l'import.
 */
type Tab = "prepa" | "explorer" | "faiblesses" | "armes" | "entrainement" | "importer";
const TABS: Array<[Tab, string, string]> = [
  ["prepa", "Ma prépa", "Tes coups à corriger et tes armes dans les positions théoriques (Stockfish, Leela, Maia)"],
  ["explorer", "Explorer", "L'arbre de ton répertoire, coup par coup, avec la base de maîtres"],
  ["faiblesses", "Faiblesses", "Trous, coups douteux, lignes trop courtes : du 1er au 15e coup"],
  ["armes", "Armes", "Coups rares et solides qui posent des problèmes"],
  ["entrainement", "S'entraîner", "Tes erreurs d'ouverture et la théorie, en répétition espacée"],
  ["importer", "Importer", "Tes parties (Lichess, PGN) et tes bases ChessBase"],
];

export default function RepertoirePage() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [resp, setResp] = useState<RepertoireResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [doc, setDoc] = useState<RepertoireDoc>(emptyDoc);
  const [color, setColor] = useState<Color>("w");
  const [mode, setMode] = useState<"tree" | "train" | "drill">("tree");
  const [tab, setTab] = useState<Tab>("explorer");
  const [source, setSource] = useState<string>("games");
  const [bases, setBases] = useState<BasesDoc | null>(null);
  const [goto, setGoto] = useState<{ sans: string[]; n: number }>({ sans: [], n: 0 });
  const [book, setBook] = useState<OpeningBook | null>(null);
  useEffect(() => { void loadOpeningBook().then(setBook); }, []);
  const [trainKey, setTrainKey] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const engineRef = useRef<Engine | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    const back = () => router.replace(`/?next=${encodeURIComponent("/repertoire")}`);
    fetch("/api/session", { cache: "no-store" })
      .then(async (r) => (r.ok ? setMe(((await r.json()) as { userId: string }).userId) : back()))
      .catch(back);
  }, [router]);

  useEffect(() => {
    if (!me) return;
    void fetch("/api/bases", { cache: "no-store" }).then(async (r) => setBases(r.ok ? asBases(((await r.json()) as { data: unknown }).data) : asBases(null))).catch(() => setBases(asBases(null)));
  }, [me]);

  useEffect(() => {
    if (!me) return;
    fetch("/api/repertoire", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 503 ? "db" : "net");
        const d = (await r.json()) as RepertoireResponse;
        setResp(d);
        if (reload === 0) setDoc(asDoc(d.data));
        started.current = false;
        // couleur par défaut : celle avec le plus de parties
        const w = d.games.filter((g) => g.color === "w").length;
        setColor(w >= d.games.length - w ? "w" : "b");
      })
      .catch((e: Error) => setLoadError(e.message === "db"
        ? "Le répertoire nécessite la base de données du serveur."
        : "Impossible de charger tes parties (le serveur se réveille peut-être : réessaie dans une minute)."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, reload]);
  // première visite sans parties ni base : on commence par l'import
  useEffect(() => { if (resp && bases && resp.games.length < 5 && !bases.bases.length) setTab("importer"); }, [resp, bases]);
  // une base existe et peu de parties : on l'ouvre par défaut
  useEffect(() => { if (resp && bases?.bases.length && resp.games.length < 10 && source === "games") setSource(`base:${bases.bases[0]!.id}`); }, [resp, bases]); // eslint-disable-line react-hooks/exhaustive-deps
  const onImported = useCallback(() => setReload((n) => n + 1), []);

  useEffect(() => () => engineRef.current?.terminate(), []);
  const engine = useCallback(() => (engineRef.current ??= new Engine()), []);

  const trees = useMemo(() => ({
    w: buildTree(resp?.games ?? [], "w"),
    b: buildTree(resp?.games ?? [], "b"),
  }), [resp]);
  const paths = useMemo(() => ({ w: pathsTo(trees.w), b: pathsTo(trees.b) }), [trees]);
  const base = source.startsWith("base:") ? bases?.bases.find((b) => `base:${b.id}` === source) ?? null : null;
  const activeTree = useMemo(() => (base ? baseToTree(base) : trees[color]), [base, trees, color]);
  const activePaths = useMemo(() => (base ? pathsTo(activeTree) : paths[color]), [base, activeTree, paths, color]);
  const side: Color = base ? base.side : color;
  // répertoire de référence (théorie) : choisi par le joueur, sinon le plus proche de ses lignes
  const ranked = useMemo(() => ({
    w: rankRepertoires("w", new Set((side === "w" ? activeTree : trees.w).nodes.keys())),
    b: rankRepertoires("b", new Set((side === "b" ? activeTree : trees.b).nodes.keys())),
  }), [trees, activeTree, side]);

  // ─── Enregistrement (différé) ───────────────────────────────────────────────
  const update = useCallback((f: (d: RepertoireDoc) => RepertoireDoc) => { dirty.current = true; setDoc(f); }, []);
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => {
      dirty.current = false;
      setSaveState("saving");
      fetch("/api/repertoire", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: doc }) })
        .then((r) => setSaveState(r.ok ? "saved" : "error"))
        .catch(() => setSaveState("error"));
    }, 800);
    return () => clearTimeout(t);
  }, [doc]);

  // ─── Analyse Stockfish des positions de tes parties (automatique, en cache) ──
  const pending = useMemo(() => [...positionsToAnalyse(trees.w, doc), ...positionsToAnalyse(trees.b, doc)], [trees, doc]);
  const running = useRef(false);
  const analyse = useCallback(async () => {
    if (running.current || !resp) return;
    running.current = true;
    const todo = [...positionsToAnalyse(trees.w, doc), ...positionsToAnalyse(trees.b, doc)];
    const found: RepertoireDoc["evals"] = {};
    setProgress({ done: 0, total: todo.length });
    try {
      const eng = engine();
      for (let i = 0; i < todo.length; i++) {
        const fen = todo[i]!;
        const term = terminalScore(fen);
        if (term) found[fenKey(fen)] = { cp: scoreToCp(term), best: null, bestSan: null, depth: 0 };
        else {
          const l = await eng.analyse(fen, ANALYSIS_DEPTH);
          if (l) found[fenKey(fen)] = { cp: scoreToCp(l.score), best: l.pv[0] ?? null, bestSan: l.pv[0] ? pvToSan(fen, [l.pv[0]])[0] ?? null : null, depth: l.depth };
        }
        setProgress({ done: i + 1, total: todo.length });
        if (i % 20 === 19 || i === todo.length - 1) {
          const batch = { ...found };
          update((d) => ({ ...d, evals: { ...d.evals, ...batch } }));
        }
      }
      update((d) => syncCards(trees.b, syncCards(trees.w, d)));
    } finally {
      running.current = false;
      setProgress(null);
    }
  }, [resp, trees, doc, engine, update]);
  const started = useRef(false);
  useEffect(() => {
    if (!resp || started.current) return;
    started.current = true;
    if (pending.length > 0) void analyse();
    else update((d) => syncCards(trees.b, syncCards(trees.w, d)));
  }, [resp, pending.length, analyse, trees, update]);

  const refId = doc.refs?.[side] ?? ranked[side][0]?.id ?? null;
  const ref = useMemo(() => (refId ? refRepertoire(refId) : null), [refId]);
  const drillLines = useMemo(() => (ref ? ref.sections.flatMap((r) => r.lines.map((l) => ({ key: drillKey(r.id, l.name), rep: r.id, name: l.name, moves: l.moves, note: l.note }))) : []), [ref]);
  const drillsDue = useMemo(() => {
    const o = drillOrder(drillLines, doc);
    return o.filter((l) => l.status === "due").length + Math.min(3, o.filter((l) => l.status === "new").length);
  }, [drillLines, doc]);
  const cards = useMemo(() => Object.values(doc.cards), [doc.cards]);
  const due = useMemo(() => cards.filter((c) => isDue(c)).sort((a, b) => b.times - a.times), [cards]);
  // à ton trait : les coups de ton répertoire (une base : tous ses coups ; tes parties : ton coup habituel ou corrigé)
  const myMoves = useCallback((n: RepNode) => {
    if (base) return n.moves;
    const r = repertoireMove(n, n.key, doc);
    return r ? [r] : [];
  }, [base, doc]);

  const download = () => {
    const pgn = base ? basePgn(base) : exportPgn(activeTree, doc, me ?? "Joueur");
    const url = URL.createObjectURL(new Blob(["﻿" + pgn], { type: "application/x-chess-pgn;charset=utf-8" }));
    const name = base ? base.name.replace(/[^\p{L}\p{N}\- ]+/gu, "_") : `repertoire-${color === "w" ? "blancs" : "noirs"}-${me}`;
    const a = Object.assign(document.createElement("a"), { href: url, download: `${name}.pgn` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const startTraining = (key?: string) => { setTrainKey(key ?? due[0]?.key ?? null); setMode("train"); setTab("entrainement"); window.scrollTo({ top: 0, behavior: "instant" }); };
  const show = (sans: string[]) => { setGoto((g) => ({ sans, n: g.n + 1 })); setTab("explorer"); setMode("tree"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const sourceLabel = base ? `${base.name} (${sideLabel(base.side)})` : `tes parties avec les ${COLOR_NAME[color]}`;

  return (
    <main className="arena-app">
      <PageHeader title="Mon répertoire" active="/repertoire">
        <a href="/play" className="neon-btn rounded-lg px-3 py-1.5 text-sm font-semibold">Jouer</a>
      </PageHeader>

      <div className="mx-auto max-w-[1400px] px-2 pb-8 sm:px-3 lg:px-6">
        {loadError && <p role="alert" className="mb-3 rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-sm text-danger">{loadError}</p>}
        {!resp && !loadError && <p className="px-1 text-sm text-muted">Chargement…</p>}
        {resp && (
          <>
            {/* ─── Quel répertoire ? ─── */}
            <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Répertoire affiché">
              <span className="mr-1 text-xs text-muted">Répertoire :</span>
              {(["w", "b"] as const).map((c) => (
                <button key={c} type="button" aria-pressed={!base && color === c} onClick={() => { setSource("games"); setColor(c); setMode("tree"); }}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${!base && color === c ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted hover:text-text"}`}>
                  <span className={`inline-block size-2.5 rounded-sm border border-line ${c === "w" ? "bg-[#E7ECF3]" : "bg-[#1C2233]"}`} />
                  Mes parties · {COLOR_NAME[c]} <span className="tabular font-normal">{trees[c].games}</span>
                </button>
              ))}
              {bases?.bases.map((b) => (
                <button key={b.id} type="button" aria-pressed={source === `base:${b.id}`} onClick={() => { setSource(`base:${b.id}`); setMode("tree"); }}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${source === `base:${b.id}` ? "border-gold/70 bg-gold/10 text-gold" : "border-line text-muted hover:text-text"}`}>
                  <span className={`inline-block size-2.5 rounded-sm border border-line ${b.side === "w" ? "bg-[#E7ECF3]" : "bg-[#1C2233]"}`} />
                  {b.name} <span className="tabular font-normal">{b.lines.length} lignes</span>
                </button>
              ))}
              <button type="button" onClick={() => setTab("importer")} className="rounded-full border border-dashed border-line px-3 py-1 text-xs text-muted hover:text-text">＋ Importer une base</button>
            </div>

            {/* ─── Rubriques ─── */}
            <div className="mb-1 flex gap-1 overflow-x-auto rounded-xl bg-surface-2 p-1" role="tablist" aria-label="Rubriques du répertoire">
              {TABS.map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); if (k !== "entrainement") setMode("tree"); }}
                  className={`flex-1 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold sm:text-sm ${tab === k ? "bg-ink text-text ring-1 ring-neon/40" : "text-muted hover:text-text"}`}>
                  {label}{k === "entrainement" && due.length + drillsDue > 0 ? <span className="ml-1 rounded-full bg-danger/20 px-1.5 text-[10px] text-danger">{due.length + drillsDue}</span> : null}
                </button>
              ))}
            </div>
            <p className="mb-3 px-1 text-xs text-muted">{TABS.find((t) => t[0] === tab)![2]}{tab !== "importer" ? ` · ${sourceLabel}` : ""}</p>

            {tab === "importer" && (
              <div className="flex flex-col gap-3">
                <BasesManager doc={bases} onChange={setBases} onOpen={(id) => { setSource(`base:${id}`); setTab("explorer"); }} />
                <ImportLichess onImported={onImported} defaultOpen={resp.games.length < 10} />
                <ImportPgn onImported={onImported} count={resp.games.filter((g) => g.source === "pgn").length} />
                <OwnGamesList games={resp.games} />
              </div>
            )}

            {tab === "prepa" && <PrepPanel onShow={(sans, c) => { setSource("games"); setColor(c); show(sans); }} />}

            {tab === "faiblesses" && (
              activeTree.games === 0
                ? <div className="panel p-4 text-sm text-muted">Rien à examiner : importe tes parties ou une base.</div>
                : <WeaknessPanel key={source + side} tree={activeTree} paths={activePaths} checkShort={!!base} myMoves={myMoves} seedEvals={doc.evals}
                    title={`Faiblesses : ${sourceLabel}`} onShow={show} />
            )}
            {tab === "faiblesses" && !base && resp.games.length > 0 && <div className="mt-3"><OpeningAdvice games={resp.games} /></div>}

            {tab === "armes" && (
              <div className="flex flex-col gap-3">
                <PersonalWeapons key={source + side} tree={activeTree} paths={activePaths} side={side} label={sourceLabel} />
                {ref && <a href={`/repertoire/livre/${ref.id}?onglet=armes`} className="panel p-3 text-sm font-semibold text-neon hover:underline">Les armes préparées du répertoire « {ref.sections[0]?.title ?? ref.id} » (calculées hors ligne, pièges vérifiés) →</a>}
              </div>
            )}

            {tab === "entrainement" && (
              mode === "drill" && ref
                ? <LineDrill key={ref.id + side} lines={drillLines} color={side} doc={doc} update={update} onDone={() => setMode("tree")} />
                : mode === "train"
                ? <Training key={trainKey ?? "none"} cardKey={trainKey} doc={doc} due={due} paths={paths} engine={engine} update={update}
                    onNext={(k) => setTrainKey(k)} onDone={() => setMode("tree")} />
                : (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="panel flex flex-col gap-2 p-4">
                      <h2 className="font-display text-base font-bold">Tes erreurs d'ouverture</h2>
                      <p className="text-sm text-muted">Les positions de tes parties où tu as joué un coup inférieur, à retrouver de toi-même. {due.length ? `${due.length} à faire aujourd'hui.` : "Rien à faire aujourd'hui."}</p>
                      <button type="button" disabled={!due.length || !!progress} onClick={() => startTraining()} className="neon-btn self-start rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40">S'entraîner{due.length ? ` · ${due.length}` : ""}</button>
                      {progress && <p className="text-xs text-muted">{ENGINE_NAME} analyse tes parties… {progress.done}/{progress.total}</p>}
                    </div>
                    <div className="panel flex flex-col gap-2 p-4">
                      <h2 className="font-display text-base font-bold">Réviser la théorie</h2>
                      <label className="flex flex-col gap-1 text-xs text-muted">
                        Théorie de référence ({COLOR_NAME[side]})
                        <select value={refId ?? ""} onChange={(e) => update((d) => ({ ...d, refs: { ...(d.refs ?? {}), [side]: e.target.value } }))}
                          className="rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm text-text">
                          {ranked[side].map((r) => <option key={r.id} value={r.id}>{r.title}{r.overlap ? ` · ${r.overlap} positions en commun` : ""}</option>)}
                        </select>
                      </label>
                      <button type="button" disabled={!ref} onClick={() => setMode("drill")} className="self-start rounded-lg border border-neon/50 px-4 py-2 text-sm font-semibold text-neon disabled:opacity-40">Réviser{drillsDue ? ` · ${drillsDue}` : ""}</button>
                    </div>
                  </div>
                )
            )}

            {tab === "explorer" && (
              <>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>{base ? `${base.lines.length} lignes` : `${activeTree.games} parties`}{!base && progress ? ` · ${ENGINE_NAME} analyse tes parties… ${progress.done}/${progress.total}` : ""}{saveState === "saving" ? " · enregistrement…" : saveState === "error" ? " · échec de l'enregistrement" : ""}</span>
                  <button type="button" disabled={activeTree.games === 0} onClick={download} className="ml-auto rounded-lg border border-line px-3 py-1.5 text-muted hover:text-text disabled:opacity-40" title="Fichier PGN avec variantes : ChessBase, Lichess, Chessable…">⬇ PGN pour ChessBase</button>
                </div>
                {activeTree.games === 0 && !ref
                  ? <div className="panel p-4 text-sm text-muted">Pas encore de partie avec les {COLOR_NAME[color]}. <a href="/play" className="text-neon underline">Joue une partie</a> ou importe tes parties.</div>
                  : <TreeView key={source + side} tree={activeTree} doc={doc} cards={base ? [] : cards.filter((c) => c.color === side)} paths={activePaths}
                      onTrain={startTraining} busy={!!progress} book={book} refRep={ref} isBase={!!base} goto={goto} />}
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}


// ═══ Navigation dans l'arbre ═════════════════════════════════════════════════
function TreeView({ tree, doc, cards, paths, onTrain, busy, book, refRep, isBase = false, goto }: {
  tree: Tree; doc: RepertoireDoc; cards: Card[]; paths: Map<string, string[]>; onTrain: (key: string) => void; busy: boolean;
  book: OpeningBook | null; refRep: RefRepertoire | null;
  /** une base importée (et non l'arbre tiré des parties) */
  isBase?: boolean;
  /** ouvrir une position précise (depuis les faiblesses) */
  goto?: { sans: string[]; n: number };
}) {
  const [settings] = useSettings();
  const [line, setLine] = useState<Array<{ uci: string; san: string; fen: string }>>([]);
  useEffect(() => {
    if (!goto?.n) return;
    const c = new Chess();
    const out: Array<{ uci: string; san: string; fen: string }> = [];
    for (const san of goto.sans) { try { const m = c.move(san); out.push({ uci: m.from + m.to + (m.promotion ?? ""), san: m.san, fen: c.fen() }); } catch { break; } }
    setLine(out);
  }, [goto?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const fen = line.at(-1)?.fen ?? START;
  const key = fenKey(fen);
  const node = tree.nodes.get(key);
  const mine = turnOf(fen) === tree.color;
  const rep = mine ? repertoireMove(node, key, doc) : null;
  const card = doc.cards[key];
  const go = (uci: string) => { const r = playUci(fen, uci); if (r) setLine((l) => [...l, { uci, san: r.san, fen: r.fen }]); };
  // base de parties de maîtres (facultative : rien n'est affiché tant qu'elle n'est pas installée)
  const [masterMeta, setMasterMeta] = useState<MasterMeta | null>(null);
  const [master, setMaster] = useState<{ fen: string; moves: MasterMove[] } | null>(null);
  useEffect(() => { void loadMasterMeta().then(setMasterMeta); }, []);
  const [weapons, setWeapons] = useState<Weapon[]>([]);
  useEffect(() => { void loadWeapons().then((f) => setWeapons(f ? Object.values(f.reps).flat() : [])); }, []);
  useEffect(() => {
    if (!masterMeta) return;
    let live = true;
    void masterMoves(fen).then((moves) => { if (live) setMaster({ fen, moves }); });
    return () => { live = false; };
  }, [fen, masterMeta]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") { setLine((l) => l.slice(0, -1)); e.preventDefault(); }
      else if (e.key === "ArrowUp" || e.key === "Home") { setLine([]); e.preventDefault(); }
      else if (e.key === "ArrowRight" && (rep ?? node?.moves[0])) { go((rep ?? node!.moves[0]!).uci); e.preventDefault(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // tant qu'elle n'est pas corrigée, l'erreur la plus jouée n'est pas présentée comme « coup de répertoire »
  const repIsError = !!rep && !rep.learned && !!card && card.played === rep.uci;
  const arrows: Array<{ from: string; to: string; color?: string }> = [];
  if (rep && !repIsError) arrows.push({ from: rep.uci.slice(0, 2), to: rep.uci.slice(2, 4), color: "#22c55e" });
  if (card && (repIsError || card.played !== rep?.uci)) arrows.push({ from: card.played.slice(0, 2), to: card.played.slice(2, 4), color: "#ef4444" });
  const errors = [...cards].sort((a, b) => Number(isDue(b)) - Number(isDue(a)) || b.times - a.times);
  const coach = coachAt({ line, color: tree.color, book, ref: refRep, userMoves: node?.moves ?? [], master: master?.fen === fen ? master.moves : [], weapons });
  const [showNotes, setShowNotes] = useState(false);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-start">
      <div className="min-w-0 max-lg:sticky max-lg:top-0 max-lg:z-30 max-lg:-mx-2 max-lg:border-b max-lg:border-line max-lg:bg-ink max-lg:px-2 max-lg:pb-1.5 max-lg:pt-1">
      <section data-board className="mx-auto flex w-full flex-col gap-1.5 max-w-[min(100%,42dvh)] sm:max-w-[min(100%,50dvh)] lg:max-w-[min(100%,max(320px,calc(100dvh_-_230px)))]">
        <div className="flex flex-wrap items-center gap-1 text-sm">
          <button type="button" onClick={() => setLine([])} className={`rounded px-1.5 py-0.5 ${line.length === 0 ? "bg-neon/15 text-neon" : "text-muted hover:text-text"}`}>Début</button>
          {line.map((s, i) => (
            <button key={i} type="button" onClick={() => setLine((l) => l.slice(0, i + 1))}
              className={`rounded px-1 py-0.5 font-medium ${i === line.length - 1 ? "bg-neon/15 text-neon" : "hover:bg-surface-2"}`}>
              {i % 2 === 0 ? `${i / 2 + 1}.` : ""}{s.san}
            </button>
          ))}
        </div>
        <GameBoard fen={fen} serverFen={fen} orientation={tree.color} myColor={tree.color} interactive={false} myTurn={false}
          lastMove={line.at(-1)?.uci ?? null} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates}
          onMove={() => false} onCancelPremoves={() => {}} arrows={arrows} />
        <div className="flex gap-1.5">
          <button type="button" className="flex-1 rounded-lg bg-surface-2 px-3 py-2 text-lg text-muted hover:text-text disabled:opacity-30" onClick={() => setLine([])} disabled={!line.length} aria-label="Début">⏮</button>
          <button type="button" className="flex-1 rounded-lg bg-surface-2 px-3 py-2 text-lg text-muted hover:text-text disabled:opacity-30" onClick={() => setLine((l) => l.slice(0, -1))} disabled={!line.length} aria-label="Coup précédent">◀</button>
          <button type="button" className="flex-1 rounded-lg bg-surface-2 px-3 py-2 text-lg text-muted hover:text-text disabled:opacity-30" disabled={!coach.moves[0]} onClick={() => coach.moves[0] && go((coach.moves.find((m) => m.rep.length) ?? coach.moves[0]).uci)} aria-label="Coup suivant (répertoire)">▶</button>
        </div>
        {coach.name && <p className="truncate text-center text-xs text-muted">{coach.name}{coach.eco ? ` · ${coach.eco}` : ""}</p>}
      </section>
      </div>

      <aside className="flex flex-col gap-3">
        <div><MasterTable meta={masterMeta} moves={master?.fen === fen ? master.moves : []} side={tree.color} highlight={new Set(node?.moves.map((m) => m.uci) ?? [])} onPlay={go} /></div>
        {card && (
          <div className={`panel p-3 ${isDue(card) ? "border-danger/50" : "border-win/40"}`}>
            <p className="text-sm font-semibold">
              {isDue(card) ? <span className="text-danger">Erreur récurrente</span> : <span className="text-win">Erreur corrigée ✓</span>}
            </p>
            <p className="mt-1 text-sm">
              Tu as joué <b>{card.playedSan}<span className={MARK_CLS[card.mark ?? ""]}>{card.mark}</span></b> dans {card.times} partie{card.times > 1 ? "s" : ""}.
              {!isDue(card) && doc.choices[key] && <> Ton coup de répertoire est maintenant <b className="text-win">{doc.choices[key]!.san}</b>.</>}
            </p>
            <button type="button" disabled={busy} onClick={() => onTrain(key)} className="neon-btn mt-2 w-full rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-40">
              {isDue(card) ? "Trouver le meilleur coup" : "Réviser cette position"}
            </button>
          </div>
        )}

        {/* ─── Le coach : ce qu'un GM dirait à côté de l'échiquier ─── */}
        <div role="region" className="panel flex flex-col gap-2.5 p-3" aria-label="Le coach">
          {coach.comment.length > 0 && (
            <div className="border-l-2 border-gold/60 pl-2.5 font-serif text-[14.5px] leading-relaxed">
              {coach.comment.map((c) => <p key={c}>{c}</p>)}
            </div>
          )}
          {line.length === 0 && <p className="text-[13px] text-muted">Parcours l'arbre coup par coup : à chaque position, le coach explique le dernier coup, montre ton répertoire, toutes les sous-lignes de la théorie et ce que tu as joué dans tes parties.</p>}
          {coach.notes.length > 0 && (
            <div className="rounded-lg bg-surface-2 p-2.5">
              <button type="button" onClick={() => setShowNotes((x) => !x)} className="flex w-full items-center justify-between text-left text-xs font-semibold text-neon" aria-expanded={showNotes}>
                <span>Ton répertoire passe ici : {coach.notes.length} ligne{coach.notes.length > 1 ? "s" : ""}</span><span>{showNotes ? "▲" : "▼"}</span>
              </button>
              {(showNotes || coach.notes.length === 1) && (
                <ul className="mt-1.5 flex flex-col gap-1.5">
                  {coach.notes.map((n) => <li key={n.line} className="text-[13px]"><b>{n.line}</b>{n.end ? " (fin de la ligne)" : ""} — <span className="text-muted">{n.note}</span></li>)}
                </ul>
              )}
            </div>
          )}
          <div>
            <p className="mb-1.5 text-[11px] uppercase tracking-wider text-muted">{mine ? "Ton coup ici" : "Les réponses possibles de l'adversaire"}{node ? ` · ${node.total} partie${node.total > 1 ? "s" : ""}` : ""}</p>
            {masterMeta && <p className="mb-1.5 text-[11px] text-muted">Maîtres : part des parties où le coup est joué · score pour le camp qui le joue ({masterMeta.games.toLocaleString("fr-FR")} parties{masterMeta.minElo ? `, Elo ≥ ${masterMeta.minElo}` : ""}).</p>}
            {coach.moves.length === 0 && <p className="text-sm text-muted">Plus de théorie ni de partie ici : place au jeu ! Utilise l'échiquier d'analyse pour explorer.</p>}
            <ul className="flex flex-col gap-1">
              {coach.moves.map((m) => {
                const j = mine && m.games ? judge(fen, m.uci, doc, tree.color) : null;
                const isErr = repIsError && rep?.uci === m.uci;
                return (
                  <li key={m.uci}>
                    <button type="button" onClick={() => go(m.uci)}
                      className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-2 ${m.rep.length ? "border border-win/50 bg-win/5" : isErr ? "border border-danger/40 bg-danger/5" : "border border-line/60"}`}>
                      <span className="w-14 shrink-0 font-semibold">{m.san}{j?.mark && <span className={`ml-0.5 ${MARK_CLS[j.mark]}`}>{j.mark}</span>}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap gap-1">
                          {m.rep.length > 0 && <span className="rounded bg-win/15 px-1.5 text-[11px] font-semibold text-win">★ théorie de réf.</span>}
                          {m.theory && <span className="rounded bg-gold/10 px-1.5 text-[11px] text-gold">théorie</span>}
                          {m.games && (isBase
                            ? <span className="rounded bg-gold/10 px-1.5 text-[11px] text-gold">ta base</span>
                            : <span className="rounded bg-surface-2 px-1.5 text-[11px] text-muted">tes parties : {m.games.count}× · {m.games.score} %</span>)}
                          {m.weapon && <span className={`rounded px-1.5 text-[11px] font-semibold ${m.weapon.kind === "arme" ? "bg-win/15 text-win" : "bg-danger/15 text-danger"}`}>{m.weapon.kind === "arme" ? "arme secrète !?" : "surprise adverse !?"}</span>}
                          {m.master && <span className="rounded bg-neon/10 px-1.5 text-[11px] text-neon" title={`${m.master.games} parties de maîtres, Elo moyen ${m.master.elo || "?"}${m.master.year ? `, encore joué en ${m.master.year}` : ""}`}>maîtres : {m.master.share} % · {m.master.score} %</span>}
                          {isErr && <span className="rounded bg-danger/15 px-1.5 text-[11px] text-danger">ton erreur</span>}
                        </span>
                        {m.theory && <span className="mt-0.5 block truncate text-xs text-muted" title={m.theory.name}>{m.theory.name.includes(":") ? m.theory.name.split(":").slice(1).join(":").trim() : m.theory.name}</span>}
                        {m.theory?.idea && <span className="mt-0.5 block text-xs leading-snug text-muted">{m.theory.idea}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {mine && doc.evals[key]?.bestSan && (
              <p className="mt-2 text-xs text-muted">{ENGINE_NAME} : {doc.evals[key]!.bestSan} · {(() => { const w = winPct(doc.evals[key]!.cp); return `${Math.round(tree.color === "w" ? w : 100 - w)} % de chances pour toi`; })()}</p>
            )}
          </div>
          {coach.leads.length > 0 && (
            <div className="rounded-lg border border-neon/30 p-2.5">
              <p className="mb-1 text-xs font-semibold text-neon">Pistes à creuser</p>
              <ul className="flex flex-col gap-1 text-[13px]">{coach.leads.map((l) => <li key={l}>→ {l}</li>)}</ul>
              {(() => { const w = coach.moves.find((m) => m.weapon)?.weapon; return w ? <a href={`/repertoire/livre/${w.rep}?onglet=armes`} className="mt-1.5 inline-block text-xs font-semibold text-neon hover:underline">La solution et les pièges dans le cours →</a> : null; })()}
            </div>
          )}
          {refRep && <a href={`/repertoire/livre/${refRep.id}`} className="text-xs font-semibold text-neon hover:underline">Le cours complet de ce répertoire (structures, plans, pièges) →</a>}
        </div>

        {!isBase && <div className="panel p-3">
          <p className="mb-2 text-[11px] uppercase tracking-wider text-muted">Erreurs repérées avec les {COLOR_NAME[tree.color]} · {errors.length}</p>
          {errors.length === 0 && <p className="text-sm text-muted">{busy ? "Analyse en cours…" : "Aucune erreur répétée dans tes ouvertures. Bravo !"}</p>}
          <ul className="flex flex-col gap-1">
            {errors.map((c) => {
              const p = paths.get(c.key) ?? [];
              const days = Math.ceil((new Date(c.due).getTime() - Date.now()) / 86_400_000);
              return (
                <li key={c.key}>
                  <button type="button" onClick={() => onTrain(c.key)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs text-muted">{lineLabel(p)}</span>
                      <span className="font-medium">{p.length % 2 === 0 ? `${p.length / 2 + 1}.` : `${Math.ceil(p.length / 2)}…`}{c.playedSan}<span className={MARK_CLS[c.mark ?? ""]}>{c.mark}</span></span>
                      <span className="text-xs text-muted"> · {c.times}×</span>
                    </span>
                    {isDue(c)
                      ? <span className="shrink-0 rounded bg-danger/15 px-1.5 py-0.5 text-xs text-danger">à faire</span>
                      : <span className="shrink-0 rounded bg-win/15 px-1.5 py-0.5 text-xs text-win">✓ révision dans {days} j</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>}
      </aside>
    </div>
  );
}

// ═══ Exercice : trouver le meilleur coup ═════════════════════════════════════
function Training({ cardKey, doc, due, paths, engine, update, onNext, onDone }: {
  cardKey: string | null; doc: RepertoireDoc; due: Card[]; paths: Record<Color, Map<string, string[]>>;
  engine: () => Engine; update: (f: (d: RepertoireDoc) => RepertoireDoc) => void; onNext: (k: string) => void; onDone: () => void;
}) {
  const [settings] = useSettings();
  const card = cardKey ? doc.cards[cardKey] : undefined;
  const [fen, setFen] = useState(card?.fen ?? START);
  const [last, setLast] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [state, setState] = useState<"ask" | "checking" | "ok" | "wrong" | "revealed">("ask");
  const [msg, setMsg] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);

  if (!card) {
    return (
      <div className="panel mx-auto max-w-lg p-5 text-center">
        <p className="font-display text-2xl font-bold text-win">Tout est à jour ✓</p>
        <p className="mt-1 text-sm text-muted">Aucun exercice à faire pour l'instant. Les positions reviennent au bon moment pour que tu les retiennes.</p>
        <button type="button" onClick={onDone} className="neon-btn mt-4 rounded-lg px-4 py-2 font-semibold">Voir mon répertoire</button>
      </div>
    );
  }
  const p = paths[card.color].get(card.key) ?? [];
  const moveNo = p.length % 2 === 0 ? `${p.length / 2 + 1}.` : `${Math.ceil(p.length / 2)}…`;
  const nextDue = due.filter((c) => c.key !== card.key);

  const onMove = (from: string, to: string, promotion?: string): boolean => {
    if (state !== "ask" && state !== "wrong") return false;
    const uci = from + to + (promotion ?? "");
    const r = playUci(card.fen, uci);
    if (!r) return false;
    setFen(r.fen); setLast(uci); setState("checking"); setMsg(null);
    void (async () => {
      let ok = uci === card.best;
      let lossTxt = "";
      if (!ok) {
        const before = doc.evals[card.key]?.cp ?? 0;
        const term = terminalScore(r.fen);
        const l = term ? null : await engine().analyse(r.fen, ANALYSIS_DEPTH);
        const after = term ? scoreToCp(term) : l ? scoreToCp(l.score) : null;
        if (after !== null) {
          const loss = card.color === "w" ? winPct(before) - winPct(after) : winPct(after) - winPct(before);
          ok = loss <= ACCEPT_LOSS;
          lossTxt = ` (−${Math.max(0, Math.round(loss))} % de chances de gain)`;
        }
      }
      if (ok) {
        setState("ok"); setAnswer(r.san);
        setMsg(uci === card.best ? `${r.san} : c'est le meilleur coup !` : `${r.san} : excellent aussi (${ENGINE_NAME} préférait ${card.bestSan}).`);
        update((d) => review(d, card.key, tries === 0, { uci, san: r.san }));
      } else {
        const n = tries + 1;
        setTries(n);
        if (n >= 3) {
          const b = playUci(card.fen, card.best);
          setFen(b?.fen ?? card.fen); setLast(card.best); setState("revealed"); setAnswer(card.bestSan);
          setMsg(`La solution était ${card.bestSan}. Elle est enregistrée dans ton répertoire, et la position reviendra demain.`);
          update((d) => review(d, card.key, false, null));
        } else {
          setState("wrong");
          setMsg(`${r.san} n'est pas le bon coup${lossTxt}. Réessaie !`);
          setTimeout(() => { setFen(card.fen); setLast(null); }, 700);
        }
      }
    })();
    return true;
  };

  const pieceAt = card.best.slice(0, 2);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-start">
      <div className="min-w-0 max-lg:sticky max-lg:top-0 max-lg:z-30 max-lg:-mx-2 max-lg:border-b max-lg:border-line max-lg:bg-ink max-lg:px-2 max-lg:pb-1.5 max-lg:pt-1">
      <section data-board className="mx-auto flex w-full flex-col gap-1.5 max-w-[min(100%,42dvh)] sm:max-w-[min(100%,50dvh)] lg:max-w-[min(100%,max(320px,calc(100dvh_-_230px)))]">
        <p className="text-sm text-muted">{lineLabel(p)} <span className="font-semibold text-text">{moveNo} ?</span></p>
        <GameBoard fen={fen} serverFen={fen} orientation={card.color} myColor={card.color}
          interactive={state === "ask" || state === "wrong"} myTurn lastMove={last} premoves={[]}
          theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates}
          onMove={(f, t, pr) => onMove(f, t, pr)} onCancelPremoves={() => {}} />
      </section>
      </div>

      <aside className="flex flex-col gap-3">
        <div className="panel p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted">Exercice · {COLOR_NAME[card.color]} · {nextDue.length + 1} à faire</p>
          <p className="mt-1 font-display text-xl font-bold">Trouve le meilleur coup</p>
          <p className="mt-1 text-sm text-muted">
            Dans cette position, tu as joué <b className="text-text">{card.playedSan}<span className={MARK_CLS[card.mark ?? ""]}>{card.mark}</span></b> dans {card.times} partie{card.times > 1 ? "s" : ""}.
            {card.solved > 0 && ` Déjà trouvé ${card.solved} fois.`}
          </p>
          {msg && (
            <p role="status" className={`mt-3 rounded-lg p-2.5 text-sm ${state === "ok" ? "bg-win/15 text-win" : state === "revealed" ? "bg-gold/10 text-gold" : "bg-danger/10 text-danger"}`}>
              {msg}
            </p>
          )}
          {state === "checking" && <p className="mt-3 text-sm text-muted">{ENGINE_NAME} vérifie ton coup…</p>}
          {state === "ok" && answer && <p className="mt-2 text-sm">✓ <b>{answer}</b> est enregistré dans ton répertoire.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {(state === "ask" || state === "wrong") && !hint && (
              <button type="button" onClick={() => setHint(true)} className="rounded-lg border border-line px-3 py-2 text-sm text-muted hover:text-text">Indice</button>
            )}
            {hint && (state === "ask" || state === "wrong") && <p className="self-center text-sm text-gold">Indice : joue la pièce en {pieceAt}.</p>}
            {(state === "ok" || state === "revealed") && (
              nextDue.length > 0
                ? <button type="button" onClick={() => onNext(nextDue[0]!.key)} className="neon-btn rounded-lg px-4 py-2 font-semibold">Exercice suivant →</button>
                : <button type="button" onClick={onDone} className="neon-btn rounded-lg px-4 py-2 font-semibold">Terminé · voir mon répertoire</button>
            )}
          </div>
        </div>
        <p className="px-1 text-[11px] text-muted">
          Un coup est accepté s'il est aussi bon que celui du moteur à {ACCEPT_LOSS} % de chances de gain près. Une position réussie revient
          après 1, 3, 7, 21 puis 60 jours ; ratée, elle revient le lendemain.
        </p>
      </aside>
    </div>
  );
}

// ═══ Révision des lignes de théorie (mémoire, répétition espacée) ═════════════
type DrillLine = { key: string; rep: string; name: string; moves: string; note: string };
function LineDrill({ lines, color, doc, update, onDone }: {
  lines: DrillLine[]; color: Color; doc: RepertoireDoc; update: (f: (d: RepertoireDoc) => RepertoireDoc) => void; onDone: () => void;
}) {
  const [settings] = useSettings();
  const order = useMemo(() => drillOrder(lines, doc), [lines]); // l'ordre est figé pour la séance
  const [idx, setIdx] = useState(0);
  const cur = order[idx];
  const sans = useMemo(() => (cur ? cur.moves.split(" ") : []), [cur]);
  const steps = useMemo(() => {
    const out: Array<{ fen: string; uci: string | null; san: string | null }> = [{ fen: START, uci: null, san: null }];
    let fen = START;
    for (const s of sans) { const r = playSan(fen, s); if (!r) break; out.push({ fen: r.fen, uci: r.uci, san: s }); fen = r.fen; }
    return out;
  }, [sans]);
  const [phase, setPhase] = useState<"read" | "play" | "end">("read");
  const [ply, setPly] = useState(0);
  const [errors, setErrors] = useState(0);
  const [wrong, setWrong] = useState<string | null>(null);
  const status = cur ? (doc.drills?.[cur.key] ? "révision" : "nouvelle ligne") : "";
  // première fois : on lit la ligne ; ensuite on la joue de mémoire
  useEffect(() => { setPhase(cur && !doc.drills?.[cur.key] ? "read" : "play"); setPly(0); setErrors(0); setWrong(null); }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps
  // les coups de l'adversaire se jouent tout seuls
  useEffect(() => {
    if (phase !== "play" || wrong) return;
    if (ply >= sans.length) {
      setPhase("end");
      update((d) => reviewLine(d, cur!.key, errors === 0));
      return;
    }
    if (ply >= steps.length) return;
    if (turnOf(steps[ply]!.fen) !== color) { const t = setTimeout(() => setPly((p) => p + 1), 450); return () => clearTimeout(t); }
  }, [phase, ply, sans.length, steps, color, wrong, errors, update, cur]);

  if (!cur) return <div className="panel p-5 text-center text-sm text-muted">Pas de ligne à réviser. <button type="button" onClick={onDone} className="text-neon underline">Retour</button></div>;
  // (au changement de ligne, l'ancien numéro de coup peut dépasser la nouvelle ligne pendant un rendu)
  const at = Math.min(ply, steps.length - 1);
  const fen = steps[at]!.fen;
  const expected = at === ply ? steps[ply + 1] : undefined;
  const onMove = (from: string, to: string) => {
    if (phase !== "play" || wrong || !expected) return false;
    if (expected.uci!.slice(0, 4) === from + to) { setPly((p) => p + 1); return false; }
    setErrors((e) => e + 1);
    setWrong(expected.san);
    return false;
  };
  const numbered = sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${s}` : s));
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-start">
      <div className="min-w-0 max-lg:sticky max-lg:top-0 max-lg:z-30 max-lg:-mx-2 max-lg:border-b max-lg:border-line max-lg:bg-ink max-lg:px-2 max-lg:pb-1.5 max-lg:pt-1">
        <section data-board className="mx-auto flex w-full flex-col gap-1.5 max-w-[min(100%,42dvh)] sm:max-w-[min(100%,50dvh)] lg:max-w-[min(100%,max(320px,calc(100dvh_-_230px)))]">
          <GameBoard fen={fen} serverFen={fen} orientation={color} myColor={color} interactive={phase === "play" && !wrong && !!expected && turnOf(fen) === color} myTurn
            lastMove={steps[at]!.uci} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates}
            autoQueen onMove={onMove} onCancelPremoves={() => {}}
            arrows={wrong && expected ? [{ from: expected.uci!.slice(0, 2), to: expected.uci!.slice(2, 4), color: "#22c55e" }] : []} />
          {phase === "read" && (
            <div className="flex gap-1.5">
              <button type="button" className="flex-1 rounded-lg bg-surface-2 py-1.5 text-muted disabled:opacity-30" disabled={ply === 0} onClick={() => setPly((p) => p - 1)} aria-label="Coup précédent">◀</button>
              <button type="button" className="flex-1 rounded-lg bg-surface-2 py-1.5 text-muted disabled:opacity-30" disabled={ply >= sans.length} onClick={() => setPly((p) => p + 1)} aria-label="Coup suivant">▶</button>
            </div>
          )}
        </section>
      </div>
      <aside className="flex min-w-0 flex-col gap-3" aria-label="Révision de la théorie">
        <div className="panel p-3">
          <p className="text-xs text-muted">Ligne {idx + 1} / {order.length} · {status}{cur.status === "due" ? " · à revoir aujourd'hui" : ""}</p>
          <h2 className="font-display text-base font-bold">{cur.name}</h2>
          {phase === "read" && (
            <>
              <p className="mt-1 text-sm">Lis la ligne et rejoue-la sur l'échiquier (◀ ▶) ; ensuite, tu la joueras de mémoire.</p>
              <p className="mt-2 flex flex-wrap gap-x-1 text-[13px]">{numbered.map((m, i) => (
                <button key={i} type="button" onClick={() => setPly(i + 1)} className={`rounded px-0.5 ${ply === i + 1 ? "bg-neon/20 text-neon" : "hover:bg-surface-2"}`}>{m}</button>
              ))}</p>
              <p className="mt-2 border-l-2 border-gold/50 pl-2 font-serif text-[14px] leading-relaxed">{cur.note}</p>
              <button type="button" onClick={() => { setPly(0); setPhase("play"); }} className="neon-btn mt-3 w-full rounded-lg px-3 py-2 text-sm font-semibold">Je l'ai lue : à moi de la jouer</button>
            </>
          )}
          {phase === "play" && (
            <>
              <p className="mt-1 text-sm">Joue les coups {color === "w" ? "blancs" : "noirs"} de la ligne ; l'adversaire répond tout seul.</p>
              <p className="mt-1 text-xs text-muted">Coup {Math.ceil((ply + 1) / 2)} · {errors} erreur{errors > 1 ? "s" : ""}</p>
              <p className="mt-1 flex flex-wrap gap-x-1 text-[13px]">{numbered.slice(0, ply).map((m, i) => <span key={i}>{m}</span>)}<span className="text-neon">…</span></p>
              {!wrong && expected && turnOf(fen) === color && (
                <button type="button" onClick={() => { setErrors((e) => e + 1); setWrong(expected.san); }} className="mt-2 rounded-lg bg-surface-2 px-3 py-1 text-xs">Je ne sais plus</button>
              )}
              {wrong && (
                <div role="status" className="mt-2 rounded-lg border border-danger/40 bg-danger/10 p-2 text-sm">
                  Le répertoire joue <b className="text-win">{wrong}</b> ici (flèche verte).
                  <button type="button" onClick={() => { setWrong(null); setPly((p) => p + 1); }} className="mt-1.5 block rounded-lg bg-surface-2 px-3 py-1 text-xs font-semibold">Continuer la ligne</button>
                </div>
              )}
            </>
          )}
          {phase === "end" && (
            <>
              <p className={`mt-2 text-sm font-semibold ${errors === 0 ? "text-win" : "text-gold"}`}>{errors === 0 ? "Ligne jouée sans faute ✓ : prochaine révision plus tard." : `${errors} erreur${errors > 1 ? "s" : ""} : la ligne reviendra demain.`}</p>
              <p className="mt-2 border-l-2 border-gold/50 pl-2 font-serif text-[14px] leading-relaxed">{cur.note}</p>
              <div className="mt-3 flex gap-2">
                {idx + 1 < order.length && <button type="button" onClick={() => setIdx(idx + 1)} className="neon-btn flex-1 rounded-lg px-3 py-2 text-sm font-semibold">Ligne suivante</button>}
                <button type="button" onClick={onDone} className="rounded-lg border border-line px-3 py-2 text-sm text-muted">Terminer</button>
              </div>
            </>
          )}
        </div>
        <div className="panel p-3">
          <p className="mb-1.5 text-[11px] uppercase tracking-wider text-muted">Les lignes de la séance</p>
          <ul className="flex flex-col gap-0.5 text-[13px]">
            {order.map((l, i) => (
              <li key={l.key}>
                <button type="button" onClick={() => setIdx(i)} className={`flex w-full justify-between gap-2 rounded px-1.5 py-1 text-left ${i === idx ? "bg-neon/10 text-neon" : "hover:bg-surface-2"}`}>
                  <span className="truncate">{l.name}</span>
                  <span className="shrink-0 text-xs text-muted">{l.status === "new" ? "nouvelle" : l.status === "due" ? "à revoir" : `dans ${l.dueIn} j`}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

function playSan(fen: string, san: string): { fen: string; uci: string } | null {
  try {
    const c = new Chess(fen);
    const m = c.move(san);
    return { fen: c.fen(), uci: m.from + m.to + (m.promotion ?? "") };
  } catch { return null; }
}

const PW_KEY = "arena.persoWeapons.v1";
function openMoves(moves: string) {
  const c = new Chess();
  const ucis: string[] = [];
  for (const san of moves.split(" ").filter(Boolean)) { const m = c.move(san); ucis.push(m.from + m.to + (m.promotion ?? "")); }
  window.location.href = analysisLink(ucis);
}

/** Moteur Stockfish du navigateur, présenté comme une fonction d'analyse MultiPV (point de vue du camp au trait). */
function browserAnalyse(engine: Engine) {
  return (fen: string, depth: number, multiPv: number) => new Promise<Line[]>((res) => {
    let last: Line[] = [];
    const black = fen.split(" ")[1] === "b";
    void engine.analyseLines(fen, depth, multiPv, (ls) => { last = ls.filter((l) => l.pv[0]).map((l) => ({ uci: l.pv[0]!, cp: (black ? -1 : 1) * scoreToCp(l.score), pv: l.pv })); }).then(() => res(last));
  });
}

/**
 * Armes sur mesure, calculées ici même (Stockfish dans le navigateur) sur les lignes du répertoire affiché
 * (tes parties ou ta base). Résultats gardés sur cet appareil pour ne pas tout recalculer.
 */
function PersonalWeapons({ tree, paths, side, label }: { tree: Tree; paths: Map<string, string[]>; side: Color; label: string }) {
  const [state, setState] = useState<{ running: boolean; done: number; total: number; found: Weapon[] } | null>(null);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  const mineKeys = useMemo(() => new Set([...tree.nodes.values()].map((n) => epdOf(n.fen))), [tree]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PW_KEY) ?? "{}") as Record<string, Weapon | null>;
      const found = Object.entries(saved).filter(([k, w]) => !!w && mineKeys.has(k) && w.side === side).map(([, w]) => w!);
      setState(Object.keys(saved).length ? { running: false, done: 0, total: 0, found } : null);
    } catch { /* rien */ }
  }, [mineKeys, side]);
  const run = async () => {
    stop.current = false;
    const file = await loadWeapons();
    const known = new Set(Object.values(file?.reps ?? {}).flat().map((w) => epdOf(w.fen)));
    const cands = candidatePositions(tree.nodes.values(), paths, side, known, 12, 1);
    let saved: Record<string, Weapon | null> = {};
    try { saved = JSON.parse(localStorage.getItem(PW_KEY) ?? "{}"); } catch { /* rien */ }
    const todo = cands.filter((c) => !(epdOf(c.fen) in saved));
    const engine = new Engine();
    const analyse = browserAnalyse(engine);
    const already = cands.map((c) => saved[epdOf(c.fen)]).filter((w): w is Weapon => !!w);
    setState({ running: true, done: 0, total: todo.length, found: already });
    for (const [i, c] of todo.entries()) {
      if (stop.current) break;
      const w = await findWeapon(c, side, analyse, await masterMoves(c.fen), 16).catch(() => null);
      saved[epdOf(c.fen)] = w;
      try { localStorage.setItem(PW_KEY, JSON.stringify(saved)); } catch { /* rien */ }
      setState((s) => ({ running: true, done: i + 1, total: todo.length, found: w ? [...(s?.found ?? []), w] : s?.found ?? [] }));
    }
    engine.terminate();
    setState((s) => (s ? { ...s, running: false } : s));
  };
  return (
    <section className="panel flex flex-col gap-2 p-3" aria-label="Mes armes sur mesure">
      <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-neon">Armes dans {label}</h2>
      <p className="text-[13px] text-muted">Dans les positions de ce répertoire, Stockfish cherche des coups rares chez les maîtres, aussi bons que le coup principal, qui tendent un piège ou gagnent un atout durable. Le calcul se fait sur ton appareil (quelques minutes).</p>
      {!state?.running && (
        <button type="button" disabled={tree.games === 0} onClick={() => void run()} className="neon-btn self-start rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-50">
          {state?.found.length ? "Chercher dans les lignes pas encore examinées" : "Chercher des armes"}
        </button>
      )}
      {state?.running && (
        <div aria-live="polite">
          <p className="text-[13px]">Analyse des lignes : {state.done}/{state.total}… <button type="button" onClick={() => { stop.current = true; }} className="ml-2 text-xs text-muted underline">arrêter</button></p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full bg-neon transition-all" style={{ width: `${state.total ? (100 * state.done) / state.total : 0}%` }} /></div>
        </div>
      )}
      {state && !state.running && !state.found.length && <p className="text-[13px] text-muted">Aucune arme ne passe nos critères dans ces lignes : on ne propose que du solide.</p>}
      {state?.found.map((w) => <WeaponCard key={w.fen + w.uci} w={w} onShow={(m) => openMoves(m)} active={false} />)}
    </section>
  );
}

/**
 * Tes bases : tu importes tes répertoires (PGN avec variantes : ChessBase, Lichess, Chessable…) si tu le souhaites.
 * L'outil les lit telles quelles ; on les ouvre ensuite comme n'importe quel répertoire (explorer, faiblesses, armes).
 */
function BasesManager({ doc, onChange, onOpen }: { doc: BasesDoc | null; onChange: (d: BasesDoc) => void; onOpen: (id: string) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; side: Color; pgn: string }>({ name: "", side: "w", pgn: "" });
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const save = async (next: BasesDoc) => {
    setBusy(true); setErr(null);
    const r = await fetch("/api/bases", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: next }) }).catch(() => null);
    setBusy(false);
    if (!r?.ok) { setErr(r?.status === 413 ? "Bases trop volumineuses : supprime une base ou importe moins de lignes." : "Enregistrement impossible pour l'instant. Garde ton fichier PGN et réessaie."); return false; }
    onChange(next); return true;
  };
  const create = async () => {
    const { lines, errors, games } = linesFromPgn(form.pgn);
    if (!lines.length) { setErr("Aucune ligne lisible dans ce PGN (position de départ standard requise)."); return; }
    const b: UserBase = { id: Math.random().toString(36).slice(2, 10), name: form.name.trim() || `Base ${sideLabel(form.side)}`, side: form.side, lines: lines.map((l) => l.join(" ")), createdAt: new Date().toISOString() };
    if (await save({ v: 1, bases: [...(doc?.bases ?? []), b] })) {
      setForm({ name: "", side: form.side, pgn: "" });
      setErr(`Base créée : ${lines.length} ligne${lines.length > 1 ? "s" : ""} tirée${lines.length > 1 ? "s" : ""} de ${games} partie${games > 1 ? "s" : ""}${errors ? ` (${errors} variante${errors > 1 ? "s" : ""} illisible${errors > 1 ? "s" : ""} ignorée${errors > 1 ? "s" : ""})` : ""}.`);
      onOpen(b.id);
    }
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const t = await f.text();
    setForm((x) => ({ ...x, pgn: t, name: x.name || f.name.replace(/\.pgn$/i, "") }));
  };
  if (!doc) return <section className="panel p-3 text-sm text-muted">Chargement de tes bases…</section>;
  return (
    <section className="panel flex flex-col gap-2 p-3" aria-label="Mes bases">
      <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-neon">Mes bases (ChessBase, Lichess, Chessable…)</h2>
      {doc.bases.length > 0 && (
        <ul className="flex flex-col gap-1">
          {doc.bases.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/60 px-2.5 py-2 text-sm">
              <span className="min-w-0 flex-1 font-semibold">{b.name} <span className="text-xs font-normal text-muted">· {sideLabel(b.side)} · {b.lines.length} lignes</span></span>
              <button type="button" onClick={() => onOpen(b.id)} className="rounded-lg border border-neon/50 px-2.5 py-1 text-xs font-semibold text-neon">Ouvrir</button>
              <button type="button" onClick={() => (confirmDel === b.id ? void save({ v: 1, bases: doc.bases.filter((x) => x.id !== b.id) }) : setConfirmDel(b.id))} className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-danger">{confirmDel === b.id ? "Confirmer la suppression" : "Supprimer"}</button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[13px] text-muted">Importe ton répertoire tel que tu l'as construit (export PGN, variantes comprises). Chaque fin de variante devient une ligne (jusqu'à {BASE_LIMITS.lines} lignes, {BASE_LIMITS.plies} demi-coups).</p>
      <div className="flex flex-wrap gap-2">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom (ex. Répertoire blancs)" maxLength={60} className="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm" aria-label="Nom de la base" />
        <div className="flex gap-1" role="group" aria-label="Je joue">
          {(["w", "b"] as const).map((c) => <button key={c} type="button" aria-pressed={form.side === c} onClick={() => setForm({ ...form, side: c })} className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${form.side === c ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted"}`}>Je joue les {sideLabel(c)}</button>)}
        </div>
      </div>
      <label className="text-xs text-muted">Fichier PGN <input type="file" accept=".pgn,text/plain" onChange={(e) => void onFile(e.target.files?.[0])} className="mt-1 block text-xs" /></label>
      <textarea value={form.pgn} onChange={(e) => setForm({ ...form, pgn: e.target.value })} rows={3} placeholder="…ou colle le PGN ici" className="rounded-lg border border-line bg-surface-2 p-2 font-mono text-xs" aria-label="PGN" />
      <button type="button" disabled={busy || !form.pgn.trim()} onClick={() => void create()} className="neon-btn self-start rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-50">Créer la base</button>
      {err && <p role="status" className="text-[13px]">{err}</p>}
    </section>
  );
}
