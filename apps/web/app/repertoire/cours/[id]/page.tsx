"use client";
import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import type { Color } from "@chessarena/shared";
import { PageHeader } from "../../../../components/PageHeader";
import { GameBoard } from "../../../../components/GameBoard";
import { LineDrill } from "../../../../components/LineDrill";
import { MasterTable } from "../../../../components/MasterTable";
import { useSettings } from "../../../../lib/settings";
import { asDoc, emptyDoc, type RepertoireDoc } from "../../../../lib/repertoire";
import { loadMasterMeta, masterMoves, type MasterMeta, type MasterMove } from "../../../../lib/masterDb";
import { chapters, courseLines, fenAfter, frSan, moveNumber, nodeAt, sansAt, SYMBOL_TEXT, type Course, type CourseNode } from "../../../../lib/course";

/**
 * Cours de répertoire « comme un livre » : l'arbre complet des variantes avec les signes et les commentaires du coach,
 * l'échiquier qui suit (flèches ← → pour avancer et reculer, ↑ ↓ pour passer d'une variante à l'autre), les plans,
 * et toutes les variantes à rejouer de mémoire (répétition espacée).
 */
type Tab = "cours" | "plans" | "rejouer";

export default function CoursePage() {
  return <Suspense fallback={null}><CourseView /></Suspense>;
}

function CourseView() {
  const { id } = useParams<{ id: string }>();
  const [course, setCourse] = useState<Course | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("cours");
  const [path, setPath] = useState<number[]>([]);
  const [chapter, setChapter] = useState<number[] | null>(null);
  const [settings] = useSettings();
  const [meta, setMeta] = useState<MasterMeta | null>(null);
  const [masters, setMasters] = useState<MasterMove[]>([]);
  const [doc, setDoc] = useState<RepertoireDoc>(emptyDoc);
  const [drillOn, setDrillOn] = useState(false);
  const [drillChapter, setDrillChapter] = useState<string>("all");
  const dirty = useRef(false);

  useEffect(() => { fetch(`/courses/${id}.json`).then((r) => (r.ok ? r.json() : null)).then(setCourse).catch(() => setCourse(null)); }, [id]);
  useEffect(() => { void loadMasterMeta().then(setMeta); }, []);
  useEffect(() => { fetch("/api/repertoire", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setDoc(asDoc(d.data)); }).catch(() => {}); }, []);
  const update = useCallback((f: (d: RepertoireDoc) => RepertoireDoc) => { dirty.current = true; setDoc(f); }, []);
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => { dirty.current = false; void fetch("/api/repertoire", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: doc }) }).catch(() => {}); }, 800);
    return () => clearTimeout(t);
  }, [doc]);

  const sans = useMemo(() => (course ? sansAt(course.tree, path) : []), [course, path]);
  const { fen, lastUci } = useMemo(() => fenAfter(sans), [sans]);
  const node = course ? nodeAt(course.tree, path) : null;
  useEffect(() => { let off = false; void masterMoves(fen).then((m) => { if (!off) setMasters(m); }); return () => { off = true; }; }, [fen]);

  // clavier : ← → dans la ligne, ↑ ↓ d'une variante à l'autre (au dernier embranchement)
  useEffect(() => {
    if (!course || tab !== "cours") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      setPath((p) => {
        if (e.key === "ArrowLeft") return p.slice(0, -1);
        if (e.key === "ArrowRight") return nodeAt(course.tree, p)?.k?.length ? [...p, 0] : p;
        for (let d = p.length; d >= 1; d--) {
          const parent = nodeAt(course.tree, p.slice(0, d - 1));
          const n = parent?.k?.length ?? 0;
          if (n > 1) { const i = (p[d - 1]! + (e.key === "ArrowDown" ? 1 : n - 1)) % n; return [...p.slice(0, d - 1), i]; }
        }
        return p;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [course, tab]);

  // le coup courant reste visible dans le texte
  useEffect(() => { document.querySelector("[data-current=true]")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [path]);

  const lines = useMemo(() => (course ? courseLines(course) : []), [course]);
  const chaps = useMemo(() => (course ? chapters(course) : []), [course]);
  const drillLines = useMemo(() => {
    const chosen = drillChapter === "all" ? lines : lines.filter((l) => { const c = chaps.find((x) => x.title === drillChapter); return c && c.path.every((v, i) => l.path[i] === v); });
    return chosen.map((l) => ({ key: l.key, rep: course?.id ?? "", name: l.name, moves: l.moves, note: l.note }));
  }, [lines, chaps, drillChapter, course]);

  if (course === undefined) return <main className="arena-app"><PageHeader title="Cours" active="/repertoire" /><p className="p-6 text-sm text-muted">Chargement du cours…</p></main>;
  if (!course) return <main className="arena-app"><PageHeader title="Cours" active="/repertoire" /><p className="p-6 text-sm text-muted">Ce cours n'existe pas.</p></main>;
  const side: Color = course.side;
  const rootPath = chapter ?? [];
  const shown = nodeAt(course.tree, rootPath)!;
  const learned = lines.filter((l) => doc.drills?.[l.key]?.streak).length;

  return (
    <main className="arena-app pb-16">
      <PageHeader title={course.title} active="/repertoire" />
      <div className="mx-auto max-w-[1280px] px-3 sm:px-5">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <p className="max-w-3xl text-sm text-muted">{course.intro}</p>
          <p className="text-xs text-muted">{lines.length} variantes · {learned} apprises</p>
        </div>
        <div className="mb-3 flex gap-1 overflow-x-auto rounded-xl bg-surface-2 p-1" role="tablist" aria-label="Rubriques du cours">
          {([["cours", "Le cours"], ["plans", "Plans et idées"], ["rejouer", `Rejouer les variantes (${lines.length})`]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setDrillOn(false); }}
              className={`flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold ${tab === k ? "bg-ink text-text ring-1 ring-neon/40" : "text-muted hover:text-text"}`}>{l}</button>
          ))}
        </div>

        {tab === "cours" && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] lg:items-start">
            <div className="min-w-0 max-lg:sticky max-lg:top-0 max-lg:z-30 max-lg:-mx-3 max-lg:border-b max-lg:border-line max-lg:bg-ink max-lg:px-3 max-lg:pb-2 lg:sticky lg:top-3">
              <section className="mx-auto flex w-full flex-col gap-2 max-w-[min(100%,40dvh)] sm:max-w-[min(100%,52dvh)] lg:max-w-[min(100%,calc(100dvh_-_150px))]">
                <GameBoard fen={fen} serverFen={fen} orientation={side} myColor={side} interactive={false} myTurn={false}
                  lastMove={lastUci} premoves={[]} theme={settings.boardTheme} pieceSet={settings.pieceSet} palette={settings.palette} coordinates={settings.coordinates}
                  autoQueen onMove={() => false} onCancelPremoves={() => {}} arrows={[]} />
                <div className="grid grid-cols-4 gap-1.5">
                  <NavBtn label="Début" onClick={() => setPath(rootPath)}>⏮</NavBtn>
                  <NavBtn label="Coup précédent" onClick={() => setPath((p) => p.slice(0, -1))}>◀</NavBtn>
                  <NavBtn label="Coup suivant" onClick={() => setPath((p) => (nodeAt(course.tree, p)?.k?.length ? [...p, 0] : p))}>▶</NavBtn>
                  <NavBtn label="Fin de la variante" onClick={() => setPath((p) => { let q = [...p]; while (nodeAt(course.tree, q)?.k?.length) q = [...q, 0]; return q; })}>⏭</NavBtn>
                </div>
                <p className="hidden text-center text-xs text-muted lg:block">Clavier : ← → pour avancer ou reculer · ↑ ↓ pour changer de variante</p>
              </section>
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Chapitres">
                <Chip on={!chapter} onClick={() => { setChapter(null); setPath([]); }}>Tout le cours</Chip>
                {chaps.map((c) => <Chip key={c.title} on={chapter?.join() === c.path.join()} onClick={() => { setChapter(c.path); setPath(c.path); }}>{c.title} <span className="font-normal opacity-70">{c.lines}</span></Chip>)}
              </div>
              {node && (node.c || node.s) && (
                <div className="panel p-3 text-sm">
                  <p className="font-semibold">{sans.length ? `${moveNumber(sans.length - 1, true)}${frSan(node.m)}${node.n ?? ""}` : "Position de départ"} {node.s && <span className="ml-1 text-gold" title={SYMBOL_TEXT[node.s]}>{node.s}</span>}</p>
                  {node.c && <p className="mt-1 font-serif text-[15px] leading-relaxed">{node.c}</p>}
                </div>
              )}
              <section className="panel max-h-[70dvh] overflow-y-auto p-3 font-serif text-[15px] leading-relaxed lg:max-h-[calc(100dvh_-_260px)]" aria-label="Texte du cours">
                {rootPath.length > 0 && <p className="mb-2 text-sm text-muted">{sansAt(course.tree, rootPath).map((s, i) => `${moveNumber(i, i === 0)}${frSan(s)}`).join(" ")}</p>}
                <Block n={shown} path={rootPath} current={path} onPick={setPath} depth={0} />
              </section>
              {meta && masters.length > 0 && (
                <details className="panel p-3 text-sm">
                  <summary className="cursor-pointer font-semibold">Ce que jouent les maîtres dans cette position</summary>
                  <div className="mt-2"><MasterTable meta={meta} moves={masters} side={side} highlight={new Set((node?.k ?? []).map((k) => k.m))} onPlay={(uci) => {
                    const i = (node?.k ?? []).findIndex((k) => { try { const f = fenAfter([...sans, k.m]); return f.lastUci === uci; } catch { return false; } });
                    if (i >= 0) setPath((p) => [...p, i]);
                  }} /></div>
                </details>
              )}
            </div>
          </div>
        )}

        {tab === "plans" && (
          <div className="grid gap-3 md:grid-cols-2">
            <section className="panel p-4 md:col-span-2">
              <h2 className="font-display text-lg font-semibold">Les idées à retenir</h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">{course.ideas.map((x) => <li key={x}>{x}</li>)}</ul>
            </section>
            {course.plans.map((p) => (
              <section key={p.title} className="panel p-4">
                <h3 className="font-display text-base font-semibold">{p.title}</h3>
                {p.line && <p className="mt-1 text-xs text-muted">{p.line}</p>}
                <p className="mt-2 font-serif text-[15px] leading-relaxed">{p.text}</p>
              </section>
            ))}
          </div>
        )}

        {tab === "rejouer" && !drillOn && (
          <section className="panel flex flex-col gap-3 p-4">
            <h2 className="font-display text-lg font-semibold">Rejouer les variantes</h2>
            <p className="text-sm text-muted">L'échiquier joue les coups adverses ; tu joues les tiens de mémoire. Une ligne nouvelle se lit d'abord une fois. Les lignes sans faute reviennent plus tard (répétition espacée), les autres dès demain.</p>
            <div className="flex flex-wrap gap-1.5">
              <Chip on={drillChapter === "all"} onClick={() => setDrillChapter("all")}>Tout ({lines.length})</Chip>
              {chaps.map((c) => <Chip key={c.title} on={drillChapter === c.title} onClick={() => setDrillChapter(c.title)}>{c.title} ({c.lines})</Chip>)}
            </div>
            <button type="button" onClick={() => setDrillOn(true)} className="neon-btn self-start rounded-lg px-4 py-2 text-sm font-semibold">Commencer ({drillLines.length} variantes)</button>
          </section>
        )}
        {tab === "rejouer" && drillOn && <LineDrill key={drillChapter} lines={drillLines} color={side} doc={doc} update={update} onDone={() => setDrillOn(false)} fmt={frSan} />}

        <p className="mt-6 text-xs text-muted">{course.source}</p>
      </div>
    </main>
  );
}

function NavBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} onClick={onClick} className="rounded-lg bg-surface-2 py-2 text-muted hover:text-text">{children}</button>;
}
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted hover:text-text"}`}>{children}</button>;
}

/**
 * Une variante : les coups s'enchaînent sur une ligne tant qu'il n'y a qu'une suite ; à un embranchement, la ligne
 * principale continue et les autres suites s'ouvrent en dessous, en retrait, comme dans un livre.
 */
function Block({ n, path, current, onPick, depth }: { n: CourseNode; path: number[]; current: number[]; onPick: (p: number[]) => void; depth: number }) {
  const items: Array<{ node: CourseNode; path: number[] }> = [];
  let cur = n, p = path;
  if (path.length) items.push({ node: cur, path: p });
  while (cur.k?.length === 1) { cur = cur.k[0]!; p = [...p, 0]; items.push({ node: cur, path: p }); }
  const kids = cur.k ?? [];
  const isCur = (q: number[]) => q.length === current.length && q.every((v, i) => v === current[i]);
  return (
    <div className={depth ? "mt-1 border-l border-line/70 pl-3" : ""}>
      {items.length > 0 && (
        <p>
          {items.map((it, i) => (
            <Fragment key={it.path.join(".")}>
              {it.node.t && <span className="mr-1 font-sans text-xs font-bold uppercase tracking-wide text-neon">{it.node.t}</span>}
              <button type="button" data-current={isCur(it.path)} onClick={() => onPick(it.path)}
                className={`rounded px-0.5 font-sans text-[14px] font-semibold ${isCur(it.path) ? "bg-neon/20 text-neon" : "hover:bg-surface-2"}`}>
                {moveNumber(it.path.length - 1, i === 0 || !!items[i - 1]?.node.c || !!it.node.t)}{frSan(it.node.m)}{it.node.n ?? ""}
              </button>
              {it.node.s && <span className="ml-0.5 font-sans text-[13px] text-gold" title={SYMBOL_TEXT[it.node.s]}>{it.node.s}</span>}
              {it.node.c && <span className="text-muted"> {it.node.c}</span>}
              {it.node.x && <button type="button" onClick={() => onPick(it.node.x!)} className="ml-1 font-sans text-xs font-semibold text-neon hover:underline">voir →</button>}{" "}
            </Fragment>
          ))}
        </p>
      )}
      {kids.length > 1 && (
        <div className="mt-1 flex flex-col gap-1">
          {kids.map((k, i) => <Block key={i} n={k} path={[...p, i]} current={current} onPick={onPick} depth={depth + (items.length || depth ? 1 : 0)} />)}
        </div>
      )}
    </div>
  );
}
