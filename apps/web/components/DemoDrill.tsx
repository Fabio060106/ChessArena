"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { GameBoard } from "./GameBoard";
import { useSettings } from "../lib/settings";
import { sanSound, sound } from "../lib/sound";
import { frSan, moveNumber } from "../lib/course";

/** La ligne de démonstration : une Najdorf (tu joues les Blancs, l'adversaire répond tout seul). */
const LINE = ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "Be3", "e5", "Nb3"];

/**
 * Essai de l'entraînement sur la page de présentation : la ligne se lit, puis on la rejoue de mémoire. Raté : flèche
 * verte et on recommence le coup ; réussi : le site dit quand il te la redemandera.
 */
export function DemoDrill() {
  const [settings] = useSettings();
  const [phase, setPhase] = useState<"read" | "play" | "done">("read");
  const [ply, setPly] = useState(0);
  const [wrong, setWrong] = useState(false);
  const [errors, setErrors] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const steps = useMemo(() => {
    const c = new Chess(); const out = [{ fen: c.fen(), last: null as string | null }];
    for (const s of LINE) { const m = c.move(s); out.push({ fen: c.fen(), last: m.from + m.to }); }
    return out;
  }, []);
  // lecture : la ligne se joue toute seule
  useEffect(() => {
    if (phase !== "read") return;
    if (ply >= LINE.length) { timer.current = setTimeout(() => { setPly(0); setPhase("play"); }, 1200); return; }
    timer.current = setTimeout(() => { setPly((p) => p + 1); sound.play(sanSound(LINE[ply]!)); }, ply === 0 ? 900 : 650);
  }, [phase, ply]);
  // jeu : l'adversaire répond tout seul
  useEffect(() => {
    if (phase !== "play") return;
    if (ply >= LINE.length) { setPhase("done"); sound.play("right"); return; }
    if (ply % 2 === 1) timer.current = setTimeout(() => { setPly((p) => p + 1); sound.play(sanSound(LINE[ply]!)); }, 450);
  }, [phase, ply]);
  const expected = phase === "play" && ply % 2 === 0 && ply < LINE.length ? (() => { const m = new Chess(steps[ply]!.fen).move(LINE[ply]!); return { from: m.from, to: m.to }; })() : null;
  const onMove = (from: string, to: string) => {
    if (!expected) return false;
    if (from === expected.from && to === expected.to) { setWrong(false); setPly((p) => p + 1); sound.play(sanSound(LINE[ply]!)); return true; }
    if (!wrong) { setErrors((n) => n + 1); sound.play("wrong"); }
    setWrong(true);
    return false;
  };
  const at = steps[Math.min(ply, steps.length - 1)]!;
  const restart = () => { setPly(0); setErrors(0); setWrong(false); setPhase("read"); };
  return (
    <div className="flex flex-col gap-3">
      <div className={`rounded-xl transition-shadow ${wrong ? "ring-4 ring-danger/60" : phase === "done" ? "ring-4 ring-win/60" : ""}`}>
        <GameBoard fen={at.fen} serverFen={at.fen} orientation="w" myColor="w" interactive={phase === "play"} myTurn lastMove={at.last} premoves={[]}
          theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates} autoQueen onMove={onMove} onCancelPremoves={() => {}}
          arrows={wrong && expected ? [{ ...expected, color: "#22c55e" }] : []} />
      </div>
      <div className="min-h-[3.5rem] rounded-xl bg-surface-2/70 px-4 py-3 text-sm" aria-live="polite">
        {phase === "read" ? <><b className="text-neon">1. Lis la ligne</b> <span className="text-muted">— elle se joue toute seule : {LINE.slice(0, Math.max(ply, 1)).map((m, i) => `${i % 2 === 0 ? moveNumber(i, true) : ""}${frSan(m)}`).join(" ")}</span></>
          : phase === "play" ? (wrong ? <><b className="text-danger">Pas ce coup-là.</b> <span className="text-muted">La flèche verte montre le coup du répertoire : joue-le.</span></> : <><b className="text-neon">2. À toi :</b> <span className="text-muted">rejoue les coups blancs de mémoire, l&apos;adversaire répond tout seul ({Math.ceil(ply / 2) + 1}<sup>e</sup> coup).</span></>)
          : <span><b className="text-win">Ligne sue {errors ? `avec ${errors} erreur${errors > 1 ? "s" : ""}` : "sans faute"} ✓</b> <span className="text-muted">Sur ChessAurum, le site te la redemande {errors ? "dès demain, en commençant par ton erreur" : "dans 1, 3, 7, 21 puis 60 jours"}.</span> <button type="button" onClick={restart} className="ml-1 font-semibold text-neon hover:underline">Recommencer</button></span>}
      </div>
    </div>
  );
}
