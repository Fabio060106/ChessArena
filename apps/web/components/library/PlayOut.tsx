"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Board } from "../finales/FinaleTrainers";
import { FocusBtn, FocusShell } from "../FocusShell";
import { San } from "../San";
import { Engine } from "../../lib/engine";
import { Leela } from "../../lib/leela";
import { masterMoves } from "../../lib/masterDb";
import { makeOracle } from "../../lib/oracle";
import { sanSound, sound } from "../../lib/sound";
import type { TbCategory } from "../../lib/tablebase";

type Ply = { fen: string; last: string | null; san: string | null };
const SIDE = { w: "les Blancs", b: "les Noirs" } as const;
const flip = (c: TbCategory): TbCategory => (c === "win" ? "loss" : c === "loss" ? "win" : "draw");
const RANK: Record<TbCategory, number> = { loss: 0, draw: 1, win: 2 };
const GOAL: Record<TbCategory, string> = { win: "gagner", draw: "tenir la nulle", loss: "résister le plus longtemps" };
const turnOf = (fen: string): "w" | "b" => (fen.split(" ")[1] === "b" ? "b" : "w");
const keyOf = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

/**
 * Jouer la position contre l'ordi, comme avec un partenaire d'entraînement : il défend parfaitement (tables de finales
 * jusqu'à 7 pièces) ou avec Stockfish. Tu peux reprendre ton coup, changer de camp ou rejouer d'un coup passé ; si
 * un coup laisse filer le résultat, on te le dit tout de suite (tu continues ou tu reprends). Pour les exercices du
 * livre sans solution : tu vérifies en jouant.
 */
/** L'adversaire : parfait (tables, Stockfish), un joueur d'un niveau donné (Stockfish bridé), ou Leela à l'intuition. */
export type Level = "perfect" | 2200 | 1800 | 1500 | 1200 | "leela";
const LEVELS: Array<[Level, string, string]> = [
  ["perfect", "Parfait", "La défense parfaite : tables de finales jusqu'à 7 pièces, sinon Stockfish à pleine force"],
  [2200, "2200", "Un fort joueur de club (Stockfish bridé)"],
  [1800, "1800", "Un bon joueur de club"],
  [1500, "1500", "Un joueur moyen : il laisse passer des choses"],
  [1200, "1200", "Un débutant confirmé"],
  ["leela", "Intuition", "Leela joue à l'instinct, presque sans calculer : des coups naturels, très humains (le réseau se télécharge la première fois)"],
];
const LEVEL_KEY = "arena.sparLevel";

/** coups à tenir sans laisser filer le résultat pour réussir l'exercice (dans une séance) */
const HOLD = 12;

export function PlayOut({ fen, title, onDone, onResult, onNext }: { fen: string; title: string; onDone: () => void; onResult?: (ok: boolean) => void; onNext?: () => void }) {
  const [me, setMe] = useState<"w" | "b">(turnOf(fen));
  const [hist, setHist] = useState<Ply[]>([{ fen, last: null, san: null }]);
  const [thinking, setThinking] = useState(false);
  /** ce que vaut la position de départ pour toi, et maintenant (tables ou Stockfish) */
  const [goal, setGoal] = useState<TbCategory | null>(null);
  const [now, setNow] = useState<TbCategory | null>(null);
  const [source, setSource] = useState<"tables" | "moteur" | null>(null);
  const [slip, setSlip] = useState<{ san: string; was: TbCategory; is: TbCategory } | null>(null);
  /** la note de l'exercice : donnée une fois (le premier coup qui laisse filer, la fin de partie, ou 12 coups tenus) */
  const [graded, setGraded] = useState<boolean | null>(null);
  const grade = (ok: boolean) => { if (graded !== null || !onResult) return; setGraded(ok); onResult(ok); sound.play(ok ? "right" : "wrong"); };
  const eng = useRef<Engine | null>(null);
  useEffect(() => { try { eng.current = new Engine(undefined, 32); } catch { eng.current = null; } return () => eng.current?.terminate(); }, []);
  // l'adversaire choisi (gardé sur l'appareil) ; dans une séance notée, toujours la défense parfaite
  const [level, setLevelState] = useState<Level>("perfect");
  useEffect(() => { if (onResult) return; try { const v = localStorage.getItem(LEVEL_KEY); const l = LEVELS.find(([x]) => String(x) === v)?.[0]; if (l) setLevelState(l); } catch { /* rien */ } }, [onResult]);
  const setLevel = (l: Level) => { setLevelState(l); try { localStorage.setItem(LEVEL_KEY, String(l)); } catch { /* rien */ } };
  const opp = useRef<Engine | null>(null);
  const leela = useRef<Leela | null>(null);
  useEffect(() => () => { opp.current?.terminate(); leela.current?.terminate(); }, []);
  /** le coup d'un adversaire humain (null : on garde celui de la défense parfaite) */
  const humanMove = async (fens: string[]): Promise<string | null> => {
    const at = fens[fens.length - 1]!;
    // dans l'ouverture : un coup que des humains jouent vraiment ici (base de parties), tiré selon sa fréquence
    if (Number(at.split(" ")[5]) <= 15) {
      try {
        const ms = (await masterMoves(at)).filter((m) => m.games >= 3);
        const total = ms.reduce((a, m) => a + Math.pow(m.games, 0.8), 0);
        if (ms.length && ms.reduce((a, m) => a + m.games, 0) >= 10) {
          let r = Math.random() * total;
          for (const m of ms) { r -= Math.pow(m.games, 0.8); if (r <= 0) return m.uci; }
          return ms[0]!.uci;
        }
      } catch { /* pas de base : on passe au moteur */ }
    }
    if (level === "leela") {
      try { if (!leela.current) leela.current = new Leela(); } catch { return null; }
      const l = leela.current;
      return new Promise((res) => {
        const t = setTimeout(() => { l.stop(); res(null); }, 9000);
        l.onError = () => { clearTimeout(t); res(null); };
        l.analyse(fens.slice(-8), (i) => { if (i.done) { clearTimeout(t); res([...i.lines].sort((a, b) => b.visits - a.visits)[0]?.uci ?? null); } }, 32);
      });
    }
    if (typeof level !== "number") return null;
    try { if (!opp.current) opp.current = new Engine(undefined, 16); } catch { return null; }
    opp.current.setStrength(level);
    const r = await opp.current.analyse(at, 10);
    return r?.pv[0] ?? null;
  };
  const oracle = useMemo(() => makeOracle(() => eng.current, 18), []);
  const cur = hist[hist.length - 1]!;
  // une ouverture ou un milieu de partie : pas d'« objectif » (la position de départ est « nulle »), seulement les alertes
  const showGoal = (fen.split(" ")[0]!.replace(/[^a-zA-Z]/g, "").length <= 12) || goal !== "draw";
  const game = useMemo(() => new Chess(cur.fen), [cur.fen]);
  const over = game.isGameOver();
  const myTurn = turnOf(cur.fen) === me;

  // le but : ce que vaut la position de départ pour ton camp
  useEffect(() => {
    let gone = false;
    setGoal(null); setNow(null);
    void oracle(fen).then((o) => { if (!gone && o) { const g = turnOf(fen) === me ? o.category : flip(o.category); setGoal(g); setNow(g); setSource(o.source); } });
    return () => { gone = true; };
  }, [fen, me, oracle]);

  // l'ordi joue quand c'est son tour
  useEffect(() => {
    if (over || myTurn) return;
    let gone = false;
    setThinking(true);
    void oracle(cur.fen).then(async (o) => {
      if (gone) return;
      if (o) { setNow(flip(o.category)); setSource(o.source); }
      const human = level !== "perfect" ? await humanMove(hist.map((p) => p.fen)) : null;
      if (gone) return;
      const best = human ?? o?.best;
      if (!best) { setThinking(false); return; }
      await new Promise((r) => setTimeout(r, 350));
      if (gone) return;
      const c = new Chess(cur.fen);
      let m;
      try { m = c.move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] ?? "q" }); } catch { setThinking(false); return; }
      sound.play(sanSound(m.san));
      setHist((h) => (h[h.length - 1]!.fen === cur.fen ? [...h, { fen: c.fen(), last: m.from + m.to, san: m.san }] : h));
      setThinking(false);
    });
    return () => { gone = true; setThinking(false); };
  }, [cur.fen, myTurn, over, oracle, level]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMove = (from: string, to: string, promotion?: "q" | "r" | "b" | "n") => {
    if (!myTurn || over || thinking) return false;
    const c = new Chess(cur.fen);
    let m;
    try { m = c.move({ from, to, promotion: promotion ?? "q" }); } catch { return false; }
    sound.play(sanSound(m.san));
    const before = now;
    const after = c.fen();
    setHist((h) => [...h, { fen: after, last: from + to, san: m.san }]);
    setSlip(null);
    // ton coup garde-t-il ce que valait la position ?
    const mineCount = hist.filter((p, i) => i > 0 && turnOf(hist[i - 1]!.fen) === me).length + 1;
    if (!c.isGameOver()) void oracle(after).then((o) => {
      if (!o) return;
      const mine = flip(o.category);
      if (before && RANK[mine] < RANK[before]) { setSlip({ san: m.san, was: before, is: mine }); grade(false); }
      else if (mineCount >= HOLD) grade(true);
    });
    return true;
  };
  /** reprendre ton dernier coup (et la réponse de l'ordi) */
  const takeBack = () => {
    setSlip(null);
    setHist((h) => {
      let i = h.length - 1;
      while (i > 0 && turnOf(h[i]!.fen) !== me) i--;
      if (i === h.length - 1 && i > 0) { i--; while (i > 0 && turnOf(h[i]!.fen) !== me) i--; }
      return h.slice(0, Math.max(1, i + 1));
    });
  };
  const restart = (side = me) => { setSlip(null); setMe(side); setHist([{ fen, last: null, san: null }]); };
  const onReplay = (f: string) => {
    const i = hist.findIndex((p) => keyOf(p.fen) === keyOf(f));
    return i < 0 ? null : () => { setSlip(null); setHist(hist.slice(0, i + 1)); };
  };

  const end = over ? (game.isCheckmate() ? (turnOf(cur.fen) === me ? "Mat : l'ordi a gagné." : "Mat : tu as gagné ✓") : game.isStalemate() ? "Pat : nulle." : "Nulle.") : null;
  // fin de partie : réussi si c'est le résultat visé (ou mieux)
  useEffect(() => {
    if (!over || graded !== null || !onResult) return;
    const got: TbCategory = game.isCheckmate() ? (turnOf(cur.fen) === me ? "loss" : "win") : "draw";
    grade(!goal || RANK[got] >= RANK[goal]);
  }, [over]); // eslint-disable-line react-hooks/exhaustive-deps
  const moves = hist.slice(1).map((p, i) => {
    const ply = i + (turnOf(fen) === "b" ? 1 : 0);
    const n = (Number(fen.split(" ")[5]) || 1) + Math.floor(ply / 2);
    return <span key={i} className={i === hist.length - 2 ? "font-semibold text-text" : ""}>{ply % 2 === 0 ? `${n}.` : i === 0 ? `${n}…` : ""}<San san={p.san!} />{" "}</span>;
  });
  const lost = slip ? (slip.was === "win" && slip.is === "draw" ? "laisse filer le gain : c'est nulle" : "perd") : null;
  const by = source === "tables" ? "les tables de finales" : "Stockfish";
  return (
    <FocusShell progress={over ? 1 : Math.min(0.95, hist.length / 40)} onExit={onDone} onReplay={onReplay}
      flash={slip ? "bad" : end && end.includes("tu as gagné") ? "ok" : null} flashKey={slip ? hist.length : 0}
      board={<Board fen={cur.fen} color={me} orientation={me} interactive={myTurn && !over && !thinking} last={cur.last} onMove={onMove} />}
      controls={<>
        <span className="min-w-0 truncate text-sm">{end ? <b className={end.includes("tu as gagné") ? "text-win" : ""}>{end}</b>
          : slip ? <><b className="text-danger"><San san={slip.san} /> {lost}</b> <span className="text-muted">({by})</span></>
          : thinking ? <span className="text-muted">L&apos;ordi réfléchit…</span> : myTurn ? <span>À toi, avec {SIDE[me]}{goal && showGoal ? <> · objectif : <b>{GOAL[goal]}</b></> : null}</span> : null}</span>
        {hist.length > 1 && <FocusBtn label="Reprendre mon coup" onClick={takeBack}>↶</FocusBtn>}
        <FocusBtn label="Recommencer" onClick={() => restart()}>↺</FocusBtn>
        {graded !== null && onNext && <FocusBtn primary label="Exercice suivant" onClick={onNext}>Suivante ▶</FocusBtn>}
      </>}
      side={
        <div className="flex flex-col gap-3 text-sm">
          <div className="panel p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">{title}</p>
            <p className="mt-1 font-display text-lg font-semibold">♟ Contre l&apos;ordi</p>
            <p className="mt-1 text-muted">Tu joues {SIDE[me]}{goal && showGoal ? <>, objectif : <b className="text-text">{GOAL[goal]}</b></> : null}. {level === "perfect" ? <>L&apos;ordi défend avec {source === "moteur" ? "Stockfish" : "les tables de finales (jeu parfait)"}{source === null ? " ou Stockfish" : ""}.</> : level === "leela" ? "L'ordi joue à l'intuition, comme un humain (Leela)." : <>L&apos;ordi joue comme un joueur à <b className="text-text">{level}</b> Elo.</>}</p>
            {!onResult && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" role="radiogroup" aria-label="Adversaire">
                <span className="text-muted">Adversaire :</span>
                {LEVELS.map(([l, label, title]) => (
                  <button key={String(l)} type="button" role="radio" aria-checked={level === l} title={title} onClick={() => setLevel(l)}
                    className={`rounded-lg px-2 py-0.5 font-semibold ${level === l ? "bg-neon/20 text-neon ring-1 ring-neon/40" : "border border-line text-muted hover:text-text"}`}>{label}</button>
                ))}
              </div>
            )}
            {now && goal && !end && <p className="mt-2 text-xs">Maintenant : <b className={RANK[now] < RANK[goal] ? "text-danger" : "text-win"}>{now === "win" ? "gagné pour toi" : now === "draw" ? "nulle" : "perdu pour toi"}</b> <span className="text-muted">({by})</span></p>}
            {onResult && graded === null && <p className="mt-2 text-xs text-muted">Réussi si tu tiens ton objectif {HOLD} coups sans le laisser filer, ou jusqu&apos;à la fin de la partie.</p>}
            {graded === true && !slip && <p className="mt-2 rounded-lg bg-win/10 px-3 py-2 font-semibold text-win">✓ Objectif tenu : exercice réussi. Tu peux continuer à jouer pour aller au bout.</p>}
            {slip && <p className="mt-2 rounded-lg bg-danger/10 px-3 py-2"><b><San san={slip.san} /></b> {lost}. Reprends ton coup (↶) pour chercher mieux, ou continue pour voir comment l&apos;ordi en profite.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => restart(me === "w" ? "b" : "w")} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold hover:border-neon/50">⇄ Jouer {SIDE[me === "w" ? "b" : "w"]}</button>
            </div>
          </div>
          {moves.length > 0 && <p className="px-1 text-xs leading-relaxed text-muted">{moves}</p>}
        </div>
      } />
  );
}
