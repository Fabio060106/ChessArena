"use client";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Chess } from "chess.js";
import { canUseThreads, Engine, ENGINE_MT_URL, formatScore, pvToSan, scoreToCp, terminalScore, winPct, type EngineLine, type Score } from "../lib/engine";
import { pieceCount, type TablebaseResult } from "../lib/tablebase";
import { San } from "./San";

/**
 * L'ordi de tous les exercices : une barre d'évaluation à côté de l'échiquier et une ligne sous l'échiquier
 * (le verdict exact des tables de finales jusqu'à 7 pièces, sinon Stockfish et sa meilleure suite). Il suit chaque
 * position montrée, y compris quand on remonte les coups. Allumé par défaut ; le bouton 🖥 l'éteint (réglage gardé).
 */

const ON_KEY = "arena.engineAll";
const DEPTH = 30;

export function useEngineAll(): [boolean, (v: boolean) => void] {
  const [on, setOnState] = useState(true);
  useEffect(() => { try { setOnState(localStorage.getItem(ON_KEY) !== "0"); } catch { /* rien */ } }, []);
  const setOn = (v: boolean) => { setOnState(v); try { localStorage.setItem(ON_KEY, v ? "1" : "0"); } catch { /* rien */ } };
  return [on, setOn];
}

export interface LiveEval {
  fen: string;
  /** Stockfish : meilleure suite à la profondeur atteinte */
  line: EngineLine | null;
  /** tables de finales : verdict exact (null = pas encore, "none" = pas de tables pour cette position) */
  tb: TablebaseResult | null | "none";
  /** position finie (mat, pat, nulle) */
  end: Score | null;
}

const tbCache = new Map<string, Promise<TablebaseResult | null>>();
const fenKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
function tablebase(fen: string): Promise<TablebaseResult | null> {
  const k = fenKey(fen);
  let p = tbCache.get(k);
  if (!p) {
    p = fetch(`/api/tablebase?fen=${encodeURIComponent(fen)}`, { cache: "force-cache" })
      .then((r) => (r.ok ? (r.json() as Promise<TablebaseResult>) : null)).catch(() => null);
    tbCache.set(k, p);
    void p.then((r) => { if (!r) tbCache.delete(k); });
  }
  return p;
}

/** Analyse en continu la position `fen` (null : rien à analyser, le moteur s'arrête). */
export function useLiveEngine(fen: string | null): LiveEval | null {
  const eng = useRef<Engine | null>(null);
  const [mt, setMt] = useState<boolean | null>(null);
  const [state, setState] = useState<LiveEval | null>(null);
  useEffect(() => { setMt(canUseThreads()); }, []);
  const wanted = fen !== null;
  useEffect(() => {
    if (mt === null || !wanted) return;
    const n = mt ? Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2))) : 1;
    try { eng.current = mt ? new Engine(ENGINE_MT_URL, 64, { threads: n, onError: () => setMt(false) }) : new Engine(undefined, 32); } catch { if (mt) setMt(false); }
    return () => { eng.current?.terminate(); eng.current = null; };
  }, [mt, wanted]);
  useEffect(() => {
    if (!fen) { setState(null); eng.current?.stop(); return; }
    let end: Score | null = null;
    try { end = terminalScore(fen); } catch { setState(null); return; }
    const small = pieceCount(fen) <= 7;
    setState({ fen, line: null, tb: end || !small ? "none" : null, end });
    if (end) { eng.current?.stop(); return; }
    let gone = false;
    if (small) void tablebase(fen).then((t) => { if (!gone) setState((s) => (s && s.fen === fen ? { ...s, tb: t ?? "none" } : s)); });
    void eng.current?.analyseLines(fen, DEPTH, 1, (ls) => { if (!gone && ls[0]) setState((s) => (s && s.fen === fen ? { ...s, line: ls[0]! } : s)); });
    return () => { gone = true; };
  }, [fen, mt]);
  return state && state.fen === fen ? state : null;
}

const SIDE = { w: "les Blancs", b: "les Noirs" } as const;
const toMoveOf = (fen: string): "w" | "b" => (fen.split(" ")[1] === "b" ? "b" : "w");

/** Part des Blancs (0–100) pour la barre : les tables d'abord, sinon Stockfish. */
export function whiteShare(ev: LiveEval | null): number | null {
  if (!ev) return null;
  const tm = toMoveOf(ev.fen);
  if (ev.tb && ev.tb !== "none") {
    if (ev.tb.category === "draw") return 50;
    const whiteWins = (ev.tb.category === "win") === (tm === "w");
    return whiteWins ? 100 : 0;
  }
  const s = ev.end ?? ev.line?.score;
  return s ? winPct(scoreToCp(s)) : null;
}

/** Le meilleur coup (uci) à montrer en flèche : celui des tables, sinon celui de Stockfish. */
export function bestMove(ev: LiveEval | null): string | null {
  if (!ev || ev.end) return null;
  if (ev.tb && ev.tb !== "none") return ev.tb.moves[0]?.uci ?? null;
  return ev.line?.pv[0] ?? null;
}

/** Barre verticale à gauche de l'échiquier, les Blancs du côté de leur camp. */
export function EvalBar({ ev, orientation }: { ev: LiveEval | null; orientation: "w" | "b" }) {
  const w = whiteShare(ev);
  const white = w ?? 50;
  return (
    <div className="relative w-2.5 shrink-0 overflow-hidden rounded-full bg-[#1C2233] ring-1 ring-line sm:w-3" aria-hidden title={w === null ? "L'ordi calcule…" : undefined}>
      <div className={`absolute inset-x-0 bg-[#E7ECF3] transition-all duration-500 ${orientation === "w" ? "bottom-0" : "top-0"}`} style={{ height: `${white}%` }} />
      <div className="absolute inset-x-0 top-1/2 h-px bg-gold/60" />
    </div>
  );
}

function pvText(fen: string, pv: string[], max: number) {
  const sans = pvToSan(fen, pv, max);
  let n = Number(fen.split(" ")[5]) || 1, b = toMoveOf(fen) === "b";
  return sans.map((san, j) => {
    const pre = !b ? `${n}.` : j === 0 ? `${n}…` : "";
    if (b) n++;
    b = !b;
    return <span key={j} className={j === 0 ? "font-semibold text-text" : ""}>{pre}<San san={san} />{" "}</span>;
  });
}

/**
 * La ligne de l'ordi sous l'échiquier. `secret` : c'est à toi de trouver le coup, l'ordi garde sa suite pour lui
 * (l'évaluation reste) ; « Voir » la montre quand même.
 */
export function EngineStrip({ ev, secret, onPeek, onOff, mute }: { ev: LiveEval | null; secret: boolean; onPeek?: () => void; onOff: () => void; mute?: string | null }) {
  const off = <button type="button" onClick={onOff} aria-label="Éteindre l'ordi" title="Éteindre l'ordi (🖥 pour le rallumer)" className="ml-auto shrink-0 rounded px-1.5 text-muted hover:text-text">✕</button>;
  if (mute) return <div className="mt-1.5 flex min-h-8 items-center gap-2 rounded-lg bg-surface-2/60 px-2.5 py-1 text-xs text-muted">🖥 {mute}{off}</div>;
  const fen = ev?.fen;
  const tm = fen ? toMoveOf(fen) : "w";
  const tb = ev?.tb && ev.tb !== "none" ? ev.tb : null;
  const score = ev?.end ?? ev?.line?.score ?? null;
  let pill: ReactNode = <span className="text-muted">…</span>;
  if (tb) {
    const label = tb.category === "draw" ? "Nulle" : `${(tb.category === "win") === (tm === "w") ? "Blancs" : "Noirs"} gagnent`;
    pill = <span className={tb.category === "draw" ? "text-gold" : "text-win"}>{label}</span>;
  } else if (score) pill = <span>{formatScore(score)}</span>;
  let body: ReactNode;
  if (!ev) body = <span className="text-muted">l&apos;ordi calcule…</span>;
  else if (ev.end) {
    const c = new Chess(ev.fen);
    body = <span>{c.isCheckmate() ? `Mat : ${SIDE[tm === "w" ? "b" : "w"]} ont gagné.` : c.isStalemate() ? "Pat : nulle." : "Nulle."}</span>;
  } else if (secret) {
    body = <span className="min-w-0 truncate text-muted">🤫 À toi de trouver<span className="hidden sm:inline"> : l&apos;ordi garde son coup</span></span>;
  } else if (tb) {
    const keep = tb.moves.filter((m) => m.category === tb.category);
    const moves = (list: typeof tb.moves) => list.slice(0, 5).map((m, i) => <Fragment key={m.uci}>{i ? ", " : ""}<b className="text-text"><San san={m.san} /></b></Fragment>);
    body = <span className="min-w-0 text-muted">📚 {tb.category === "loss" ? <>tout perd ; le plus tenace : {moves(tb.moves.slice(0, 1))}</>
      : <>{keep.length > 1 ? (tb.category === "win" ? "coups qui gagnent" : "coups qui tiennent") : (tb.category === "win" ? "seul coup qui gagne" : "seul coup qui tient")} : {moves(keep)}{keep.length > 5 ? "…" : ""}</>}
      {tb.dtm && tb.category !== "draw" ? <> · mat en {Math.ceil(Math.abs(tb.dtm) / 2)}</> : null}</span>;
  } else if (ev.line) {
    body = <a href={`/analyse?fen=${encodeURIComponent(ev.fen)}&m=${ev.line.pv.join(",")}`} target="_blank" rel="noopener" title="Ouvrir cette suite dans l'analyse" className="min-w-0 truncate text-muted hover:text-neon">{pvText(ev.fen, ev.line.pv, 8)}</a>;
  } else body = <span className="text-muted">l&apos;ordi calcule…</span>;
  const depth = !tb && ev?.line && !ev.end ? <span className="tabular shrink-0 text-[10px] text-muted" title="profondeur de calcul">p{ev.line.depth}</span> : null;
  return (
    <div className="mt-1.5 flex min-h-8 items-center gap-2 rounded-lg bg-surface-2/60 px-2.5 py-1 text-[13px] leading-snug" aria-label="Ordinateur" aria-live="off">
      <span className="tabular shrink-0 font-display font-bold" title={tb ? "Tables de finales : verdict exact" : "Stockfish"}>{pill}</span>
      {depth}
      <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap">{body}</span>
      {secret && ev && !ev.end && onPeek && <button type="button" onClick={onPeek} className="shrink-0 rounded-md border border-line px-2 py-0.5 text-xs font-semibold hover:border-neon/50" title="Voir le coup de l'ordi (compte comme un indice)">👁 Voir</button>}
      {off}
    </div>
  );
}
