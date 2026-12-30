"use client";
import { useEffect, useState } from "react";
import type { TournamentsPageResponse } from "@chessarena/shared";

/**
 * L'onglet « Mises » : toujours visible, mais ouvert seulement quand un administrateur organise un tournoi à mises.
 * Un seul appel partagé par toutes les pages (et mémorisé pour la session : pas de clignotement d'une page à l'autre).
 */
export interface Stakes { open: boolean; ids: string[] }

const KEY = "arena.stakes";
let cache: { at: number; v: Stakes } | null = null;
let inflight: Promise<Stakes | null> | null = null;
const subs = new Set<(v: Stakes) => void>();

function stored(): Stakes | null {
  try { const raw = sessionStorage.getItem(KEY); return raw ? (JSON.parse(raw) as Stakes) : null; } catch { return null; }
}

function load(force = false): Promise<Stakes | null> {
  if (!force && cache && Date.now() - cache.at < 60_000) return Promise.resolve(cache.v);
  if (inflight) return inflight;
  inflight = fetch("/api/tournaments", { cache: "no-store" })
    .then(async (r) => (r.ok ? ((await r.json()) as TournamentsPageResponse) : null))
    .then((d) => {
      if (!d) return null;
      const v: Stakes = { open: !!d.stakesOpen, ids: d.stakesIds ?? [] };
      cache = { at: Date.now(), v };
      try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* rien */ }
      for (const f of subs) f(v);
      return v;
    })
    .catch(() => null)
    .finally(() => { inflight = null; });
  return inflight;
}

/** null tant qu'on ne sait pas (onglet affiché fermé) ; rafraîchi chaque minute. */
export function useStakes(on = true): Stakes | null {
  const [v, setV] = useState<Stakes | null>(() => cache?.v ?? null);
  useEffect(() => {
    if (!on) return;
    if (!cache) { const s = stored(); if (s) setV(s); }
    subs.add(setV);
    void load().then((x) => { if (x) setV(x); });
    const t = setInterval(() => void load(true), 60_000);
    return () => { subs.delete(setV); clearInterval(t); };
  }, [on]);
  return v;
}
