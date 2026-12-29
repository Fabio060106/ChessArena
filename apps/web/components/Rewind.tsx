"use client";
import { Chess } from "chess.js";
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Revenir en arrière dans n'importe quel exercice : l'écran d'entraînement garde la suite des positions montrées par
 * l'échiquier (chaque coup joué, par toi ou par l'ordinateur) et permet de la parcourir (← →), sans toucher à
 * l'exercice. Un coup repris (erreur annulée) efface la fin de la suite ; une nouvelle position recommence la suite.
 */
export interface Pos { fen: string; last: string | null }
/** Ce que l'échiquier suivi dit de lui-même : à toi de jouer ? dans quel sens ? */
export interface BoardMeta { interactive: boolean; orientation: "w" | "b" }
export interface RewindApi {
  /** le premier échiquier de l'écran est celui qu'on suit (les autres sont ignorés) */
  claim(id: string): boolean;
  release(id: string): void;
  report(fen: string, last: string | null, meta?: BoardMeta): void;
  /** la position passée affichée, ou null (position actuelle) */
  view: Pos | null;
  /** la flèche de l'ordi, ajoutée sur l'échiquier suivi */
  engineArrow: { from: string; to: string } | null;
}
export const RewindCtx = createContext<RewindApi | null>(null);

const key = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

/** Le dernier coup (uci) qui mène de `a` à `b`, si c'est un seul coup. */
function moveBetween(a: string, b: string): string | null {
  try {
    const c = new Chess(a);
    for (const m of c.moves({ verbose: true })) { c.move(m); if (key(c.fen()) === key(b)) return m.from + m.to; c.undo(); }
  } catch { /* rien */ }
  return null;
}

/** La position entre `a` et `b` quand deux demi-coups les séparent. */
function midway(a: string, b: string): Pos | null {
  try {
    const c = new Chess(a);
    for (const m of c.moves({ verbose: true })) { c.move(m); if (moveBetween(c.fen(), b)) return { fen: c.fen(), last: m.from + m.to }; c.undo(); }
  } catch { /* rien */ }
  return null;
}

/** Positions d'une partie jusqu'à `fen` (exclue) : pour voir comment on en est arrivé là. */
export function leadUp(pgn: string, fen: string, max = 400): Pos[] {
  try {
    const g = new Chess(); g.loadPgn(pgn);
    const sans = g.history();
    const header = g.header();
    const c = header.FEN ? new Chess(header.FEN) : new Chess();
    const out: Pos[] = [{ fen: c.fen(), last: null }];
    const k = key(fen);
    for (const s of sans.slice(0, max)) {
      if (key(c.fen()) === k) return out.slice(0, -1);
      const m = c.move(s); out.push({ fen: c.fen(), last: m.from + m.to });
    }
    return key(c.fen()) === k ? out.slice(0, -1) : [];
  } catch { return []; }
}

export function useRewind(enabled: boolean, before?: readonly Pos[]) {
  const [hist, setHist] = useState<Pos[]>([]);
  /** la position actuelle de l'échiquier suivi (même sans retour en arrière : l'ordi l'analyse) */
  const [now, setNow] = useState<(BoardMeta & { fen: string }) | null>(null);
  const [engineArrow, setEngineArrow] = useState<{ from: string; to: string } | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const [view, setView] = useState<number | null>(null);
  const owner = useRef<string | null>(null);
  const beforeRef = useRef(before);
  beforeRef.current = before;
  const claim = useCallback((id: string) => { if (!owner.current || owner.current === id) { owner.current = id; return true; } return false; }, []);
  const release = useCallback((id: string) => { if (owner.current === id) owner.current = null; }, []);
  const report = useCallback((fen: string, last: string | null, meta?: BoardMeta) => {
    setNow((n) => (n && n.fen === fen && n.interactive === !!meta?.interactive && n.orientation === (meta?.orientation ?? "w") ? n : { fen, interactive: !!meta?.interactive, orientation: meta?.orientation ?? "w" }));
    if (!enabledRef.current) return;
    setHist((h) => {
      const n = h.length;
      const top = h[n - 1];
      if (top && key(top.fen) === key(fen)) return top.last === last || !last ? h : [...h.slice(0, -1), { fen, last }];
      const i = h.findIndex((x) => key(x.fen) === key(fen));
      if (i >= 0) return h.slice(0, i + 1); // coup repris
      if (top) {
        const one = moveBetween(top.fen, fen);
        if (one) return [...h, { fen, last: last ?? one }];
        // deux demi-coups d'un coup (ton coup et la réponse) : on retrouve la position intermédiaire
        const mid = midway(top.fen, fen);
        if (mid) return [...h, mid, { fen, last: last ?? moveBetween(mid.fen, fen) }];
      }
      // nouvelle position : la suite repart d'ici (avec le début de la partie quand l'exercice le fournit)
      const pre = beforeRef.current ?? [];
      const p = pre[pre.length - 1];
      return p && moveBetween(p.fen, fen) ? [...pre, { fen, last: last ?? moveBetween(p.fen, fen) }] : [{ fen, last }];
    });
  }, []);
  // une suite raccourcie ou une nouvelle position : on revient au présent
  useEffect(() => { setView((v) => (v === null || v >= hist.length - 1 ? null : v)); }, [hist]);
  const go = useCallback((i: number) => setView(() => {
    const last = hist.length - 1;
    if (last <= 0) return null;
    const j = Math.max(0, Math.min(last, i));
    return j >= last ? null : j;
  }), [hist.length]);
  const at = view ?? hist.length - 1;
  // toujours là (l'ordi suit l'échiquier) ; sans retour en arrière, on ne remonte simplement pas les coups
  const api = useMemo<RewindApi>(() => ({ claim, release, report, view: enabled && view !== null ? hist[view] ?? null : null, engineArrow }), [enabled, claim, release, report, view, hist, engineArrow]);
  return { api, enabled, hist, at, now, viewing: enabled && view !== null, go, live: () => setView(null), setEngineArrow };
}
