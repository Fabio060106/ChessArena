"use client";
import { RuleCard } from "./RuleCard";
import type { Diagram } from "../../lib/library";
import { NavIcon } from "../PoleIcon";
import { Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Chess } from "chess.js";
import { Board } from "../finales/FinaleTrainers";
import { FocusBtn, FocusShell, typing, CoachBar, CoachNote } from "../FocusShell";
import { mainNodes, nodeAt, positionAt, type LineNode } from "../../lib/bookLine";
import { sanSound, sound } from "../../lib/sound";
import { San } from "../San";

const startTurn = (fen: string): "w" | "b" => (fen.split(" ")[1] === "b" ? "b" : "w");
/** numéro du coup d'indice `i` (0 = premier coup après le diagramme) ; « 12. » pour les Blancs, « 12… » pour les Noirs */
function label(fen: string, i: number, force: boolean): string {
  const fullmove = Number(fen.split(" ")[5]) || 1;
  const offset = startTurn(fen) === "b" ? 1 : 0;
  const n = fullmove + Math.floor((i + offset) / 2);
  const white = (i + offset) % 2 === 0;
  return white ? `${n}.` : force ? `${n}…` : "";
}

/**
 * L'exposé du livre, rejoué : l'échiquier, la suite principale et ses variantes (cliquables), ← → pour avancer et
 * reculer, ↑ ↓ pour passer d'une variante à l'autre. Les coups portent les signes du livre ; sur les positions clés,
 * une phrase dit le pourquoi d'un coup (sous l'échiquier quand on y arrive, et dans le fil des coups).
 */
export function ExposeViewer({ fen, tree, title, onDone, onTrain, diagram }: { fen: string; tree: LineNode; title: string; onDone: () => void; onTrain?: () => void; diagram?: Diagram }) {
  const [path, setPath] = useState<number[]>([]);
  const pos = useMemo(() => positionAt(fen, tree, path), [fen, tree, path]);
  const color = startTurn(fen);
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
  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-ink text-text" role="dialog" aria-label={`Exposé : ${title}`}>
      <div className="flex h-11 shrink-0 items-center gap-3 px-3 pt-[env(safe-area-inset-top)]">
        <button type="button" onClick={onDone} aria-label="Fermer" title="Fermer (Échap)" className="grid size-8 place-items-center rounded-lg text-lg text-muted hover:bg-surface-2 hover:text-text">✕</button>
        <p className="min-w-0 truncate text-sm font-semibold">{title}</p>
        {onTrain && <button type="button" onClick={onTrain} className="neon-btn ml-auto rounded-lg px-3 py-1.5 text-sm font-semibold">▶ Rejouer de mémoire</button>}
      </div>
      {coach ? <CoachBar>{coach}</CoachBar> : null}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3 lg:flex-row lg:items-start lg:justify-center">
        <div className="mx-auto w-full max-w-[min(100%,calc(100dvh_-_140px))] shrink-0 lg:mx-0 lg:w-[min(60vw,calc(100dvh_-_120px))]">
          <Board fen={pos.fen} color={color} interactive={false} last={pos.last} />
          <div className="mt-2 flex items-center justify-center gap-2">
            <FocusBtn label="Début (Origine)" onClick={() => setPath([])}><NavIcon to="first" /></FocusBtn>
            <FocusBtn label="Coup précédent (←)" onClick={() => setPath(path.slice(0, -1))} disabled={!path.length}><NavIcon to="prev" /></FocusBtn>
            <FocusBtn label="Coup suivant (→)" onClick={() => { const h = nodeAt(tree, path); if (h?.k[0]) setPath([...path, 0]); }} disabled={!nodeAt(tree, path)?.k[0]}><NavIcon to="next" /></FocusBtn>
          </div>
          {here?.c ? <p className="mx-auto mt-2 max-w-xl rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm" aria-live="polite"><b className="mr-1"><San san={here.m} />{here.g}</b>{here.c}</p> : null}
        </div>
        <section className="panel w-full max-w-xl p-3 font-serif text-[15px] leading-relaxed lg:max-h-[calc(100dvh_-_80px)] lg:overflow-y-auto" aria-label="Coups de l'exposé">
          <div className="mb-2"><RuleCard diagram={diagram} /></div>
          {tree.c ? <p className="mb-2 rounded-lg bg-neon/10 px-3 py-2 font-sans text-sm"><b className="text-neon">L&apos;idée · </b>{tree.c}</p> : null}
          <p className="mb-2 font-sans text-xs text-muted">{color === "w" ? "Les Blancs jouent" : "Les Noirs jouent"} · ← → pour avancer, ↑ ↓ entre les variantes</p>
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
 * Rejouer l'exposé de mémoire : tu joues les coups du livre pour le camp au trait, l'autre camp répond tout seul.
 * Un coup différent du livre : on montre le bon, tu le joues, et la ligne continue. Réussi = sans faute.
 */
export function LineTrainer({ fen, tree, title, onResult, onDone, onNext, diagram }: { fen: string; tree: LineNode; title: string; onResult: (ok: boolean) => void; onDone: () => void; onNext?: () => void; diagram?: Diagram }) {
  const nodes = useMemo(() => mainNodes(tree), [tree]);
  const line = useMemo(() => nodes.map((n) => n.m), [nodes]);
  const me = startTurn(fen);
  const [ply, setPly] = useState(0);
  const [wrong, setWrong] = useState<{ tried: string; uci: string } | null>(null);
  const [errors, setErrors] = useState(0);
  const [graded, setGraded] = useState(false);
  const pos = useMemo(() => { const c = new Chess(fen); let last: string | null = null; for (const s of line.slice(0, ply)) { const m = c.move(s); last = m.from + m.to; } return { fen: c.fen(), last }; }, [fen, line, ply]);
  const done = ply >= line.length;
  const myTurn = !done && (ply % 2 === 0) === true;
  // l'adversaire répond tout seul, avec un petit temps pour voir le coup
  useEffect(() => {
    if (done || ply % 2 === 0) return;
    const t = setTimeout(() => { sound.play(sanSound(line[ply]!)); setPly((p) => p + 1); }, 450);
    return () => clearTimeout(t);
  }, [ply, done, line]);
  useEffect(() => {
    if (!done || graded) return;
    setGraded(true); onResult(errors === 0); sound.play(errors === 0 ? "right" : "wrong");
  }, [done, graded, errors, onResult]);
  useEffect(() => {
    if (!done) return;
    const onKey = (e: KeyboardEvent) => { if (!typing(e) && e.key === "Enter") { e.preventDefault(); (onNext ?? onDone)(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [done, onNext, onDone]);
  const onMove = (from: string, to: string, promotion?: "q" | "r" | "b" | "n") => {
    if (!myTurn) return false;
    const c = new Chess(pos.fen);
    let mv;
    try { mv = c.move({ from, to, promotion: promotion ?? "q" }); } catch { return false; }
    if (mv.san === line[ply]) { sound.play(sanSound(mv.san)); setWrong(null); setPly(ply + 1); return true; }
    sound.play("wrong");
    if (!wrong) setErrors((n) => n + 1);
    setWrong({ tried: mv.san, uci: from + to });
    return false;
  };
  const expected = useMemo(() => { if (done || !wrong) return null; try { const m = new Chess(pos.fen).move(line[ply]!); return { from: m.from, to: m.to }; } catch { return null; } }, [wrong, pos.fen, line, ply, done]);
  const arrows = wrong && expected ? [{ from: wrong.uci.slice(0, 2), to: wrong.uci.slice(2, 4), color: "#ef4444" }, { ...expected, color: "#22c55e" }] : [];
  const mine = Math.ceil(line.length / 2);
  /** le pourquoi du dernier coup commenté (le tien reste affiché pendant la réponse de l'adversaire) */
  const note = [ply - 1, ply - 2].find((i) => i >= 0 && nodes[i]?.c) ?? null;
  return (
    <FocusShell progress={line.length ? ply / line.length : 1} onExit={onDone} errors={errors} flashKey={errors} flash={done ? (errors ? "bad" : "ok") : null}
      keys={[["Entrée", "suite"]]}
      board={<Board fen={pos.fen} color={me} interactive={myTurn} last={pos.last} arrows={arrows} onMove={onMove} />}
      controls={done ? (
        <>
          <span className={`min-w-0 truncate text-sm font-semibold ${errors ? "text-gold" : "text-win"}`}>{errors ? `Ligne finie, ${errors} coup${errors > 1 ? "s" : ""} à revoir` : "✓ L'exposé sans faute"}</span>
          {onNext ? <FocusBtn primary label="Suite (Entrée)" onClick={onNext}>Suivante ▶</FocusBtn> : <FocusBtn primary label="Retour (Entrée)" onClick={onDone}>Retour</FocusBtn>}
        </>
      ) : wrong ? (
        <span className="min-w-0 truncate text-sm"><b className="text-danger"><San san={wrong.tried} /></b> → le livre joue <b className="text-win"><San san={line[ply]!} /><Glyph g={nodes[ply]?.g} /></b> <span className="text-muted">(joue-le)</span></span>
      ) : note !== null ? (
        <span className="line-clamp-2 min-w-0 max-w-xl text-xs" aria-live="polite"><b className="mr-1"><San san={line[note]!} /><Glyph g={nodes[note]!.g} /></b>{nodes[note]!.c}</span>
      ) : (
        <span className="min-w-0 truncate text-xs text-muted"><b className="text-text">{title}</b> · {myTurn ? `ton coup (${Math.floor(ply / 2) + 1} sur ${mine})` : "l'adversaire répond…"}</span>
      )}
      panel={<div className="panel p-4 text-sm"><p className="font-display text-lg font-semibold">{title}</p><p className="mt-1 text-muted">Joue les coups du livre pour {me === "w" ? "les Blancs" : "les Noirs"}. La suite principale seulement ; les variantes se revoient dans l&apos;exposé.</p><p className="mt-2 text-xs text-muted">{nodes.slice(0, ply).map((n, i) => <Fragment key={i}>{label(fen, i, i === 0 || !!nodes[i - 1]?.c)}<San san={n.m} /><Glyph g={n.g} /> {n.c ? <i>{n.c} </i> : null}</Fragment>)}</p>{done && tree.c ? <p className="mt-2 rounded-lg bg-neon/10 px-3 py-2 text-sm"><b className="text-neon">L&apos;idée · </b>{tree.c}</p> : null}<div className="mt-3 flex flex-col"><RuleCard key={done ? "fin" : "cours"} diagram={diagram} hidden={!done} /></div></div>} />
  );
}
