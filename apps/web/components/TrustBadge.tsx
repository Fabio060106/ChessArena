"use client";
import { useEffect, useReducer } from "react";
import { trustLabel, type Trust } from "../lib/trust";

/**
 * Badge de confiance d'un joueur dans un tournoi : ✓ identité vérifiée, ou « nouveau » pour un
 * compte de moins de 10 parties. Jamais l'historique des parties (confidentialité).
 * Les demandes de toute la page sont regroupées en un seul appel.
 */
const cache = new Map<string, Trust | null>();
const pending = new Set<string>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  const ids = [...pending];
  pending.clear();
  if (!ids.length) return;
  fetch(`/api/trust?ids=${ids.map(encodeURIComponent).join(",")}`, { cache: "no-store" })
    .then((r): Promise<Record<string, Trust>> | Record<string, Trust> => (r.ok ? r.json() : {}))
    .catch((): Record<string, Trust> => ({}))
    .then((data: Record<string, Trust>) => {
      for (const id of ids) cache.set(id, data[id] ?? null);
      for (const l of listeners) l();
    });
}

function request(id: string) {
  if (cache.has(id) || pending.has(id)) return;
  pending.add(id);
  timer ??= setTimeout(flush, 30);
}

export function TrustBadge({ userId }: { userId: string }) {
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    listeners.add(rerender);
    request(userId);
    return () => { listeners.delete(rerender); };
  }, [userId]);
  const t = cache.get(userId);
  if (!t) return null;
  const l = trustLabel(t);
  if (!l) return null;
  return l.kind === "verified"
    ? <span title={l.title} aria-label={l.title} className="ml-1 text-xs font-bold text-win">✓</span>
    : <span title={l.title} className="ml-1.5 rounded border border-line px-1 text-[10px] text-muted">nouveau</span>;
}
