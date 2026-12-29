"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { sound } from "../lib/sound";
import { NavIcon } from "./PoleIcon";
import { RewindCtx, useRewind, type Pos } from "./Rewind";
import { bestMove, EngineStrip, EvalBar, useEngineAll, useLiveEngine } from "./LiveEngine";

/**
 * L'écran d'entraînement : un grand échiquier, rien d'autre. En haut, une fine barre de progression, la croix pour
 * quitter, et deux boutons discrets (les infos de la ligne, le plein écran). Les infos restent cachées tant qu'on ne
 * les demande pas : le joueur s'entraîne dans les meilleures conditions.
 */
/** La phrase du coach, affichée au-dessus de l'échiquier dans tous les exercices d'une séance avec le coach. */
export const CoachNote = createContext<ReactNode>(null);
/** Où l'on en est dans une séance de plusieurs exercices (« 3 / 11 »), affiché en haut de chaque exercice. */
export const SessionStep = createContext<string | null>(null);

/** Le bandeau du coach (aussi utilisé hors de l'écran d'entraînement, pour la présentation d'une idée). */
export function CoachBar({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-3xl shrink-0 px-3 pb-2">
      <p role="status" aria-live="polite" className="flex items-start gap-2 rounded-xl border border-gold/35 bg-gold/10 px-3 py-1.5 text-sm leading-snug">
        <span aria-hidden className="text-gold">♔</span><span className="min-w-0 flex-1">{children}</span>
      </p>
    </div>
  );
}

/** Une touche tapée dans un champ (pense-bête…) n'est pas un raccourci. */
export const typing = (e: KeyboardEvent) => { const el = e.target as HTMLElement | null; return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable); };

export function FocusShell({ progress, onExit, board, controls, panel, side, overlay, flash, errors = 0, flashKey, hint, onHint, keys = [], wide = false, rewind = true, before, onReplay, engine = true, engineMute = null, onPeek }: {
  /** l'ordi (barre d'évaluation + ligne sous l'échiquier) ; false pour un exercice où il n'a pas de sens */
  engine?: boolean;
  /** l'ordi se tait complètement pour l'instant (la phrase dit pourquoi) : un verdict à deviner, par exemple */
  engineMute?: string | null;
  /** on a regardé le coup de l'ordi pendant qu'on cherchait (l'exercice peut le compter comme un indice) */
  onPeek?: () => void;
  /** revenir en arrière dans les coups montrés (← →) ; false quand l'exercice a déjà sa propre navigation */
  rewind?: boolean;
  /**
   * « Rejouer d'ici » : pour la position passée affichée (`back` = positions remontées), l'action qui reprend
   * l'exercice à cet endroit, ou null si on ne peut pas y reprendre (le bouton ne s'affiche pas).
   */
  onReplay?: (fen: string, back: number) => (() => void) | null;
  /** les positions qui précèdent l'exercice (le début de la partie), pour les parcourir aussi */
  before?: readonly Pos[];
  /** deux échiquiers côte à côte (empilés en portrait) */
  wide?: boolean;
  /** raccourcis propres à cet exercice, affichés avec les raccourcis communs (⌨) */
  keys?: ReadonlyArray<readonly [string, string]>;
  /** un conseil discret au-dessus de l'échiquier (première fois), qu'on ferme d'un clic */
  hint?: ReactNode;
  onHint?: () => void;
  /** avancement de la séance, de 0 à 1 */
  progress: number;
  onExit: () => void;
  board: ReactNode;
  /** boutons sous l'échiquier (icônes) */
  controls?: ReactNode;
  /** infos de la ligne, sur demande */
  panel?: ReactNode;
  /** colonne toujours visible (à droite sur grand écran, sous l'échiquier sur téléphone) : le fil d'un cours */
  side?: ReactNode;
  /** au-dessus de l'échiquier (fin de séance…) */
  overlay?: ReactNode;
  /** retour visuel : bon coup, erreur */
  flash?: "ok" | "bad" | null;
  /** erreurs de la séance (compteur rouge en haut) */
  errors?: number;
  /** change à chaque erreur : l'échiquier tremble */
  flashKey?: number;
}) {
  const coach = useContext(CoachNote);
  const session = useContext(SessionStep);
  const rw = useRewind(rewind && !wide, before);
  const canBack = rw.enabled && rw.hist.length > 1;
  const viewed = rw.viewing ? rw.hist[rw.at] : undefined;
  const replayAct = viewed && onReplay ? onReplay(viewed.fen, rw.hist.length - 1 - rw.at) : null;
  const replay = replayAct ? () => { replayAct(); rw.live(); } : null;
  // ← → parcourent les coups (avant les raccourcis de l'exercice) ; → et Fin ne servent qu'en remontant le temps
  useEffect(() => {
    if (!rw.enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || rw.hist.length < 2) return;
      let used = true;
      if (e.key === "ArrowLeft") rw.go(rw.at - 1);
      else if (e.key === "ArrowUp" || e.key === "Home") rw.go(0);
      else if (rw.viewing && e.key === "ArrowRight") rw.go(rw.at + 1);
      else if (rw.viewing && (e.key === "ArrowDown" || e.key === "End" || e.key === "Escape")) rw.live();
      else if (replay && (e.key === "r" || e.key === "R")) replay();
      else used = false;
      if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [rw, replay]);
  const [info, setInfoState] = useState(false);
  const [full, setFull] = useState(false);
  useEffect(() => { try { setInfoState(localStorage.getItem("arena.focusInfo") === "1"); } catch { /* rien */ } }, []);
  const setInfo = (v: boolean) => { setInfoState(v); try { localStorage.setItem("arena.focusInfo", v ? "1" : "0"); } catch { /* rien */ } };
  // la page derrière ne défile plus
  useEffect(() => {
    // le clic qui a ouvert l'entraînement autorise déjà le son (activation de la page)
    sound.unlock();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onFs = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => { document.body.style.overflow = prev; document.removeEventListener("fullscreenchange", onFs); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };
  }, []);
  const [help, setHelp] = useState(false);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  // raccourcis communs : Échap ferme ce qui est ouvert, sinon quitte ; I les infos ; F le plein écran
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") { e.preventDefault(); if (help) setHelp(false); else if (info) setInfo(false); else onExit(); }
      else if ((e.key === "i" || e.key === "I") && panel) { e.preventDefault(); setInfo(!info); }
      else if (e.key === "f" || e.key === "F") { e.preventDefault(); toggleFull(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  // ——— l'ordi : il analyse la position montrée (ou la position passée qu'on regarde) ———
  const [engOn, setEngOn] = useEngineAll();
  const engActive = engOn && engine && !wide && !overlay;
  const [peeked, setPeeked] = useState<string | null>(null);
  const liveFen = rw.now?.fen ?? null;
  const shownFen = rw.viewing ? rw.hist[rw.at]?.fen ?? liveFen : liveFen;
  const ev = useLiveEngine(engActive && !engineMute ? shownFen : null);
  // à toi de trouver le coup : l'ordi garde sa suite (sauf si tu demandes à voir)
  const secret = !!rw.now?.interactive && peeked !== liveFen;
  const best = engActive && !engineMute && !secret ? bestMove(ev) : null;
  const setArrow = rw.setEngineArrow;
  useEffect(() => { setArrow(best ? { from: best.slice(0, 2), to: best.slice(2, 4) } : null); }, [best, setArrow]);
  const peek = () => { setPeeked(liveFen); onPeek?.(); };
  const allKeys: ReadonlyArray<readonly [string, string]> = [...keys, ...(rw.enabled ? [["← →", "revenir en arrière, avancer"] as const, ["Début / Fin", "premier coup, position actuelle"] as const, ...(onReplay ? [["R", "rejouer d'ici (position passée)"] as const] : [])] : []), ...(panel ? [["I", "infos de la ligne"] as const] : []), ["F", "plein écran"], ["Échap", "quitter"]];
  const ring = flash === "bad" ? "ring-4 ring-danger/70" : flash === "ok" ? "ring-4 ring-win/70" : "ring-0";
  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-ink text-text" role="dialog" aria-label="Entraînement" onPointerDown={() => sound.unlock()} onKeyDown={() => sound.unlock()}>
      <div className="flex h-11 shrink-0 items-center gap-3 px-3 pt-[env(safe-area-inset-top)]">
        <button type="button" onClick={onExit} aria-label="Quitter l'entraînement" title="Quitter (Échap)" className="grid size-8 place-items-center rounded-lg text-lg text-muted hover:bg-surface-2 hover:text-text">✕</button>
        {session && <span className="tabular shrink-0 rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted" title="Étape de la séance">{session}</span>}
        <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Avancement de la séance">
          <div className="h-full rounded-full bg-neon transition-all duration-500" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        {errors > 0 && <span className="shrink-0 rounded-full bg-danger/15 px-2.5 py-0.5 text-sm font-bold tabular text-danger" title={`${errors} erreur${errors > 1 ? "s" : ""} pendant cette séance`} aria-label={`${errors} erreur${errors > 1 ? "s" : ""} pendant cette séance`}>✗ {errors}</span>}
        {panel && <button type="button" onClick={() => setInfo(!info)} aria-pressed={info} aria-label="Infos de la ligne" title="Infos de la ligne (I)" className={`grid size-8 place-items-center rounded-lg text-base ${info ? "bg-neon/15 text-neon" : "text-muted hover:bg-surface-2 hover:text-text"}`}>ⓘ</button>}
        <span className="relative hidden md:block">
          <button type="button" onClick={() => setHelp(!help)} aria-expanded={help} aria-label="Raccourcis clavier" title="Raccourcis clavier" className={`grid size-8 place-items-center rounded-lg text-base ${help ? "bg-neon/15 text-neon" : "text-muted hover:bg-surface-2 hover:text-text"}`}>⌨</button>
          {help && (
            <span role="dialog" aria-label="Raccourcis clavier" className="panel absolute right-0 top-full z-30 mt-1 flex w-64 flex-col gap-1.5 p-3 text-sm shadow-2xl">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Raccourcis clavier</span>
              {allKeys.map(([k, what]) => (
                <span key={k + what} className="flex items-center justify-between gap-3"><span className="text-muted">{what}</span><kbd className="whitespace-nowrap rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-text">{k}</kbd></span>
              ))}
            </span>
          )}
        </span>
        {engine && !wide && <button type="button" onClick={() => setEngOn(!engOn)} aria-pressed={engOn} aria-label={engOn ? "Éteindre l'ordi" : "Allumer l'ordi"} title={engOn ? "Éteindre l'ordi" : "Allumer l'ordi (évaluation, tables de finales, meilleure suite)"} className={`grid size-8 place-items-center rounded-lg text-base ${engOn ? "bg-neon/15 text-neon" : "text-muted hover:bg-surface-2 hover:text-text"}`}>🖥</button>}
        <button type="button" onClick={toggleFull} aria-pressed={full} aria-label={full ? "Quitter le plein écran" : "Plein écran"} title={full ? "Quitter le plein écran (F)" : "Plein écran (F)"} className="grid size-8 place-items-center rounded-lg text-base text-muted hover:bg-surface-2 hover:text-text">{full ? "⤡" : "⤢"}</button>
      </div>
      {coach ? <CoachBar>{coach}</CoachBar> : null}
      <div className="flex min-h-0 flex-1 items-center justify-center gap-4 px-3">
        <div className={`relative min-w-0 ${wide ? "w-[min(100%,calc(2*(100dvh_-_160px)))] portrait:w-[min(100%,calc((100dvh_-_200px)/2))]"
          : engActive ? (side ? "w-[min(100%,calc(60dvh_-_136px))] lg:w-[min(100%,calc(100dvh_-_156px))]" : coach ? "w-[min(100%,calc(100dvh_-_212px))]" : "w-[min(100%,calc(100dvh_-_156px))]")
          : side ? "w-[min(100%,calc(60dvh_-_100px))] lg:w-[min(100%,calc(100dvh_-_120px))]" : coach ? "w-[min(100%,calc(100dvh_-_176px))]" : "w-[min(100%,calc(100dvh_-_120px))]"}`}>
          <div className="flex items-stretch gap-1.5">
            {engActive && <EvalBar ev={engineMute ? null : ev} orientation={rw.now?.orientation ?? "w"} />}
            <div key={flash === "bad" ? `bad-${flashKey ?? 0}` : "ok"} className={`min-w-0 flex-1 rounded-md transition-shadow duration-300 ${rw.viewing ? "ring-4 ring-gold/60" : ring} ${flash === "bad" && !rw.viewing ? "animate-[arena-shake_.45s_ease-in-out]" : ""}`}><RewindCtx.Provider value={rw.api}>{board}</RewindCtx.Provider></div>
          </div>
          {engActive && <EngineStrip ev={ev} secret={secret} onPeek={peek} onOff={() => setEngOn(false)} mute={engineMute} />}
          {overlay && !rw.viewing && <div className="absolute inset-0 z-10 grid place-items-center bg-ink/60 p-4 backdrop-blur-[2px]">{overlay}</div>}
          {hint && !overlay && !rw.viewing && (
            <div role="status" className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-start gap-2 rounded-xl border border-neon/40 bg-ink/90 px-3 py-2 text-sm shadow-xl backdrop-blur">
              <span className="min-w-0 flex-1">{hint}</span>
              {onHint && <button type="button" onClick={onHint} aria-label="Fermer le conseil" className="pointer-events-auto shrink-0 text-muted hover:text-text">✕</button>}
            </div>
          )}
        </div>
        {side && <aside className="hidden max-h-full w-[400px] shrink-0 flex-col gap-3 overflow-y-auto py-2 lg:flex" aria-label="Le cours"><RewindCtx.Provider value={rw.api}>{side}</RewindCtx.Provider></aside>}
        {info && panel && !side && (
          <aside className="hidden max-h-full w-[380px] shrink-0 flex-col gap-3 overflow-y-auto py-2 lg:flex" aria-label="Infos de la ligne"><RewindCtx.Provider value={rw.api}>{panel}</RewindCtx.Provider></aside>
        )}
      </div>
      {side && <div className="max-h-[40dvh] shrink-0 overflow-y-auto px-3 pt-2 lg:hidden" aria-label="Le cours"><RewindCtx.Provider value={rw.api}>{side}</RewindCtx.Provider></div>}
      <div className="flex h-14 shrink-0 items-center justify-center gap-2 px-3 pb-[env(safe-area-inset-bottom)]">
        {canBack && (
          <span className="flex shrink-0 gap-1" aria-label="Parcourir les coups">
            <button type="button" onClick={() => rw.go(rw.at - 1)} disabled={rw.at === 0} aria-label="Coup précédent" title="Coup précédent (←)" className="grid h-10 w-9 place-items-center rounded-lg bg-surface-2 text-muted hover:text-text disabled:opacity-30"><NavIcon to="prev" /></button>
            <button type="button" onClick={() => rw.go(rw.at + 1)} disabled={!rw.viewing} aria-label="Coup suivant" title="Coup suivant (→)" className="grid h-10 w-9 place-items-center rounded-lg bg-surface-2 text-muted hover:text-text disabled:opacity-30"><NavIcon to="next" /></button>
          </span>
        )}
        {rw.viewing ? (
          <>
            <span role="status" className="min-w-0 truncate text-sm"><b className="text-gold">Position passée</b> <span className="tabular text-muted">{rw.at + 1} / {rw.hist.length}</span></span>
            {replay && <FocusBtn label="Reprendre l'exercice à cette position (R)" onClick={replay}>↺ Rejouer d&apos;ici</FocusBtn>}
            <FocusBtn primary label="Revenir à la position actuelle (Fin)" onClick={rw.live}>Revenir au jeu ⏭</FocusBtn>
          </>
        ) : controls}
      </div>
      {info && panel && (
        <div className="fixed inset-x-0 bottom-0 z-20 max-h-[45dvh] overflow-y-auto rounded-t-2xl border-t border-line bg-ink p-3 shadow-2xl lg:hidden">
          <div className="mb-2 flex justify-end"><button type="button" onClick={() => setInfo(false)} className="text-sm text-muted">Fermer ✕</button></div>
          <div className="flex flex-col gap-3">{panel}</div>
        </div>
      )}
    </div>
  );
}

/** Bouton d'icône sous l'échiquier. */
export function FocusBtn({ label, onClick, disabled, children, primary }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode; primary?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className={`h-10 min-w-12 rounded-lg px-4 text-base font-semibold disabled:opacity-30 ${primary ? "neon-btn" : "bg-surface-2 text-muted hover:text-text"}`}>{children}</button>
  );
}
