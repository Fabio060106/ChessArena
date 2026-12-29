"use client";
import { RuleCard } from "./RuleCard";
import type { Diagram } from "../../lib/library";
import { NavIcon } from "../PoleIcon";
import { Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Chess } from "chess.js";
import { Board } from "../finales/FinaleTrainers";
import { FocusBtn, FocusShell, typing, CoachBar, CoachNote } from "../FocusShell";
import { isReviewQuestion, nodeAt, positionAt, trainLines, type LineNode, type TrainLine } from "../../lib/bookLine";
import { sanSound, sound } from "../../lib/sound";
import { San } from "../San";
import { bestMove, EngineStrip, EvalBar, useEngineAll, useLiveEngine } from "../LiveEngine";
import { plyOfView, replayPoint } from "../../lib/bookReplay";
import { useJudge } from "./useJudge";
import { judgementShort, type Judgement } from "../../lib/judge";

export const startTurn = (fen: string): "w" | "b" => (fen.split(" ")[1] === "b" ? "b" : "w");
/** numéro du coup d'indice `i` (0 = premier coup après le diagramme) ; « 12. » pour les Blancs, « 12… » pour les Noirs */
export function label(fen: string, i: number, force: boolean): string {
  const fullmove = Number(fen.split(" ")[5]) || 1;
  const offset = startTurn(fen) === "b" ? 1 : 0;
  const n = fullmove + Math.floor((i + offset) / 2);
  const white = (i + offset) % 2 === 0;
  return white ? `${n}.` : force ? `${n}…` : "";
}

/**
 * L'exposé du livre, rejoué : l'échiquier, la suite principale et ses variantes (cliquables, ou jouées sur l'échiquier :
 * un coup du livre, principal ou en variante, y mène), ← → pour avancer et reculer, ↑ ↓ pour passer d'une variante à
 * l'autre. Les coups portent les signes du livre ; sur les positions clés,
 * une phrase dit le pourquoi d'un coup (sous l'échiquier quand on y arrive, et dans le fil des coups).
 */
export function ExposeViewer({ fen, tree, title, onDone, onTrain, onLearn, diagram }: { fen: string; tree: LineNode; title: string; onDone: () => void; onTrain?: () => void; onLearn?: () => void; diagram?: Diagram }) {
  const [path, setPath] = useState<number[]>([]);
  const pos = useMemo(() => positionAt(fen, tree, path), [fen, tree, path]);
  const color = startTurn(fen);
  /** un coup joué sur l'échiquier qui n'est pas dans le livre à cet endroit */
  const [miss, setMiss] = useState<string | null>(null);
  useEffect(() => setMiss(null), [path]);
  const toMove: "w" | "b" = pos.fen.split(" ")[1] === "b" ? "b" : "w";
  /** jouer un coup sur l'échiquier : s'il est dans le livre (suite principale ou variante), on y va */
  const onBoardMove = (from: string, to: string, promotion?: "q" | "r" | "b" | "n") => {
    const node = nodeAt(tree, path);
    if (!node) return false;
    let san: string;
    try { san = new Chess(pos.fen).move({ from, to, promotion: promotion ?? "q" }).san; } catch { return false; }
    const i = node.k.findIndex((k) => k.m === san);
    if (i < 0) { sound.play("wrong"); setMiss(san); return false; }
    sound.play(sanSound(san)); setPath([...path, i]);
    return true;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      const here = nodeAt(tree, path);
      if (e.key === "ArrowRight" && here?.k[0]) { e.preventDefault(); setPath([...path, 0]); }
      else if (e.key === "ArrowLeft" && path.length) { e.preventDefault(); setPath(path.slice(0, -1)); }
      else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && path.length) {
        e.preventDefault();
        const parent = nodeAt(tree, path.slice(0, -1));
        const i = path[path.length - 1]!, n = parent?.k.length ?? 1;
        setPath([...path.slice(0, -1), (i + (e.key === "ArrowDown" ? 1 : n - 1)) % n]);
      } else if (e.key === "Home") { e.preventDefault(); setPath([]); }
      else if (e.key === "Escape") { e.preventDefault(); onDone(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [path, tree, onDone]);

  /** une suite (à partir d'un nœud) : la principale, et les variantes entre parenthèses là où elles partent */
  const renderLine = (parent: LineNode, base: number[], depth: number, ply: number, forceFirst: boolean): ReactNode[] => {
    const out: ReactNode[] = [];
    let node = parent, p = base, i = ply, force = forceFirst;
    while (node.k[0]) {
      const main = node.k[0];
      const mp = [...p, 0];
      out.push(<Move key={mp.join(".")} num={label(fen, i, force)} node={main} on={mp.join(".") === path.join(".")} onClick={() => setPath(mp)} />);
      force = !!main.c;
      if (node.k.length > 1) {
        for (let v = 1; v < node.k.length; v++) {
          const vp = [...p, v];
          out.push(
            <span key={`v${vp.join(".")}`} className={`text-muted ${depth ? "" : "block pl-3"}`}>
              ({<Move num={label(fen, i, true)} node={node.k[v]!} on={vp.join(".") === path.join(".")} onClick={() => setPath(vp)} />}
              {renderLine(node.k[v]!, vp, depth + 1, i + 1, !!node.k[v]!.c)})
            </span>,
          );
        }
        force = true;
      }
      node = main; p = mp; i++;
    }
    return out;
  };

  const coach = useContext(CoachNote);
  const here = path.length ? nodeAt(tree, path) : null;
  // l'ordi (le même réglage que dans les exercices) : barre d'évaluation et meilleure suite
  const [engOn, setEngOn] = useEngineAll();
  const ev = useLiveEngine(engOn ? pos.fen : null);
  const engBest = engOn ? bestMove(ev) : null;
  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-ink text-text" role="dialog" aria-label={`Exposé : ${title}`}>
      <div className="flex h-11 shrink-0 items-center gap-3 px-3 pt-[env(safe-area-inset-top)]">
        <button type="button" onClick={onDone} aria-label="Fermer" title="Fermer (Échap)" className="grid size-8 place-items-center rounded-lg text-lg text-muted hover:bg-surface-2 hover:text-text">✕</button>
        <p className="min-w-0 truncate text-sm font-semibold">{title}</p>
        <button type="button" onClick={() => setEngOn(!engOn)} aria-pressed={engOn} aria-label={engOn ? "Éteindre l'ordi" : "Allumer l'ordi"} title={engOn ? "Éteindre l'ordi" : "Allumer l'ordi"} className={`ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-base ${engOn ? "bg-neon/15 text-neon" : "text-muted hover:bg-surface-2 hover:text-text"}`}>🖥</button>
        {onLearn && <button type="button" onClick={onLearn} className="neon-btn rounded-lg px-3 py-1.5 text-sm font-semibold">🎓 Comprendre</button>}
        {onTrain && <button type="button" onClick={onTrain} className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-neon/50">▶ Rejouer de mémoire</button>}
      </div>
      {coach ? <CoachBar>{coach}</CoachBar> : null}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3 lg:flex-row lg:items-start lg:justify-center">
        <div className="mx-auto w-full max-w-[min(100%,calc(100dvh_-_140px))] shrink-0 lg:mx-0 lg:w-[min(60vw,calc(100dvh_-_120px))]">
          <div className="flex items-stretch gap-1.5">
            {engOn && <EvalBar ev={ev} orientation={color} />}
            <div className="min-w-0 flex-1">
              <Board fen={pos.fen} color={toMove} orientation={color} interactive={!!nodeAt(tree, path)?.k.length} last={pos.last} onMove={onBoardMove}
                arrows={engBest ? [{ from: engBest.slice(0, 2), to: engBest.slice(2, 4), color: "#c084fc" }] : []} />
            </div>
          </div>
          {engOn && <EngineStrip ev={ev} secret={false} onOff={() => setEngOn(false)} />}
          <div className="mt-2 flex items-center justify-center gap-2">
            <FocusBtn label="Début (Origine)" onClick={() => setPath([])}><NavIcon to="first" /></FocusBtn>
            <FocusBtn label="Coup précédent (←)" onClick={() => setPath(path.slice(0, -1))} disabled={!path.length}><NavIcon to="prev" /></FocusBtn>
            <FocusBtn label="Coup suivant (→)" onClick={() => { const h = nodeAt(tree, path); if (h?.k[0]) setPath([...path, 0]); }} disabled={!nodeAt(tree, path)?.k[0]}><NavIcon to="next" /></FocusBtn>
          </div>
          {miss ? <p className="mx-auto mt-2 max-w-xl rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm" aria-live="polite"><b className="text-danger"><San san={miss} /></b> n&apos;est pas dans le livre ici. Le livre : {nodeAt(tree, path)?.k.map((k, i) => <Fragment key={i}>{i ? ", " : ""}<b><San san={k.m} /><Glyph g={k.g} /></b></Fragment>)}</p>
            : here?.c ? <p className="mx-auto mt-2 max-w-xl rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm" aria-live="polite"><b className="mr-1"><San san={here.m} />{here.g}</b>{here.c}</p> : null}
        </div>
        <section className="panel w-full max-w-xl p-3 font-serif text-[15px] leading-relaxed lg:max-h-[calc(100dvh_-_80px)] lg:overflow-y-auto" aria-label="Coups de l'exposé">
          <div className="mb-2"><RuleCard diagram={diagram} /></div>
          {tree.c ? <p className="mb-2 rounded-lg bg-neon/10 px-3 py-2 font-sans text-sm"><b className="text-neon">L&apos;idée · </b>{tree.c}</p> : null}
          <p className="mb-2 font-sans text-xs text-muted">{color === "w" ? "Les Blancs jouent" : "Les Noirs jouent"} · joue les coups sur l&apos;échiquier, ou ← → pour avancer et ↑ ↓ entre les variantes</p>
          <p className="flex flex-wrap gap-x-1 gap-y-0.5">{renderLine(tree, [], 0, 0, true)}</p>
        </section>
      </div>
    </div>
  );
}

function Move({ num, node, on, onClick }: { num: string; node: LineNode; on: boolean; onClick: () => void }) {
  return (
    <>
      <button type="button" onClick={onClick} aria-current={on ? "step" : undefined} className={`rounded px-1 ${on ? "bg-neon/20 font-semibold text-neon" : "hover:bg-surface-2"}`}>{num && <span className="tabular text-muted">{num}</span>}<San san={node.m} /><Glyph g={node.g} /></button>
      {node.c ? <span className="font-sans text-[13px] italic text-muted">{node.c}</span> : null}
    </>
  );
}

/** Le signe du livre, collé au coup : ! et !! en vert, ? et ?? en rouge, !? et ?! neutres. */
export function Glyph({ g }: { g?: string }) {
  if (!g) return null;
  const tone = g === "!" || g === "!!" ? "text-win" : g === "?" || g === "??" ? "text-danger" : "text-gold";
  return <span className={`font-semibold ${tone}`}>{g}</span>;
}

/**
 * Rejouer l'exposé de mémoire (la révision) : la suite principale puis les variantes qui ont un coup qui compte, dans
 * l'ordre du livre. Tu ne joues que les coups qui comptent (le seul coup qui garde le résultat, les « ! » du livre, le
 * premier coup de la ligne) ; les autres se jouent tout seuls. Sur une variante, l'écart est joué pour toi et tu joues
 * la réponse du livre (ton camp si l'adversaire dévie, l'autre camp si c'est le tien qui dévie). Un coup différent du
 * livre : on montre le bon, tu le joues, et la ligne continue. Réussi = sans faute ; on peut terminer avant la fin.
 */
export function LineTrainer({ fen, tree, title, onResult, onDone, onNext, diagram }: { fen: string; tree: LineNode; title: string; onResult: (ok: boolean) => void; onDone: () => void; onNext?: () => void; diagram?: Diagram }) {
  const orient = startTurn(fen);
  const sideAt = (i: number): "w" | "b" => (i % 2 === 0 ? orient : orient === "w" ? "b" : "w");
  /** les coups à jouer d'une ligne (les autres se jouent tout seuls) */
  const asks = (l: TrainLine) => {
    let n = tree, first = true; const out: number[] = [];
    l.path.forEach((idx, i) => { n = n.k[idx]!; if (i >= l.start && sideAt(i) === l.side) { if (isReviewQuestion(n, first)) out.push(i); first = false; } });
    return out;
  };
  const lines = useMemo(() => trainLines(fen, tree).filter((l, k) => {
    // la suite principale, et les variantes où un coup compte vraiment (pas seulement leur premier coup)
    if (k === 0) return true;
    let n = tree; return l.path.some((idx, i) => { n = n.k[idx]!; return i >= l.start && sideAt(i) === l.side && (!!n.o || n.g === "!" || n.g === "!!"); });
  }), [fen, tree]); // eslint-disable-line react-hooks/exhaustive-deps
  const [li, setLi] = useState(0);
  const line = lines[li];
  const [ply, setPly] = useState(line?.start ?? 0);
  /** ton coup n'est pas celui du livre ; `counted` : il a compté comme une faute ; `judge` : l'avis de l'ordi */
  const [wrong, setWrong] = useState<{ tried: string; uci: string; counted: boolean; judge?: Judgement | "pending" } | null>(null);
  const judge = useJudge();
  const [errors, setErrors] = useState(0);
  const [finished, setFinished] = useState(lines.length === 0);
  const [graded, setGraded] = useState(false);
  const nodes = useMemo(() => { const out: LineNode[] = []; let n = tree; for (const i of line?.path ?? []) { n = n.k[i]!; out.push(n); } return out; }, [tree, line]);
  const sans = useMemo(() => nodes.map((n) => n.m), [nodes]);
  const pos = useMemo(() => { const c = new Chess(fen); let last: string | null = null; for (const x of sans.slice(0, ply)) { const m = c.move(x); last = m.from + m.to; } return { fen: c.fen(), last }; }, [fen, sans, ply]);
  const me = line?.side ?? orient;
  const lineDone = !line || ply >= sans.length;
  const lineAsks = useMemo(() => (line ? asks(line) : []), [line]); // eslint-disable-line react-hooks/exhaustive-deps
  const myTurn = !finished && !lineDone && lineAsks.includes(ply);
  // le reste se joue tout seul (l'adversaire, l'écart d'une variante, tes coups où plusieurs suites marchent)
  useEffect(() => {
    if (finished || lineDone || lineAsks.includes(ply)) return;
    const t = setTimeout(() => { sound.play(sanSound(sans[ply]!)); setPly((p) => p + 1); }, li > 0 && ply === line?.start ? 800 : 450);
    return () => clearTimeout(t);
  }, [ply, finished, lineDone, lineAsks, sans, li, line]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (lineDone && li >= lines.length - 1) setFinished(true); }, [lineDone, li, lines.length]);
  useEffect(() => {
    if (!finished || graded) return;
    setGraded(true); onResult(errors === 0); sound.play(errors === 0 ? "right" : "wrong");
  }, [finished, graded, errors, onResult]);
  const nextLine = () => {
    const nl = lines[li + 1];
    if (!nl) { setFinished(true); return; }
    setLi(li + 1); setPly(nl.start); setWrong(null);
  };
  /** les positions de la ligne (après 0, 1, 2… demi-coups) : pour revenir en arrière et rejouer d'ici */
  const linePos = useMemo(() => {
    const c = new Chess(fen); const out = [{ fen: c.fen(), last: null as string | null }];
    for (const x of sans) { try { const m = c.move(x); out.push({ fen: c.fen(), last: m.from + m.to }); } catch { break; } }
    return out;
  }, [fen, sans]);
  const lineKeys = useMemo(() => linePos.map((p) => p.fen.split(" ").slice(0, 4).join(" ")), [linePos]);
  const onReplay = (f: string, back: number) => {
    if (!line) return null;
    const target = plyOfView(lineKeys, Math.min(ply, sans.length), f, back);
    if (target === null) return null;
    return () => { const r = replayPoint(lines, li, target); setWrong(null); setFinished(false); setLi(r.li); setPly(r.ply); };
  };
  useEffect(() => {
    if (!lineDone) return;
    const onKey = (e: KeyboardEvent) => { if (!typing(e) && e.key === "Enter") { e.preventDefault(); if (finished) (onNext ?? onDone)(); else nextLine(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const onMove = (from: string, to: string, promotion?: "q" | "r" | "b" | "n") => {
    if (!myTurn) return false;
    const c = new Chess(pos.fen);
    let mv;
    try { mv = c.move({ from, to, promotion: promotion ?? "q" }); } catch { return false; }
    if (mv.san === sans[ply]) { sound.play(sanSound(mv.san)); setWrong(null); setPly(ply + 1); return true; }
    sound.play("wrong");
    const counted = !wrong;
    if (counted) setErrors((n) => n + 1);
    const uci = from + to;
    setWrong({ tried: mv.san, uci, counted, judge: "pending" });
    // l'ordi dit si ton coup garde le résultat : alors ce n'est pas une faute (on joue quand même celui du livre)
    void judge(pos.fen, from, to, promotion, sans[ply]!).then((j) => {
      setWrong((w) => (w && w.uci === uci && w.judge === "pending" ? { ...w, judge: j } : w));
      if (counted && (j.kind === "same" || j.kind === "better")) setErrors((n) => Math.max(0, n - 1));
    });
    return false;
  };
  const expected = useMemo(() => { if (lineDone || !wrong) return null; try { const m = new Chess(pos.fen).move(sans[ply]!); return { from: m.from, to: m.to }; } catch { return null; } }, [wrong, pos.fen, sans, ply, lineDone]);
  const fine = !!wrong?.judge && wrong.judge !== "pending" && (wrong.judge.kind === "same" || wrong.judge.kind === "better");
  const arrows = wrong && expected ? [{ from: wrong.uci.slice(0, 2), to: wrong.uci.slice(2, 4), color: fine ? "#eab308" : "#ef4444" }, { ...expected, color: "#22c55e" }] : [];
  // avancement : les coups à jouer de toutes les lignes
  const mine = (l: TrainLine, upto = l.path.length) => asks(l).filter((i) => i < upto).length;
  const total = lines.reduce((n, l) => n + mine(l), 0);
  const doneMoves = finished ? total : lines.slice(0, li).reduce((n, l) => n + mine(l), 0) + (line ? mine(line, ply) : 0);
  /** le pourquoi du dernier coup commenté (le tien reste affiché pendant la réponse de l'adversaire) */
  const note = [ply - 1, ply - 2].find((i) => i >= (line?.start ?? 0) && nodes[i]?.c) ?? null;
  const sideName = (s: "w" | "b") => (s === "w" ? "les Blancs" : "les Noirs");
  const where = li === 0 ? "suite principale" : `variante ${li} sur ${lines.length - 1}`;
  const left = lines.length - 1 - li;
  return (
    <FocusShell progress={total ? Math.min(1, doneMoves / total) : 1} onExit={onDone} errors={errors} flashKey={errors} flash={finished ? (errors ? "bad" : "ok") : null}
      onReplay={onReplay} before={line && line.start > 0 ? linePos.slice(0, line.start) : undefined}
      keys={[["Entrée", "suite"]]}
      board={<Board fen={pos.fen} color={me} orientation={orient} interactive={myTurn} last={pos.last} arrows={arrows} onMove={onMove} />}
      controls={finished ? (
        <>
          <span className={`min-w-0 truncate text-sm font-semibold ${errors ? "text-gold" : "text-win"}`}>{errors ? `Exposé fini, ${errors} coup${errors > 1 ? "s" : ""} à revoir` : "✓ L'exposé sans faute"}</span>
          {onNext ? <FocusBtn primary label="Suite (Entrée)" onClick={onNext}>Suivante ▶</FocusBtn> : <FocusBtn primary label="Retour (Entrée)" onClick={onDone}>Retour</FocusBtn>}
        </>
      ) : lineDone ? (
        <>
          <span className="min-w-0 truncate text-sm"><b className="text-win">✓ {li === 0 ? "Suite principale" : "Variante"} finie</b> <span className="text-muted">· encore {left} variante{left > 1 ? "s" : ""}</span></span>
          <FocusBtn label="Terminer ici" onClick={() => setFinished(true)}>Terminer</FocusBtn>
          <FocusBtn primary label="Variante suivante (Entrée)" onClick={nextLine}>Variante ▶</FocusBtn>
        </>
      ) : wrong ? (
        <span className="min-w-0 truncate text-sm"><b className={fine ? "text-gold" : "text-danger"}><San san={wrong.tried} /></b>{wrong.judge === "pending" ? <span className="text-muted"> (l&apos;ordi vérifie…)</span> : wrong.judge && judgementShort(wrong.judge) ? <span className={fine ? "text-win" : "text-danger"}> {judgementShort(wrong.judge)}</span> : null} → le livre joue <b className="text-win"><San san={sans[ply]!} /><Glyph g={nodes[ply]?.g} /></b> <span className="text-muted">(joue-le)</span></span>
      ) : note !== null ? (
        <span className="line-clamp-2 min-w-0 max-w-xl text-xs" aria-live="polite">{myTurn && <b className="mr-1.5 text-neon">{where[0]!.toUpperCase() + where.slice(1)} · à toi, avec {sideName(me)} ·</b>}<b className="mr-1"><San san={sans[note]!} /><Glyph g={nodes[note]!.g} /></b>{nodes[note]!.c}</span>
      ) : (
        <span className="min-w-0 truncate text-xs text-muted"><b className="text-text">{where}</b> · {myTurn ? `à toi, avec ${sideName(me)}` : li > 0 && ply === line?.start ? "l'écart du livre…" : sideAt(ply) === me ? "coup joué pour toi…" : "l'adversaire répond…"}</span>
      )}
      panel={<div className="panel p-4 text-sm"><p className="font-display text-lg font-semibold">{title}</p>
        <p className="mt-1 text-muted">Révision : tu joues les coups qui comptent, le reste se joue tout seul. La suite principale, puis les variantes où un coup compte{lines.length > 1 ? ` (${lines.length - 1})` : ""} ; sur une variante, l&apos;écart est joué pour toi et tu joues la réponse du livre.</p>
        {line ? <p className="mt-2 text-xs font-semibold">{where[0]!.toUpperCase() + where.slice(1)} · tu joues {sideName(me)}</p> : null}
        <p className="mt-1 text-xs text-muted">{nodes.slice(0, ply).map((n, i) => <Fragment key={i}><span className={i < (line?.start ?? 0) ? "opacity-50" : i === line?.start && li > 0 ? "font-semibold text-text" : ""}>{label(fen, i, i === 0 || !!nodes[i - 1]?.c)}<San san={n.m} /><Glyph g={n.g} /></span> {n.c && i >= (line?.start ?? 0) ? <i>{n.c} </i> : null}</Fragment>)}</p>
        {finished && tree.c ? <p className="mt-2 rounded-lg bg-neon/10 px-3 py-2 text-sm"><b className="text-neon">L&apos;idée · </b>{tree.c}</p> : null}
        <div className="mt-3 flex flex-col"><RuleCard key={finished ? "fin" : "cours"} diagram={diagram} hidden={!finished} /></div></div>} />
  );
}
