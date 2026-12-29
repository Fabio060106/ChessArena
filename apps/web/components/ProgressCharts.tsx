"use client";
import { useState } from "react";
import type { DayLog } from "../lib/repertoire";

const short = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/** Lignes revues chaque jour (sans faute / avec faute), sur les derniers jours ; survol ou toucher pour lire un jour. */
export function ActivityBars({ days }: { days: Array<DayLog & { day: string; active: boolean }> }) {
  const [pick, setPick] = useState<number | null>(null);
  const max = Math.max(4, ...days.map((d) => d.l + d.f + (d.b ?? 0)));
  const sel = pick !== null ? days[pick] : null;
  const total = days.reduce((a, d) => a + d.l, 0);
  const totalB = days.reduce((a, d) => a + (d.b ?? 0), 0);
  return (
    <div>
      <p className="mb-2 h-5 text-xs text-muted" aria-live="polite">
        {sel ? <><b className="text-text">{short(sel.day)}</b> · {sel.l || sel.f ? <>{plural(sel.l, "ligne")}{sel.l ? <>, dont <span className="text-neon">{sel.ok} sans faute</span></> : null}{sel.f ? <> · <span className="text-win">{plural(sel.f, "erreur")} corrigée{sel.f > 1 ? "s" : ""}</span></> : null}{sel.b ? <> · <span className="text-gold">{plural(sel.b, "position")} du livre ({sel.bok ?? 0} juste{(sel.bok ?? 0) > 1 ? "s" : ""})</span></> : null}</> : sel.b ? <span className="text-gold">{plural(sel.b, "position")} du livre ({sel.bok ?? 0} juste{(sel.bok ?? 0) > 1 ? "s" : ""})</span> : sel.active ? "entraînement" : "repos"}</>
          : <>{plural(total, "ligne")} revue{total > 1 ? "s" : ""}{totalB ? `, ${plural(totalB, "position")} du livre` : ""} en {days.length} jours</>}
      </p>
      <div className="flex h-36 items-end gap-[3px]" onMouseLeave={() => setPick(null)}>
        {days.map((d, i) => {
          const miss = d.l - d.ok;
          return (
            <button key={d.day} type="button" aria-label={`${short(d.day)} : ${plural(d.l, "ligne")}, ${d.ok} sans faute`} onMouseEnter={() => setPick(i)} onFocus={() => setPick(i)} onClick={() => setPick(i)}
              className={`group relative flex h-full min-w-0 flex-1 flex-col justify-end rounded-sm ${pick === i ? "bg-surface-2" : ""}`}>
              {(d.b ?? 0) > 0 && <span className="block w-full rounded-t-sm bg-gold/80" style={{ height: `${((d.b ?? 0) / max) * 100}%` }} />}
              {d.f > 0 && <span className={`block w-full bg-win/70 ${d.b ? "" : "rounded-t-sm"}`} style={{ height: `${(d.f / max) * 100}%` }} />}
              {miss > 0 && <span className={`block w-full bg-danger/80 ${d.f ? "" : "rounded-t-sm"}`} style={{ height: `${(miss / max) * 100}%` }} />}
              {d.ok > 0 && <span className={`block w-full bg-neon ${d.f || miss ? "" : "rounded-t-sm"}`} style={{ height: `${(d.ok / max) * 100}%` }} />}
              {!d.l && !d.f && !d.b && <span className={`block h-[3px] w-full rounded-sm ${d.active ? "bg-neon/50" : "bg-line"}`} />}
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted tabular"><span>{short(days[0]!.day)}</span><span>{short(days[Math.floor(days.length / 2)]!.day)}</span><span>aujourd&apos;hui</span></div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-neon" />sans faute</span>
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-danger/80" />avec une faute</span>
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-win/70" />erreurs corrigées</span>
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-gold/80" />positions des livres</span>
      </div>
    </div>
  );
}

/** Lignes à revoir les prochains jours. */
export function ForecastBars({ counts }: { counts: number[] }) {
  const max = Math.max(4, ...counts);
  const label = (i: number) => {
    if (i === 0) return "auj.";
    if (i === 1) return "dem.";
    const d = new Date(); d.setDate(d.getDate() + i);
    return d.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "");
  };
  return (
    <div>
      <div className="flex h-28 items-end gap-2">
        {counts.map((n, i) => (
          <div key={i} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className={`text-xs font-semibold tabular ${i === 0 && n ? "text-neon" : "text-muted"}`}>{n}</span>
            <span className={`block w-full rounded-t ${i === 0 ? "bg-neon" : "bg-neon/35"}`} style={{ height: `${Math.max(3, (n / max) * 100)}%`, minHeight: 3 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-2 text-[11px] text-muted">{counts.map((_, i) => <span key={i} className="min-w-0 flex-1 text-center">{label(i)}</span>)}</div>
    </div>
  );
}

/** Calendrier de régularité : une case par jour (lundi en haut), plus elle est vive, plus tu as travaillé. */
export function Heatmap({ days }: { days: Array<DayLog & { day: string; active: boolean }> }) {
  // on commence un lundi pour que les colonnes soient des semaines
  const first = new Date(`${days[0]!.day}T12:00:00`);
  const pad = (first.getDay() + 6) % 7;
  const cells: Array<(DayLog & { day: string; active: boolean }) | null> = [...new Array<null>(pad).fill(null), ...days];
  const weeks = Math.ceil(cells.length / 7);
  const level = (d: DayLog & { active: boolean }) => { const n = d.l + d.f; return n >= 20 ? 4 : n >= 10 ? 3 : n >= 4 ? 2 : n > 0 || d.active ? 1 : 0; };
  const tone = ["bg-surface-2", "bg-neon/25", "bg-neon/45", "bg-neon/70", "bg-neon"];
  const active = days.filter((d) => d.active).length;
  return (
    <div>
      <div className="grid grid-flow-col gap-[3px]" style={{ gridTemplateRows: "repeat(7, auto)", gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}>
        {Array.from({ length: weeks * 7 }, (_, i) => {
          const d = cells[i];
          return d ? <span key={d.day} title={`${short(d.day)} : ${d.l ? plural(d.l, "ligne") : d.active ? "entraînement" : "repos"}`} className={`aspect-square rounded-[3px] ${tone[level(d)]} ${i === cells.length - 1 ? "ring-1 ring-text/60" : ""}`} /> : <span key={`p${i}`} className="aspect-square" />;
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>{plural(active, "jour")} d&apos;entraînement sur {days.length}</span>
        <span className="flex items-center gap-1">moins {tone.map((t) => <i key={t} className={`size-2.5 rounded-[3px] ${t}`} />)} plus</span>
      </div>
    </div>
  );
}

/** Courbe de progression : lignes vues et lignes maîtrisées, jour après jour. */
export function ProgressCurve({ points }: { points: Array<{ day: string; seen: number; mastered: number }> }) {
  const W = 300, H = 100;
  const max = Math.max(5, ...points.map((p) => p.seen));
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * W : W);
  const y = (v: number) => H - (v / max) * H;
  const path = (k: "seen" | "mastered") => points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(" ");
  const area = (k: "seen" | "mastered") => `${path(k)} L${W},${H} L0,${H} Z`;
  const last = points[points.length - 1]!;
  const firstSeen = points.find((p) => p.seen > 0);
  return (
    <div>
      <div className="relative h-36">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke="var(--color-line)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
          <path d={area("seen")} fill="var(--color-neon)" fillOpacity={0.12} />
          <path d={path("seen")} fill="none" stroke="var(--color-neon)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          <path d={area("mastered")} fill="var(--color-gold)" fillOpacity={0.22} />
          <path d={path("mastered")} fill="none" stroke="var(--color-gold)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="absolute right-0 -translate-y-full rounded bg-ink/80 px-1 text-xs font-bold text-neon tabular" style={{ top: `${(y(last.seen) / H) * 100}%` }}>{last.seen}</span>
        <span className="absolute right-0 rounded bg-ink/80 px-1 text-xs font-bold text-gold tabular" style={{ top: `${(y(last.mastered) / H) * 100}%` }}>{last.mastered}</span>
        <span className="absolute left-0 top-0 text-[11px] text-muted tabular">{max}</span>
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted tabular"><span>{short(points[0]!.day)}</span><span>aujourd&apos;hui</span></div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5"><i className="h-0.5 w-3 bg-neon" />lignes vues</span>
        <span className="flex items-center gap-1.5"><i className="h-0.5 w-3 bg-gold" />lignes maîtrisées (réussies 3 fois de suite)</span>
        {firstSeen && firstSeen !== points[0] && <span>depuis le {short(firstSeen.day)}</span>}
      </div>
    </div>
  );
}
