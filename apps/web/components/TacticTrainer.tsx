"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { GameBoard } from "./GameBoard";
import { FocusBtn, FocusShell, typing } from "./FocusShell";
import { leadUp } from "./Rewind";
import { useSettings } from "../lib/settings";
import { sanSound, sound } from "../lib/sound";
import { frSan, moveNumber } from "../lib/course";
import { Engine, formatScore, pvToSan, scoreToCp, terminalScore, winPct, type EngineLine, type Score } from "../lib/engine";
import { reviewTactic, tacticThemes, type TacticCard } from "../lib/tactics";
import type { RepertoireDoc } from "../lib/repertoire";

type Item = TacticCard & { key: string };
const moveAt = (ply: number, san: string) => `${moveNumber(ply, true)}${frSan(san)}`;
const lineText = (ply: number, sans: readonly string[]) => sans.map((m, i) => `${(ply + i) % 2 === 0 || i === 0 ? moveNumber(ply + i, true) : ""}${frSan(m)}`).join(" ");
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const plyOf = (fen: string) => { const f = fen.split(" "); return (Number(f[5]) - 1) * 2 + (f[1] === "b" ? 1 : 0); };

/** profondeur de Stockfish (navigateur) pour juger un coup et montrer la réfutation */
const DEPTH = 14;
/** la suite s'arrête après ce nombre de coups à toi */
const MAX_MINE = 8;

type Bad = { san: string; uci: string; line: EngineLine | null; mine: number | null; best: number | null };
/** la suite après le bon coup : tu joues tes coups, l'ordinateur répond (la suite du moteur) */
type Cont = { fen: string; last: string | null; pv: string[]; mine: number; found: number; tries: number; best: EngineLine | null; bad: Bad | null; alt: string | null; done: boolean };

/**
 * Exercices de tactique tirés de tes parties : la position juste avant ta faute, à toi de trouver le bon coup.
 * Trouvé : l'adversaire répond et tu peux chercher la suite (facultatif), Stockfish jugeant chacun de tes coups.
 * Raté : Stockfish montre pourquoi (la réfutation de ton coup, que tu peux voir jouée), la flèche verte montre le
 * coup, tu le rejoues ; la position revient en fin de séance puis dès demain.
 */
export function TacticTrainer({ items, update, onDone, pgnOf }: { items: Item[]; update: (f: (d: RepertoireDoc) => RepertoireDoc) => void; onDone: () => void; pgnOf?: (gameId: string) => string | undefined }) {
  const [settings] = useSettings();
  const [queue, setQueue] = useState<Array<{ item: Item; retry: boolean }>>(() => items.map((item) => ({ item, retry: false })));
  const [idx, setIdx] = useState(0);
  const [state, setState] = useState<"ask" | "wrong" | "ok">("ask");
  const [tried, setTried] = useState<{ san: string; uci: string } | null>(null);
  const [firstBad, setFirstBad] = useState<Bad | null>(null);
  const [cont, setCont] = useState<Cont | null>(null);
  const [pending, setPending] = useState<{ fen: string; last: string } | null>(null);
  const [demo, setDemo] = useState<{ pos: Array<{ fen: string; last: string }>; i: number } | null>(null);
  const [firstTry, setFirstTry] = useState(0);
  const [missed, setMissed] = useState(0);
  const [errs, setErrs] = useState(0);
  const [moreFound, setMoreFound] = useState(0);

  // ——— Stockfish dans le navigateur : une analyse à la fois, mémorisée par position ———
  const eng = useRef<Engine | null>(null);
  const cache = useRef(new Map<string, EngineLine | null>());
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const evalFen = useCallback((fen: string): Promise<EngineLine | null> => {
    if (cache.current.has(fen)) return Promise.resolve(cache.current.get(fen)!);
    const run = async () => {
      if (cache.current.has(fen)) return cache.current.get(fen)!;
      if (new Chess(fen).isGameOver()) return null;
      if (!eng.current) { try { eng.current = new Engine(undefined, 32); } catch { return null; } }
      const r = await eng.current.analyse(fen, DEPTH);
      if (r) cache.current.set(fen, r);
      return r;
    };
    const p = chain.current.then(run, run);
    chain.current = p.catch(() => null);
    return p;
  }, []);
  useEffect(() => () => eng.current?.terminate(), []);

  const cur = queue[idx];
  const idxRef = useRef(idx);
  idxRef.current = idx;
  const item = cur?.item;
  const ply = item?.ply ?? 0;
  /** tes chances de gain (0–100) selon Stockfish */
  const chances = useCallback((l: EngineLine | null, fen: string): number | null => {
    const s = l?.score ?? terminalScore(fen);
    if (!s || !item) return null;
    const cp = scoreToCp(s);
    return Math.round(winPct(item.color === "w" ? cp : -cp));
  }, [item]);

  /** l'évaluation de ton point de vue (+ : tu es mieux) */
  const forMe = (s: Score) => (item?.color === "b" ? formatScore({ cp: s.cp === null ? null : -s.cp, mate: s.mate === null ? null : -s.mate }) : formatScore(s));
  useEffect(() => { setState("ask"); setTried(null); setFirstBad(null); setCont(null); setPending(null); setDemo(null); }, [idx]);
  const exp = useMemo(() => { if (!item) return null; try { const m = new Chess(item.fen).move(item.best[0]!); return { from: m.from, to: m.to }; } catch { return null; } }, [item]);
  // le début de la partie, pour remonter jusqu'au premier coup
  const before = useMemo(() => { const pgn = item && pgnOf?.(item.game); return pgn && item ? leadUp(pgn, item.fen) : undefined; }, [item, pgnOf]);

  const next = () => { setIdx((i) => i + 1); };

  // ——— le premier coup ———
  const answer = (san: string | null, uci: string | null, after: string | null) => {
    if (!item || !cur || state === "ok") return;
    if (san && item.best.includes(san)) {
      setState("ok"); setTried(uci ? { san, uci } : null);
      sound.play("right");
      if (state === "ask" && !cur.retry) { setFirstTry((n) => n + 1); update((d) => reviewTactic(d, item.key, true)); }
      if (after) setCont({ fen: after, last: uci, pv: item.line[0] === san ? item.line.slice(1) : [], mine: 1, found: 0, tries: 0, best: null, bad: null, alt: null, done: false });
      return;
    }
    if (state !== "ask") return;
    setState("wrong"); setTried(san && uci ? { san, uci } : null); setErrs((n) => n + 1);
    sound.play("wrong");
    if (!cur.retry) { setMissed((n) => n + 1); update((d) => reviewTactic(d, item.key, false)); setQueue((q) => [...q, { item, retry: true }]); }
    // pourquoi ton coup ne marche pas : Stockfish le réfute
    if (san && uci && after) {
      const fen0 = item.fen, at = idx;
      void Promise.all([evalFen(after), evalFen(fen0)]).then(([l, b]) => {
        if (idxRef.current === at) setFirstBad({ san, uci, line: l, mine: chances(l, after), best: chances(b, fen0) });
      });
    }
  };

  // ——— la suite : l'adversaire répond, puis Stockfish prépare ton prochain coup ———
  const contRef = useRef(cont);
  contRef.current = cont;
  useEffect(() => {
    if (!cont || cont.done || !item || demo) return;
    const fen = cont.fen;
    const c = new Chess(fen);
    if (c.isGameOver()) { setCont((x) => x && { ...x, done: true }); return; }
    let alive = true;
    if (c.turn() !== item.color) {
      const t = setTimeout(() => void (async () => {
        let pv = contRef.current?.pv ?? [];
        if (!pv.length) { const l = await evalFen(fen); pv = l ? pvToSan(fen, l.pv, 12) : []; }
        if (!alive) return;
        const d = new Chess(fen); let m = null; try { m = pv[0] ? d.move(pv[0]) : null; } catch { m = null; }
        if (!m) { setCont((x) => x && { ...x, done: true }); return; }
        sound.play(sanSound(m.san));
        const mv = m;
        setCont((x) => (x && x.fen === fen ? { ...x, fen: d.fen(), last: mv.from + mv.to, pv: pv.slice(1), best: null, bad: null, tries: 0 } : x));
      })(), 650);
      return () => { alive = false; clearTimeout(t); };
    }
    if (cont.mine > MAX_MINE) { setCont((x) => x && { ...x, done: true }); return; }
    void evalFen(fen).then((l) => { if (alive) setCont((x) => (x && x.fen === fen ? { ...x, best: l, pv: x.pv.length ? x.pv : l ? pvToSan(fen, l.pv, 12) : [] } : x)); });
    return () => { alive = false; };
  }, [cont?.fen, cont?.done, demo === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const myTurnInCont = !!cont && !cont.done && !!item && new Chess(cont.fen).turn() === item.color;
  const judging = !!pending;
  const contMove = (from: string, to: string): boolean => {
    if (!cont || !item || !myTurnInCont || judging) return false;
    const fen = cont.fen;
    const d = new Chess(fen); let m;
    try { m = d.move({ from, to, promotion: "q" }); } catch { return false; }
    const after = d.fen(), uci = m.from + m.to, san = m.san;
    if (cont.pv[0] === san) {
      sound.play(sanSound(san)); setMoreFound((n) => n + 1);
      setCont({ ...cont, fen: after, last: uci, pv: cont.pv.slice(1), mine: cont.mine + 1, found: cont.found + 1, tries: 0, best: null, bad: null, alt: null });
      return true;
    }
    // un autre coup : Stockfish dit s'il vaut le sien
    setPending({ fen: after, last: uci });
    void (async () => {
      const best = cont.best ?? await evalFen(fen);
      const mine = await evalFen(after);
      const pb = chances(best, fen), pm = chances(mine, after);
      setPending(null);
      if (contRef.current?.fen !== fen) return;
      if (pb !== null && pm !== null && pb - pm <= 4) {
        sound.play(sanSound(san)); setMoreFound((n) => n + 1);
        setCont((x) => x && { ...x, fen: after, last: uci, pv: mine ? pvToSan(after, mine.pv, 12) : [], mine: x.mine + 1, found: x.found + 1, tries: 0, best: null, bad: null, alt: san });
      } else {
        sound.play("wrong");
        setCont((x) => x && { ...x, tries: x.tries + 1, bad: { san, uci, line: mine, mine: pm, best: pb }, alt: null });
      }
    })();
    return true;
  };

  const onMove = (from: string, to: string) => {
    if (!item || demo) return false;
    if (state === "ok") return contMove(from, to);
    let san: string, after: string;
    try { const c = new Chess(item.fen); const m = c.move({ from, to, promotion: "q" }); san = m.san; after = c.fen(); } catch { return false; }
    const good = item.best.includes(san);
    answer(san, from + to, after);
    return good;
  };

  /** voir jouer une suite sur l'échiquier (la réfutation de ton coup, ou la suite du bon coup), puis revenir */
  const play = (fen: string, sans: readonly string[], firstUci?: string) => {
    const c = new Chess(fen); const pos: Array<{ fen: string; last: string }> = [];
    if (firstUci) { try { const m = c.move({ from: firstUci.slice(0, 2), to: firstUci.slice(2, 4), promotion: "q" }); pos.push({ fen: c.fen(), last: m.from + m.to }); } catch { return; } }
    for (const s of sans) { try { const m = c.move(s); pos.push({ fen: c.fen(), last: m.from + m.to }); } catch { break; } }
    if (pos.length) setDemo({ pos, i: 0 });
  };
  useEffect(() => {
    if (!demo || demo.i >= demo.pos.length - 1) return;
    const t = setTimeout(() => setDemo((d) => d && { ...d, i: d.i + 1 }), demo.i === 0 ? 700 : 900);
    return () => clearTimeout(t);
  }, [demo]);
  useEffect(() => { if (demo) { const p = demo.pos[demo.i]; if (p) { try { const c = new Chess(p.fen); sound.play(c.inCheck() ? "check" : "move"); } catch { /* rien */ } } } }, [demo?.i]); // eslint-disable-line react-hooks/exhaustive-deps

  // clavier : « ? » je ne sais pas ; Entrée / → position suivante ; R la réfutation ; Échap… (écran)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (demo && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setDemo(null); return; }
      if (state === "ok" && !judging && (e.key === "Enter" || e.key === "ArrowRight" || e.key === " ")) { e.preventDefault(); next(); }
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
            <p className="text-sm text-muted">trouvées du premier coup.{missed ? ` Les ${missed} ratée${missed > 1 ? "s" : ""} reviennent dès demain.` : " Elles reviendront dans quelques jours, pour que le réflexe tienne."}{moreFound ? ` Et ${moreFound} coup${moreFound > 1 ? "s" : ""} trouvé${moreFound > 1 ? "s" : ""} dans les suites.` : ""}</p>
            <button type="button" onClick={onDone} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Retour</button>
          </div>
        } />
    );
  }

  // ——— ce que montre l'échiquier ———
  const d = demo?.pos[demo.i];
  const shownFen = d?.fen ?? pending?.fen ?? cont?.fen ?? item.fen;
  const shownLast = d?.last ?? pending?.last ?? cont?.last ?? item.last;
  const expCont = (() => {
    if (!cont || !myTurnInCont || !cont.pv[0]) return null;
    try { const m = new Chess(cont.fen).move(cont.pv[0]); return { from: m.from, to: m.to }; } catch { return null; }
  })();
  const arrows = demo ? [] : state === "wrong"
    ? [...(tried ? [{ from: tried.uci.slice(0, 2), to: tried.uci.slice(2, 4), color: "#ef4444" }] : []), ...(exp ? [{ ...exp, color: "#22c55e" }] : [])]
    : cont?.bad ? [{ from: cont.bad.uci.slice(0, 2), to: cont.bad.uci.slice(2, 4), color: "#ef4444" }, ...(cont.tries >= 2 && expCont ? [{ ...expCont, color: "#22c55e" }] : [])]
    : [];
  const interactive = !demo && !judging && (state !== "ok" || myTurnInCont);
  const theme = item.mate ? `Mat en ${item.mate}` : null;
  const curPly = cont ? plyOf(cont.fen) : ply;

  // ——— la colonne d'explication (Stockfish) ———
  const refute = (b: Bad, fen: string) => {
    const after = (() => { try { const c = new Chess(fen); c.move({ from: b.uci.slice(0, 2), to: b.uci.slice(2, 4), promotion: "q" }); return c.fen(); } catch { return null; } })();
    const line = after && b.line ? pvToSan(after, b.line.pv, 7) : [];
    return (
      <div className="rounded-xl border border-danger/40 bg-danger/5 p-3 text-sm">
        <p><b className="text-danger">{moveAt(plyOf(fen), b.san)}</b> ne marche pas{b.mine !== null && b.best !== null ? <> : tes chances tombent à <b>{b.mine} %</b> (au lieu de {b.best} %)</> : null}.</p>
        {b.line ? <p className="mt-1">Stockfish répond <span className="font-serif">{line.length ? lineText(plyOf(fen) + 1, line) : "…"}</span> <span className="text-muted">({forMe(b.line.score)} pour toi)</span></p> : <p className="mt-1 text-muted">Stockfish cherche la réfutation…</p>}
        {line.length > 0 && <button type="button" onClick={() => play(fen, line, b.uci)} className="mt-2 rounded-lg border border-danger/50 px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/10">▶ Voir la réfutation</button>}
      </div>
    );
  };
  const side = (
    <div className="flex flex-col gap-3">
      {state === "ask" && (
        <div className="rounded-xl border border-line p-3 text-sm">
          <p className="font-display text-lg font-semibold">À toi : trouve le coup que tu n&apos;as pas vu.</p>
          <p className="mt-1 text-muted">Contre {item.opp} ({day(item.date)}), tu avais joué {moveAt(ply, item.played)} : tes chances sont passées de {item.before} % à {item.after} %.{before?.length ? " ← pour revoir les coups de la partie." : ""}</p>
        </div>
      )}
      {state === "wrong" && (
        <>
          {firstBad ? refute(firstBad, item.fen) : tried ? <p className="text-sm text-muted">Stockfish regarde ton coup…</p> : null}
          <div className="rounded-xl border border-win/40 bg-win/5 p-3 text-sm">
            <p>Le bon coup : <b className="text-win">{item.best.slice(0, 2).map((m) => moveAt(ply, m)).join(" ou ")}</b>{item.line.length > 1 ? <>, avec la suite <span className="font-serif">{lineText(ply, item.line.slice(0, 7))}</span></> : null}. Joue-le sur l&apos;échiquier.</p>
            {item.line.length > 1 && <button type="button" onClick={() => play(item.fen, item.line.slice(0, 7))} className="mt-2 rounded-lg border border-win/50 px-3 py-1.5 text-xs font-semibold text-win hover:bg-win/10">▶ Voir la suite du bon coup</button>}
          </div>
        </>
      )}
      {state === "ok" && cont && (
        <>
          <div className="rounded-xl border border-win/40 bg-win/5 p-3 text-sm">
            <p><b className="text-win">✓ {moveAt(ply, tried?.san ?? item.best[0]!)}</b> <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold">{tacticThemes(item)[0]}</span></p>
            {cont.done
              ? <p className="mt-1">{cont.found ? `Suite jouée : ${cont.found} coup${cont.found > 1 ? "s" : ""} trouvé${cont.found > 1 ? "s" : ""} en plus.` : "La position est jouée jusqu'au bout."} Entrée : position suivante.</p>
              : myTurnInCont
                ? <p className="mt-1">{cont.alt ? <>Ton coup {frSan(cont.alt)} vaut celui de Stockfish. </> : null}<b>Continue si tu veux :</b> trouve le coup suivant. Sinon, Entrée pour la position suivante.</p>
                : <p className="mt-1 text-muted">L&apos;adversaire répond…</p>}
          </div>
          {cont.bad && refute(cont.bad, cont.fen)}
          {judging && <p className="text-sm text-muted">Stockfish vérifie ton coup…</p>}
          {myTurnInCont && cont.best && (
            <p className="text-xs text-muted">Stockfish : tes chances <b className="text-text">{chances(cont.best, cont.fen)} %</b> ({forMe(cont.best.score)} pour toi){cont.tries >= 2 && cont.pv[0] ? <> · le coup : <b className="text-win">{moveAt(curPly, cont.pv[0])}</b></> : null}</p>
          )}
          {myTurnInCont && !cont.done && cont.pv.length > 0 && <button type="button" onClick={() => play(cont.fen, cont.pv.slice(0, 7))} className="self-start rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-muted hover:text-text">▶ Montrer la suite de Stockfish</button>}
        </>
      )}
      {demo && <button type="button" onClick={() => setDemo(null)} className="self-start rounded-lg bg-gold px-3 py-1.5 text-xs font-semibold text-ink">↩ Revenir à la position (Entrée)</button>}
    </div>
  );

  return (
    <FocusShell keys={[["? ou H", "je ne sais pas"], ["Entrée, Espace ou →", "position suivante"]]} progress={idx / queue.length} onExit={onDone} errors={errs} flashKey={errs}
      flash={demo ? null : state === "wrong" || cont?.bad ? "bad" : state === "ok" ? "ok" : null}
      before={before} side={side}
      board={board(shownFen, shownLast, interactive, arrows, item.color)}
      controls={state === "ok" ? (
        <>
          <span className="min-w-0 truncate text-sm"><b className="text-win">✓ {moveAt(ply, tried?.san ?? item.best[0]!)}</b>{cont && cont.found > 0 ? <span className="text-muted"> · +{cont.found} dans la suite</span> : null}</span>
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
          {before?.length ? <p className="mt-2 text-xs text-muted">← pour revoir les coups de la partie qui mènent ici.</p> : null}
          <a href={`/history?g=${item.game}`} className="mt-3 inline-block text-xs font-semibold text-neon hover:underline">Revoir la partie →</a>
        </div>
      } />
  );
}
