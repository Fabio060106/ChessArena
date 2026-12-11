"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import type { Color } from "@chessarena/shared";
import { GameBoard } from "./GameBoard";
import { FocusBtn, FocusShell, typing } from "./FocusShell";
import { useSettings } from "../lib/settings";
import { sound } from "../lib/sound";
import { memoKey, reviewMistake, type MistakeCard, type RepertoireDoc } from "../lib/repertoire";
import { frSan, moveNumber, visibleKids, type Course, type CourseNode } from "../lib/course";

type Item = MistakeCard & { key: string };
const fmtLine = (sans: readonly string[]) => sans.map((m, i) => `${moveNumber(i, i === 0)}${frSan(m)}`).join(" ");
const moveAt = (ply: number, san: string) => `${moveNumber(ply, true)}${frSan(san)}`;

/** Le nœud du cours après une suite de coups (pour montrer le commentaire du coach une fois le bon coup trouvé). */
function nodeAfter(course: Course, sans: readonly string[]): CourseNode | null {
  let n: CourseNode | undefined = course.tree;
  for (const s of sans) { n = visibleKids(n, 4).find((k) => k.node.m === s)?.node; if (!n) return null; }
  return n ?? null;
}

/**
 * Exercices sur tes propres erreurs : la position de ta partie, et tu dois trouver le coup de ton répertoire.
 * Raté : on montre le bon coup, tu le rejoues, et la position revient en fin de séance puis dès demain. Trouvé du premier
 * coup : elle revient de plus en plus tard (1, 3, 7, 21, 60 jours).
 */
export function MistakeTrainer({ items, course: defaultCourse, color: defaultColor, update, onDone, resolve, autoFinish, memos }: {
  /** tes pense-bêtes (affichés quand tu te trompes sur la position) */
  memos?: Record<string, string>;
  items: Item[]; course?: Course; color: Color;
  /** séance de plusieurs fichiers : le cours et le camp de chaque erreur (d'après sa clé) */
  resolve?: (key: string) => { course: Course; color: Color } | null;
  /** à la fin, enchaîner tout de suite (séance « Tout réviser ») au lieu d'afficher le bilan */
  autoFinish?: boolean;
  update: (f: (d: RepertoireDoc) => RepertoireDoc) => void; onDone: () => void;
}) {
  const [settings] = useSettings();
  // la file de la séance : les erreurs ratées repassent une fois à la fin (sans compter une deuxième fois)
  const [queue, setQueue] = useState<Array<{ item: Item; retry: boolean }>>(() => items.map((item) => ({ item, retry: false })));
  const [idx, setIdx] = useState(0);
  const [state, setState] = useState<"ask" | "wrong" | "ok">("ask");
  const [tried, setTried] = useState<string | null>(null);
  const [firstTry, setFirstTry] = useState(0);
  const [missed, setMissed] = useState(0);
  const cur = queue[idx];
  const ctx = cur && resolve ? resolve(cur.item.key) : null;
  const course = ctx?.course ?? defaultCourse;
  const color: Color = ctx?.color ?? defaultColor;
  const sans = useMemo(() => (cur ? cur.item.before.split(" ").filter(Boolean) : []), [cur]);
  const pos = useMemo(() => {
    const c = new Chess(); let last: string | null = null;
    for (const s of sans) { try { const m = c.move(s); last = m.from + m.to; } catch { return null; } }
    return { fen: c.fen(), last };
  }, [sans]);
  const [shown, setShown] = useState<{ fen: string; last: string | null } | null>(null);
  useEffect(() => { setState("ask"); setTried(null); setShown(null); }, [idx]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const next = () => { if (timer.current) clearTimeout(timer.current); setIdx((i) => i + 1); };
  // « Je ne sais pas » : comme une erreur, la flèche montre le bon coup et la position revient en fin de séance
  const giveUp = () => {
    if (state !== "ask" || !cur) return;
    setTried(null); setState("wrong"); sound.play("wrong");
    if (!cur.retry) {
      setMissed((n) => n + 1);
      update((d) => reviewMistake(d, cur.item.key, false));
      setQueue((q) => [...q, { item: cur.item, retry: true }]);
    }
  };
  // clavier : Entrée ou → position suivante ; « ? » je ne sais pas
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (state === "ok" && (e.key === "Enter" || e.key === "ArrowRight" || e.key === " ")) { e.preventDefault(); next(); }
      else if (state === "ask" && (e.key === "?" || e.key.toLowerCase() === "h")) { e.preventDefault(); giveUp(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // séance enchaînée : les erreurs finies, on passe directement à la suite
  useEffect(() => { if (!cur && autoFinish) { const t = setTimeout(onDone, 500); return () => clearTimeout(t); } }, [cur, autoFinish]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cur) {
    const total = items.length;
    return (
      <FocusShell progress={1} onExit={onDone} board={<GameBoard fen={new Chess().fen()} serverFen={new Chess().fen()} orientation={color} myColor={color} interactive={false} myTurn={false} lastMove={null} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates} autoQueen onMove={() => false} onCancelPremoves={() => {}} />}
        overlay={
          <div className="panel flex max-w-sm flex-col items-center gap-3 p-5 text-center">
            <p className="font-display text-xl font-semibold">Séance terminée</p>
            <p className="text-sm text-muted">{firstTry} erreur{firstTry > 1 ? "s" : ""} corrigée{firstTry > 1 ? "s" : ""} du premier coup sur {total}.{missed ? ` Les ${missed} ratée${missed > 1 ? "s" : ""} reviennent dès demain.` : ""} Les autres reviendront dans quelques jours, pour que le bon coup tienne.</p>
            <button type="button" onClick={onDone} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Retour</button>
          </div>
        } />
    );
  }
  if (!pos) return <div className="panel p-4 text-sm text-muted">Position illisible. <button type="button" className="text-neon underline" onClick={next}>Suivante</button></div>;

  const { item } = cur;
  const ply = sans.length;
  const memo = memos?.[memoKey(item.key.split("|")[0]!, item.before)];
  const expectedUci = (() => { try { const m = new Chess(pos.fen).move(item.expected[0]!); return { from: m.from, to: m.to }; } catch { return null; } })();
  const note = state === "ok" && course ? nodeAfter(course, [...sans, tried ?? item.expected[0]!])?.c : undefined;

  const onMove = (from: string, to: string) => {
    if (state === "ok") return false;
    let san: string; let after: string;
    try { const c = new Chess(pos.fen); const m = c.move({ from, to, promotion: "q" }); san = m.san; after = c.fen(); } catch { return false; }
    if (item.expected.includes(san)) {
      setTried(san); setShown({ fen: after, last: from + to }); setState("ok"); sound.play("right");
      if (state === "ask" && !cur.retry) {
        setFirstTry((n) => n + 1);
        update((d) => reviewMistake(d, item.key, true));
        timer.current = setTimeout(next, 1600);
      }
      return true;
    }
    if (state === "ask") {
      setTried(san); setState("wrong"); sound.play("wrong");
      if (!cur.retry) {
        setMissed((n) => n + 1);
        update((d) => reviewMistake(d, item.key, false));
        setQueue((q) => [...q, { item, retry: true }]);
      }
    }
    return false;
  };

  const progress = Math.round((100 * idx) / queue.length);
  const board = (
    <GameBoard fen={shown?.fen ?? pos.fen} serverFen={shown?.fen ?? pos.fen} orientation={color} myColor={color} interactive={state !== "ok"} myTurn
      lastMove={shown?.last ?? pos.last} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates}
      autoQueen onMove={onMove} onCancelPremoves={() => {}}
      arrows={state === "wrong" && expectedUci ? [{ ...expectedUci, color: "#22c55e" }] : []} />
  );
  return (
    <FocusShell progress={progress / 100} onExit={onDone} board={board} flash={state === "wrong" ? "bad" : state === "ok" ? "ok" : null}
      hint={state === "wrong" && memo ? <><b className="text-gold">📝 Ton pense-bête :</b> {memo}</> : null}
      keys={[["? ou H", "je ne sais pas"], ["Entrée ou →", "position suivante"]]}
      controls={state === "ok" ? <FocusBtn primary label="Position suivante (Entrée)" onClick={next}>▶▶</FocusBtn> : state === "ask" ? <FocusBtn label="Je ne sais pas (?)" onClick={giveUp}>Je ne sais pas</FocusBtn> : null}
      panel={<>
        <div className="panel p-4">
          <div className="flex items-baseline justify-between gap-2 text-xs text-muted">
            <span>{cur.retry ? "Deuxième essai" : `Erreur ${Math.min(idx + 1, items.length)} sur ${items.length}`}</span>
            <button type="button" onClick={onDone} className="hover:text-text">Arrêter là</button>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-neon transition-all" style={{ width: `${progress}%` }} /></div>
          <p className="mt-3 text-sm text-muted">{fmtLine(sans)}</p>
          {state === "ask" && (
            <>
              <p className="mt-2 font-display text-lg font-semibold">À toi : quel est le coup de ton répertoire ?</p>
              <p className="mt-1 text-sm">{item.src === "drill" ? "À l'entraînement" : "Dans tes parties"}, {item.played ? <>tu as joué ici <b className="text-danger">{moveAt(ply, item.played)}</b></> : "tu avais oublié le coup ici"}{item.times > 1 ? <> ({item.times} fois)</> : null}.{item.played ? " Ce n'est pas le bon coup." : ""}</p>
            </>
          )}
          {state === "wrong" && (
            <div className="mt-2 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm">
              <p><b className="text-danger">{tried ? moveAt(ply, tried) : "Ce coup"}</b> n&apos;est pas le coup du cours.</p>
              <p className="mt-1">Le bon coup est <b className="text-win">{item.expected.map((m) => moveAt(ply, m)).join(" ou ")}</b> (flèche verte). Joue-le pour le graver : cette position revient en fin de séance, puis demain.</p>
            </div>
          )}
          {state === "ok" && (
            <div className="mt-2 rounded-lg border border-win/40 bg-win/10 p-3 text-sm">
              <p><b className="text-win">✓ {moveAt(ply, tried ?? item.expected[0]!)}</b> — c&apos;est le coup du cours.</p>
              {note && <p className="mt-1 font-serif text-[15px] leading-relaxed">{note}</p>}
              <button type="button" onClick={next} className="neon-btn mt-2 rounded-lg px-3 py-1.5 text-sm font-semibold">Suivante →</button>
            </div>
          )}
        </div>
        <p className="text-xs text-muted">Chaque erreur revient les jours suivants (1, 3, 7, 21 puis 60 jours) tant que tu ne la corriges pas du premier coup ; après 3 réussites d&apos;affilée, elle est maîtrisée.</p>
</>} />
  );
}
