"use client";
import { useEffect, useMemo, useState } from "react";
import { Chess } from "chess.js";
import type { Color } from "@chessarena/shared";
import { GameBoard } from "./GameBoard";
import { useSettings } from "../lib/settings";
import { baseGameMoves } from "../lib/masterDb";
import { frSan, moveNumber, type CourseLine } from "../lib/course";

/** Parties modèles d'un cours (public/courses/<id>.models.json, calculé par scripts/prep/course-models.mjs). */
export interface CourseModels {
  v: 1;
  /** id → [Blancs, Noirs, Elo blanc, Elo noir, année, résultat, tournoi, demi-coups] */
  games: Record<string, [string, string, number, number, number, string, string, number]>;
  /** coups de la variante → [id, demi-coup où la partie quitte la ligne, poussées de pions de notre camp, atouts gagnés] */
  lines: Record<string, Array<[number, number, string[], string[]]>>;
}
type Pick = { id: number; at: number; keys: string[]; gains: string[]; line: CourseLine };

const loaded = new Map<string, Promise<CourseModels | null>>();
export function loadModels(id: string): Promise<CourseModels | null> {
  if (!loaded.has(id)) loaded.set(id, fetch(`/courses/${id}.models.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return loaded.get(id)!;
}
const keyFr = (k: string) => k.replace(/^(\d+)(\.\.\.|\.)(.+)$/, (_, n, d, san) => `${n}${d === "..." ? "…" : "."}${frSan(san)}`);
const res = (r: string) => (r === "1/2-1/2" ? "½-½" : r);
const name = (n: string) => n.replace(/,\s*([A-Z])[a-z.]*.*$/, (_, i) => ` ${i}.`).trim();

/**
 * « Parties modèles » : pour chaque variante du cours, des parties de forts joueurs qui la suivent le plus loin et que
 * notre camp gagne (ou tient après un vrai combat). On les rejoue à partir du moment où elles quittent la ligne : c'est
 * là que commence le plan.
 */
export function ModelGames({ courseId, lines, chapters, side, focus, header }: {
  courseId: string; lines: readonly CourseLine[]; chapters: ReadonlyArray<{ title: string; path: number[] }>; side: Color;
  /** affiché au-dessus de la liste (pas pendant qu'on rejoue une partie) */
  header?: React.ReactNode;
  /** une variante à montrer en premier (venue de la lecture du cours) */
  focus?: string | null;
}) {
  const [models, setModels] = useState<CourseModels | null | undefined>(undefined);
  useEffect(() => { void loadModels(courseId).then(setModels); }, [courseId]);
  const [chapter, setChapter] = useState<string>("all");
  const [shown, setShown] = useState(12);
  const [open, setOpen] = useState<Pick | null>(null);

  const all = useMemo(() => {
    if (!models) return [];
    const seen = new Set<number>();
    const out: Pick[] = [];
    // la variante demandée d'abord, puis l'ordre du cours ; une partie n'apparaît qu'une fois (à sa variante la plus longue)
    const ordered = focus ? [...lines].sort((a, b) => Number(b.moves === focus) - Number(a.moves === focus)) : lines;
    for (const line of ordered) for (const [id, at, keys, gains] of models.lines[line.moves] ?? []) {
      if (seen.has(id)) continue;
      seen.add(id); out.push({ id, at, keys, gains, line });
    }
    return out;
  }, [models, lines, focus]);
  const list = useMemo(() => {
    if (chapter === "all") return all;
    const c = chapters.find((x) => x.title === chapter);
    return c ? all.filter((p) => c.path.every((v, i) => p.line.path[i] === v)) : all;
  }, [all, chapter, chapters]);
  useEffect(() => { setShown(12); }, [chapter]);
  useEffect(() => { if (focus && all[0]?.line.moves === focus) setOpen(all[0]); }, [focus, all]);

  if (models === undefined) return <>{header}<p className="panel p-4 text-sm text-muted">Chargement des parties modèles…</p></>;
  if (!models || !all.length) return <>{header}</>;
  if (open) return <ModelViewer pick={open} models={models} side={side} onBack={() => setOpen(null)} />;

  const counts = new Map(chapters.map((c) => [c.title, all.filter((p) => c.path.every((v, i) => p.line.path[i] === v)).length]));
  return (
    <section className="flex flex-col gap-3">
      {header}
      <div className="panel p-4">
        <h2 className="font-display text-xl font-semibold">Parties modèles</h2>
        <p className="mt-1 text-sm text-muted">Des parties de forts joueurs qui suivent tes variantes le plus loin, gagnées par les {side === "w" ? "Blancs" : "Noirs"} (ou tenues après un vrai combat). Rejoue-les à partir du moment où elles quittent ta ligne : c&apos;est là que le plan commence. {all.length} parties.</p>
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Chapitres">
          <ChipBtn on={chapter === "all"} onClick={() => setChapter("all")}>Tout ({all.length})</ChipBtn>
          {chapters.filter((c) => counts.get(c.title)).map((c) => <ChipBtn key={c.title} on={chapter === c.title} onClick={() => setChapter(c.title)}>{c.title} ({counts.get(c.title)})</ChipBtn>)}
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.slice(0, shown).map((p) => {
          const g = models.games[String(p.id)]!;
          const won = g[5] !== "1/2-1/2";
          const hero = side === "w" ? 0 : 1;
          return (
            <button key={p.id} type="button" onClick={() => setOpen(p)} className="panel flex min-w-0 flex-col gap-1.5 p-4 text-left transition hover:border-neon/60">
              <span className="text-xs text-muted">{g[6]}{g[4] ? ` · ${g[4]}` : ""}</span>
              <span className="font-semibold leading-snug"><b className={hero === 0 ? "text-text" : "font-normal text-muted"}>{name(g[0])}</b>{g[2] ? <span className="text-muted"> {g[2]}</span> : null} – <b className={hero === 1 ? "text-text" : "font-normal text-muted"}>{name(g[1])}</b>{g[3] ? <span className="text-muted"> {g[3]}</span> : null} <span className={`tabular ml-1 ${won ? "text-win" : "text-gold"}`}>{res(g[5])}</span></span>
              <span className="text-xs text-muted">Suit ta variante jusqu&apos;au {Math.ceil(p.at / 2)}<sup>e</sup> coup · {p.line.name}</span>
              {p.keys.length > 0 && <span className="text-sm">Le plan : <b>{p.keys.map(keyFr).join(", ")}</b></span>}
              {p.gains.length > 0 && <span className="text-xs text-muted">{p.gains.join(" · ")}</span>}
              <span className="mt-auto pt-1 text-sm font-semibold text-neon">Rejouer la partie →</span>
            </button>
          );
        })}
      </div>
      {list.length > shown && <button type="button" onClick={() => setShown((n) => n + 12)} className="rounded-lg border border-line py-2 text-sm font-semibold text-muted hover:border-neon hover:text-text">Voir {Math.min(12, list.length - shown)} parties de plus ({list.length - shown} restantes)</button>}
      <p className="text-xs text-muted">Parties de la base de maîtres (The Week in Chess, Elo ≥ 2200) : seuls les coups, les joueurs et les résultats sont repris. Le plan est déduit des coups de la partie.</p>
    </section>
  );
}

function ModelViewer({ pick, models, side, onBack }: { pick: Pick; models: CourseModels; side: Color; onBack: () => void }) {
  const [settings] = useSettings();
  const [moves, setMoves] = useState<string[] | null>(null);
  const [ply, setPly] = useState(pick.at);
  const [auto, setAuto] = useState(false);
  useEffect(() => { void baseGameMoves(pick.id).then(setMoves); setPly(pick.at); setAuto(false); }, [pick]);
  const steps = useMemo(() => {
    const out: Array<{ fen: string; uci: string | null }> = [{ fen: new Chess().fen(), uci: null }];
    const c = new Chess();
    for (const s of moves ?? []) { try { const m = c.move(s); out.push({ fen: c.fen(), uci: m.from + m.to }); } catch { break; } }
    return out;
  }, [moves]);
  const last = steps.length - 1;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") { e.preventDefault(); setAuto(false); setPly((p) => Math.max(0, p - 1)); }
      if (e.key === "ArrowRight") { e.preventDefault(); setPly((p) => Math.min(last, p + 1)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last]);
  useEffect(() => {
    if (!auto) return;
    if (ply >= last) { setAuto(false); return; }
    const t = setTimeout(() => setPly((p) => Math.min(last, p + 1)), 1300);
    return () => clearTimeout(t);
  }, [auto, ply, last]);
  useEffect(() => { document.querySelector("[data-model-current=true]")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [ply]);

  const g = models.games[String(pick.id)]!;
  const at = Math.min(ply, last);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-start">
      <div className="min-w-0 max-lg:sticky max-lg:top-0 max-lg:z-30 max-lg:-mx-3 max-lg:border-b max-lg:border-line max-lg:bg-ink max-lg:px-3 max-lg:pb-2 lg:sticky lg:top-3">
        <section className="mx-auto flex w-full flex-col gap-2 max-w-[min(100%,40dvh)] sm:max-w-[min(100%,52dvh)] lg:max-w-[min(100%,max(320px,calc(100dvh_-_240px)))]">
          <GameBoard fen={steps[at]!.fen} serverFen={steps[at]!.fen} orientation={side} myColor={side} interactive={false} myTurn={false}
            lastMove={steps[at]!.uci} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates}
            autoQueen onMove={() => false} onCancelPremoves={() => {}} />
          <div className="grid grid-cols-5 gap-1.5">
            <Nav label="Début" onClick={() => { setAuto(false); setPly(0); }}>⏮</Nav>
            <Nav label="Coup précédent" onClick={() => { setAuto(false); setPly((p) => Math.max(0, p - 1)); }}>◀</Nav>
            <Nav label={auto ? "Pause" : "Lecture automatique"} onClick={() => setAuto((a) => !a)}>{auto ? "⏸" : "▶︎▶︎"}</Nav>
            <Nav label="Coup suivant" onClick={() => setPly((p) => Math.min(last, p + 1))}>▶</Nav>
            <Nav label="Fin de la partie" onClick={() => { setAuto(false); setPly(last); }}>⏭</Nav>
          </div>
          <button type="button" onClick={() => { setAuto(false); setPly(pick.at); }} className="text-xs font-semibold text-neon hover:underline">↺ Revenir à la fin de ta variante</button>
        </section>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <button type="button" onClick={onBack} className="self-start text-sm font-semibold text-muted hover:text-text">← Toutes les parties modèles</button>
        <div className="panel p-4">
          <p className="font-display text-lg font-semibold leading-snug">{g[0]}{g[2] ? <span className="text-muted"> ({g[2]})</span> : null} – {g[1]}{g[3] ? <span className="text-muted"> ({g[3]})</span> : null} <span className="tabular ml-1 text-gold">{res(g[5])}</span></p>
          <p className="text-xs text-muted">{g[6]}{g[4] ? ` · ${g[4]}` : ""}</p>
          <p className="mt-2 text-sm">La partie suit ta variante <b>{pick.line.name}</b> jusqu&apos;au {Math.ceil(pick.at / 2)}<sup>e</sup> coup. Regarde ensuite comment les {side === "w" ? "Blancs" : "Noirs"} mènent la partie.</p>
          {pick.keys.length > 0 && <p className="mt-2 text-sm">Le plan : <b>{pick.keys.map(keyFr).join(", ")}</b>{pick.gains.length ? <span className="text-muted"> — {pick.gains.join(", ")}</span> : null}.</p>}
        </div>
        <section className="panel max-h-[55dvh] overflow-y-auto p-3 font-serif text-[15px] leading-relaxed lg:max-h-[calc(100dvh_-_330px)]" aria-label="Coups de la partie">
          {!moves ? <p className="text-sm text-muted">Chargement de la partie…</p> : (
            <p>
              {moves.slice(0, last).map((m, i) => (
                <span key={i}>
                  {i === pick.at && <span className="mx-1 inline-block rounded bg-neon/15 px-1.5 font-sans text-[11px] font-semibold uppercase tracking-wide text-neon">fin de ta variante</span>}
                  <button type="button" data-model-current={i + 1 === at} onClick={() => { setAuto(false); setPly(i + 1); }}
                    className={`rounded px-0.5 ${i + 1 === at ? "bg-neon/20 font-semibold text-text" : i < pick.at ? "text-muted" : "hover:bg-surface-2"}`}>
                    {i % 2 === 0 ? `${moveNumber(i, true)}` : i === pick.at ? `${moveNumber(i, true)}` : ""}{frSan(m)}
                  </button>{" "}
                </span>
              ))}
              <b className="font-sans text-sm">{res(g[5])}</b>
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function Nav({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded-lg bg-surface-2 py-2 text-muted hover:text-text">{children}</button>;
}
function ChipBtn({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted hover:text-text"}`}>{children}</button>;
}
