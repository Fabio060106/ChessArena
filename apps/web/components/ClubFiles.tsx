"use client";
import { useCallback, useEffect, useState } from "react";
import type { BasesDoc, ClubFilesResponse } from "@chessarena/shared";
import { asBases, sideLabel } from "../lib/bases";
import { addClubFile, copyOf } from "../lib/clubFiles";
import { getJson } from "../lib/fetchRetry";
import { saveBasesMerged } from "../lib/lichessSync";

/**
 * Le fichier du club : les fichiers que le fondateur partage avec les membres. Un clic l'ajoute à ton répertoire
 * (puis le met à jour quand le club le change, sans perdre ta progression).
 */
export function ClubFiles({ slug, owner }: { slug: string; owner: boolean }) {
  const [data, setData] = useState<ClubFilesResponse | null>(null);
  const [mine, setMine] = useState<BasesDoc | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    void getJson<ClubFilesResponse>(`/api/clubs/${slug}/files`).then((r) => { if (r.ok) setData(r.data); });
    void getJson<{ data: unknown }>("/api/bases").then((r) => { if (r.ok) setMine(asBases(r.data.data)); });
  }, [slug]);
  useEffect(load, [load]);
  if (!data || (!data.files.length && !owner)) return null;
  const add = async (f: ClubFilesResponse["files"][number]) => {
    if (!mine) return;
    setBusy(f.id); setMsg(null);
    const r = addClubFile(mine, slug, data.by, f);
    const s = await saveBasesMerged(r.doc, mine);
    setBusy(null);
    if (!s.ok) { setMsg("Enregistrement impossible pour l'instant, réessaie."); return; }
    setMine(s.saved);
    setMsg(r.created ? `« ${f.name} » est dans ton répertoire : tu peux commencer à le réviser.` : r.added ? `« ${f.name} » mis à jour : ${r.added} ligne${r.added > 1 ? "s" : ""} en plus, ta progression est gardée.` : `« ${f.name} » est déjà à jour.`);
  };
  return (
    <section aria-label="Fichiers du club" className="panel flex flex-col gap-2 p-3">
      <h2 className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">📚 Fichiers du club</h2>
      {data.files.length ? (
        <ul className="flex flex-col divide-y divide-line/60">
          {data.files.map((f) => {
            const copy = mine ? copyOf(mine, slug, f) : undefined;
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1"><b className="block truncate">{f.name}</b><span className="text-xs text-muted">{sideLabel(f.side)} · {f.lines.length} ligne{f.lines.length > 1 ? "s" : ""} · partagé par {data.by}</span></span>
                {owner ? <span className="text-xs text-muted">ton fichier</span> : copy ? (
                  <>
                    <a href={`/repertoire/cours/base-${copy.id}#seance`} className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-muted hover:text-text">Réviser</a>
                    <button type="button" disabled={busy === f.id} onClick={() => void add(f)} className="rounded-lg px-2.5 py-1 text-xs font-semibold text-neon hover:bg-neon/10 disabled:opacity-50">{busy === f.id ? "…" : "Mettre à jour"}</button>
                  </>
                ) : <button type="button" disabled={busy === f.id || !mine} onClick={() => void add(f)} className="neon-btn rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50">{busy === f.id ? "Ajout…" : "＋ Ajouter à mon répertoire"}</button>}
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-muted">Aucun fichier partagé pour l&apos;instant.</p>}
      {owner && <p className="text-xs text-muted">Pour partager un de tes fichiers avec les membres : <a href="/repertoire" className="text-neon hover:underline">Répertoire</a> → ⋯ du fichier → « Partager avec mon club ». Tes autres fichiers restent privés.</p>}
      {msg && <p role="status" className="text-sm text-win">{msg}</p>}
    </section>
  );
}
