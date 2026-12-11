"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import type { Color } from "@chessarena/shared";
import { GameBoard } from "./GameBoard";
import { FocusBtn, FocusShell, typing } from "./FocusShell";
import { useSettings } from "../lib/settings";
import { sound } from "../lib/sound";
import { frSan, moveNumber } from "../lib/course";
import { recordDrillMistake, recordTest, type RepertoireDoc } from "../lib/repertoire";
import type { TestItem } from "../lib/files";

const moveAt = (ply: number, san: string) => `${moveNumber(ply, true)}${frSan(san)}`;

/**
 * Le test éclair : une position de tes fichiers après l'autre, tu joues ton coup du premier coup, sans indice. Trouvé :
 * on enchaîne. Raté : la flèche verte montre ton coup, et la position part dans « Tes erreurs » pour être revue.
 */
export function QuickTest({ items, sideOf, nameOf, update, onExit, onReviewErrors, onAgain, best }: {
  items: TestItem[];
  sideOf: (courseId: string) => Color;
  nameOf: (courseId: string) => string;
  update: (f: (d: RepertoireDoc) => RepertoireDoc) => void;
  onExit: () => void;
  onReviewErrors: (missed: TestItem[]) => void;
  onAgain: () => void;
  /** ton meilleur score jusqu'ici (en %) */
  best: number | null;
}) {
  const [settings] = useSettings();
  const [idx, setIdx] = useState(0);
  const [state, setState] = useState<"ask" | "wrong" | "ok">("ask");
  const [tried, setTried] = useState<{ san: string; uci: string } | null>(null);
  const [score, setScore] = useState(0);
  const [misses, setMisses] = useState<Array<{ item: TestItem; played: string }>>([]);
  const [start] = useState(() => Date.now());
  const [ms, setMs] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saved = useRef(false);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const cur = items[idx];
  const color: Color = cur ? sideOf(cur.courseId) : "w";
  const pos = useMemo(() => {
    if (!cur) return null;
    const c = new Chess(); let last: string | null = null;
    for (const s of cur.before) { try { const m = c.move(s); last = m.from + m.to; } catch { return null; } }
    return { fen: c.fen(), last };
  }, [cur]);
  const [shown, setShown] = useState<{ fen: string; last: string } | null>(null);
  useEffect(() => { setState("ask"); setTried(null); setShown(null); }, [idx]);

  const next = () => { if (timer.current) clearTimeout(timer.current); setIdx((i) => i + 1); };
  // fin du test : on enregistre le score une fois
  useEffect(() => {
    if (cur || saved.current || !items.length) return;
    saved.current = true;
    const took = Date.now() - start;
    setMs(took);
    update((d) => recordTest(d, { n: items.length, ok: score, ms: took }));
  }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (san: string | null, uci: string | null, after: string | null) => {
    if (!cur || state !== "ask") return;
    if (san && cur.expected.includes(san)) {
      setTried({ san, uci: uci! }); if (after) setShown({ fen: after, last: uci! }); setState("ok"); setScore((n) => n + 1); sound.play("right");
      timer.current = setTimeout(next, 650);
      return;
    }
    setTried(san && uci ? { san, uci } : null); setState("wrong"); sound.play("wrong");
    setMisses((m) => [...m, { item: cur, played: san ?? "" }]);
    update((d) => recordDrillMistake(d, cur.courseId, cur.before, san ?? "", cur.expected[0]!));
  };
  const onMove = (from: string, to: string) => {
    if (!pos || state !== "ask") return false;
    try { const c = new Chess(pos.fen); const m = c.move({ from, to, promotion: "q" }); answer(m.san, from + to, c.fen()); return cur!.expected.includes(m.san); } catch { return false; }
  };
  // clavier : Entrée / → pour passer après une erreur, « ? » pour « je ne sais pas »
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (state === "wrong" && (e.key === "Enter" || e.key === "ArrowRight" || e.key === " ")) { e.preventDefault(); next(); }
      else if (state === "ask" && (e.key === "?" || e.key.toLowerCase() === "h")) { e.preventDefault(); answer(null, null, null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const empty = <GameBoard fen={new Chess().fen()} serverFen={new Chess().fen()} orientation={color} myColor={color} interactive={false} myTurn={false} lastMove={null} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates} autoQueen onMove={() => false} onCancelPremoves={() => {}} />;
  if (!cur) {
    const p = items.length ? Math.round((100 * score) / items.length) : 0;
    const record = best === null || p > best;
    const secs = Math.round(ms / 1000);
    return (
      <FocusShell progress={1} onExit={onExit} board={empty} errors={misses.length}
        overlay={
          <div className="panel flex w-full max-w-sm flex-col items-center gap-3 p-5 text-center">
            <p className="text-sm text-muted">Test éclair terminé</p>
            <p className="font-display text-5xl font-bold tabular"><span className={p >= 80 ? "text-win" : p >= 50 ? "text-gold" : "text-danger"}>{score}</span><span className="text-2xl text-muted"> / {items.length}</span></p>
            <p className="text-sm">{p} % du premier coup · {secs >= 60 ? `${Math.floor(secs / 60)} min ${String(secs % 60).padStart(2, "0")} s` : `${secs} s`}{items.length >= 5 && record ? <b className="text-gold"> · nouveau record ✦</b> : best !== null ? <span className="text-muted"> · record {best} %</span> : null}</p>
            {misses.length > 0 && (
              <ul className="max-h-32 w-full overflow-y-auto rounded-lg bg-surface-2/60 p-2 text-left text-xs">
                {misses.map((m, i) => <li key={i} className="truncate py-0.5"><span className="text-muted">{nameOf(m.item.courseId)} · </span>{m.played ? <><b className="text-danger">{moveAt(m.item.before.length, m.played)}</b> au lieu de </> : "oublié : "}<b className="text-win">{moveAt(m.item.before.length, m.item.expected[0]!)}</b></li>)}
              </ul>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              {misses.length > 0 && <button type="button" onClick={() => onReviewErrors(misses.map((m) => m.item))} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Revoir mes {misses.length} erreur{misses.length > 1 ? "s" : ""}</button>}
              <button type="button" onClick={onAgain} className={`${misses.length ? "border border-line text-muted hover:text-text" : "neon-btn"} rounded-lg px-4 py-2 text-sm font-semibold`}>Nouveau test</button>
              <button type="button" onClick={onExit} className="rounded-lg px-3 py-2 text-sm text-muted hover:text-text">Quitter</button>
            </div>
          </div>
        } />
    );
  }
  if (!pos) return <div className="panel p-4 text-sm text-muted">Position illisible. <button type="button" className="text-neon underline" onClick={next}>Suivante</button></div>;
  const ply = cur.before.length;
  const exp = (() => { try { const m = new Chess(pos.fen).move(cur.expected[0]!); return { from: m.from, to: m.to }; } catch { return null; } })();
  const board = (
    <GameBoard fen={shown?.fen ?? pos.fen} serverFen={shown?.fen ?? pos.fen} orientation={color} myColor={color} interactive={state === "ask"} myTurn
      lastMove={shown?.last ?? pos.last} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates}
      autoQueen onMove={onMove} onCancelPremoves={() => {}}
      arrows={state === "wrong" ? [...(tried ? [{ from: tried.uci.slice(0, 2), to: tried.uci.slice(2, 4), color: "#ef4444" }] : []), ...(exp ? [{ ...exp, color: "#22c55e" }] : [])] : []} />
  );
  return (
    <FocusShell keys={[["? ou H", "je ne sais pas"], ["Entrée, Espace ou →", "position suivante"]]} progress={idx / items.length} onExit={onExit} board={board} errors={misses.length} flashKey={misses.length}
      flash={state === "wrong" ? "bad" : state === "ok" ? "ok" : null}
      controls={state === "wrong" ? (
        <>
          <span className="min-w-0 truncate text-sm">{tried ? <><b className="text-danger">{moveAt(ply, tried.san)}</b> → </> : null}ton coup : <b className="text-win">{cur.expected.map((m) => moveAt(ply, m)).join(" ou ")}</b></span>
          <FocusBtn primary label="Position suivante (Entrée)" onClick={next}>Suivante ▶</FocusBtn>
        </>
      ) : (
        <>
          <span className="min-w-0 truncate text-xs text-muted"><span className="hidden sm:inline">{nameOf(cur.courseId)} · </span>{idx + 1}/{items.length} · <b className="text-win">✓ {score}</b></span>
          <FocusBtn label="Je ne sais pas (?)" onClick={() => answer(null, null, null)} disabled={state !== "ask"}>Je ne sais pas</FocusBtn>
        </>
      )} />
  );
}
