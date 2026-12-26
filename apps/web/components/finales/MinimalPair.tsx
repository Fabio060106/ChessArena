"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { FocusBtn, FocusShell, typing } from "../FocusShell";
import { StaticBoard } from "../StaticBoard";
import { Engine } from "../../lib/engine";
import { confident, findPair, OUTCOME_LABEL, pairQuestion, tweakLabel, type Pair } from "../../lib/forge";
import { makeOracle } from "../../lib/oracle";
import { sound } from "../../lib/sound";

const MARK = "rgba(34, 211, 238, .45)";

/**
 * Paire minimale : la position, et sa voisine où UNE pièce a bougé d'une case (ou le trait a changé) — et le verdict
 * avec. Laquelle est la bonne pour les Blancs ? On apprend la frontière exacte de la règle.
 */
export function MinimalPair({ fen, name, rule, onResult, onDone, onNext }: {
  fen: string; name: string; rule?: string;
  onResult: (ok: boolean) => void; onDone: () => void; onNext?: () => void;
}) {
  const engine = useRef<Engine | null>(null);
  const oracle = useMemo(() => makeOracle(() => engine.current), []);
  const [pair, setPair] = useState<Pair | null>(null);
  const [status, setStatus] = useState<"searching" | "ready" | "none" | "unsure">("searching");
  const [probes, setProbes] = useState(0);
  const [picked, setPicked] = useState<"a" | "b" | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const graded = useRef(false);
  // la position d'origine n'est pas toujours à gauche
  const [swap, setSwap] = useState(false);

  useEffect(() => {
    try { engine.current = new Engine(undefined, 32); } catch { engine.current = null; }
    return () => engine.current?.terminate();
  }, []);
  useEffect(() => {
    let live = true;
    setStatus("searching"); setPair(null); setPicked(null); setProbes(0);
    void (async () => {
      // l'oracle garde ses réponses : demander d'abord la position elle-même ne coûte rien de plus
      const base = await oracle(fen);
      if (!live) return;
      if (!confident(base)) { setStatus("unsure"); return; }
      const p = await findPair(fen, oracle, { exclude: seen, onProbe: (n) => { if (live) setProbes(n); } });
      if (!live) return;
      setPair(p); setStatus(p ? "ready" : "none");
      setSwap(Math.random() < 0.5);
    })();
    return () => { live = false; };
  }, [fen, oracle, seen]);

  const q = pair ? pairQuestion(pair) : null;
  const pick = (side: "a" | "b") => {
    if (!pair || !q || picked) return;
    setPicked(side);
    const ok = side === q.answer;
    sound.play(ok ? "right" : "wrong");
    if (!graded.current) { graded.current = true; onResult(ok); }
  };
  const another = () => { if (pair) setSeen((s) => [...s, pair.b.fen]); };
  const order: Array<"a" | "b"> = swap ? ["b", "a"] : ["a", "b"];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (!picked && (k === "a" || k === "1" || e.key === "ArrowLeft")) { e.preventDefault(); pick(order[0]!); }
      else if (!picked && (k === "b" || k === "2" || e.key === "ArrowRight")) { e.preventDefault(); pick(order[1]!); }
      else if (picked && e.key === "Enter") { e.preventDefault(); (onNext ?? onDone)(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const orient = fen.split(" ")[1] === "b" ? "b" : "w";
  const t = pair?.tweak;
  const marksFor = (side: "a" | "b") => (t?.kind === "move" ? [{ square: side === "a" ? t.from : t.to, color: MARK }] : []);
  const turnOf = (f: string) => (f.split(" ")[1] === "b" ? "Trait aux Noirs" : "Trait aux Blancs");
  const ok = picked && q ? picked === q.answer : null;

  const board = status !== "ready" || !pair ? (
    <StaticBoard fen={fen} orientation={orient} label={name} />
  ) : (
    <div className="grid gap-3 landscape:grid-cols-2">
      {order.map((side, i) => {
        const pos = pair[side];
        const right = q!.answer === side;
        return (
          <button key={side} type="button" onClick={() => pick(side)} disabled={!!picked}
            aria-label={`Position ${i === 0 ? "A" : "B"}${picked ? ` : ${OUTCOME_LABEL[pos.outcome]}` : ""}`}
            className={`flex min-w-0 flex-col gap-1 rounded-xl p-1 text-left transition ${picked ? (right ? "bg-win/15 ring-2 ring-win" : picked === side ? "bg-danger/10 ring-2 ring-danger" : "opacity-80") : "ring-1 ring-line hover:ring-2 hover:ring-neon/70"}`}>
            <StaticBoard fen={pos.fen} orientation={orient} label={`Position ${i === 0 ? "A" : "B"}`} marks={marksFor(side)} />
            <span className="flex items-center justify-between gap-2 px-1 text-sm">
              <b className="font-display">{i === 0 ? "A" : "B"}</b>
              <span className={picked ? (right ? "font-semibold text-win" : "text-muted") : "text-xs text-muted"}>{picked ? OUTCOME_LABEL[pos.outcome] : t?.kind === "turn" ? turnOf(pos.fen) : ""}</span>
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <FocusShell rewind={false} wide={status === "ready"} keys={[["A / B", "choisir une position"], ["Entrée", "suite"]]} progress={picked ? 1 : 0} onExit={onDone}
      errors={ok === false ? 1 : 0}
      board={board}
      overlay={status === "searching" ? (
        <div className="panel flex max-w-xs flex-col items-center gap-2 p-5 text-center">
          <span className="size-6 animate-spin rounded-full border-2 border-neon border-t-transparent" aria-hidden />
          <p className="text-sm font-semibold">Je cherche la case qui change tout…</p>
          <p className="text-xs text-muted tabular">{probes} position{probes > 1 ? "s" : ""} voisine{probes > 1 ? "s" : ""} examinée{probes > 1 ? "s" : ""}</p>
        </div>
      ) : status === "none" || status === "unsure" ? (
        <div className="panel flex max-w-xs flex-col items-center gap-3 p-5 text-center">
          <p className="text-sm">{status === "unsure" ? "Les tables de finales ne répondent pas et le moteur n'est pas assez sûr de son verdict ici : pas de paire fiable pour l'instant." : seen.length ? "Plus d'autre paire nette autour de cette position." : "Aucune voisine au verdict franchement différent : cette position est solide d'une case à l'autre."}</p>
          <button type="button" onClick={onNext ?? onDone} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">{onNext ? "Fiche suivante ▶" : "Retour"}</button>
        </div>
      ) : undefined}
      controls={status !== "ready" || !q ? (
        <span className="text-xs text-muted"><b className="text-text">{name}</b> · paire minimale</span>
      ) : !picked ? (
        <span className="min-w-0 text-center text-sm"><span className="text-muted">{t?.kind !== "turn" ? `${turnOf(fen)} · une` : "Une"} seule case change.</span> <b>{q.question}</b></span>
      ) : (
        <>
          <span className={`min-w-0 truncate text-sm font-semibold ${ok ? "text-win" : "text-danger"}`}>{ok ? "✓ " : "✗ "}{t ? tweakLabel(t) : ""}</span>
          <FocusBtn label="Une autre paire" onClick={another}>Autre paire</FocusBtn>
          {onNext ? <FocusBtn primary label="Fiche suivante (Entrée)" onClick={onNext}>Suivante ▶</FocusBtn> : <FocusBtn primary label="Retour (Entrée)" onClick={onDone}>Retour</FocusBtn>}
        </>
      )}
      panel={
        <div className="panel p-4 text-sm">
          <p className="font-display text-lg font-semibold">{name}</p>
          {rule && <p className="mt-1">{rule}</p>}
          {pair && picked && (
            <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2">
              La seule différence : <b>{tweakLabel(pair.tweak)}</b>. Avant : {OUTCOME_LABEL[pair.a.outcome].toLowerCase()} ; après : {OUTCOME_LABEL[pair.b.outcome].toLowerCase()}.
            </p>
          )}
          {pair && <p className="mt-2 text-xs text-muted">Verdicts : {pair.source === "tables" ? "tables de finales (exact)" : "Stockfish (seulement quand l'écart est net)"}.</p>}
        </div>
      } />
  );
}
