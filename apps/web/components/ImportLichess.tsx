"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ImportsResponse } from "@chessarena/shared";
import { autoSync, markSynced, saveSpeeds, savedSpeeds, type ImportSite } from "../lib/autoImport";

const SPEEDS = [["bullet", "Bullet"], ["blitz", "Blitz"], ["rapid", "Rapide"], ["classical", "Classique"]] as const;
const SITE: Record<ImportSite, string> = { lichess: "Lichess", chesscom: "Chess.com" };
const errorText = (code: string, site: ImportSite): string => ({
  BAD_USERNAME: `Ce pseudo ${SITE[site]} n'est pas valide.`,
  BAD_SPEEDS: "Choisis au moins une cadence.",
  IMPORT_RUNNING: "Un import est déjà en cours.",
  IMPORT_TOO_SOON: "Attends une minute avant de relancer un import.",
  NOT_FOUND: `Ce compte ${SITE[site]} n'existe pas (ou ses parties ne sont pas publiques).`,
  RATE_LIMITED: `${SITE[site]} limite les téléchargements : réessaie dans quelques minutes.`,
} as Record<string, string>)[code] ?? "L'import a échoué. Réessaie plus tard.";

/**
 * Import des parties d'un compte Lichess ou Chess.com : elles rejoignent le répertoire (arbre d'ouvertures, erreurs
 * récurrentes, exercices) et donnent les statistiques par ouverture. Un compte importé se resynchronise tout seul.
 */
export function ImportLichess({ onImported, defaultOpen = false }: { onImported: () => void; defaultOpen?: boolean }) {
  const [data, setData] = useState<ImportsResponse | null>(null);
  const [site, setSite] = useState<ImportSite>("chesscom");
  const [names, setNames] = useState<Record<ImportSite, string>>({ lichess: "", chesscom: "" });
  const [max, setMax] = useState(300);
  const [speeds, setSpeeds] = useState<string[]>(() => (typeof window === "undefined" ? ["blitz", "rapid", "classical"] : savedSpeeds()));
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(defaultOpen);
  const [syncing, setSyncing] = useState<string | null>(null);
  const wasRunning = useRef(false);
  const autoDone = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/imports", { cache: "no-store" });
      if (!r.ok) return null;
      const d = (await r.json()) as ImportsResponse;
      setData(d);
      setNames((n) => ({ lichess: n.lichess || d.accounts[0] || "", chesscom: n.chesscom || d.chesscomAccounts?.[0] || "" }));
      return d;
    } catch { return null; }
  }, []);

  // à l'ouverture : la liste, puis la synchro automatique d'un compte déjà importé
  useEffect(() => {
    void (async () => {
      const d = await load();
      if (!d || autoDone.current) return;
      autoDone.current = true;
      if (!d.accounts.length && !d.chesscomAccounts?.length) return;
      setSite(d.chesscomAccounts?.length ? "chesscom" : "lichess");
      const n = await autoSync(d);
      if (n) { setSyncing(`${SITE[n.site]} (${n.account})`); wasRunning.current = true; await load(); }
    })();
  }, [load]);

  // pendant l'import : on suit l'avancement, puis on recharge le répertoire
  const running = data?.status.state === "running";
  const counts = { lichess: data?.sources?.lichess ?? 0, chesscom: data?.sources?.chesscom ?? 0 };
  const accounts = { lichess: data?.accounts ?? [], chesscom: data?.chesscomAccounts ?? [] };
  useEffect(() => {
    if (!running) {
      if (wasRunning.current) {
        wasRunning.current = false;
        setSyncing(null);
        if (data?.status.state === "error") setError(errorText(data.status.error ?? "FAILED", data.status.site ?? "lichess"));
        else onImported();
      }
      return;
    }
    wasRunning.current = true;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [running, data?.status.state, data?.status.error, data?.status.site, load, onImported]);

  const start = async () => {
    setError(null);
    const username = names[site].trim();
    saveSpeeds(speeds);
    const r = await fetch("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ site, username, max, speeds }) }).catch(() => null);
    if (!r) { setError("Serveur injoignable."); return; }
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string; code?: string };
      setError(errorText(j.code ?? j.error ?? "", site));
      return;
    }
    markSynced(site, username);
    wasRunning.current = true;
    await load();
  };
  const remove = async () => {
    if (!window.confirm(`Supprimer toutes les parties importées de ${SITE[site]} ? (ton répertoire enregistré est conservé)`)) return;
    await fetch(`/api/imports?source=${site}`, { method: "DELETE" }).catch(() => null);
    await load();
    onImported();
  };

  const st = data?.status;
  const total = counts.lichess + counts.chesscom;
  const summary = (["chesscom", "lichess"] as const).filter((s) => counts[s])
    .map((s) => `${counts[s]} ${SITE[s]} (${accounts[s].join(", ")})`).join(" · ");
  return (
    <section className="panel mb-3 p-3" aria-label="Importer mes parties en ligne">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-sm font-bold">Mes parties Chess.com et Lichess</h2>
        <p className="text-xs text-muted">
          {syncing ? `🔄 Tes nouvelles parties ${syncing} arrivent…`
            : total ? `${summary} · elles comptent dans ton diagnostic, et les nouvelles arrivent toutes seules`
            : "Importe tes parties pour ton diagnostic : Stockfish les relit et te dit où partent tes points."}
        </p>
        <button type="button" onClick={() => setOpen((o) => !o)} className="ml-auto rounded-lg border border-line px-3 py-1.5 text-sm text-muted hover:text-text" aria-expanded={open}>
          {total ? "Gérer" : "Importer"}
        </button>
      </div>
      {(open || (running && !syncing)) && (
        <div className="mt-3 flex flex-col gap-2.5">
          <div className="flex w-fit rounded-lg border border-line p-0.5 text-sm" role="tablist" aria-label="Site">
            {(["chesscom", "lichess"] as const).map((s) => (
              <button key={s} type="button" role="tab" aria-selected={site === s} onClick={() => { setSite(s); setError(null); }}
                className={`rounded-md px-3 py-1 font-semibold ${site === s ? "bg-surface-2 text-text" : "text-muted hover:text-text"}`}>{SITE[s]}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted">
              Pseudo {SITE[site]}
              <input value={names[site]} onChange={(e) => { const v = e.target.value; setNames((n) => ({ ...n, [site]: v })); }}
                placeholder={site === "chesscom" ? "ex. MagnusCarlsen" : "ex. LeBaronRouge"} autoComplete="off" autoCapitalize="none" spellCheck={false}
                className="w-48 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-sm text-text" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Nombre de parties
              <select value={max} onChange={(e) => setMax(Number(e.target.value))} className="rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm text-text">
                {[100, 300, 500].map((n) => <option key={n} value={n}>{n} dernières</option>)}
              </select>
            </label>
            <fieldset className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
              <legend className="mb-1 text-xs text-muted">Cadences</legend>
              {SPEEDS.map(([k, label]) => (
                <label key={k} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={speeds.includes(k)} onChange={(e) => setSpeeds((s) => (e.target.checked ? [...s, k] : s.filter((x) => x !== k)))} />
                  {k === "classical" && site === "chesscom" ? "Classique et Daily" : label}
                </label>
              ))}
            </fieldset>
            <button type="button" disabled={running || !names[site].trim() || !speeds.length} onClick={() => void start()} className="neon-btn rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-40">
              {running ? "Import en cours…" : "Importer mes parties"}
            </button>
          </div>
          {running && <p role="status" className="text-xs text-muted">{st?.site === "chesscom" ? `Chess.com envoie les parties de ${st?.account}, mois par mois…` : `Lichess envoie les parties de ${st?.account} (environ 20 par seconde)…`}</p>}
          {!running && st?.state === "done" && <p role="status" className="text-xs text-win">{st.found} partie{st.found > 1 ? "s" : ""} trouvée{st.found > 1 ? "s" : ""}, {st.added} nouvelle{st.added > 1 ? "s" : ""}.</p>}
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
          <p className="text-xs text-muted">Seules tes parties publiques sont lues, sans mot de passe. Une fois ton compte importé, tes nouvelles parties arrivent d&apos;elles-mêmes quand tu ouvres Mes erreurs (au plus toutes les 3 heures). Variantes et parties depuis une position personnalisée sont ignorées.</p>
          {!!data?.openings.length && (
            <div>
              <h3 className="mb-1 text-xs font-semibold text-muted">Tes ouvertures les plus jouées en ligne</h3>
              <ul className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                {data.openings.slice(0, 10).map((o) => (
                  <li key={`${o.color}${o.name}`} className="flex items-center gap-2">
                    <span className={`inline-block size-2.5 shrink-0 rounded-sm border border-line ${o.color === "w" ? "bg-[#E7ECF3]" : "bg-[#1C2233]"}`} aria-label={o.color === "w" ? "avec les Blancs" : "avec les Noirs"} />
                    <span className="min-w-0 flex-1 truncate">{o.name}</span>
                    <span className="tabular text-xs text-muted">{o.games} p. · {o.score} %</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!!counts[site] && !running && <button type="button" onClick={() => void remove()} className="self-start text-xs text-muted underline hover:text-danger">Supprimer les parties {SITE[site]} importées</button>}
        </div>
      )}
    </section>
  );
}
