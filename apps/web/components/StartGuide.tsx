"use client";
import { useCallback, useEffect, useState } from "react";
import type { ClubsResponse, FriendView, GameHistoryItem } from "@chessarena/shared";
import { useSettings, type StartGoal } from "../lib/settings";
import { GOALS, startProgress, type StartFacts } from "../lib/start";
import { IosInstallHelp, useInstall } from "./InstallApp";

export const START_NEW_KEY = "ca.start.new";
let cache: { at: number; facts: StartFacts } | null = null;

/** Ce que le joueur a déjà fait (parties, amis, club, fichiers…), relu au plus toutes les 60 secondes. */
async function loadFacts(force = false): Promise<StartFacts> {
  if (!force && cache && Date.now() - cache.at < 60_000) return cache.facts;
  const get = (u: string) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [h, t, fr, cl, b, rep] = await Promise.all([get("/api/history"), get("/api/my-tournament"), get("/api/friends"), get("/api/clubs"), get("/api/bases"), get("/api/repertoire")]);
  const games = ((h as { games?: GameHistoryItem[] } | null)?.games ?? []).filter((g) => g.outcome !== "aborted");
  const doc = (rep as { data?: { days?: string[]; reminder?: { on?: boolean }; log?: Record<string, { f?: number }> } } | null)?.data ?? null;
  let installed = false;
  try { installed = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true || JSON.parse(localStorage.getItem("ca.install.v1") ?? "{}").installed === true; } catch { /* rien */ }
  const facts: StartFacts = {
    games: games.length,
    tournament: !!(t as { tournament?: unknown } | null)?.tournament || games.some((g) => g.tournamentId),
    friends: ((fr as { friends?: FriendView[] } | null)?.friends ?? []).length,
    clubs: ((cl as ClubsResponse | null)?.mine ?? []).length,
    files: ((b as { data?: { bases?: unknown[] } } | null)?.data?.bases ?? []).length,
    trainedDays: (doc?.days ?? []).length,
    reminder: doc?.reminder?.on === true,
    solved: Object.values(doc?.log ?? {}).reduce((n, l) => n + (l.f ?? 0), 0),
    installed,
  };
  cache = { at: Date.now(), facts };
  return facts;
}

/** Le premier passage guidé du joueur : son objectif, sa liste, et où il en est. */
export function useStart() {
  const [settings, update] = useSettings();
  const [isNew, setIsNew] = useState(false);
  const [facts, setFacts] = useState<StartFacts | null>(null);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    try { setIsNew(localStorage.getItem(START_NEW_KEY) === "1"); } catch { /* rien */ }
    setMobile(window.matchMedia?.("(pointer: coarse)").matches ?? false);
  }, []);
  const goal: StartGoal | null = settings.start?.goal ?? (isNew ? "jouer" : null);
  const active = !!goal && !settings.start?.closed;
  const refresh = useCallback((force = false) => { void loadFacts(force).then(setFacts); }, []);
  useEffect(() => {
    if (!active) return;
    refresh();
    const onFocus = () => refresh(true);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active, refresh]);
  const progress = goal && facts ? startProgress(goal, facts, mobile) : null;
  const setGoal = (g: StartGoal) => update({ start: { goal: g, closed: false } });
  const close = () => { update({ start: { goal: goal ?? "jouer", closed: true } }); try { localStorage.removeItem(START_NEW_KEY); } catch { /* rien */ } };
  return { active, goal, progress, setGoal, close, refresh };
}

type Progress = NonNullable<ReturnType<typeof useStart>["progress"]>;

/** La liste « Bien démarrer » : étapes cochées, la suivante mise en avant avec son bouton. */
export function StartList({ progress, compact = false }: { progress: Progress; compact?: boolean }) {
  const inst = useInstall();
  return (
    <>
      <ol className="flex flex-col gap-1.5">
        {progress.steps.map((s) => {
          const isNext = progress.next?.id === s.id;
          const action = s.id === "install"
            ? <button type="button" onClick={() => void inst.install()} disabled={!inst.kind} className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold ${isNext ? "neon-btn" : "border border-line text-muted hover:text-text"} disabled:opacity-40`}>{s.cta}</button>
            : <a href={s.href} className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold ${isNext ? "neon-btn" : "border border-line text-muted hover:text-text"}`}>{s.cta}</a>;
          return (
            <li key={s.id} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${isNext ? "bg-neon/10 ring-1 ring-neon/40" : s.done ? "" : "bg-surface-2/50"}`}>
              <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${s.done ? "bg-win text-ink" : "border-2 border-line"}`}>{s.done ? "✓" : ""}</span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${s.done ? "text-muted line-through decoration-muted/60" : ""}`}>{s.title}<span className="sr-only">{s.done ? " (fait)" : " (à faire)"}</span></span>
                {!s.done && (!compact || isNext) && <span className="block text-xs text-muted">{s.desc}</span>}
              </span>
              {!s.done && action}
            </li>
          );
        })}
      </ol>
      {inst.iosHelp && <IosInstallHelp onClose={inst.closeIosHelp} />}
    </>
  );
}

function Bar({ done, total }: { done: number; total: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total} aria-label="Avancement">
        <span className="block h-full rounded-full bg-neon transition-all duration-500" style={{ width: `${(100 * done) / total}%` }} />
      </span>
      <span className="tabular text-xs font-semibold text-muted">{done}/{total}</span>
    </span>
  );
}

/** Le panneau complet, ouvert depuis la pastille de l'en-tête. */
function StartSheet({ s, onClose }: { s: ReturnType<typeof useStart>; onClose: () => void }) {
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [onClose]);
  const p = s.progress;
  const goal = GOALS.find((g) => g.id === s.goal);
  return (
    <div className="fixed inset-0 z-[110]" role="dialog" aria-modal="true" aria-label="Bien démarrer">
      <button type="button" aria-label="Fermer" className="absolute inset-0 bg-ink/60" onClick={onClose} />
      <div className="panel absolute inset-x-2 bottom-2 mx-auto flex max-h-[85dvh] max-w-md flex-col gap-3 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl sm:bottom-auto sm:left-auto sm:right-4 sm:top-14">
        <div className="flex items-start justify-between gap-2">
          <div><p className="font-display text-lg font-semibold">{p?.complete ? "🎉 Tout est prêt !" : "🚀 Bien démarrer"}</p>{goal && <p className="text-xs text-muted">{goal.icon} {goal.title} · <a href="/bienvenue" className="text-neon hover:underline">changer</a></p>}</div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="text-muted hover:text-text">✕</button>
        </div>
        {p ? <><Bar done={p.done} total={p.total} /><StartList progress={p} /></> : <p className="text-sm text-muted">Chargement…</p>}
        <button type="button" onClick={() => { s.close(); onClose(); }} className="self-start text-xs text-muted hover:text-text">{p?.complete ? "Fermer la liste" : "Masquer cette liste"}</button>
      </div>
    </div>
  );
}

/** Pastille de l'en-tête « 🚀 2/5 » : visible partout tant que la liste n'est pas finie ou fermée. */
export function StartPill() {
  const s = useStart();
  const [open, setOpen] = useState(false);
  if (!s.active || !s.progress) return null;
  const p = s.progress;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Bien démarrer" aria-label={`Bien démarrer : ${p.done} sur ${p.total}`}
        className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-semibold ${p.complete ? "border-win/50 bg-win/10 text-win" : "border-neon/50 bg-neon/10 text-neon"}`}>
        {p.complete ? "🎉" : "🚀"} <span className="tabular">{p.done}/{p.total}</span>
      </button>
      {open && <StartSheet s={s} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Carte de la page Jouer : où tu en es, et l'étape suivante en un bouton. */
export function StartCard({ className = "" }: { className?: string }) {
  const s = useStart();
  const [open, setOpen] = useState(false);
  if (!s.active || !s.progress) return null;
  const p = s.progress;
  return (
    <div className={className}>
      <section aria-label="Bien démarrer" className="panel relative overflow-hidden border-neon/40 p-3">
        <div className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-neon/15 blur-2xl" />
        {p.complete ? (
          <div className="flex flex-wrap items-center gap-3">
            <span aria-hidden className="text-3xl">🎉</span>
            <span className="min-w-0 flex-1"><b className="block">Tout est prêt !</b><span className="text-sm text-muted">Tu connais l&apos;essentiel de ChessAurum. Bonnes parties !</span></span>
            <button type="button" onClick={s.close} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Merci !</button>
          </div>
        ) : (
          <>
            <div className="mb-2 flex items-center gap-3 pr-6">
              <b className="shrink-0 text-sm">🚀 Bien démarrer</b>
              <span className="min-w-0 flex-1"><Bar done={p.done} total={p.total} /></span>
            </div>
            <button type="button" onClick={s.close} aria-label="Masquer" className="absolute right-2 top-2 rounded-md px-2 py-0.5 text-muted hover:text-text">×</button>
            {p.next && <StartList progress={{ ...p, steps: p.steps.filter((x) => x.id === p.next!.id) }} />}
            <button type="button" onClick={() => setOpen(true)} className="mt-1.5 px-1 text-xs font-semibold text-muted hover:text-text">Voir toute la liste ({p.total - p.done} étape{p.total - p.done > 1 ? "s" : ""} restante{p.total - p.done > 1 ? "s" : ""}) →</button>
          </>
        )}
      </section>
      {open && <StartSheet s={s} onClose={() => setOpen(false)} />}
    </div>
  );
}
