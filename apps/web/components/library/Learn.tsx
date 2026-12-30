"use client";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Chess } from "chess.js";
import { Board } from "../finales/FinaleTrainers";
import { FocusBtn, FocusShell, typing } from "../FocusShell";
import { isQuestion, trainLines, type LineNode } from "../../lib/bookLine";
import type { Diagram } from "../../lib/library";
import { sanSound, sound } from "../../lib/sound";
import { San } from "../San";
import { Glyph, label, startTurn } from "./Expose";
import { RuleCard } from "./RuleCard";
import { plyOfView, replayPoint } from "../../lib/bookReplay";
import type { Pos } from "../Rewind";
import { useJudge } from "./useJudge";
import { forgives, judgementText, type Judgement } from "../../lib/judge";

const SIDE = { w: "les Blancs", b: "les Noirs" } as const;
const PIECE: Record<string, string> = { k: "le roi", q: "la dame", r: "une tour", b: "un fou", n: "un cavalier", p: "un pion" };

/** Ce que montre le cours à un instant donné (en plus de la question en cours). */
type Card =
  /** ton coup clé est juste : le pourquoi, puis Entrée */
  | { k: "good"; node: LineNode; ply: number }
  /** un coup joué tout seul porte une explication : on la lit, puis Entrée */
  | { k: "note"; node: LineNode; ply: number }
  /** ton coup n'est pas celui du livre ; `book` : le livre l'a analysé (indice de la variante) ; `judge` : l'avis de l'ordi */
  | { k: "wrong"; san: string; uci: string; book: number | null; judge?: Judgement | "pending" }
  /** on joue la réfutation du livre de ton coup, coup par coup ; `hold` : arrêt sur une explication */
  | { k: "detour"; idx: number; n: number; hold: boolean }
  /** fin de ligne : la variante suivante est annoncée */
  | { k: "next" };

type Asked = { li: number; ply: number; san: string; ok: boolean; help: number };

/**
 * Comprendre un exposé du livre, comme avec un professeur : tu réfléchis sur les coups qui comptent (le seul coup qui
 * garde le gain ou la nulle, les coups « ! » du livre, ceux qu'il explique), le reste se joue pour toi. Avant de
 * répondre, des indices par paliers : la règle du livre, l'idée de la position, la pièce à jouer, puis le coup. Après
 * un coup clé, l'explication reste à l'écran jusqu'à Entrée. Si ton coup est une erreur que le livre a analysée, on
 * joue sa réfutation, puis tu reviens chercher. Toutes les variantes du livre y passent, chacune annoncée (« Et si… »)
 * avant d'être jouée : c'est le livre entier, mais en réfléchissant.
 */
export function LearnTrainer({ fen, tree, title, onResult, onDone, onNext, diagram }: { fen: string; tree: LineNode; title: string; onResult: (ok: boolean) => void; onDone: () => void; onNext?: () => void; diagram?: Diagram }) {
  const lines = useMemo(() => trainLines(fen, tree), [fen, tree]);
  const orient = startTurn(fen);
  const sideAt = (i: number): "w" | "b" => (i % 2 === 0 ? orient : orient === "w" ? "b" : "w");
  const [li, setLi] = useState(0);
  const line = lines[li];
  const [ply, setPly] = useState(line?.start ?? 0);
  const [card, setCard] = useState<Card | null>(null);
  const [hint, setHint] = useState(0);
  const [tries, setTries] = useState(0);
  const [asked, setAsked] = useState<Asked[]>([]);
  const [finished, setFinished] = useState(lines.length === 0);
  const graded = useRef(false);
  /** l'ordi a été regardé pendant la question en cours (compte comme un indice) */
  const [peek, setPeek] = useState(false);
  const judge = useJudge();

  const nodes = useMemo(() => { const out: LineNode[] = []; let n = tree; for (const i of line?.path ?? []) { n = n.k[i]!; out.push(n); } return out; }, [tree, line]);
  const parentAt = (i: number) => (i === 0 ? tree : nodes[i - 1]!);
  const me = line?.side ?? orient;
  const firstMine = useMemo(() => { if (!line) return -1; for (let i = line.start; i < line.path.length; i++) if (sideAt(i) === line.side) return i; return -1; }, [line]); // eslint-disable-line react-hooks/exhaustive-deps
  const questionAt = (i: number) => !!line && i < nodes.length && sideAt(i) === me && isQuestion(nodes[i]!, i === firstMine);
  const lineDone = !line || ply >= nodes.length;
  /** les positions de la ligne : après 0, 1, 2… demi-coups (pour revenir en arrière et rejouer d'ici) */
  const linePos = useMemo(() => {
    const c = new Chess(fen); const out: Pos[] = [{ fen: c.fen(), last: null }];
    for (const n of nodes) { try { const m = c.move(n.m); out.push({ fen: c.fen(), last: m.from + m.to }); } catch { break; } }
    return out;
  }, [fen, nodes]);
  const lineKeys = useMemo(() => linePos.map((p) => p.fen.split(" ").slice(0, 4).join(" ")), [linePos]);

  /** la réfutation en cours : le coup que tu as joué (analysé par le livre) et sa suite principale */
  const detour = useMemo(() => {
    if (card?.k !== "detour") return null;
    const out: LineNode[] = []; let n: LineNode | undefined = parentAt(ply).k[card.idx];
    while (n) { out.push(n); n = n.k[0]; }
    return out;
  }, [card, ply, nodes]); // eslint-disable-line react-hooks/exhaustive-deps

  const pos = useMemo(() => {
    const c = new Chess(fen); let last: string | null = null;
    const play = (m: string) => { const x = c.move(m); last = x.from + x.to; };
    nodes.slice(0, ply).forEach((n) => play(n.m));
    if (detour && card?.k === "detour") detour.slice(0, card.n).forEach((n) => play(n.m));
    return { fen: c.fen(), last };
  }, [fen, nodes, ply, detour, card]);

  const asking = !finished && !lineDone && questionAt(ply) && (card === null || card.k === "wrong");
  const expected = useMemo(() => {
    if (!asking) return null;
    try { const m = new Chess(pos.fen).move(nodes[ply]!.m); return { from: m.from, to: m.to, piece: m.piece }; } catch { return null; }
  }, [asking, pos.fen, nodes, ply]);

  // le reste se joue tout seul : coups de l'adversaire, et tes coups où plusieurs suites marchent
  useEffect(() => {
    if (finished || card || lineDone || questionAt(ply)) return;
    const n = nodes[ply]!;
    const t = setTimeout(() => {
      sound.play(sanSound(n.m)); setPly(ply + 1);
      if (n.c) setCard({ k: "note", node: n, ply });
    }, li > 0 && ply === line?.start ? 900 : 750);
    return () => clearTimeout(t);
  }, [ply, card, finished, lineDone, li, nodes]); // eslint-disable-line react-hooks/exhaustive-deps

  // la réfutation se déroule coup par coup ; elle s'arrête sur une explication
  useEffect(() => {
    if (card?.k !== "detour" || !detour || card.hold || card.n >= detour.length) return;
    const t = setTimeout(() => { const n = detour[card.n]!; sound.play(sanSound(n.m)); setCard({ ...card, n: card.n + 1, hold: !!n.c }); }, card.n === 0 ? 500 : 900);
    return () => clearTimeout(t);
  }, [card, detour]);
  // un coup clé juste sans explication : on le salue, puis on continue
  useEffect(() => {
    if (card?.k !== "good" || card.node.c) return;
    const t = setTimeout(() => setCard(null), 1300);
    return () => clearTimeout(t);
  }, [card]);

  // fin de ligne : la variante suivante, ou la fin
  useEffect(() => {
    if (finished || !lineDone || card) return;
    if (li >= lines.length - 1) setFinished(true); else setCard({ k: "next" });
  }, [lineDone, card, li, lines.length, finished]);

  const failed = asked.filter((a) => !a.ok).length;
  useEffect(() => {
    if (!finished || graded.current) return;
    graded.current = true; onResult(failed === 0); sound.play(failed === 0 ? "right" : "wrong");
  }, [finished, failed, onResult]);

  const nextLine = () => {
    const nl = lines[li + 1];
    setCard(null); setHint(0); setTries(0); setPeek(false);
    if (!nl) { setFinished(true); return; }
    setLi(li + 1); setPly(nl.start);
  };
  /** passer une variante : la ligne `k` est marquée finie, la suivante est annoncée */
  const skipTo = (k: number) => {
    const l = lines[k];
    setCard(null); setHint(0); setTries(0); setPeek(false);
    if (!l) { setFinished(true); return; }
    setLi(k); setPly(l.path.length);
  };
  const skip = () => (card?.k === "next" ? skipTo(li + 1) : skipTo(li));
  const canSkip = !finished && (card?.k === "next" || (li > 0 && !lineDone));
  // un coup clé déjà demandé (on est revenu en arrière) garde sa première note
  const record = (ok: boolean) => setAsked((a) => (a.some((x) => x.li === li && x.ply === ply) ? a : [...a, { li, ply, san: nodes[ply]!.m, ok, help: peek ? 4 : hint }]));
  /** revenir en arrière : l'exercice reprend à la position passée choisie (les coups clés sont redemandés) */
  const onReplay = (f: string, back: number) => {
    if (!line) return null;
    // pendant une réfutation, les positions remontées ne suivent plus la ligne : on cherche la position elle-même
    const target = plyOfView(lineKeys, Math.min(ply, nodes.length), f, card?.k === "detour" ? Number.MAX_SAFE_INTEGER : back);
    if (target === null) return null;
    return () => {
      const r = replayPoint(lines, li, target);
      setCard(null); setHint(0); setTries(0); setPeek(false); setFinished(false);
      setLi(r.li); setPly(r.ply);
    };
  };

  const onMove = (from: string, to: string, promotion?: "q" | "r" | "b" | "n") => {
    if (!asking) return false;
    let mv;
    try { mv = new Chess(pos.fen).move({ from, to, promotion: promotion ?? "q" }); } catch { return false; }
    const n = nodes[ply]!;
    if (mv.san === n.m) {
      sound.play(sanSound(mv.san));
      record(tries === 0 && hint < 3 && !peek);
      setTries(0); setHint(0); setPeek(false); setPly(ply + 1);
      setCard(n.c || n.g || n.o ? { k: "good", node: n, ply } : null);
      return true;
    }
    sound.play("wrong");
    const book = parentAt(ply).k.findIndex((k, i) => k.m === mv.san && i !== line!.path[ply]);
    setTries(tries + 1);
    if (tries + 1 >= 3) setHint(4);
    const uci = from + to;
    setCard({ k: "wrong", san: mv.san, uci, book: book >= 0 ? book : null, ...(book >= 0 ? {} : { judge: "pending" as const }) });
    // un coup que le livre n'a pas étudié : l'ordi dit s'il garde le résultat (alors ce n'est pas une faute)
    if (book < 0) {
      void judge(pos.fen, from, to, promotion, n.m).then((j) => {
        setCard((c) => (c?.k === "wrong" && c.uci === uci && c.judge === "pending" ? { ...c, judge: j } : c));
        if (forgives(j)) setTries((t) => Math.max(0, t - 1));
      });
    }
    return false;
  };

  // les paliers d'indices : la règle, l'idée, la pièce, le coup (on saute ceux qui n'existent pas)
  const hints: Array<{ n: number; text: ReactNode }> = [];
  if (diagram?.rule) hints.push({ n: 1, text: <><b className="text-gold">La règle · </b>{diagram.rule}</> });
  if (tree.c) hints.push({ n: 2, text: <><b className="text-neon">L&apos;idée · </b>{tree.c}</> });
  if (expected) hints.push({ n: 3, text: <><b>La pièce · </b>c&apos;est {PIECE[expected.piece]} qui joue.</> });
  hints.push({ n: 4, text: <><b>Le coup · </b>la flèche verte.</> });
  const shown = hints.filter((h) => h.n <= hint);
  const moreHint = () => { const nx = hints.find((h) => h.n > hint); if (nx) setHint(nx.n); };

  const proceed = () => {
    if (finished) { (onNext ?? onDone)(); return; }
    if (!card) return;
    if (card.k === "good" || card.k === "note") setCard(null);
    else if (card.k === "next") nextLine();
    else if (card.k === "wrong" && card.book !== null) setCard({ k: "detour", idx: card.book, n: 0, hold: false });
    else if (card.k === "detour" && detour) {
      if (card.n >= detour.length) setCard(null);
      else if (card.hold) setCard({ ...card, hold: false });
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Enter") { e.preventDefault(); proceed(); }
      else if ((e.key === "h" || e.key === "H") && asking) { e.preventDefault(); moreHint(); }
      else if ((e.key === "s" || e.key === "S") && canSkip) { e.preventDefault(); skip(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const arrows = [
    ...(asking && hint >= 4 && expected ? [{ from: expected.from, to: expected.to, color: "#22c55e" }] : []),
    ...(card?.k === "wrong" && asking ? [{ from: card.uci.slice(0, 2), to: card.uci.slice(2, 4), color: forgives(card.judge) ? "#eab308" : "#ef4444" }] : []),
  ];
  const totalQ = useMemo(() => lines.reduce((t, l) => {
    let fm = -1; for (let i = l.start; i < l.path.length; i++) if (sideAt(i) === l.side) { fm = i; break; }
    let n = tree, q = 0; l.path.forEach((idx, i) => { n = n.k[idx]!; if (i >= l.start && sideAt(i) === l.side && isQuestion(n, i === fm)) q++; });
    return t + q;
  }, 0), [lines, tree]); // eslint-disable-line react-hooks/exhaustive-deps
  const num = (i: number, force = true) => label(fen, i, force);
  const mv = (n: LineNode, i: number) => <>{num(i)}<San san={n.m} /><Glyph g={n.g} /></>;
  const where = li === 0 ? "Suite principale" : `Variante ${li} sur ${lines.length - 1}`;
  // nulle : « tenir la nulle » pour le camp qui défend ; pour celui qui a l'avantage matériel, dire que le gain n'y est pas
  const stronger = (() => { const v: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }; let d = 0; for (const ch of fen.split(" ")[0]!) { const x = v[ch.toLowerCase()]; if (x) d += (ch === ch.toUpperCase()) === (me === "w") ? x : -x; } return d > 0; })();
  // la suite principale commence par une faute du livre : on joue le camp qui la punit
  const punishing = li === 0 && !!line && line.side !== orient;
  const goal = punishing ? "punir la faute" : li === 0 && diagram?.forged && diagram.forged !== "unsure"
    ? (diagram.forged.outcome === "draw" ? (stronger ? "nulle, le gain n'y est pas" : "tenir la nulle") : diagram.forged.outcome === me ? "gagner" : null) : null;
  const dev = line && li > 0 ? nodes[line.start] : null;
  const next = lines[li + 1];
  const nextDev = (() => {
    if (!next) return null;
    let n = tree; const ns: LineNode[] = []; for (const i of next.path.slice(0, next.start + 1)) { n = n.k[i]!; ns.push(n); }
    const par = next.start === 0 ? tree : ns[next.start - 1]!;
    return { node: ns[next.start]!, main: par.k[0]!, at: next.start, side: next.side };
  })();

  const cardView = (() => {
    if (finished) {
      const ok = asked.filter((a) => a.ok).length;
      return (
        <div className="flex flex-col gap-3">
          <p className={`font-display text-xl font-bold ${failed ? "text-gold" : "text-win"}`}>{failed ? "Exposé compris, avec de l'aide" : "✓ Exposé compris sans faute"}</p>
          <p className="text-sm">{asked.length ? <>Coups clés trouvés seul : <b>{ok}</b> sur {asked.length}.</> : null} {lines.length > 1 ? `Tu as joué la suite principale et ${lines.length - 1} variante${lines.length > 2 ? "s" : ""}.` : ""}</p>
          {failed > 0 && <p className="text-sm"><b>À revoir :</b> {asked.filter((a) => !a.ok).map((a, i) => <Fragment key={i}>{i ? ", " : ""}<b>{num(a.ply)}<San san={a.san} /></b>{a.li ? <span className="text-muted"> (var. {a.li})</span> : null}</Fragment>)}</p>}
          {tree.c ? <p className="rounded-lg bg-neon/10 px-3 py-2 text-sm"><b className="text-neon">L&apos;idée · </b>{tree.c}</p> : null}
          <RuleCard diagram={diagram} hidden={false} />
        </div>
      );
    }
    if (!card && asking) return (
      <div className="flex flex-col gap-1">
        <p className="font-display text-lg font-semibold">À toi, avec {SIDE[me]}.</p>
        <p className="text-sm text-muted">{nodes[ply]!.o ? "Un seul coup garde le résultat ici. Réfléchis : quel est le plan ?" : ply === firstMine && li === 0 ? "Que joue le livre, et pourquoi ?" : "Le livre a un coup précis ici. Lequel ?"}</p>
      </div>
    );
    if (!card) return <p className="text-sm text-muted">{lineDone ? "" : sideAt(ply) === me ? "Coup joué pour toi : plusieurs suites marchent ici." : sideAt(ply) === "w" ? "Les Blancs répondent…" : "Les Noirs répondent…"}</p>;
    if (card.k === "good") return (
      <div className="flex flex-col gap-1.5">
        <p className="font-display text-lg font-semibold text-win">✓ {mv(card.node, card.ply)}</p>
        {card.node.o ? <p className="text-xs font-semibold uppercase tracking-wider text-gold">Le seul coup qui garde le résultat</p> : null}
        {card.node.c ? <><p className="text-[15px] leading-snug">{card.node.c}</p><p className="text-xs text-muted pointer-coarse:hidden">Entrée pour continuer</p></> : null}
      </div>
    );
    if (card.k === "note") return (
      <div className="flex flex-col gap-1.5">
        <p className="font-display text-lg font-semibold">{sideAt(card.ply) === me ? "Joué pour toi" : `${sideAt(card.ply) === "w" ? "Les Blancs" : "Les Noirs"} jouent`} {mv(card.node, card.ply)}</p>
        <p className="text-[15px] leading-snug">{card.node.c}</p>
        <p className="text-xs text-muted pointer-coarse:hidden">Entrée pour continuer</p>
      </div>
    );
    if (card.k === "wrong") {
      const studied = card.book !== null ? parentAt(ply).k[card.book]! : null;
      return (
        <div className="flex flex-col gap-1.5">
          <p className="font-display text-lg font-semibold"><span className="text-danger"><San san={card.san} />{studied?.g ? <Glyph g={studied.g} /> : null}</span>{studied ? " : le livre a étudié ce coup." : " n'est pas le coup du livre."}</p>
          {studied ? <>
            {studied.c ? <p className="text-[15px] leading-snug">{studied.c}</p> : null}
            <p className="text-sm text-muted"><span className="pointer-coarse:hidden">Entrée : voir la réfutation du livre, puis revenir chercher le bon coup.</span><span className="hidden pointer-coarse:inline">Regarde la réfutation du livre (bouton en bas), puis reviens chercher le bon coup.</span></p>
          </> : (() => {
            const j = card.judge && card.judge !== "pending" ? card.judge : null;
            const said = j ? judgementText(j) : null;
            const fine = forgives(j);
            return <>
              {card.judge === "pending" && <p className="text-sm text-muted">L&apos;ordi vérifie ton coup…</p>}
              {said && <p className={`text-[15px] leading-snug ${fine ? "text-win" : "text-danger"}`}><b><San san={card.san} /></b> {said}</p>}
              <p className="text-sm text-muted">{said ? (fine ? "Cherche le coup du livre" : "Cherche encore") : nodes[ply]!.o ? "Ici, un seul coup garde le résultat : celui-là le laisse filer. Cherche encore" : "Ton coup n'est pas forcément mauvais, mais apprends celui du livre. Cherche encore"}{hint < 4 ? ", ou prends un indice 💡." : " : la flèche verte montre le coup."}</p>
            </>;
          })()}
        </div>
      );
    }
    if (card.k === "detour" && detour) {
      const shownD = detour.slice(0, card.n);
      const lastC = [...shownD].reverse().find((n) => n.c);
      const done = card.n >= detour.length;
      return (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-danger">La réfutation du livre</p>
          <p className="text-sm">{shownD.map((n, i) => <Fragment key={i}>{i ? " " : ""}{num(ply + i, i === 0)}<San san={n.m} /><Glyph g={n.g} /></Fragment>)}</p>
          {lastC?.c ? <p className="text-[15px] leading-snug">{lastC.c}</p> : null}
          <p className="text-xs text-muted">{done ? <><span className="pointer-coarse:hidden">Entrée : revenir</span><span className="hidden pointer-coarse:inline">« Revenir » :</span> à la position et trouver le coup du livre.</> : card.hold ? <span className="pointer-coarse:hidden">Entrée pour continuer</span> : "…"}</p>
        </div>
      );
    }
    if (card.k === "next" && nextDev) return (
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-win">✓ {li === 0 ? "Suite principale" : "Variante"} finie</p>
        <p className="font-display text-lg font-semibold">Et si {nextDev.node && sideAt(nextDev.at) === "w" ? "les Blancs" : "les Noirs"} jouaient {mv(nextDev.node, nextDev.at)} au lieu de <San san={nextDev.main.m} /> ?</p>
        <p className="text-sm text-muted">Tu joues {SIDE[nextDev.side]} : trouve la réponse du livre.<span className="pointer-coarse:hidden"> Entrée pour jouer cette variante, S pour la passer.</span></p>
      </div>
    );
    return null;
  })();

  const side = (
    <div className="flex flex-col gap-3 text-sm">
      <div className="panel p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">{title}</p>
        <p className="mt-0.5 text-xs"><b>{where}</b> · tu joues {SIDE[me]}{goal ? <> · {goal.startsWith("nulle") ? "résultat juste" : "objectif"} : <b>{goal}</b></> : null}</p>
        {dev && li > 0 ? <p className="mt-1 text-xs text-muted">Écart : {mv(dev, line!.start)}{dev.c ? <> — {dev.c}</> : null}</p> : null}
        <div className="mt-3 min-h-[5.5rem]" aria-live="polite">{cardView}</div>
      </div>
      {asking && shown.length > 0 && <div className="panel flex flex-col gap-2 p-3">{shown.map((h) => <p key={h.n}>{h.text}</p>)}</div>}
      {!finished && <p className="px-1 text-xs text-muted">‹ pour revenir en arrière, puis « Rejouer d&apos;ici » · 🖥 l&apos;ordi, en haut à droite</p>}
      {!finished && <p className="px-1 text-xs leading-relaxed text-muted">{nodes.slice(0, ply).map((n, i) => <Fragment key={i}><span className={i < (line?.start ?? 0) ? "opacity-50" : i === line?.start && li > 0 ? "font-semibold text-text" : questionAt(i) ? "text-text" : ""}>{label(fen, i, i === 0 || !!nodes[i - 1]?.c)}<San san={n.m} /><Glyph g={n.g} /></span> </Fragment>)}</p>}
    </div>
  );

  const waiting = finished || (card?.k === "good" && !!card.node.c) || card?.k === "note" || card?.k === "next" || (card?.k === "wrong" && card.book !== null) || (card?.k === "detour" && !!detour && (card.n >= detour.length || card.hold));
  return (
    <FocusShell progress={totalQ ? Math.min(1, asked.length / totalQ) : finished ? 1 : 0} onExit={onDone} errors={failed} flashKey={failed} flash={finished ? (failed ? "bad" : "ok") : null}
      onReplay={onReplay} before={line && line.start > 0 ? linePos.slice(0, line.start) : undefined} onPeek={() => { if (asking) setPeek(true); }}
      keys={[["Entrée", "continuer"], ["H", "un indice"], ["S", "passer la variante"]]}
      board={<Board fen={pos.fen} color={me} orientation={lines[0]?.side ?? orient} interactive={asking} last={pos.last} arrows={arrows} onMove={onMove} />}
      side={side}
      controls={finished ? (
        onNext ? <FocusBtn primary label="Suite (Entrée)" onClick={onNext}>Suivante ▶</FocusBtn> : <FocusBtn primary label="Retour (Entrée)" onClick={onDone}>Retour</FocusBtn>
      ) : (
        <>
          {asking && hint < 4 && <FocusBtn label="Un indice (H)" onClick={moreHint}>💡 Indice</FocusBtn>}
          {canSkip && <FocusBtn label="Passer cette variante (S)" onClick={skip}>Passer</FocusBtn>}
          {waiting && <FocusBtn primary label="Continuer (Entrée)" onClick={proceed}>{card?.k === "next" ? "Jouer la variante ▶" : card?.k === "wrong" ? "Voir la réfutation ▶" : card?.k === "detour" && detour && card.n >= detour.length ? "Revenir ▶" : "Suite ▶"}</FocusBtn>}
        </>
      )} />
  );
}
