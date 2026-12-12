"use client";
import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { GameBoard } from "./GameBoard";
import { FocusBtn, FocusShell } from "./FocusShell";
import { useSettings } from "../lib/settings";
import { sanSound, sound } from "../lib/sound";
import { frSan, moveNumber } from "../lib/course";
import { Engine, scoreToCp } from "../lib/engine";
import { judgeEndgame, type EndgameCard } from "../lib/endgames";
import { reviewTactic, winOf } from "../lib/tactics";
import type { RepertoireDoc } from "../lib/repertoire";

type Item = EndgameCard & { key: string };
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

/**
 * Finales gâchées : la position de finale gagnante de ta partie, à gagner pour de bon contre Stockfish.
 * Le moteur défend au mieux. Gagné : mat, ou avantage décisif ; raté : la victoire t'échappe (chances sous 60 %),
 * pat ou nulle. Ratée, la position revient dès demain ; gagnée, de plus en plus rarement.
 */
export function EndgameTrainer({ items, update, onDone }: { items: Item[]; update: (f: (d: RepertoireDoc) => RepertoireDoc) => void; onDone: () => void }) {
  const [settings] = useSettings();
  const [idx, setIdx] = useState(0);
  const item = items[idx];
  const [fen, setFen] = useState(item?.fen ?? new Chess().fen());
  const [last, setLast] = useState<string | null>(item?.last ?? null);
  const [moves, setMoves] = useState<string[]>([]);
  const [win, setWin] = useState<number | null>(item?.before ?? null);
  const [status, setStatus] = useState<"playing" | "won" | "lost">("playing");
  const [thinking, setThinking] = useState(false);
  const [wins, setWins] = useState(0);
  const [errs, setErrs] = useState(0);
  const engine = useRef<Engine | null>(null);
  const graded = useRef(false);

  useEffect(() => {
    try { engine.current = new Engine(undefined, 32); } catch { engine.current = null; }
    return () => engine.current?.terminate();
  }, []);
  const reset = () => {
    if (!item) return;
    setFen(item.fen); setLast(item.last); setMoves([]); setWin(item.before); setStatus("playing"); setThinking(false);
  };
  useEffect(() => { graded.current = false; reset(); }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = (cp: number) => (item!.color === "w" ? winOf(cp) : 100 - winOf(cp));
  const finish = (s: "won" | "lost") => {
    setStatus(s);
    sound.play(s === "won" ? "right" : "wrong");
    if (s === "won") setWins((n) => n + 1); else setErrs((n) => n + 1);
    // la première tentative compte pour la révision espacée
    if (!graded.current && item) { graded.current = true; update((d) => reviewTactic(d, item.key, s === "won")); }
  };

  const onMove = (from: string, to: string) => {
    if (!item || status !== "playing" || thinking) return false;
    const c = new Chess(fen);
    let mv;
    try { mv = c.move({ from, to, promotion: "q" }); } catch { return false; }
    sound.play(sanSound(mv.san));
    const after = c.fen();
    const myMoves = moves.length / 2 + 1;
    setFen(after); setLast(from + to); setMoves((m) => [...m, mv.san]);
    if (c.isCheckmate()) { finish("won"); return true; }
    if (c.isDraw() || c.isStalemate()) { finish("lost"); return true; }
    setThinking(true);
    void (async () => {
      const line = await engine.current?.analyse(after, 12);
      if (!line || !line.pv[0]) { setThinking(false); return; }
      const w = mine(scoreToCp(line.score));
      setWin(Math.round(w));
      const verdict = judgeEndgame({ win: w, checkmateByMe: false, drawn: false, myMoves });
      if (verdict !== "playing") { setThinking(false); finish(verdict); return; }
      const reply = new Chess(after);
      let r;
      try { r = reply.move({ from: line.pv[0].slice(0, 2), to: line.pv[0].slice(2, 4), promotion: line.pv[0][4] }); } catch { setThinking(false); return; }
      await new Promise((res) => setTimeout(res, 250));
      sound.play(sanSound(r.san));
      setFen(reply.fen()); setLast(line.pv[0].slice(0, 4)); setMoves((m) => [...m, r.san]); setThinking(false);
      if (reply.isCheckmate() || reply.isDraw() || reply.isStalemate()) finish("lost");
    })();
    return true;
  };

  const board = (interactive: boolean) => (
    <GameBoard fen={fen} serverFen={fen} orientation={item?.color ?? "w"} myColor={item?.color ?? "w"} interactive={interactive} myTurn lastMove={last} premoves={[]}
      theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates} autoQueen onMove={onMove} onCancelPremoves={() => {}} arrows={[]} />
  );

  if (!item) {
    return (
      <FocusShell progress={1} onExit={onDone} errors={errs} board={board(false)}
        overlay={
          <div className="panel flex w-full max-w-sm flex-col items-center gap-3 p-5 text-center">
            <p className="text-sm text-muted">Finales terminées</p>
            <p className="font-display text-5xl font-bold tabular"><span className={wins === items.length ? "text-win" : "text-gold"}>{wins}</span><span className="text-2xl text-muted"> / {items.length}</span></p>
            <p className="text-sm text-muted">gagnée{wins > 1 ? "s" : ""} du premier coup. Les autres reviennent dès demain.</p>
            <button type="button" onClick={onDone} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Retour</button>
          </div>
        } />
    );
  }
  const plyStart = item.ply;
  const played = moves.map((m, i) => `${(plyStart + i) % 2 === 0 || i === 0 ? moveNumber(plyStart + i, true) : ""}${frSan(m)}`).join(" ");
  return (
    <FocusShell progress={idx / items.length} onExit={onDone} errors={errs} flashKey={errs + wins * 100}
      flash={status === "won" ? "ok" : status === "lost" ? "bad" : null}
      board={board(status === "playing" && !thinking)}
      controls={status === "playing" ? (
        <>
          <span className="min-w-0 truncate text-xs text-muted">{thinking ? "Stockfish réfléchit…" : `À toi : gagne cette finale · tes chances ${win ?? "—"} %`}</span>
          <FocusBtn label="Recommencer" onClick={reset}>Recommencer</FocusBtn>
        </>
      ) : (
        <>
          <span className={`min-w-0 truncate text-sm font-semibold ${status === "won" ? "text-win" : "text-danger"}`}>{status === "won" ? "✓ Finale gagnée" : "La victoire t'a échappé"}</span>
          {status === "lost" && <FocusBtn label="Réessayer" onClick={reset}>Réessayer</FocusBtn>}
          <FocusBtn primary label="Finale suivante" onClick={() => setIdx((i) => i + 1)}>Suivante ▶</FocusBtn>
        </>
      )}
      panel={
        <div className="panel p-4 text-sm">
          <p className="text-xs text-muted">Finale {idx + 1} sur {items.length}</p>
          <p className="mt-2 font-display text-lg font-semibold">Gagne la finale que tu as laissée filer.</p>
          <p className="mt-1">Contre <b>{item.opp}</b> ({day(item.date)}), tu avais ici {item.before} % de chances de gagner, et la partie s&apos;est terminée par {item.result === "draw" ? "une nulle" : "une défaite"}. Stockfish défend : convertis l&apos;avantage.</p>
          {played && <p className="mt-2 font-serif text-xs text-muted">{played}</p>}
          {status === "lost" && item.line.length > 0 && <p className="mt-2">Le plan du moteur depuis la position de départ : <span className="font-serif">{item.line.slice(0, 6).map((m, i) => `${(plyStart + i) % 2 === 0 || i === 0 ? moveNumber(plyStart + i, true) : ""}${frSan(m)}`).join(" ")}</span></p>}
          <a href={`/history?g=${item.game}`} className="mt-3 inline-block text-xs font-semibold text-neon hover:underline">Revoir la partie →</a>
        </div>
      } />
  );
}
