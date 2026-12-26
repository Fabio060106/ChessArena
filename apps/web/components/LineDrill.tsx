"use client";
import { NavIcon } from "./PoleIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import type { Color } from "@chessarena/shared";
import { GameBoard } from "./GameBoard";
import { FocusBtn, FocusShell, typing } from "./FocusShell";
import { MemoEditor } from "./MemoEditor";
import { ShareStreak } from "./ShareStreak";
import { streakCardOf } from "../lib/streakShare";
import { useSettings } from "../lib/settings";
import { sanSound, sound } from "../lib/sound";
import { drillOrder, drillStart, recordDrillMistake, goalOf, memoKey, reviewLine, setMemo, START, streakOf, todayOf, turnOf, type RepertoireDoc } from "../lib/repertoire";

function playSan(fen: string, san: string): { fen: string; uci: string } | null {
  try {
    const c = new Chess(fen);
    const m = c.move(san);
    return { fen: c.fen(), uci: m.from + m.to + (m.promotion ?? "") };
  } catch { return null; }
}

/** Révision d'une liste de lignes : lecture la première fois, puis on rejoue nos coups de mémoire (répétition espacée). */
export type DrillLine = { key: string; rep: string; name: string; moves: string; note: string; side?: Color };
const DRILL_READ_KEYS = [["Espace", "pause / lecture"], ["← →", "coup par coup"], ["Entrée", "à moi de jouer"]] as const;
const DRILL_PLAY_KEYS = [["? ou H", "indice"], ["N", "ligne suivante"]] as const;

export function LineDrill({ lines, context, color: defaultColor, doc, update, onDone, fmt = (s: string) => s, afterLine, onReviewErrors, doneLabel }: {
  /** séance en plusieurs temps : le bouton de fin mène à la suite (« Continuer : tactique ») au lieu de « Quitter » */
  doneLabel?: string;
  lines: DrillLine[]; color: Color; doc: RepertoireDoc; update: (f: (d: RepertoireDoc) => RepertoireDoc) => void; onDone: () => void;
  /** toutes les lignes du cours : le début déjà su par d'autres lignes se joue tout seul */
  context?: ReadonlyArray<{ key: string; moves: string }>;
  /** affichage des coups (ex. notation française) */
  fmt?: (san: string) => string;
  /** en fin de ligne : un lien de plus (ex. les parties modèles de cette ligne) */
  afterLine?: (line: DrillLine) => React.ReactNode;
  /** revoir tout de suite les erreurs de la séance (onglet « Tes erreurs ») */
  onReviewErrors?: () => void;
}) {
  const [settings] = useSettings();
  const order = useMemo(() => drillOrder(lines, doc), [lines]); // l'ordre est figé pour la séance
  const [idx, setIdx] = useState(0);
  const cur = order[idx];
  const sans = useMemo(() => (cur ? cur.moves.split(" ") : []), [cur]);
  const steps = useMemo(() => {
    const out: Array<{ fen: string; uci: string | null; san: string | null }> = [{ fen: START, uci: null, san: null }];
    let fen = START;
    for (const s of sans) { const r = playSan(fen, s); if (!r) break; out.push({ fen: r.fen, uci: r.uci, san: s }); fen = r.fen; }
    return out;
  }, [sans]);
  const [phase, setPhase] = useState<"read" | "play" | "end">("read");
  const [ply, setPly] = useState(0);
  const [errors, setErrors] = useState(0);
  const [firstMiss, setFirstMiss] = useState<number | null>(null);
  // le tronc commun avec les lignes déjà sues se joue tout seul ; on reprend avant la dernière erreur de la ligne
  // une séance peut mêler plusieurs fichiers (« Tout réviser ») : chaque ligne garde son camp et ses voisines
  const color: Color = cur?.side ?? defaultColor;
  const skip = useMemo(() => (cur ? drillStart(cur, (context ?? lines).filter((l) => !("rep" in l) || (l as { rep?: string }).rep === undefined || (l as { rep?: string }).rep === cur.rep), doc, color) : 0), [cur?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [wrong, setWrong] = useState<string | null>(null);
  // tes erreurs de la séance : mises en avant (compteur, flèche rouge de ton coup), gardées en mémoire (« Tes erreurs »)
  const [tried, setTried] = useState<{ from: string; to: string } | null>(null);
  const [mistakes, setMistakes] = useState<Array<{ name: string; ply: number; played: string; expected: string; key: string }>>([]);
  const [stopped, setStopped] = useState(false);
  // enchaîner : la ligne suivante se lance dès qu'une ligne est terminée (réglage gardé sur l'appareil)
  const [chain, setChainState] = useState(true);
  useEffect(() => { try { setChainState(localStorage.getItem("arena.drillChain") !== "0"); } catch { /* rien */ } }, []);
  const setChain = (v: boolean) => { setChainState(v); try { localStorage.setItem("arena.drillChain", v ? "1" : "0"); } catch { /* rien */ } };
  // le résultat de la ligne précédente, rappelé en haut de la suivante
  const [prev, setPrev] = useState<{ name: string; errors: number } | null>(null);
  // les embranchements : là où l'adversaire a plusieurs réponses dans le répertoire (on doit toutes les travailler)
  const pool = useMemo(() => (context ?? lines).filter((l) => !cur || (l as { rep?: string }).rep === undefined || (l as { rep?: string }).rep === cur.rep), [context, lines, cur]);
  const branches = useMemo(() => {
    const out = new Map<number, string[]>();
    for (let i = 0; i < sans.length; i++) {
      if ((i % 2 === 0) === (color === "w")) continue; // nos coups
      const prefix = i ? sans.slice(0, i).join(" ") + " " : "";
      const alts = new Set<string>();
      for (const l of pool) if (l.moves.startsWith(prefix)) { const m = l.moves.slice(prefix.length).split(" ", 1)[0]; if (m) alts.add(m); }
      if (alts.size > 1) out.set(i, [sans[i]!, ...[...alts].filter((m) => m !== sans[i])]);
    }
    return out;
  }, [cur?.key, pool]); // eslint-disable-line react-hooks/exhaustive-deps
  // une réponse adverse est « travaillée » dès qu'une ligne qui passe par elle a été rejouée au moins une fois
  const worked = (i: number, m: string) => { const pre = [...sans.slice(0, i), m].join(" "); return pool.some((l) => (l.moves === pre || l.moves.startsWith(pre + " ")) && !!doc.drills?.[l.key]); };
  const moveLabel = (i: number, m: string) => (i % 2 === 0 ? `${i / 2 + 1}.${fmt(m)}` : `${Math.floor(i / 2) + 1}…${fmt(m)}`);
  const lastBranch = phase === "play" && ply > 0 && branches.has(ply - 1) ? ply - 1 : null;
  const status = cur ? (doc.drills?.[cur.key]?.grown !== undefined ? "ligne prolongée" : doc.drills?.[cur.key] ? "révision" : "nouvelle ligne") : "";
  // première fois : on lit la ligne ; ensuite on la joue de mémoire
  // une sous-ligne reprend directement à son embranchement, en lecture comme en jeu : le début est déjà su
  useEffect(() => { const read = !!cur && (!doc.drills?.[cur.key] || doc.drills[cur.key]!.grown !== undefined); setPhase(read ? "read" : "play"); setPly(skip); setErrors(0); setFirstMiss(null); setWrong(null); setTried(null); }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps
  // les coups de l'adversaire se jouent tout seuls
  useEffect(() => {
    if (phase !== "play" || wrong) return;
    if (ply >= sans.length) {
      setPhase("end");
      update((d) => reviewLine(d, cur!.key, errors === 0, new Date(), firstMiss ?? undefined));
      return;
    }
    if (ply >= steps.length) return;
    if (turnOf(steps[ply]!.fen) !== color) { const t = setTimeout(() => setPly((p) => p + 1), 450); return () => clearTimeout(t); }
  }, [phase, ply, sans.length, steps, color, wrong, errors, update, cur, firstMiss]);

  // le son de chaque coup qui avance (lecture, coups de l'adversaire, tes coups), et un petit signal en fin de ligne sans faute
  const lastPly = useRef({ idx: -1, ply: 0 });
  useEffect(() => {
    const was = lastPly.current;
    lastPly.current = { idx, ply };
    if (was.idx === idx && ply === was.ply + 1 && steps[ply]?.san) sound.play(sanSound(steps[ply]!.san!));
  }, [ply, idx, steps]);
  useEffect(() => { if (phase === "end" && errors === 0) sound.play("right"); }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ligne terminée : on passe tout de suite à la suivante (le temps de voir le résultat)
  useEffect(() => {
    if (phase !== "end" || !chain || idx + 1 >= order.length) return;
    const t = setTimeout(() => { setPrev({ name: order[idx]!.name, errors }); setIdx(idx + 1); }, 700);
    return () => clearTimeout(t);
  }, [phase, chain, idx, order, errors]);
  useEffect(() => { if (!prev) return; const t = setTimeout(() => setPrev(null), 6000); return () => clearTimeout(t); }, [prev]);

  /** arrêter la ligne ici : ce qui a été joué compte (sans faute : réussie), puis la suivante */
  const skipRest = () => {
    if (phase !== "play" || !cur) return;
    setWrong(null); setPhase("end");
    update((d) => reviewLine(d, cur.key, errors === 0, new Date(), firstMiss ?? undefined));
  };
  // lecture d'une ligne nouvelle : elle se joue toute seule (un coup toutes les 0,9 s), pause possible
  const [auto, setAutoState] = useState(true);
  useEffect(() => { try { setAutoState(localStorage.getItem("arena.readAuto") !== "0"); } catch { /* rien */ } }, []);
  const setAuto = (v: boolean) => { setAutoState(v); try { localStorage.setItem("arena.readAuto", v ? "1" : "0"); } catch { /* rien */ } };
  const [paused, setPaused] = useState(false);
  useEffect(() => { setPaused(false); }, [idx]);
  useEffect(() => {
    if (phase !== "read" || !auto || paused || ply >= sans.length) return;
    const t = setTimeout(() => setPly((p) => Math.min(sans.length, p + 1)), ply === skip ? 700 : 900);
    return () => clearTimeout(t);
  }, [phase, auto, paused, ply, sans.length, skip]);
  const play = () => { setPly(skip); setPhase("play"); };
  // première séance : deux conseils discrets (lecture, puis jeu de mémoire), qu'on ne revoit plus ensuite
  const [tips, setTips] = useState<{ read: boolean; play: boolean }>({ read: true, play: true });
  useEffect(() => { try { const v = localStorage.getItem("arena.drillTips"); setTips({ read: !v?.includes("r"), play: !v?.includes("p") }); } catch { setTips({ read: false, play: false }); } }, []);
  const seenTip = (k: "r" | "p") => { setTips((t) => ({ ...t, [k === "r" ? "read" : "play"]: false })); try { const v = localStorage.getItem("arena.drillTips") ?? ""; if (!v.includes(k)) localStorage.setItem("arena.drillTips", v + k); } catch { /* rien */ } };
  useEffect(() => { if (phase === "play" && tips.read) seenTip("r"); if (phase === "end" && tips.play) seenTip("p"); }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps
  // le conseil s'efface tout seul après quelques secondes (il ne doit pas cacher l'échiquier)
  const [hintOn, setHintOn] = useState(true);
  useEffect(() => { setHintOn(true); const t = setTimeout(() => setHintOn(false), 7000); return () => clearTimeout(t); }, [phase]);
  // clavier — lecture : Espace pause/lecture, ← → coup par coup, Entrée « À moi » ; jeu : H indice, N ligne suivante
  useEffect(() => {
    if (!cur) return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (phase === "read") {
        if (e.key === "ArrowRight") { e.preventDefault(); setPaused(true); setPly((p) => Math.min(sans.length, p + 1)); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); setPaused(true); setPly((p) => Math.max(0, p - 1)); }
        else if (e.key === " ") { e.preventDefault(); if (ply >= sans.length) { setPly(skip); setPaused(false); } else setPaused((x) => !x); }
        else if (e.key === "Enter") { e.preventDefault(); play(); }
      } else if (phase === "play") {
        if ((e.key === "h" || e.key === "H" || e.key === "?") && !wrong && expected && turnOf(fen) === color) { e.preventDefault(); miss(""); }
        else if ((e.key === "n" || e.key === "N") && ply > skip && ply < sans.length) { e.preventDefault(); skipRest(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!cur) return <div className="panel p-5 text-center text-sm text-muted">Pas de ligne à réviser. <button type="button" onClick={onDone} className="text-neon underline">Retour</button></div>;
  // (au changement de ligne, l'ancien numéro de coup peut dépasser la nouvelle ligne pendant un rendu)
  const at = Math.min(ply, steps.length - 1);
  const fen = steps[at]!.fen;
  const expected = at === ply ? steps[ply + 1] : undefined;
  const miss = (played: string, at?: { from: string; to: string }) => {
    if (!cur || !expected) return;
    sound.play("wrong");
    setErrors((e) => e + 1);
    setFirstMiss((m) => m ?? ply);
    setWrong(expected.san);
    setTried(at ?? null);
    setMistakes((l) => [...l, { name: cur.name, ply, played, expected: expected.san!, key: memoKey(cur.rep, sans.slice(0, ply)) }]);
    update((d) => recordDrillMistake(d, cur.rep, sans.slice(0, ply), played, expected.san!));
  };
  const onMove = (from: string, to: string) => {
    if (phase !== "play" || !expected) return false;
    // après une erreur, on rejoue le bon coup (flèche verte) pour continuer
    if (wrong) { if (expected.uci!.slice(0, 4) === from + to) { setWrong(null); setTried(null); setPly((p) => p + 1); return true; } return false; }
    if (expected.uci!.slice(0, 4) === from + to) { setPly((p) => p + 1); return true; }
    let played = "";
    try { played = new Chess(fen).move({ from, to, promotion: "q" }).san; } catch { /* coup illisible */ }
    miss(played, { from, to });
    return false;
  };
  const numbered = sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${fmt(s)}` : fmt(s)));
  const last = idx + 1 >= order.length;
  const board = (
    <GameBoard fen={fen} serverFen={fen} orientation={color} myColor={color} interactive={phase === "play" && !!expected && turnOf(fen) === color} myTurn
      lastMove={steps[at]!.uci} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates}
      autoQueen onMove={onMove} onCancelPremoves={() => {}}
      arrows={wrong && expected ? [...(tried ? [{ from: tried.from, to: tried.to, color: "#ef4444" }] : []), { from: expected.uci!.slice(0, 2), to: expected.uci!.slice(2, 4), color: "#22c55e" }] : []} />
  );
  const controls = phase === "read" ? (
    <>
      <FocusBtn label="Coup précédent (←)" disabled={ply === 0} onClick={() => { setPaused(true); setPly((p) => p - 1); }}><NavIcon to="prev" /></FocusBtn>
      {auto && (ply < sans.length
        ? <FocusBtn label={paused ? "Reprendre la lecture (Espace)" : "Pause (Espace)"} onClick={() => setPaused((x) => !x)}>{paused ? "▶︎" : "⏸"}</FocusBtn>
        : <FocusBtn label="Revoir la ligne (Espace)" onClick={() => { setPly(skip); setPaused(false); }}>↺</FocusBtn>)}
      <FocusBtn label="Coup suivant (→)" disabled={ply >= sans.length} onClick={() => { setPaused(true); setPly((p) => p + 1); }}>{auto ? <NavIcon to="last" /> : <NavIcon to="next" />}</FocusBtn>
      <FocusBtn primary label="À moi de jouer la ligne (Entrée)" onClick={play}>À moi</FocusBtn>
    </>
  ) : phase === "play" ? (
    <>
      {!wrong && expected && turnOf(fen) === color && <FocusBtn label="Je ne sais plus : montre-moi le coup" onClick={() => miss("")}>?</FocusBtn>}
      {/* la suite de la ligne ne t'intéresse pas (partie modèle, fin de théorie) : on passe à la ligne suivante */}
      {ply > skip && ply < sans.length && <FocusBtn label="Passer à la ligne suivante (ce que tu as joué compte)" onClick={skipRest}><NavIcon to="last" /></FocusBtn>}
    </>
  ) : phase === "end" && !(chain && !last) ? (
    last ? null : <FocusBtn primary label="Ligne suivante" onClick={() => setIdx(idx + 1)}>▶▶</FocusBtn>
  ) : null;
  const recap = (title: string) => (
    <div className="panel flex max-h-full w-full max-w-md flex-col gap-3 overflow-y-auto p-5">
      <p className="text-center font-display text-xl font-semibold">{title}</p>
      {(() => { const st = streakOf(doc), td = todayOf(doc), g = goalOf(doc); return (
        <div className="flex flex-col items-center gap-1.5 text-sm">
          <p className="text-center"><b className="text-gold">🔥 {st.days} jour{st.days > 1 ? "s" : ""} d&apos;affilée</b> · {td.lines} ligne{td.lines > 1 ? "s" : ""} travaillée{td.lines > 1 ? "s" : ""} aujourd&apos;hui</p>
          <div className="flex w-full max-w-xs items-center gap-2 text-xs">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"><span className={`block h-full rounded-full ${g.reached ? "bg-win" : "bg-neon"}`} style={{ width: `${Math.min(100, (100 * g.done) / g.goal)}%` }} /></span>
            <span className={g.reached ? "font-semibold text-win" : "text-muted"}>{g.reached ? "objectif du jour atteint ✓" : `objectif ${g.done}/${g.goal}`}</span>
          </div>
        </div>
      ); })()}
      {mistakes.length ? (
        <>
          <p className="text-center text-sm"><b className="text-danger">{mistakes.length} erreur{mistakes.length > 1 ? "s" : ""}</b> pendant cette séance. Elles sont gardées dans « Tes erreurs » : revois-les maintenant pour qu&apos;elles ne reviennent plus.</p>
          <ul className="flex flex-col gap-1 text-sm">
            {mistakes.slice(-8).map((m, i) => (
              <li key={i} className="flex flex-col gap-1 rounded-lg bg-danger/10 px-2.5 py-1.5">
                <span>{m.played ? <>Tu as joué <b className="text-danger line-through decoration-2">{moveLabel(m.ply, m.played)}</b></> : <>Tu as oublié</>} → le coup était <b className="text-win">{moveLabel(m.ply, m.expected)}</b></span>
                <span className="block truncate text-xs text-muted">{m.name}</span>
                <MemoEditor compact value={doc.memos?.[m.key]} onSave={(t) => update((d) => setMemo(d, m.key, t))} label="Un pense-bête pour la prochaine fois" />
              </li>
            ))}
          </ul>
          {onReviewErrors && <button type="button" onClick={onReviewErrors} className="neon-btn rounded-lg px-4 py-2.5 text-sm font-semibold">Revoir mes erreurs maintenant ({new Set(mistakes.map((m) => `${m.name}|${m.ply}`)).size})</button>}
        </>
      ) : <p className="text-center text-sm text-win">Sans aucune erreur ✓</p>}
      <div className="flex flex-wrap justify-center gap-2">
        {stopped && <button type="button" onClick={() => setStopped(false)} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-muted hover:text-text">Continuer la séance</button>}
        <button type="button" onClick={onDone} className={doneLabel ? "neon-btn rounded-lg px-4 py-2 text-sm font-semibold" : "rounded-lg border border-line px-4 py-2 text-sm font-semibold text-muted hover:text-text"}>{doneLabel ?? "Quitter"}</button>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <a href="/repertoire/progres" className="text-xs font-semibold text-muted hover:text-neon">Voir mes progrès →</a>
        {streakOf(doc).days >= 2 && <ShareStreak card={streakCardOf(doc, null)} className="text-xs font-semibold text-gold hover:underline" />}
      </div>
    </div>
  );
  const overlay = phase === "end" && last ? recap("Séance terminée") : stopped ? recap("Pause") : null;
  const flash = wrong ? "bad" as const : phase === "end" && errors === 0 ? "ok" as const : null;
  return (
    <FocusShell rewind={phase !== "read"} keys={phase === "read" ? DRILL_READ_KEYS : phase === "play" ? DRILL_PLAY_KEYS : []} progress={(idx + (phase === "end" ? 1 : 0)) / Math.max(1, order.length)} onExit={() => (mistakes.length && !stopped ? setStopped(true) : onDone())} board={board} controls={controls} overlay={overlay} flash={flash}
      errors={mistakes.length} flashKey={errors}
      hint={wrong && cur && doc.memos?.[memoKey(cur.rep, sans.slice(0, ply))] ? <><b className="text-gold">📝 Ton pense-bête :</b> {doc.memos[memoKey(cur.rep, sans.slice(0, ply))]}</> : !hintOn ? null : phase === "read" && tips.read ? <>Nouvelle ligne : regarde-la se jouer, puis appuie sur <b className="text-neon">À moi</b> pour la rejouer de mémoire.</> : phase === "play" && tips.play && !wrong ? <>À toi : joue tes coups de mémoire, l&apos;adversaire répond tout seul. Trou de mémoire ? <b>?</b> te montre le coup.</> : null}
      onHint={() => seenTip(phase === "read" ? "r" : "p")}
      panel={<>
        <div className="panel p-3">
          {prev && <p className={`mb-1.5 rounded-md px-2 py-1 text-xs font-semibold ${prev.errors ? "bg-gold/10 text-gold" : "bg-win/10 text-win"}`}>Ligne précédente : {prev.errors ? `${prev.errors} erreur${prev.errors > 1 ? "s" : ""}, elle reviendra demain` : "sans faute ✓"}</p>}
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs text-muted">Ligne {idx + 1} / {order.length} · {status}{cur.status === "due" ? " · à revoir aujourd'hui" : ""}</p>
            <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[11px] text-muted" title="Lancer la ligne suivante dès qu'une ligne est terminée">
              <input type="checkbox" checked={chain} onChange={(e) => setChain(e.target.checked)} className="accent-[var(--neon,#22d3ee)]" /> Enchaîner
            </label>
          </div>
          <h2 className="font-display text-base font-bold">{cur.name}</h2>
          {phase === "read" && (
            <>
              <p className="mt-1 text-sm">{auto ? "La ligne se joue toute seule sur l'échiquier : regarde-la, puis « À moi » pour la jouer de mémoire." : "Lis la ligne et rejoue-la sur l'échiquier (◀ ▶) ; ensuite, tu la joueras de mémoire."}</p>
              <label className="mt-1 flex cursor-pointer items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Lecture automatique · Espace : pause · Entrée : À moi</label>
              <p className="mt-2 flex flex-wrap gap-x-1 text-[13px]">{numbered.map((m, i) => (
                <button key={i} type="button" onClick={() => setPly(i + 1)} title={branches.has(i) ? `${branches.get(i)!.length} réponses possibles ici : ${branches.get(i)!.map(fmt).join(", ")}` : undefined}
                  className={`rounded px-0.5 ${ply === i + 1 ? "bg-neon/20 text-neon" : "hover:bg-surface-2"} ${branches.has(i) ? "font-semibold text-gold" : i < skip ? "text-muted/60" : ""}`}>{m}{branches.has(i) && <sup className="ml-px text-[10px]">{branches.get(i)!.length}</sup>}</button>
              ))}</p>
              {branches.size > 0 && (
                <div className="mt-2 rounded-lg bg-gold/10 p-2 text-[13px]">
                  <p className="font-semibold text-gold">{color === "w" ? "Les Noirs" : "Les Blancs"} ont plusieurs réponses à {branches.size} endroit{branches.size > 1 ? "s" : ""} de cette ligne :</p>
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {[...branches].map(([i, alts]) => (
                      <li key={i}><b>{moveLabel(i, alts[0]!)}</b> (cette ligne), puis {alts.slice(1).map((m) => moveLabel(i, m)).join(", ")}</li>
                    ))}
                  </ul>
                  <p className="mt-1 text-muted">Chaque réponse a sa propre ligne : elles arrivent dans tes prochaines séances.</p>
                </div>
              )}
              {skip > 0 && <p className="mt-2 text-[13px] text-muted">Le début jusqu'à <b className="text-text">{moveLabel(skip - 1, sans[skip - 1]!)}</b> est déjà su : {doc.drills?.[cur.key]?.grown !== undefined ? "la ligne a été prolongée, voici la suite à apprendre" : "la ligne reprend à son embranchement"}. ◀ pour revoir le début.</p>}
              {cur.note && <p className="mt-2 border-l-2 border-gold/50 pl-2 font-serif text-[14px] leading-relaxed">{cur.note}</p>}
              <button type="button" onClick={() => { setPly(skip); setPhase("play"); }} className="neon-btn mt-3 w-full rounded-lg px-3 py-2 text-sm font-semibold">Je l'ai lue : à moi de la jouer</button>
            </>
          )}
          {phase === "play" && (
            <>
              <p className="mt-1 text-sm">Joue les coups {color === "w" ? "blancs" : "noirs"} de la ligne ; l'adversaire répond tout seul.</p>
              <p className="mt-1 text-xs text-muted">Raccourcis : H montre le coup · N passe à la ligne suivante.</p>
              <p className="mt-1 text-xs text-muted">Coup {Math.ceil((ply + 1) / 2)} · {errors} erreur{errors > 1 ? "s" : ""}</p>
              {lastBranch !== null && (
                <div role="status" className="mt-2 rounded-lg border border-gold/40 bg-gold/10 p-2 text-[13px]">
                  <b className="text-gold">Embranchement.</b> Ici, {color === "w" ? "les Noirs" : "les Blancs"} ont {branches.get(lastBranch)!.length} réponses dans ton répertoire :{" "}
                  {branches.get(lastBranch)!.map((m, j) => (
                    <span key={m} className={j === 0 ? "font-semibold text-text" : worked(lastBranch, m) ? "text-win" : "text-muted"}>{moveLabel(lastBranch, m)}{j === 0 ? " (cette ligne)" : worked(lastBranch, m) ? " ✓" : ""}{j < branches.get(lastBranch)!.length - 1 ? ", " : "."}</span>
                  ))}
                  {" "}Les autres viendront dans leurs propres lignes.
                </div>
              )}
              {skip > 0 && ply <= skip + 1 && (
                <p className="mt-1 text-xs text-muted">Début joué pour toi jusqu'au {Math.floor(skip / 2) + 1}<sup>e</sup> coup : {doc.drills?.[cur.key]?.grown !== undefined ? "tu le sais déjà, et cette ligne a été prolongée : voici la suite" : "tu le sais déjà par tes autres lignes"}{doc.drills?.[cur.key]?.miss !== undefined ? ", et on reprend juste avant ta dernière erreur" : ""}.{" "}
                  <button type="button" onClick={() => { setPly(0); setErrors(0); setFirstMiss(null); setWrong(null); }} className="font-semibold text-neon hover:underline">Rejouer depuis le début</button>
                </p>
              )}
              <p className="mt-1 flex flex-wrap gap-x-1 text-[13px]">{numbered.slice(0, ply).map((m, i) => <span key={i}>{m}</span>)}<span className="text-neon">…</span></p>
              {!wrong && expected && turnOf(fen) === color && (
                <button type="button" onClick={() => miss("")} className="mt-2 rounded-lg bg-surface-2 px-3 py-1 text-xs">Je ne sais plus</button>
              )}
              {wrong && (
                <div role="status" className="mt-2 rounded-lg border border-danger/40 bg-danger/10 p-2 text-sm">
                  Le répertoire joue <b className="text-win">{fmt(wrong)}</b> ici (flèche verte).
                  <button type="button" onClick={() => { setWrong(null); setTried(null); setPly((p) => p + 1); }} className="mt-1.5 block rounded-lg bg-surface-2 px-3 py-1 text-xs font-semibold">Continuer la ligne</button>
                </div>
              )}
            </>
          )}
          {phase === "end" && (
            <>
              <p className={`mt-2 text-sm font-semibold ${errors === 0 ? "text-win" : "text-gold"}`}>{errors === 0 ? "Ligne jouée sans faute ✓ : prochaine révision plus tard." : `${errors} erreur${errors > 1 ? "s" : ""} : la ligne reviendra demain.`}</p>
              {cur.note && <p className="mt-2 border-l-2 border-gold/50 pl-2 font-serif text-[14px] leading-relaxed">{cur.note}</p>}
              {afterLine?.(cur)}
              <div className="mt-3 flex flex-wrap gap-2">
                {idx + 1 < order.length && <button type="button" onClick={() => setIdx(idx + 1)} className="neon-btn flex-1 rounded-lg px-3 py-2 text-sm font-semibold">Ligne suivante</button>}
                {idx + 1 >= order.length && <p className="w-full text-sm font-semibold text-win">Séance terminée : {order.length} ligne{order.length > 1 ? "s" : ""} travaillée{order.length > 1 ? "s" : ""}. Reviens demain, le site te redemandera ce qu'il faut revoir.</p>}
                <button type="button" onClick={onDone} className={`rounded-lg px-3 py-2 text-sm ${idx + 1 >= order.length ? "neon-btn font-semibold" : "border border-line text-muted"}`}>{idx + 1 >= order.length ? "Retour" : "Arrêter là"}</button>
              </div>
            </>
          )}
        </div>
        <div className="panel p-3">
          <p className="mb-1.5 text-[11px] uppercase tracking-wider text-muted">Les lignes de la séance</p>
          <ul className="flex flex-col gap-0.5 text-[13px]">
            {order.map((l, i) => (
              <li key={l.key}>
                <button type="button" onClick={() => setIdx(i)} className={`flex w-full justify-between gap-2 rounded px-1.5 py-1 text-left ${i === idx ? "bg-neon/10 text-neon" : "hover:bg-surface-2"}`}>
                  <span className="truncate">{l.name}</span>
                  <span className="shrink-0 text-xs text-muted">{l.status === "new" ? "nouvelle" : l.status === "due" ? "à revoir" : `dans ${l.dueIn} j`}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
</>} />
  );
}
