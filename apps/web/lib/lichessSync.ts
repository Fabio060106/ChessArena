import type { BasesDoc, UserBase } from "@chessarena/shared";
import { asBases, mergeBases, parseBasePgn } from "./bases";
import { getJson, putJson } from "./fetchRetry";

/** Une base connectée à Lichess se remet à jour au plus toutes les 30 minutes, quand on l'ouvre. */
const STALE_MS = 30 * 60 * 1000;
export const isStale = (b: UserBase, now = Date.now()) => !!b.source?.lichess && now - (Date.parse(b.source.syncedAt) || 0) > STALE_MS;

export async function fetchStudy(url: string): Promise<{ pgn: string } | { error: string }> {
  try {
    const r = await fetch(`/api/lichess-study?url=${encodeURIComponent(url)}`, { cache: "no-store" });
    if (!r.ok) return { error: ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "Impossible de lire cette étude." };
    return { pgn: await r.text() };
  } catch {
    return { error: "Impossible de joindre Lichess." };
  }
}

/** Relit l'étude Lichess d'une base connectée : mêmes id, nom et camp, lignes et annotations à jour (la progression est gardée ligne par ligne). */
export async function syncBase(b: UserBase): Promise<{ base: UserBase; added: number; removed: number } | { error: string }> {
  if (!b.source?.lichess) return { error: "Base non connectée à Lichess." };
  const r = await fetchStudy(b.source.lichess);
  if ("error" in r) return r;
  const p = parseBasePgn(r.pgn);
  if (!p.lines.length) return { error: "L'étude ne contient plus de ligne jouable depuis la position de départ." };
  const lines = p.lines.map((l) => l.join(" "));
  const before = new Set(b.lines), after = new Set(lines);
  const base: UserBase = { ...b, lines, source: { lichess: b.source.lichess, syncedAt: new Date().toISOString() } };
  if (Object.keys(p.notes).length) base.notes = p.notes; else delete base.notes;
  return { base, added: lines.filter((l) => !before.has(l)).length, removed: b.lines.filter((l) => !after.has(l)).length };
}

/** Met à jour toutes les bases connectées qui en ont besoin ; rend le nouveau document s'il a changé, et un résumé. */
export async function syncStale(doc: BasesDoc): Promise<{ doc: BasesDoc; summary: string } | null> {
  const stale = doc.bases.filter((b) => isStale(b));
  if (!stale.length) return null;
  const parts: string[] = [];
  let bases = doc.bases;
  for (const b of stale) {
    const r = await syncBase(b);
    if ("error" in r) continue;
    bases = bases.map((x) => (x.id === b.id ? r.base : x));
    if (r.added || r.removed) parts.push(`${b.name} : ${r.added ? `+${r.added} ligne${r.added > 1 ? "s" : ""}` : ""}${r.added && r.removed ? ", " : ""}${r.removed ? `−${r.removed} ligne${r.removed > 1 ? "s" : ""}` : ""}`);
  }
  return { doc: { v: 1, bases }, summary: parts.length ? `Mis à jour depuis Lichess · ${parts.join(" · ")}` : "" };
}

/**
 * Enregistre tes fichiers sans écraser ce qui a été fait ailleurs entre-temps (import sur le téléphone…) : on relit la
 * liste du serveur et on fusionne avec `base`, la liste que cet appareil savait enregistrée. Rend la liste enregistrée.
 */
export async function saveBasesMerged(next: BasesDoc, base: BasesDoc | null, onWait?: (attempt: number) => void): Promise<{ ok: true; saved: BasesDoc } | { ok: false; status: number }> {
  const g = await getJson<{ data: unknown }>("/api/bases");
  const merged = g.ok && g.data.data ? mergeBases(next, asBases(g.data.data), base) : next;
  const r = await putJson("/api/bases", merged, onWait);
  return r.ok ? { ok: true, saved: merged } : { ok: false, status: r.status };
}

export async function saveBases(doc: BasesDoc, base: BasesDoc | null = null): Promise<BasesDoc | null> {
  const r = await saveBasesMerged(doc, base);
  return r.ok ? r.saved : null;
}
