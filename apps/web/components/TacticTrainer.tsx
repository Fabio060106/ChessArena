"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { GameBoard } from "./GameBoard";
import { FocusBtn, FocusShell, typing } from "./FocusShell";
import { useSettings } from "../lib/settings";
import { sanSound, sound } from "../lib/sound";
import { frSan, moveNumber } from "../lib/course";
import { reviewTactic, tacticThemes, type TacticCard } from "../lib/tactics";
import type { RepertoireDoc } from "../lib/repertoire";

type Item = TacticCard & { key: string };
const moveAt = (ply: number, san: string) => `${moveNumber(ply, true)}${frSan(san)}`;
const lineText = (ply: number, sans: readonly string[]) => sans.map((m, i) => `${(ply + i) % 2 === 0 || i === 0 ? moveNumber(ply + i, true) : ""}${frSan(m)}`).join(" ");
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

/**
 * Exercices de tactique tirés de tes parties : la position juste avant ta faute, à toi de trouver le bon coup du
 * premier coup. Trouvé : la suite se joue pour montrer pourquoi. Raté : la flèche verte montre le coup, tu le rejoues,
 * et la position revient en fin de séance puis dès demain.
 */
export function TacticTrainer({ items, update, onDone }: { items: Item[]; update: (f: (d: RepertoireDoc) => RepertoireDoc) => void; onDone: () => void }) {
  const [settings] = useSettings();
  const [queue, setQueue] = useState<Array<{ item: Item; retry: boolean }>>(() => items.map((item) => ({ item, retry: false })));
  const [idx, setIdx] = useState(0);
  const [state, setState] = useState<"ask" | "wrong" | "ok">("ask");
  const [tried, setTried] = useState<{ san: string; uci: string } | null>(null);
  const [shown, setShown] = useState<{ fen: string; last: string } | null>(null);
  const [firstTry, setFirstTry] = useState(0);
  const [missed, setMissed] = useState(0);
  const [errs, setErrs] = useState(0);
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const clear = () => { for (const t of timers.current) clearTimeout(t); timers.current = []; };
  useEffect(() => clear, []);
  const cur = queue[idx];
  useEffect(() => { clear(); setState("ask"); setTried(null); setShown(null); }, [idx]);
  const item = cur?.item;
  const ply = item?.ply ?? 0;
  const exp = useMemo(() => { if (!item) return null; try { const m = new Chess(item.fen).move(item.best[0]!); return { from: m.from, to: m.to }; } catch { return null; } }, [item]);

  const next = () => { clear(); setIdx((i) => i + 1); };
  /** après le bon coup : la suite du moteur se joue sous tes yeux (si tu as joué le coup de la ligne) */
  const playOn = (san: string) => {
    if (!item || item.line[0] !== san) return;
    const c = new Chess(item.fen);
    item.line.slice(0, 5).forEach((m, i) => {
      let mv; try { mv = c.move(m); } catch { return; }
      const fen = c.fen(), last = mv.from + mv.to;
      if (i === 0) return;
      timers.current.push(setTimeout(() => { setShown({ fen, last }); sound.play(sanSound(m)); }, 650 * i));
    });
  };
  const answer = (san: string | null, uci: string | null, after: string | null) => {
    if (!item || !cur) return;
    if (state === "ok") return;
    if (san && item.best.includes(san)) {
      setState("ok"); setTried(uci ? { san, uci } : null); if (after && uci) setShown({ fen: after, last: uci });
      sound.play("right");
      if (state === "ask" && !cur.retry) { setFirstTry((n) => n + 1); update((d) => reviewTactic(d, item.key, true)); }
      playOn(san);
      return;
    }
    if (state !== "ask") return;
    setState("wrong"); setTried(san && uci ? { san, uci } : null); setErrs((n) => n + 1);
    sound.play("wrong");
    if (!cur.retry) { setMissed((n) => n + 1); update((d) => reviewTactic(d, item.key, false)); setQueue((q) => [...q, { item, retry: true }]); }
  };
  const onMove = (from: string, to: string) => {
    if (!item || state === "ok") return false;
    let san: string, after: string;
    try { const c = new Chess(item.fen); const m = c.move({ from, to, promotion: "q" }); san = m.san; after = c.fen(); } catch { return false; }
    const good = item.best.includes(san);
    answer(san, from + to, after);
    return good;
  };
  // clavier : « ? » je ne sais pas ; Entrée / → position suivante
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (state === "ok" && (e.key === "Enter" || e.key === "ArrowRight" || e.key === " ")) { e.preventDefault(); next(); }
      else if (state === "ask" && (e.key === "?" || e.key.toLowerCase() === "h")) { e.preventDefault(); answer(null, null, null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const board = (fen: string, last: string | null, interactive: boolean, arrows: Array<{ from: string; to: string; color: string }>, color: "w" | "b") => (
    <GameBoard fen={fen} serverFen={fen} orientation={color} myColor={color} interactive={interactive} myTurn lastMove={last} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates} autoQueen onMove={onMove} onCancelPremoves={() => {}} arrows={arrows} />
  );
  if (!item) {
    const total = items.length;
    return (
      <FocusShell progress={1} onExit={onDone} errors={errs} board={board(new Chess().fen(), null, false, [], "w")}
        overlay={
          <div className="panel flex w-full max-w-sm flex-col items-center gap-3 p-5 text-center">
            <p className="text-sm text-muted">Séance de tactique terminée</p>
            <p className="font-display text-5xl font-bold tabular"><span className={firstTry === total ? "text-win" : firstTry >= total / 2 ? "text-gold" : "text-danger"}>{firstTry}</span><span className="text-2xl text-muted"> / {total}</span></p>
            <p className="text-sm text-muted">trouvées du premier coup.{missed ? ` Les ${missed} ratée${missed > 1 ? "s" : ""} reviennent dès demain.` : " Elles reviendront dans quelques jours, pour que le réflexe tienne."}</p>
            <button type="button" onClick={onDone} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Retour</button>
          </div>
        } />
    );
  }
  const arrows = state === "wrong" ? [...(tried ? [{ from: tried.uci.slice(0, 2), to: tried.uci.slice(2, 4), color: "#ef4444" }] : []), ...(exp ? [{ ...exp, color: "#22c55e" }] : [])] : [];
  const theme = item.mate ? `Mat en ${item.mate}` : null;
  return (
    <FocusShell keys={[["? ou H", "je ne sais pas"], ["Entrée, Espace ou →", "position suivante"]]} progress={idx / queue.length} onExit={onDone} errors={errs} flashKey={errs}
      flash={state === "wrong" ? "bad" : state === "ok" ? "ok" : null}
      board={board(shown?.fen ?? item.fen, shown?.last ?? item.last, state !== "ok", arrows, item.color)}
      controls={state === "ok" ? (
        <>
          <span className="min-w-0 truncate text-sm"><b className="text-win">✓ {moveAt(ply, tried?.san ?? item.best[0]!)}</b> <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold">{tacticThemes(item)[0]}</span>{item.line.length > 1 && tried?.san === item.line[0] ? <span className="hidden text-muted sm:inline"> · {lineText(ply + 1, item.line.slice(1, 5))}</span> : null}</span>
          <FocusBtn primary label="Position suivante (Entrée)" onClick={next}>Suivante ▶</FocusBtn>
        </>
      ) : state === "wrong" ? (
        <span className="min-w-0 truncate text-sm">{tried ? <><b className="text-danger">{moveAt(ply, tried.san)}</b> → </> : null}le coup : <b className="text-win">{item.best.slice(0, 2).map((m) => moveAt(ply, m)).join(" ou ")}</b> <span className="text-muted">(joue-le)</span></span>
      ) : (
        <>
          <span className="min-w-0 truncate text-xs text-muted">{cur.retry ? "2e essai · " : ""}contre {item.opp} · {day(item.date)}{theme ? <> · <b className="text-gold">{theme}</b></> : null}</span>
          <FocusBtn label="Je ne sais pas (?)" onClick={() => answer(null, null, null)}>Je ne sais pas</FocusBtn>
        </>
      )}
      panel={
        <div className="panel p-4 text-sm">
          <p className="text-xs text-muted">Position {Math.min(idx + 1, items.length)} sur {items.length}{cur.retry ? " · deuxième essai" : ""}</p>
          <p className="mt-2 font-display text-lg font-semibold">À toi : trouve le coup que tu n&apos;as pas vu.</p>
          <p className="mt-1">Dans ta partie contre <b>{item.opp}</b> ({day(item.date)}), tu as joué ici <b className="text-danger">{moveAt(ply, item.played)}</b> : tes chances sont passées de {item.before} % à {item.after} %.</p>
          {state !== "ask" && <p className="mt-2">Le bon coup : <b className="text-win">{item.best.map((m) => moveAt(ply, m)).join(" ou ")}</b>{item.line.length > 1 ? <>, avec la suite <span className="font-serif">{lineText(ply, item.line.slice(0, 6))}</span></> : null}.</p>}
          <a href={`/history?g=${item.game}`} className="mt-3 inline-block text-xs font-semibold text-neon hover:underline">Revoir la partie →</a>
        </div>
      } />
  );
}
