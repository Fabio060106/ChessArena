"use client";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PageHeader } from "../../../components/PageHeader";
import { PieceDefs, PieceSvg } from "../../../components/Pieces";
import { boardVars } from "../../../lib/boardThemes";
import { useSettings } from "../../../lib/settings";
import { getJson } from "../../../lib/fetchRetry";
import { asDoc } from "../../../lib/repertoire";
import { markTrainingDay } from "../../../lib/repertoireSync";
import { sound } from "../../../lib/sound";
import type { PieceCode } from "../../../lib/moves";
import { blindQuestions, CLASSICS, FILES, isKnightMove, knightTask, pieceName, piecesOf, randomSquare, type BlindQuestion, type PieceMap } from "../../../lib/vision";

type Mode = "coords" | "blind" | "knight";
const BEST_KEY = "arena.vision.best";
const rand = () => Math.random();
const code = (c: string) => `${c[0]}${c[1]!.toLowerCase()}` as PieceCode;

function useBest(): [Record<Mode, number>, (m: Mode, v: number) => boolean] {
  const [best, setBest] = useState<Record<Mode, number>>({ coords: 0, blind: 0, knight: 0 });
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(BEST_KEY) ?? "{}"); setBest((b) => ({ ...b, ...v })); } catch { /* rien */ } }, []);
  const record = (m: Mode, v: number) => {
    // l'exercice fait compte dans ta série 🔥 (si tu es connecté)
    if (v > 0) void markTrainingDay().catch(() => {});
    const beat = v > (best[m] ?? 0);
    if (beat) {
      const n = { ...best, [m]: v };
      setBest(n);
      try { localStorage.setItem(BEST_KEY, JSON.stringify(n)); } catch { /* rien */ }
    }
    return beat;
  };
  return [best, record];
}

/**
 * Vision : voir l'échiquier dans sa tête, comme les forts joueurs qui calculent sans bouger les pièces. Trois
 * exercices d'une minute : les coordonnées, la position à l'aveugle (tes positions de livre, ou des finales célèbres),
 * les trajets du cavalier.
 */
export default function VisionPage() {
  const [mode, setMode] = useState<Mode | null>(null);
  const [best, record] = useBest();
  const cards: Array<{ m: Mode; icon: string; title: string; text: string; unit: string }> = [
    { m: "coords", icon: "🎯", title: "Coordonnées", text: "Une case s'affiche : touche-la le plus vite possible. 30 secondes, sans les lettres et les chiffres au bord.", unit: "cases" },
    { m: "blind", icon: "🙈", title: "À l'aveugle", text: "Regarde la position, elle disparaît : où est le roi noir ? qu'y a-t-il en f7 ? Avec les positions de tes livres.", unit: "bonnes réponses" },
    { m: "knight", icon: "♞", title: "Trajets du cavalier", text: "Mène le cavalier jusqu'à la case visée par le plus court chemin. 60 secondes.", unit: "trajets" },
  ];
  return (
    <main className="arena-app pb-16">
      <PageHeader title="Vision" active="/progresser" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-3 sm:px-5">
        {!mode ? (
          <>
            <section className="panel relative overflow-hidden p-4 sm:p-5">
              <div className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-neon/15 blur-3xl" />
              <h1 className="font-display text-2xl font-bold sm:text-3xl">👁 Vision</h1>
              <p className="mt-1 max-w-[62ch] text-sm text-muted">Calculer, c&apos;est voir les pièces là où elles ne sont pas encore. Trois exercices d&apos;une minute pour muscler ta vision de l&apos;échiquier : à faire en échauffement, avant une partie ou ta séance du jour.</p>
            </section>
            <section className="grid gap-3 md:grid-cols-3" aria-label="Exercices de vision">
              {cards.map((c) => (
                <button key={c.m} type="button" onClick={() => setMode(c.m)} className="panel flex flex-col gap-2 p-4 text-left transition hover:border-neon/50">
                  <span className="font-display text-lg font-semibold"><span aria-hidden className="mr-1.5">{c.icon}</span>{c.title}</span>
                  <span className="text-sm text-muted">{c.text}</span>
                  <span className="mt-auto flex items-center justify-between pt-1 text-sm"><span className="text-muted">{best[c.m] ? <>Record : <b className="text-gold">{best[c.m]}</b> {c.unit}</> : "Pas encore de record"}</span><span className="font-semibold text-neon">Jouer →</span></span>
                </button>
              ))}
            </section>
            <a href="/progresser" className="text-sm text-muted hover:text-text">← Progresser</a>
          </>
        ) : mode === "coords" ? <Coords best={best.coords} onEnd={(s) => record("coords", s)} onExit={() => setMode(null)} />
          : mode === "blind" ? <Blind best={best.blind} onEnd={(s) => record("blind", s)} onExit={() => setMode(null)} />
          : <Knight best={best.knight} onEnd={(s) => record("knight", s)} onExit={() => setMode(null)} />}
      </div>
    </main>
  );
}

/** Un échiquier sans coordonnées : on touche des cases. */
function VBoard({ orientation, pieces, onSquare, marks = {}, label }: { orientation: "w" | "b"; pieces?: PieceMap | null; onSquare?: (sq: string) => void; marks?: Record<string, string>; label: string }) {
  const [s] = useSettings();
  const vars = boardVars(s.boardTheme, s.palette ?? "neon") as CSSProperties;
  const order = useMemo(() => {
    const rows = orientation === "w" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    const cols = orientation === "w" ? [...FILES] : [...FILES].reverse();
    return rows.flatMap((r) => cols.map((f) => `${f}${r}`));
  }, [orientation]);
  return (
    <div className="arena-board" style={vars} role="grid" aria-label={label}>
      <PieceDefs />
      <div className="grid size-full grid-cols-8 grid-rows-8">
        {order.map((sq) => {
          const f = FILES.indexOf(sq[0]!), r = Number(sq[1]);
          const dark = (f + r) % 2 === 0;
          const p = pieces?.[sq];
          return (
            <button key={sq} type="button" onClick={() => onSquare?.(sq)} aria-label={sq} disabled={!onSquare}
              className="relative" style={{ background: dark ? "var(--sq-dark)" : "var(--sq-light)" }}>
              {marks[sq] && <span className="absolute inset-0" style={{ background: marks[sq] }} />}
              {p && <span className="absolute inset-[6%]"><PieceSvg code={code(p)} set={s.pieceSet} /></span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Frame({ title, onExit, score, timer, children, side }: { title: string; onExit: () => void; score: ReactNode; timer?: number | null; children: ReactNode; side: ReactNode }) {
  return (
    <section className="panel flex flex-col gap-3 p-3 sm:p-4" aria-label={title}>
      <div className="flex items-center gap-3">
        <button type="button" onClick={onExit} className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-text">← Vision</button>
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        <span className="ml-auto flex items-center gap-3 text-sm">{score}{timer !== undefined && timer !== null && <span className={`tabular rounded-lg px-2 py-0.5 font-bold ${timer <= 5 ? "bg-danger/15 text-danger" : "bg-surface-2"}`}>⏱ {timer}s</span>}</span>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,560px)_1fr]">
        <div className="mx-auto w-full max-w-[min(100%,calc(100dvh_-_220px))] lg:max-w-none">{children}</div>
        <div className="flex flex-col gap-3">{side}</div>
      </div>
    </section>
  );
}

function useCountdown(seconds: number, running: boolean, onEnd: () => void) {
  const [left, setLeft] = useState(seconds);
  const end = useRef(onEnd); end.current = onEnd;
  useEffect(() => { if (!running) return; setLeft(seconds); const t0 = Date.now(); const id = setInterval(() => { const l = seconds - Math.floor((Date.now() - t0) / 1000); setLeft(Math.max(0, l)); if (l <= 0) { clearInterval(id); end.current(); } }, 200); return () => clearInterval(id); }, [running, seconds]);
  return left;
}

function EndCard({ score, unit, best, beat, onAgain, extra }: { score: number; unit: string; best: number; beat: boolean; onAgain: () => void; extra?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-gold/40 bg-gold/10 p-4">
      <p className="font-display text-2xl font-bold">{score} {unit}</p>
      <p className="text-sm">{beat ? <b className="text-gold">🏆 Nouveau record !</b> : best ? <>Record : <b>{best}</b></> : null}</p>
      {extra}
      <button type="button" onClick={onAgain} className="neon-btn self-start rounded-xl px-5 py-2 font-semibold">Rejouer ▶</button>
    </div>
  );
}

function Coords({ best, onEnd, onExit }: { best: number; onEnd: (s: number) => boolean; onExit: () => void }) {
  const [side, setSide] = useState<"w" | "b" | "x">("w");
  const [orient, setOrient] = useState<"w" | "b">("w");
  const [running, setRunning] = useState(false);
  const [target, setTarget] = useState("e4");
  const [score, setScore] = useState(0);
  const [miss, setMiss] = useState(0);
  const [flash, setFlash] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ beat: boolean } | null>(null);
  const scoreRef = useRef(0); scoreRef.current = score;
  const left = useCountdown(30, running, () => { setRunning(false); setDone({ beat: onEnd(scoreRef.current) }); sound.play("right"); });
  const start = () => { setScore(0); setMiss(0); setDone(null); setFlash({}); setOrient(side === "x" ? (rand() < 0.5 ? "w" : "b") : side); setTarget(randomSquare(rand)); setRunning(true); };
  const hit = (sq: string) => {
    if (!running) return;
    if (sq === target) { setScore((s) => s + 1); setFlash({ [sq]: "rgba(34,197,94,.55)" }); sound.play("move"); setTarget(randomSquare(rand, target)); }
    else { setMiss((m) => m + 1); setFlash({ [sq]: "rgba(239,68,68,.55)", [target]: "rgba(234,179,8,.45)" }); sound.play("wrong"); }
  };
  return (
    <Frame title="🎯 Coordonnées" onExit={onExit} timer={running ? left : null} score={<span><b className="text-win">{score}</b>{miss ? <span className="text-danger"> · {miss} ✗</span> : null}</span>}
      side={<>
        {running ? <p className="text-center font-display text-7xl font-bold tracking-tight text-neon" aria-live="assertive">{target}</p>
          : done ? <EndCard score={score} unit={`case${score > 1 ? "s" : ""}`} best={best} beat={done.beat} onAgain={start} extra={miss ? <p className="text-sm text-muted">{miss} erreur{miss > 1 ? "s" : ""}</p> : null} />
          : <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">Une case s&apos;affiche ici : touche-la sur l&apos;échiquier. Les bons joueurs voient « f7 » sans chercher.</p>
            <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">Vu des</span>
              {([["w", "Blancs"], ["b", "Noirs"], ["x", "deux"]] as const).map(([v, l]) => <button key={v} type="button" onClick={() => setSide(v)} className={`rounded-lg px-2.5 py-1 font-semibold ${side === v ? "bg-neon/20 text-neon" : "border border-line text-muted"}`}>{l}</button>)}</div>
            <button type="button" onClick={start} className="neon-btn self-start rounded-xl px-5 py-2.5 font-semibold">Go ▶</button>
          </div>}
      </>}>
      <VBoard orientation={orient} onSquare={running ? hit : undefined} marks={flash} label="Échiquier des coordonnées" />
    </Frame>
  );
}

const ROUND = 3;
function Blind({ best, onEnd, onExit }: { best: number; onEnd: (s: number) => boolean; onExit: () => void }) {
  const [pool, setPool] = useState<Array<{ name: string; fen: string }>>(CLASSICS);
  const [fromBooks, setFromBooks] = useState(false);
  useEffect(() => {
    void getJson<{ data: unknown }>("/api/repertoire").then((r) => {
      if (!r.ok) return;
      const doc = asDoc(r.data.data);
      const ds = Object.values(doc.diagrams ?? {}).filter((d) => { const n = Object.keys(piecesOf(d.fen)).length; return n >= 4 && n <= 10; });
      if (ds.length >= 6) { setPool(ds.map((d) => ({ name: [d.label?.split(" · ")[0], d.page ? `p. ${d.page}` : ""].filter(Boolean).join(" · ") || "Ton livre", fen: d.fen }))); setFromBooks(true); }
    });
  }, []);
  const [round, setRound] = useState<{ n: number; pos: { name: string; fen: string }; qs: BlindQuestion[]; qi: number; phase: "look" | "ask" | "reveal"; score: number; total: number; marks: Record<string, string> } | null>(null);
  const [done, setDone] = useState<{ score: number; total: number; beat: boolean } | null>(null);
  const [orient] = useState<"w" | "b">("w");
  const newPos = (n: number, score: number, total: number) => {
    const pos = pool[Math.floor(rand() * pool.length)]!;
    setRound({ n, pos, qs: blindQuestions(piecesOf(pos.fen), rand, 5), qi: 0, phase: "look", score, total, marks: {} });
  };
  const start = () => { setDone(null); newPos(1, 0, 0); };
  const left = useCountdown(8, round?.phase === "look", () => setRound((r) => (r && r.phase === "look" ? { ...r, phase: "ask" } : r)));
  const pieces = round ? piecesOf(round.pos.fen) : null;
  const q = round?.phase === "ask" ? round.qs[round.qi] : undefined;
  const answer = (ok: boolean, mark: Record<string, string>) => {
    if (!round) return;
    sound.play(ok ? "right" : "wrong");
    const qi = round.qi + 1;
    const next = { ...round, score: round.score + (ok ? 1 : 0), total: round.total + 1, marks: { ...round.marks, ...mark } };
    setRound(qi >= round.qs.length ? { ...next, phase: "reveal" } : { ...next, qi });
  };
  const onSquare = (sq: string) => {
    if (!q || q.kind !== "where") return;
    const ok = sq === q.answer;
    answer(ok, ok ? { [sq]: "rgba(34,197,94,.5)" } : { [sq]: "rgba(239,68,68,.5)", [q.answer]: "rgba(34,197,94,.5)" });
  };
  const nextPos = () => {
    if (!round) return;
    if (round.n >= ROUND) { setDone({ score: round.score, total: round.total, beat: onEnd(round.score) }); setRound(null); return; }
    newPos(round.n + 1, round.score, round.total);
  };
  return (
    <Frame title="🙈 À l'aveugle" onExit={onExit} timer={round?.phase === "look" ? left : null}
      score={round ? <span><b className="text-win">{round.score}</b><span className="text-muted">/{round.total} · position {round.n}/{ROUND}</span></span> : null}
      side={<>
        {!round && !done && <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">Une position s&apos;affiche 8 secondes, puis les pièces disparaissent : 5 questions sur ce que tu as vu. {fromBooks ? "Les positions viennent de tes livres." : "Des finales célèbres (Lucena, Philidor, Réti…) ; avec un livre dans « Mes livres », ce seront les tiennes."}</p>
          <button type="button" onClick={start} className="neon-btn self-start rounded-xl px-5 py-2.5 font-semibold">Go ▶</button>
        </div>}
        {done && <EndCard score={done.score} unit={`bonne${done.score > 1 ? "s" : ""} réponse${done.score > 1 ? "s" : ""} sur ${done.total}`} best={best} beat={done.beat} onAgain={start} />}
        {round?.phase === "look" && <div className="flex flex-col gap-2"><p className="font-display text-lg font-semibold">Mémorise la position</p><p className="text-sm text-muted">{round.pos.name} · {round.pos.fen.split(" ")[1] === "b" ? "les Noirs jouent" : "les Blancs jouent"}</p>
          <button type="button" onClick={() => setRound({ ...round, phase: "ask" })} className="self-start rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:border-neon/50">J&apos;ai mémorisé ▶</button></div>}
        {q && <div className="flex flex-col gap-3" aria-live="polite">
          <p className="text-xs text-muted">Question {round!.qi + 1} sur {round!.qs.length}</p>
          {q.kind === "where" ? <p className="font-display text-xl font-semibold">Où est {pieceName(q.code)} ? <span className="block text-sm font-normal text-muted">Touche sa case.</span></p>
            : <>
              <p className="font-display text-xl font-semibold">Qu&apos;y a-t-il en <span className="text-neon">{q.square}</span> ?</p>
              <div className="grid grid-cols-2 gap-2">
                {q.options.map((o) => <button key={o ?? "vide"} type="button" onClick={() => answer(o === q.answer, o === q.answer ? { [q.square]: "rgba(34,197,94,.5)" } : { [q.square]: "rgba(239,68,68,.5)" })}
                  className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-left text-sm hover:border-neon/50">
                  {o ? <PieceIcon code={o} /> : <span className="grid size-7 place-items-center text-muted">∅</span>}
                  <span>{o ? pieceName(o) : "rien (case vide)"}</span>
                </button>)}
              </div>
            </>}
        </div>}
        {round?.phase === "reveal" && <div className="flex flex-col gap-2"><p className="font-display text-lg font-semibold">La position, et tes réponses</p><p className="text-sm text-muted">Vert : juste. Rouge : ta réponse fausse.</p>
          <button type="button" onClick={nextPos} className="neon-btn self-start rounded-xl px-5 py-2 font-semibold">{round.n >= ROUND ? "Résultat ▶" : "Position suivante ▶"}</button></div>}
      </>}>
      <VBoard orientation={orient} pieces={round && round.phase !== "ask" ? pieces : null} onSquare={q?.kind === "where" ? onSquare : undefined} marks={round?.marks} label="Échiquier à l'aveugle" />
    </Frame>
  );
}

/** une pièce dessinée seule (pour les choix de réponse), aux couleurs de ton échiquier */
function PieceIcon({ code: c }: { code: string }) {
  const [s] = useSettings();
  return <span className="block size-7 shrink-0" style={boardVars(s.boardTheme, s.palette ?? "neon") as CSSProperties}><PieceDefs /><PieceSvg code={code(c)} set={s.pieceSet} /></span>;
}

function Knight({ best, onEnd, onExit }: { best: number; onEnd: (s: number) => boolean; onExit: () => void }) {
  const [running, setRunning] = useState(false);
  const [task, setTask] = useState(() => knightTask(rand));
  const [path, setPath] = useState<string[]>([]);
  const [score, setScore] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [done, setDone] = useState<{ beat: boolean } | null>(null);
  const scoreRef = useRef(0); scoreRef.current = score;
  const left = useCountdown(60, running, () => { setRunning(false); setDone({ beat: onEnd(scoreRef.current) }); sound.play("right"); });
  const at = path.at(-1) ?? task.from;
  const start = () => { setScore(0); setDone(null); setNote(null); setTask(knightTask(rand)); setPath([]); setRunning(true); };
  const click = (sq: string) => {
    if (!running) return;
    if (!isKnightMove(at, sq)) { sound.play("wrong"); setNote("Ce n'est pas un saut de cavalier."); return; }
    const p = [...path, sq];
    sound.play("move");
    if (sq === task.to) {
      if (p.length === task.min) { setScore((s) => s + 1); setNote(`✓ En ${task.min} sauts, le plus court.`); }
      else setNote(`Arrivé en ${p.length} sauts ; le plus court en faisait ${task.min}.`);
      setTask(knightTask(rand)); setPath([]);
      return;
    }
    if (p.length >= task.min) { setNote(`Trop long : il fallait y être en ${task.min}. On recommence ce trajet.`); setPath([]); return; }
    setNote(null); setPath(p);
  };
  const marks: Record<string, string> = { [task.to]: "rgba(234,179,8,.55)" };
  for (const s of path.slice(0, -1)) marks[s] = "rgba(56,189,248,.35)";
  return (
    <Frame title="♞ Trajets du cavalier" onExit={onExit} timer={running ? left : null} score={<b className="text-win">{score}</b>}
      side={<>
        {running ? <div className="flex flex-col gap-2" aria-live="polite">
          <p className="font-display text-xl font-semibold">De <span className="text-neon">{task.from}</span> à <span className="text-gold">{task.to}</span> en <b>{task.min}</b> sauts</p>
          <p className="text-sm text-muted">Touche les cases du trajet, une par une.</p>
          {note && <p className={`text-sm ${note.startsWith("✓") ? "text-win" : "text-gold"}`}>{note}</p>}
        </div> : done ? <EndCard score={score} unit={`trajet${score > 1 ? "s" : ""}`} best={best} beat={done.beat} onAgain={start} />
          : <div className="flex flex-col gap-3"><p className="text-sm text-muted">Le cavalier est la pièce la plus dure à visualiser. Trouve le chemin le plus court vers la case dorée, le plus de fois possible en 60 secondes.</p>
            <button type="button" onClick={start} className="neon-btn self-start rounded-xl px-5 py-2.5 font-semibold">Go ▶</button></div>}
      </>}>
      <VBoard orientation="w" pieces={{ [at]: "wN" }} onSquare={running ? click : undefined} marks={marks} label="Échiquier du cavalier" />
    </Frame>
  );
}
