"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { GameBoard } from "../GameBoard";
import { FocusBtn, FocusShell, typing } from "../FocusShell";
import { useSettings } from "../../lib/settings";
import { sanSound, sound } from "../../lib/sound";
import { frSan } from "../../lib/course";
import { Engine, scoreToCp } from "../../lib/engine";
import { sideToMove, VERDICT_LABEL, type FinaleCard, type Verdict } from "../../lib/finales";
import { pieceCount, type TablebaseResult, type TbCategory } from "../../lib/tablebase";
import { categoryFromCp, moveKeeps, proofDone } from "../../lib/proveIt";

const SIDE = { w: "Les Blancs jouent", b: "Les Noirs jouent" } as const;
const BLITZ_SECONDS = 10;

type Promo = "q" | "r" | "b" | "n";

function Board({ fen, color, interactive, last = null, arrows = [], onMove }: { fen: string; color: "w" | "b"; interactive: boolean; last?: string | null; arrows?: Array<{ from: string; to: string; color: string }>; onMove?: (from: string, to: string, promotion?: Promo) => boolean }) {
  const [s] = useSettings();
  return (
    <GameBoard fen={fen} serverFen={fen} orientation={color} myColor={color} interactive={interactive} myTurn lastMove={last} premoves={[]}
      theme={s.boardTheme} pieceSet={s.pieceSet} palette={s.palette} coordinates={s.coordinates} autoQueen={false}
      onMove={onMove ?? (() => false)} onCancelPremoves={() => {}} arrows={arrows} />
  );
}

/** « Gagné, nulle ou perdu ? » en 10 secondes : on entraîne l'œil, pas le calcul. */
export function VerdictBlitz({ cards, onAnswer, onDone, onNext }: { cards: FinaleCard[]; onAnswer: (id: string, ok: boolean) => void; onDone: () => void; onNext?: () => void }) {
  const [idx, setIdx] = useState(0);
  const [answer, setAnswer] = useState<Verdict | "timeout" | null>(null);
  const [left, setLeft] = useState(BLITZ_SECONDS);
  const [score, setScore] = useState(0);
  const [errs, setErrs] = useState(0);
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(0);
  const card = cards[idx];
  const [hideRule, setHideRule] = useState(false);
  useEffect(() => { setAnswer(null); setLeft(BLITZ_SECONDS); setHideRule(false); }, [idx]);
  useEffect(() => {
    if (!card || answer) return;
    if (left <= 0) { pick("timeout"); return; }
    const t = setTimeout(() => setLeft((x) => x - 0.1), 100);
    return () => clearTimeout(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (v: Verdict | "timeout") => {
    if (!card || answer) return;
    const ok = v === card.verdict;
    setAnswer(v);
    sound.play(ok ? "right" : "wrong");
    onAnswer(card.id, ok);
    if (ok) { setScore((n) => n + 1); setStreak((n) => { const x = n + 1; setBest((b) => Math.max(b, x)); return x; }); }
    else { setErrs((n) => n + 1); setStreak(0); }
  };
  // dans une séance « Continuer », la dernière réponse enchaîne directement sur la fiche suivante
  const next = () => (idx + 1 >= cards.length && onNext ? onNext() : setIdx((i) => i + 1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (!answer && (k === "g" || k === "1")) { e.preventDefault(); pick("win"); }
      else if (!answer && (k === "n" || k === "2")) { e.preventDefault(); pick("draw"); }
      else if (!answer && (k === "p" || k === "3")) { e.preventDefault(); pick("loss"); }
      else if (answer && (e.key === "Enter" || e.key === " " || e.key === "ArrowRight")) { e.preventDefault(); next(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (!card) {
    return (
      <FocusShell progress={1} onExit={onDone} errors={errs} board={<Board fen={new Chess().fen()} color="w" interactive={false} />}
        overlay={
          <div className="panel flex w-full max-w-sm flex-col items-center gap-3 p-5 text-center">
            <p className="text-sm text-muted">Verdict éclair terminé</p>
            <p className="font-display text-5xl font-bold tabular"><span className={score === cards.length ? "text-win" : score >= cards.length / 2 ? "text-gold" : "text-danger"}>{score}</span><span className="text-2xl text-muted"> / {cards.length}</span></p>
            <p className="text-sm text-muted">Meilleure série : {best}. Les positions ratées reviennent dès demain.</p>
            <div className="flex gap-2">
              <button type="button" onClick={onDone} className={onNext ? "rounded-lg bg-surface-2 px-4 py-2 text-sm text-muted hover:text-text" : "neon-btn rounded-lg px-4 py-2 text-sm font-semibold"}>Retour</button>
              {onNext && <button type="button" onClick={onNext} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Fiche suivante ▶</button>}
            </div>
          </div>
        } />
    );
  }
  const color = sideToMove(card.fen);
  const ok = answer === card.verdict;
  const btn = (v: Verdict, key: string) => (
    <button key={v} type="button" onClick={() => pick(v)} disabled={!!answer}
      className={`flex-1 rounded-lg border px-3 py-2 text-sm font-semibold transition ${answer ? (v === card.verdict ? "border-win bg-win/15 text-win" : v === answer ? "border-danger bg-danger/15 text-danger" : "border-line text-muted opacity-50") : "border-line hover:border-neon/60"}`}>
      {VERDICT_LABEL[v]} <span className="hidden text-[10px] text-muted sm:inline">({key})</span>
    </button>
  );
  return (
    <FocusShell keys={[["G, N, P", "gagné, nulle, perdu"], ["Entrée", "position suivante"]]} progress={idx / cards.length} onExit={onDone} errors={errs} flashKey={errs}
      flash={answer ? (ok ? "ok" : "bad") : null}
      hint={answer && !hideRule ? <><b>{card.name}.</b> {card.rule}</> : undefined} onHint={() => setHideRule(true)}
      board={<Board fen={card.fen} color={color} interactive={false} />}
      controls={answer ? (
        <>
          <span className={`min-w-0 truncate text-sm font-semibold ${ok ? "text-win" : "text-danger"}`}>{ok ? `✓ ${VERDICT_LABEL[card.verdict]}` : `${answer === "timeout" ? "⏱ Trop tard" : "✗ Non"} : ${VERDICT_LABEL[card.verdict].toLowerCase()} pour les ${color === "w" ? "Blancs" : "Noirs"}`}</span>
          <FocusBtn primary label={idx + 1 >= cards.length && onNext ? "Fiche suivante (Entrée)" : "Position suivante (Entrée)"} onClick={next}>Suivante ▶</FocusBtn>
        </>
      ) : (
        <div className="flex w-full flex-col gap-1.5">
          <div className="h-1 overflow-hidden rounded-full bg-surface-2"><div className={`h-full ${left < 3 ? "bg-danger" : "bg-neon"}`} style={{ width: `${(100 * left) / BLITZ_SECONDS}%` }} /></div>
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-xs text-muted">{SIDE[color]} :</span>
            {btn("win", "G")}{btn("draw", "N")}{btn("loss", "P")}
          </div>
        </div>
      )}
      panel={
        <div className="panel p-4 text-sm">
          <p className="text-xs text-muted">Position {idx + 1} sur {cards.length} · série {streak}</p>
          {answer ? (
            <>
              <p className="mt-2 font-display text-lg font-semibold">{card.name}</p>
              <p className="mt-1">{card.rule}</p>
              {card.story && <p className="mt-2 text-xs text-muted">{card.story}</p>}
            </>
          ) : <p className="mt-2">Sans calculer : {SIDE[color].toLowerCase()}, avec le meilleur jeu des deux côtés, c&apos;est gagné, nulle ou perdu ?</p>}
        </div>
      } />
  );
}

/** Le coup clé : jouer le coup qui montre l'idée de la position. */
export function KeyMove({ card, onResult, onDone, onProve, onNext }: { card: FinaleCard; onResult: (ok: boolean) => void; onDone: () => void; onProve?: () => void; onNext?: () => void }) {
  const color = sideToMove(card.fen);
  const [state, setState] = useState<"ask" | "wrong" | "ok">("ask");
  const [tried, setTried] = useState<{ san: string; uci: string; after: string } | null>(null);
  const graded = useRef(false);
  const [hideIdea, setHideIdea] = useState(false);
  const ideal = useMemo(() => { try { const m = new Chess(card.fen).move(card.ideal!); return { from: m.from, to: m.to }; } catch { return null; } }, [card]);
  const onMove = (from: string, to: string, promotion?: Promo) => {
    if (state === "ok") return false;
    const c = new Chess(card.fen);
    let m;
    try { m = c.move({ from, to, promotion: promotion ?? "q" }); } catch { return false; }
    const good = (card.accepted ?? []).includes(m.san);
    setTried({ san: m.san, uci: from + to, after: c.fen() });
    sound.play(good ? "right" : "wrong");
    if (!graded.current) { graded.current = true; onResult(good); }
    setState(good ? "ok" : "wrong");
    if (good) sound.play(sanSound(m.san));
    return good;
  };
  useEffect(() => {
    if (state !== "ok") return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || e.key !== "Enter") return;
      e.preventDefault(); (onNext ?? onDone)();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, onNext, onDone]);
  const arrows = state === "wrong" && ideal ? [...(tried ? [{ from: tried.uci.slice(0, 2), to: tried.uci.slice(2, 4), color: "#ef4444" }] : []), { ...ideal, color: "#22c55e" }] : [];
  return (
    <FocusShell progress={state === "ok" ? 1 : 0} onExit={onDone} errors={state === "wrong" ? 1 : 0} flashKey={state === "wrong" ? 1 : 0}
      flash={state === "ok" ? "ok" : state === "wrong" ? "bad" : null}
      hint={state !== "ask" && !hideIdea && card.idea ? card.idea : undefined} onHint={() => setHideIdea(true)}
      board={<Board fen={state === "ok" && tried ? tried.after : card.fen} color={color} interactive={state !== "ok"} last={state === "ok" && tried ? tried.uci : null} arrows={arrows} onMove={onMove} />}
      controls={state === "ok" ? (
        <>
          <span className="min-w-0 truncate text-sm font-semibold text-win">✓ {frSan(tried?.san ?? card.ideal!)}{tried?.san !== card.ideal ? ` (l'idée : ${frSan(card.ideal!)})` : " !"}</span>
          {onProve && card.verdict !== "loss" && <FocusBtn label="Démontre-le" onClick={onProve}>{onNext ? "Démontre-le" : "Démontre-le ▶"}</FocusBtn>}
          {onNext ? <FocusBtn primary label="Fiche suivante (Entrée)" onClick={onNext}>Suivante ▶</FocusBtn> : <FocusBtn primary label="Retour" onClick={onDone}>Retour</FocusBtn>}
        </>
      ) : state === "wrong" ? (
        <span className="min-w-0 truncate text-sm">{tried ? <><b className="text-danger">{frSan(tried.san)}</b> → </> : null}le coup : <b className="text-win">{frSan(card.ideal!)}</b> <span className="text-muted">(joue-le)</span></span>
      ) : (
        <span className="min-w-0 truncate text-xs text-muted"><b className="text-text">{card.name}</b> · {SIDE[color].toLowerCase()} : {card.verdict === "win" ? "trouve le coup qui gagne" : "trouve le coup qui sauve"}</span>
      )}
      panel={
        <div className="panel p-4 text-sm">
          <p className="font-display text-lg font-semibold">{card.name}</p>
          {card.story && <p className="mt-1 text-xs text-muted">{card.story}</p>}
          <p className="mt-2">{card.rule}</p>
          {state !== "ask" && card.idea && <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2">{card.idea}</p>}
        </div>
      } />
  );
}

type Oracle = { category: TbCategory; moves: TablebaseResult["moves"] | null; best: string | null; source: "tables" | "moteur" };

/** Démontre-le : jouer la position contre le meilleur jeu adverse (tables de finales, sinon Stockfish). */
export function ProveIt({ card, onResult, onDone, onNext }: { card: FinaleCard; onResult: (proven: boolean) => void; onDone: () => void; onNext?: () => void }) {
  const myColor = sideToMove(card.fen);
  const [fen, setFen] = useState(card.fen);
  const [last, setLast] = useState<string | null>(null);
  const [sans, setSans] = useState<string[]>([]);
  const [status, setStatus] = useState<"playing" | "won" | "held" | "failed">("playing");
  const [thinking, setThinking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [source, setSource] = useState<"tables" | "moteur" | null>(null);
  const [current, setCurrent] = useState<TbCategory | null>(null);
  const engine = useRef<Engine | null>(null);
  const graded = useRef(false);
  const [hideHint, setHideHint] = useState(false);
  const promoted = useRef(false);
  const myMoves = useRef(0);
  useEffect(() => {
    try { engine.current = new Engine(undefined, 32); } catch { engine.current = null; }
    return () => engine.current?.terminate();
  }, []);

  /** Verdict et meilleur coup du camp au trait : tables si 7 pièces au plus, sinon moteur. */
  const oracle = async (f: string): Promise<Oracle | null> => {
    if (pieceCount(f) <= 7) {
      try {
        const r = await fetch(`/api/tablebase?fen=${encodeURIComponent(f)}`, { cache: "force-cache" });
        if (r.ok) { const t = (await r.json()) as TablebaseResult; return { category: t.category, moves: t.moves, best: t.moves[0]?.uci ?? null, source: "tables" }; }
      } catch { /* moteur */ }
    }
    const l = await engine.current?.analyse(f, 16);
    if (!l) return null;
    const cp = scoreToCp(l.score) * (new Chess(f).turn() === "w" ? 1 : -1);
    return { category: categoryFromCp(cp), moves: null, best: l.pv[0] ?? null, source: "moteur" };
  };
  const finish = (s: "won" | "held" | "failed", text: string) => {
    setStatus(s); setMsg(text);
    if (s === "failed") setHideHint(false);
    sound.play(s === "failed" ? "wrong" : "right");
    if (!graded.current) { graded.current = true; onResult(s !== "failed"); }
  };
  const reset = () => { setFen(card.fen); setLast(null); setSans([]); setStatus("playing"); setMsg(null); setCurrent(null); setHideHint(false); promoted.current = false; myMoves.current = 0; };

  const onMove = (from: string, to: string, promotion?: Promo) => {
    if (status !== "playing" || thinking) return false;
    const c = new Chess(fen);
    let mv;
    try { mv = c.move({ from, to, promotion: promotion ?? "q" }); } catch { return false; }
    sound.play(sanSound(mv.san));
    if (mv.promotion) promoted.current = true;
    myMoves.current += 1;
    const after = c.fen();
    setFen(after); setLast(from + to); setSans((s) => [...s, mv.san]);
    setThinking(true);
    void (async () => {
      const done0 = proofDone(card.verdict, { fen: after, myColor, myMoves: myMoves.current, promoted: promoted.current }, null);
      if (c.isGameOver()) { setThinking(false); if (done0) finish(done0, done0 === "won" ? "Mat ou position gagnée : démontré ✓" : "Nulle obtenue : démontré ✓"); else finish("failed", "La partie s'arrête ici, et ce n'est pas le résultat visé."); return; }
      const o = await oracle(after);
      if (!o) { setThinking(false); setMsg("Moteur indisponible : réessaie."); return; }
      setSource(o.source);
      // verdict pour moi = l'inverse de celui de l'adversaire, qui est au trait
      const mine: TbCategory = o.category === "win" ? "loss" : o.category === "loss" ? "win" : "draw";
      setCurrent(mine);
      if (!moveKeeps(card.verdict, mine)) { setThinking(false); finish("failed", `${frSan(mv.san)} laisse filer : la position devient ${mine === "draw" ? "nulle" : "perdue"}.`); return; }
      const done = proofDone(card.verdict, { fen: after, myColor, myMoves: myMoves.current, promoted: promoted.current }, mine);
      if (done) { setThinking(false); finish(done, done === "won" ? "Le gain ne peut plus t'échapper : démontré ✓" : "La défense tient : démontré ✓"); return; }
      // réponse de la défense parfaite
      if (!o.best) { setThinking(false); return; }
      const r = new Chess(after);
      let rm;
      try { rm = r.move({ from: o.best.slice(0, 2), to: o.best.slice(2, 4), promotion: (o.best[4] as "q" | undefined) ?? undefined }); } catch { setThinking(false); return; }
      await new Promise((res) => setTimeout(res, 300));
      sound.play(sanSound(rm.san));
      setFen(r.fen()); setLast(o.best.slice(0, 4)); setSans((s) => [...s, rm.san]); setThinking(false);
      const end = proofDone(card.verdict, { fen: r.fen(), myColor, myMoves: myMoves.current, promoted: promoted.current }, mine);
      if (r.isCheckmate()) finish("failed", "Mat : la défense t'a eu.");
      else if (end) finish(end, end === "won" ? "Gagné : démontré ✓" : "Nulle obtenue : démontré ✓");
      else if (r.isGameOver() && card.verdict === "win") finish("failed", "Nulle : le gain t'a échappé.");
    })();
    return true;
  };

  const goal = card.verdict === "win" ? "Gagne contre la défense parfaite" : "Tiens la nulle contre le meilleur jeu adverse";
  const line = sans.map((m, i) => `${i % 2 === 0 ? `${Math.floor(i / 2) + 1}${myColor === "w" ? "." : "…"}` : ""}${frSan(m)}`).join(" ");
  return (
    <FocusShell progress={status === "playing" ? Math.min(0.95, myMoves.current / (card.verdict === "win" ? 15 : 8)) : 1} onExit={onDone} errors={status === "failed" ? 1 : 0} flashKey={status === "failed" ? 1 : 0}
      flash={status === "failed" ? "bad" : status === "playing" ? null : "ok"}
      hint={!hideHint && status === "failed" && card.idea ? card.idea : undefined} onHint={() => setHideHint(true)}
      board={<Board fen={fen} color={myColor} interactive={status === "playing" && !thinking} last={last} onMove={onMove} />}
      controls={status === "playing" ? (
        <>
          <span className="min-w-0 truncate text-xs text-muted">{thinking ? "L'adversaire réfléchit…" : <><b className="text-text">{card.name}</b> · {goal.toLowerCase()}{source ? ` (${source === "tables" ? "tables de finales" : "Stockfish"})` : ""}</>}</span>
          <FocusBtn label="Recommencer" onClick={reset}>Recommencer</FocusBtn>
        </>
      ) : (
        <>
          <span className={`min-w-0 truncate text-sm font-semibold ${status === "failed" ? "text-danger" : "text-win"}`}>{msg}</span>
          {status === "failed" && <FocusBtn label="Réessayer" onClick={reset}>Réessayer</FocusBtn>}
          {onNext ? <FocusBtn primary label="Fiche suivante" onClick={onNext}>Suivante ▶</FocusBtn> : <FocusBtn primary label="Retour" onClick={onDone}>Retour</FocusBtn>}
        </>
      )}
      panel={
        <div className="panel p-4 text-sm">
          <p className="font-display text-lg font-semibold">{card.name}</p>
          <p className="mt-1">{card.rule}</p>
          {current && <p className="mt-2 text-xs text-muted">Verdict actuel : {VERDICT_LABEL[current]}</p>}
          {line && <p className="mt-2 font-serif text-xs text-muted">{line}</p>}
          {status === "failed" && card.idea && <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2">{card.idea}</p>}
        </div>
      } />
  );
}
