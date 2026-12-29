"use client";
import { Fragment, useContext, useEffect, useState } from "react";
import { Chess } from "chess.js";
import { CourseEngine } from "../CourseEngine";
import { RewindCtx } from "../Rewind";
import { San } from "../San";
import { pieceCount, type TablebaseResult } from "../../lib/tablebase";

/** L'ordi dans les exposés du livre : éteint, seulement dans les variantes, ou tout le temps. */
export type EngineMode = "off" | "var" | "on";
const MODE_KEY = "arena.bookEngine";

export function useEngineMode(): [EngineMode, (m: EngineMode) => void] {
  const [mode, setModeState] = useState<EngineMode>("off");
  useEffect(() => { try { const v = localStorage.getItem(MODE_KEY); if (v === "var" || v === "on") setModeState(v); } catch { /* rien */ } }, []);
  const setMode = (m: EngineMode) => { setModeState(m); try { localStorage.setItem(MODE_KEY, m); } catch { /* rien */ } };
  return [mode, setMode];
}

const MODES: Array<[EngineMode, string, string]> = [
  ["off", "Éteint", "Pas d'ordinateur"],
  ["var", "Variantes", "L'ordinateur s'allume quand tu joues une variante ou une réfutation du livre"],
  ["on", "Toujours", "L'ordinateur analyse chaque position"],
];

export function EngineModeSwitch({ mode, setMode }: { mode: EngineMode; setMode: (m: EngineMode) => void }) {
  return (
    <div className="flex items-center gap-2 text-xs" role="radiogroup" aria-label="Ordinateur">
      <span className="font-semibold text-muted">🖥 Ordi</span>
      <span className="flex overflow-hidden rounded-lg border border-line">
        {MODES.map(([m, label, title]) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} title={title} onClick={() => setMode(m)}
            className={`px-2.5 py-1 font-semibold ${mode === m ? "bg-neon/20 text-neon" : "text-muted hover:text-text"}`}>{label}</button>
        ))}
      </span>
    </div>
  );
}

const SIDE = { w: "les Blancs", b: "les Noirs" } as const;

/** Le verdict exact des tables de finales (7 pièces au plus) et les coups qui le gardent. */
function TbVerdict({ fen }: { fen: string }) {
  const [tb, setTb] = useState<TablebaseResult | null | "none">(null);
  const small = pieceCount(fen) <= 7;
  useEffect(() => {
    setTb(null);
    if (!small) return;
    let gone = false;
    try { const c = new Chess(fen); if (c.isGameOver()) { setTb("none"); return; } } catch { setTb("none"); return; }
    fetch(`/api/tablebase?fen=${encodeURIComponent(fen)}`, { cache: "force-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((t: TablebaseResult | null) => { if (!gone) setTb(t ?? "none"); })
      .catch(() => { if (!gone) setTb("none"); });
    return () => { gone = true; };
  }, [fen, small]);
  if (!small || tb === "none") return null;
  if (!tb) return <p className="panel px-3 py-2 text-xs text-muted">📚 Tables de finales…</p>;
  const toMove: "w" | "b" = fen.split(" ")[1] === "b" ? "b" : "w";
  const other = toMove === "w" ? "b" : "w";
  const verdict = tb.category === "draw" ? "nulle" : `${SIDE[tb.category === "win" ? toMove : other]} gagnent`;
  const keep = tb.moves.filter((m) => m.category === tb.category);
  const tone = tb.category === "draw" ? "text-gold" : "text-win";
  return (
    <div className="panel flex flex-col gap-0.5 px-3 py-2 text-[13px]">
      <p><span className="text-xs font-semibold text-neon">📚 Tables (exact)</span> <b className={tone}>{verdict[0]!.toUpperCase() + verdict.slice(1)}</b>{tb.dtm && tb.category !== "draw" ? <span className="text-muted"> · mat en {Math.ceil(Math.abs(tb.dtm) / 2)}</span> : null}</p>
      {keep.length > 0 && tb.category !== "loss" && (
        <p className="text-muted">{tb.category === "win" ? (keep.length > 1 ? "Coups qui gagnent" : "Seul coup qui gagne") : (keep.length > 1 ? "Coups qui tiennent" : "Seul coup qui tient")} :{" "}
          {keep.slice(0, 6).map((m, i) => <Fragment key={m.uci}>{i ? ", " : ""}<b className="text-text"><San san={m.san} /></b></Fragment>)}{keep.length > 6 ? "…" : ""}</p>
      )}
      {tb.category === "loss" && tb.moves[0] && <p className="text-muted">Tout perd ; le plus tenace : <b className="text-text"><San san={tb.moves[0].san} /></b></p>}
    </div>
  );
}

/**
 * L'ordi d'un exposé : les tables de finales quand il reste 7 pièces au plus (le verdict exact), puis Stockfish
 * (évaluation et meilleures suites). Il suit la position passée qu'on regarde en remontant les coups. Pendant que tu
 * cherches un coup, il se tait (`quiet`) : le voir quand même compte comme un indice.
 */
export function BookEngine({ fen, quiet, onPeek, onBest, onOff }: { fen: string; quiet: boolean; onPeek: () => void; onBest: (uci: string | null) => void; onOff: () => void }) {
  const rw = useContext(RewindCtx);
  const f = rw?.view?.fen ?? fen;
  // la flèche du meilleur coup : gardée ici, montrée seulement quand l'ordi a le droit de parler
  const [best, setBest] = useState<string | null>(null);
  useEffect(() => { onBest(quiet ? null : best); }, [quiet, best]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {quiet && (
        <div className="panel flex flex-wrap items-center gap-x-2 gap-y-1 p-3 text-sm">
          <span>🖥 L&apos;ordi se tait pendant que tu cherches.</span>
          <button type="button" onClick={onPeek} className="rounded-lg border border-line px-2 py-0.5 text-xs font-semibold hover:border-neon/50">Voir quand même</button>
          <span className="text-xs text-muted">(compte comme un indice)</span>
        </div>
      )}
      <div hidden={quiet} className="flex flex-col gap-2">
        <TbVerdict fen={f} />
        <CourseEngine fen={f} onBest={setBest} onOff={onOff} newTab analyseHref={(pv) => `/analyse?fen=${encodeURIComponent(f)}&m=${pv.join(",")}`} />
      </div>
    </>
  );
}
