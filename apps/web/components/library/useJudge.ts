"use client";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Engine } from "../../lib/engine";
import { judgeMove, type Judgement } from "../../lib/judge";
import { makeOracle } from "../../lib/oracle";

/**
 * Juger un coup hors du livre : les tables de finales (via le relais) jusqu'à 7 pièces, sinon un petit Stockfish
 * démarré seulement quand il sert, et arrêté en quittant l'exercice.
 */
export function useJudge(): (fen: string, from: string, to: string, promotion: string | undefined, bookSan: string) => Promise<Judgement> {
  const eng = useRef<Engine | null>(null);
  const oracle = useMemo(() => makeOracle(() => {
    if (!eng.current) { try { eng.current = new Engine(undefined, 16); } catch { eng.current = null; } }
    return eng.current;
  }, 16), []);
  useEffect(() => () => { eng.current?.terminate(); eng.current = null; }, []);
  return useCallback((fen, from, to, promotion, bookSan) => judgeMove(oracle, fen, { from, to, promotion }, bookSan), [oracle]);
}
