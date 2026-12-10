"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ImportsResponse, RepertoireGame } from "@chessarena/shared";
import { followGame, frSan, linesThrough, moveNumber, type Course, type CourseLine, type GameFollow } from "../lib/course";
import { ImportLichess } from "./ImportLichess";

const SYNC_KEY = "arena.courseSync";
const SYNC_EVERY_MS = 6 * 3600_000;
const line = (sans: readonly string[]) => sans.map((m, i) => `${moveNumber(i, i === 0)}${frSan(m)}`).join(" ") || "le début";
const moveAt = (ply: number, san: string) => `${moveNumber(ply, true)}${frSan(san)}`;
const dateFr = (iso: string) => { try { return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }); } catch { return ""; } };

/**
 * « Tes parties » : chaque partie jouée avec ce cours, jusqu'où elle l'a suivi et qui en est sorti. Tes oublis passent
 * en tête, avec les lignes à rejouer ; les parties Lichess se synchronisent toutes seules (au plus toutes les 6 heures).
 */
export function CourseGames({ course, games, level, lines, serious, onShow, onDrill, onSynced, onTrain }: {
  course: Course;
  games: readonly RepertoireGame[];
  level: number;
  lines: readonly CourseLine[];
  /** coups adverses sérieux pas encore couverts (clé : chemin|coup) */
  serious: ReadonlySet<string>;
  onShow: (path: number[]) => void;
  onDrill: (lines: CourseLine[], title: string) => void;
  onSynced: () => void;
  /** vers les exercices sur tes erreurs (onglet « Tes erreurs ») */
  onTrain?: () => void;
}) {
  const [imports, setImports] = useState<ImportsResponse | null | "anon">(null);
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const started = useRef(false);

  const loadImports = useCallback(async () => {
    try {
      const r = await fetch("/api/imports", { cache: "no-store" });
      if (r.status === 401) { setImports("anon"); return null; }
      if (!r.ok) return null;
      const d = (await r.json()) as ImportsResponse; setImports(d); return d;
    } catch { return null; }
  }, []);
  useEffect(() => { void loadImports(); }, [loadImports]);

  const account = imports && imports !== "anon" ? imports.accounts[0] ?? null : null;
  const sync = useCallback(async (manual: boolean) => {
    if (!account || syncing) return;
    setSyncing(true); setMsg(null);
    const r = await fetch("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: account, max: 60, speeds: ["blitz", "rapid", "classical"] }) }).catch(() => null);
    if (!r || !r.ok) {
      setSyncing(false);
      if (manual) setMsg(r?.status === 429 ? "Synchronisation déjà faite il y a moins d'une minute." : "La synchronisation a échoué, réessaie plus tard.");
      return;
    }
    // l'import tourne sur le serveur : on suit son état
    for (let i = 0; i < 90; i++) {
      await new Promise((res) => setTimeout(res, 2000));
      const d = await loadImports();
      if (d && d.status.state !== "running") {
        try { localStorage.setItem(SYNC_KEY, String(Date.now())); } catch { /* rien */ }
        setMsg(d.status.state === "error" ? "Lichess n'a pas répondu, réessaie plus tard." : d.status.added ? `${d.status.added} nouvelle${d.status.added > 1 ? "s" : ""} partie${d.status.added > 1 ? "s" : ""} ajoutée${d.status.added > 1 ? "s" : ""}.` : "Tes parties sont à jour.");
        break;
      }
    }
    setSyncing(false); onSynced();
  }, [account, syncing, loadImports, onSynced]);

  // synchronisation automatique à l'ouverture, si la dernière date de plus de 6 heures
  useEffect(() => {
    if (!account || started.current) return;
    started.current = true;
    let last = 0; try { last = Number(localStorage.getItem(SYNC_KEY)) || 0; } catch { /* rien */ }
    if (Date.now() - last > SYNC_EVERY_MS) void sync(false);
  }, [account, sync]);

  const followed = useMemo(() => games
    .filter((g) => g.color === course.side)
    .map((g) => ({ g, f: followGame(course, g.pgn, level) }))
    .filter((x): x is { g: RepertoireGame; f: GameFollow } => !!x.f && x.f.kind !== "hors")
    .sort((a, b) => b.g.endedAt.localeCompare(a.g.endedAt)), [games, course, level]);

  // tes oublis, regroupés : même position, même coup joué
  const forgot = useMemo(() => {
    const m = new Map<string, { f: GameFollow; count: number; last: string }>();
    for (const { g, f } of followed) {
      if (f.kind !== "oubli") continue;
      const k = `${f.path.join(".")}|${f.played}`;
      const e = m.get(k) ?? { f, count: 0, last: g.endedAt };
      e.count++; if (g.endedAt > e.last) e.last = g.endedAt;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last));
  }, [followed]);

  if (imports === "anon") return <section className="panel p-4 text-sm text-muted">Connecte-toi pour suivre tes parties dans le cours : on te montre où tu en es sorti et ce qu'il faut revoir.</section>;

  const n = followed.length;
  const avgMoves = n ? followed.reduce((s, x) => s + x.f.plies, 0) / n / 2 : 0;
  const count = (k: GameFollow["kind"]) => followed.filter((x) => x.f.kind === k).length;
  const allForgot = forgot.flatMap((x) => linesThrough(lines, x.f.path, 5));
  const uniq = [...new Map(allForgot.map((l) => [l.key, l])).values()];

  return (
    <section className="flex flex-col gap-3">
      <div className="panel flex flex-wrap items-center justify-between gap-2 p-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Tes parties dans ce cours</h2>
          <p className="text-sm text-muted">
            {account ? <>Compte Lichess <b className="text-text">{account}</b> · synchronisé automatiquement.</> : "Importe tes parties Lichess pour voir où tu sors du cours."}
            {msg && <> {msg}</>}
          </p>
        </div>
        {account && <button type="button" disabled={syncing} onClick={() => void sync(true)} className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-neon disabled:opacity-60">{syncing ? "Synchronisation…" : "Synchroniser maintenant"}</button>}
      </div>
      {imports && !account && <ImportLichess onImported={() => { void loadImports(); onSynced(); }} defaultOpen />}

      {n > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat value={String(n)} label={`partie${n > 1 ? "s" : ""} dans le cours`} />
          <Stat value={avgMoves.toFixed(1).replace(".", ",")} label="coups de cours en moyenne" />
          <Stat value={String(count("oubli"))} label="oublis de ta part" tone={count("oubli") ? "text-danger" : undefined} />
          <Stat value={String(count("fin"))} label="jusqu'au bout du cours" tone="text-win" />
        </div>
      )}

      {forgot.length > 0 && (
        <div className="panel flex flex-col gap-2 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-display font-semibold">À revoir en priorité</h3>
            <span className="flex flex-wrap gap-2">
              {onTrain && <button type="button" onClick={onTrain} className="neon-btn rounded-lg px-3 py-1.5 text-sm font-semibold">S&apos;entraîner sur ces positions →</button>}
              <button type="button" onClick={() => onDrill(uniq, "Mes oublis")} className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-neon">Rejouer toutes ces lignes ({uniq.length})</button>
            </span>
          </div>
          {forgot.map(({ f, count: c }) => {
            const ls = linesThrough(lines, f.path, 5);
            return (
              <div key={`${f.path.join(".")}|${f.played}`} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line/60 py-2 text-sm">
                <span>Après <b>{line(f.before)}</b>, tu as joué <b className="text-danger">{moveAt(f.plies, f.played!)}</b> au lieu de <b className="text-win">{f.expected.map(frSan).join(" ou ")}</b>{c > 1 ? <> ({c} fois)</> : null}.</span>
                <span className="flex gap-3">
                  <button type="button" onClick={() => onShow(f.path)} className="text-xs font-semibold text-neon hover:underline">Voir dans le cours →</button>
                  {ls.length > 0 && <button type="button" onClick={() => onDrill(ls, `Après ${line(f.before)}`)} className="text-xs font-semibold text-neon hover:underline">Rejouer ({ls.length})</button>}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {n > 0 ? (
        <div className="panel flex flex-col p-4">
          <h3 className="mb-1 font-display font-semibold">Partie par partie</h3>
          {followed.slice(0, 40).map(({ g, f }) => (
            <div key={g.gameId} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line/60 py-2 text-sm">
              <span className="min-w-0">
                <span className="text-muted">{dateFr(g.endedAt)} · </span>
                <b className={g.outcome === "win" ? "text-win" : g.outcome === "loss" ? "text-danger" : "text-muted"}>{g.outcome === "win" ? "1-0" : g.outcome === "loss" ? "0-1" : "½"}</b>
                <span> contre {g.opponent} · </span>
                {f.kind === "fin" ? <>cours suivi jusqu'au bout ({Math.ceil(f.plies / 2)} coups)</>
                  : f.kind === "oubli" ? <>tu es sorti du cours au {Math.floor(f.plies / 2) + 1}<sup>e</sup> coup ({moveAt(f.plies, f.played!)} au lieu de {f.expected.map(frSan).join(" ou ")})</>
                  : <>ton adversaire est sorti du cours au {Math.floor(f.plies / 2) + 1}<sup>e</sup> coup avec {moveAt(f.plies, f.played!)}{serious.has(`${f.path.join(".")}|${f.played}`) ? " — coup sérieux, à préparer" : " — coup rare ou faible"}</>}
              </span>
              <button type="button" onClick={() => onShow(f.path)} className="text-xs font-semibold text-neon hover:underline">Voir →</button>
            </div>
          ))}
        </div>
      ) : imports && account ? (
        <p className="panel p-4 text-sm text-muted">Aucune de tes parties récentes avec les {course.side === "w" ? "Blancs" : "Noirs"} ne commence comme ce cours pour l'instant. Joue-le, et tes parties apparaîtront ici après la prochaine synchronisation.</p>
      ) : null}
    </section>
  );
}

function Stat({ value, label, tone }: { value: string; label: string; tone?: string }) {
  return (
    <div className="panel p-3">
      <div className={`font-display text-2xl font-semibold ${tone ?? ""}`}>{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  );
}
