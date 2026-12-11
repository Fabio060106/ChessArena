"use client";
import { useState } from "react";
import type { BasesDoc, Color, UserBase } from "@chessarena/shared";
import { asBases, baseOpening, guessSide, mergeLines, sideLabel, BASE_LIMITS } from "../lib/bases";
import { loadOpeningBook } from "../lib/openingBook";
import { getJson } from "../lib/fetchRetry";
import { saveBasesMerged } from "../lib/lichessSync";
import { pathTo, START_FEN, type Tree } from "../lib/tree";

const NEW = "__nouveau__";

/**
 * Depuis l'analyse : envoyer ce qu'on vient d'analyser dans l'onglet Répertoire, dans un de ses fichiers ou dans un
 * nouveau. Les lignes entrent ensuite dans les révisions comme les autres.
 */
export function SaveToRepertoire({ tree, current }: { tree: Tree; current: string }) {
  const [open, setOpen] = useState(false);
  const [doc, setDoc] = useState<BasesDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [what, setWhat] = useState<"all" | "line">("all");
  const [dest, setDest] = useState<string>(NEW);
  const [name, setName] = useState("");
  const [side, setSide] = useState<Color>("w");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: string; text: string } | null>(null);

  const fromStart = tree.nodes[tree.root]?.fen.split(" ").slice(0, 4).join(" ") === START_FEN.split(" ").slice(0, 4).join(" ");
  // les lignes à envoyer : toutes les fins de variantes, ou seulement la ligne jusqu'au coup affiché
  const sansOf = (ids: string[]) => ids.map((i) => tree.nodes[i]?.san).filter((x): x is string => !!x).slice(0, BASE_LIMITS.plies);
  const leaves = () => Object.values(tree.nodes).filter((n) => n.san && !n.children.length).map((n) => sansOf(pathTo(tree, n.id)).join(" "));
  const chosen = () => (what === "line" ? [sansOf(pathTo(tree, current)).join(" ")] : leaves()).filter(Boolean);
  const moves = Object.keys(tree.nodes).length - 1;

  const start = async () => {
    setOpen(true); setDone(null); setErr(null);
    const ls = chosen().map((l) => l.split(" "));
    if (ls.length) setSide(guessSide(ls));
    void loadOpeningBook().then((book) => { const l = baseOpening(chosen(), book, ls.length ? guessSide(ls) : "w").label; if (l) setName((n) => n || l); });
    if (doc) return;
    const r = await getJson<{ data: unknown }>("/api/bases", () => setErr("Le serveur se réveille, tes fichiers arrivent…"));
    if (!r.ok) { setErr(r.status === 401 ? "Connecte-toi pour envoyer ton analyse dans ton répertoire." : "Impossible de charger tes fichiers pour l'instant."); return; }
    setErr(null);
    setDoc(asBases(r.data.data));
  };
  const save = async () => {
    if (!doc) return;
    const add = chosen();
    if (!add.length) { setErr("Joue au moins un coup à analyser."); return; }
    let bases: UserBase[]; let target: UserBase; let text: string;
    if (dest === NEW) {
      target = { id: Math.random().toString(36).slice(2, 10), name: (name.trim() || `Analyse ${sideLabel(side)}`).slice(0, 60), side, lines: mergeLines([], add).lines, createdAt: new Date().toISOString() };
      bases = [...doc.bases, target];
      text = `Nouveau fichier « ${target.name} » (${sideLabel(side)}, ${target.lines.length} ligne${target.lines.length > 1 ? "s" : ""})`;
    } else {
      const b = doc.bases.find((x) => x.id === dest)!;
      const m = mergeLines(b.lines, add);
      target = { ...b, lines: m.lines };
      bases = doc.bases.map((x) => (x.id === b.id ? target : x));
      text = m.added || m.extended ? `Ajouté à « ${b.name} » : ${m.added} nouvelle${m.added > 1 ? "s" : ""} ligne${m.added > 1 ? "s" : ""}, ${m.extended} prolongée${m.extended > 1 ? "s" : ""}` : `Tout était déjà dans « ${b.name} »`;
    }
    setBusy(true);
    const next: BasesDoc = { v: 1, bases };
    const r = await saveBasesMerged(next, doc, () => setErr("Le serveur se réveille, enregistrement en cours…"));
    setBusy(false);
    if (!r.ok) { setErr(r.status === 413 ? "Plus assez de place dans ton répertoire." : "Enregistrement impossible pour l'instant, réessaie."); return; }
    setErr(null); setDoc(r.saved);
    setDone({ id: target.id, text: `${text}. Les lignes entrent dans tes révisions.` });
  };

  if (!open) {
    return (
      <div className="panel flex flex-wrap items-center gap-2 p-3 text-xs">
        <button type="button" onClick={() => void start()} disabled={!fromStart || moves < 1} className="neon-btn rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-40">＋ Ajouter au répertoire</button>
        <span className="text-muted">{!fromStart ? "Seules les analyses depuis la position de départ vont dans le répertoire." : "Envoie cette analyse dans un de tes fichiers pour l'apprendre et la réviser."}</span>
      </div>
    );
  }
  const mine = doc?.bases ?? [];
  const count = chosen().length;
  return (
    <section className="panel flex flex-col gap-3 p-4 text-sm" aria-label="Ajouter au répertoire">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-base font-semibold">Ajouter au répertoire</h3>
        <button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="text-lg leading-none text-muted hover:text-text">×</button>
      </div>
      {done ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-win/40 bg-win/10 px-3 py-2">
          <span className="min-w-0 flex-1">✓ {done.text}</span>
          <a href={`/repertoire/cours/base-${done.id}`} className="neon-btn rounded-lg px-3 py-1 text-sm font-semibold">Ouvrir le fichier</a>
        </div>
      ) : (
        <>
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 text-xs text-muted">Quoi</legend>
            {([["all", `Toute l'analyse (${leaves().length} ligne${leaves().length > 1 ? "s" : ""})`], ["line", "Seulement la ligne jusqu'au coup affiché"]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={what === k} onClick={() => setWhat(k)} className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${what === k ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted hover:text-text"}`}>{l}</button>
            ))}
          </fieldset>
          {!doc ? <p className="text-muted">{err ?? "Chargement de tes fichiers…"}</p> : (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-muted">Dans quel fichier</span>
                <select value={dest} onChange={(e) => setDest(e.target.value)} className="rounded-lg border border-line bg-surface-2 px-2 py-1.5">
                  <option value={NEW}>Nouveau fichier…</option>
                  {(["w", "b"] as const).map((c) => mine.some((b) => b.side === c) && (
                    <optgroup key={c} label={`Avec les ${sideLabel(c)}`}>
                      {mine.filter((b) => b.side === c).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              {dest === NEW && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex min-w-0 basis-full flex-col gap-1">
                    <span className="text-xs text-muted">Nom</span>
                    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="ex. Najdorf 6.Df3" className="rounded-lg border border-line bg-surface-2 px-2 py-1.5" />
                  </label>
                  <span className="flex items-center gap-1">
                    {(["w", "b"] as const).map((c) => <button key={c} type="button" aria-pressed={side === c} onClick={() => setSide(c)} className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${side === c ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted hover:text-text"}`}>Je joue les {sideLabel(c)}</button>)}
                  </span>
                </div>
              )}
              {err && <p className="text-danger">{err}</p>}
              <button type="button" disabled={busy || !count} onClick={() => void save()} className="neon-btn self-start rounded-lg px-4 py-2 font-semibold disabled:opacity-50">{busy ? "Enregistrement…" : `Ajouter ${count} ligne${count > 1 ? "s" : ""}`}</button>
            </>
          )}
        </>
      )}
    </section>
  );
}
