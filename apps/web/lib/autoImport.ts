"use client";
import { useEffect, useRef, useState } from "react";
import type { ImportsResponse } from "@chessarena/shared";

/**
 * Synchro automatique des parties en ligne : un compte Lichess ou Chess.com déjà importé est relu de lui-même
 * (au plus toutes les 3 heures, un compte à la fois) quand le joueur ouvre ses outils d'entraînement.
 * Les parties déjà là sont ignorées par le serveur : seules les nouvelles arrivent.
 */
export type ImportSite = "lichess" | "chesscom";
const KEY = "arena.autoImport";
const SPEEDS_KEY = "arena.import.speeds";
const EVERY_MS = 3 * 60 * 60 * 1000;
export const DEFAULT_SPEEDS = ["blitz", "rapid", "classical"];

const read = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>; } catch { return {}; } };
export function markSynced(site: ImportSite, account: string, at = Date.now()) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [`${site}:${account.toLowerCase()}`]: at })); } catch { /* rien */ }
}
export function savedSpeeds(): string[] {
  try { const s = JSON.parse(localStorage.getItem(SPEEDS_KEY) ?? "null") as unknown; return Array.isArray(s) && s.length ? (s as string[]) : DEFAULT_SPEEDS; } catch { return DEFAULT_SPEEDS; }
}
export function saveSpeeds(speeds: string[]) { try { localStorage.setItem(SPEEDS_KEY, JSON.stringify(speeds)); } catch { /* rien */ } }

/** Le compte à relire maintenant (le plus ancien, s'il date de plus de 3 heures), sinon null. */
export function nextSync(d: Pick<ImportsResponse, "accounts" | "chesscomAccounts">, last: Record<string, number>, now = Date.now()): { site: ImportSite; account: string } | null {
  const all = [
    ...(d.chesscomAccounts ?? []).map((account) => ({ site: "chesscom" as const, account })),
    ...d.accounts.map((account) => ({ site: "lichess" as const, account })),
  ].map((x) => ({ ...x, at: last[`${x.site}:${x.account.toLowerCase()}`] ?? 0 }));
  const due = all.filter((x) => now - x.at > EVERY_MS).sort((a, b) => a.at - b.at)[0];
  return due ? { site: due.site, account: due.account } : null;
}

/** Lance la synchro du compte le plus en retard ; rend le compte relu (l'import tourne ensuite sur le serveur). */
export async function autoSync(d: ImportsResponse): Promise<{ site: ImportSite; account: string } | null> {
  if (d.status.state === "running") return null;
  const n = nextSync(d, read());
  if (!n) return null;
  markSynced(n.site, n.account); // même si le serveur refuse (import récent), on ne réessaie pas à chaque page
  const r = await fetch("/api/imports", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ site: n.site, username: n.account, max: 100, speeds: savedSpeeds() }),
  }).catch(() => null);
  return r?.ok ? n : null;
}


/**
 * Au chargement d'une page d'entraînement : relit en arrière-plan le compte en ligne le plus en retard, suit l'import,
 * puis prévient (pour recharger les parties). Rend le compte en cours de synchro, pour l'afficher.
 */
export function useAutoImport(onDone?: (added: number) => void): string | null {
  const [busy, setBusy] = useState<string | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    let stop = false;
    void (async () => {
      const r = await fetch("/api/imports", { cache: "no-store" }).catch(() => null);
      if (!r?.ok || stop) return;
      const n = await autoSync((await r.json()) as ImportsResponse);
      if (!n || stop) return;
      setBusy(`${n.site === "chesscom" ? "Chess.com" : "Lichess"} (${n.account})`);
      // l'import tourne sur le serveur : on attend la fin (2 minutes au plus)
      for (let i = 0; i < 60 && !stop; i++) {
        await new Promise((ok) => setTimeout(ok, 2000));
        const s = await fetch("/api/imports", { cache: "no-store" }).then((x) => (x.ok ? (x.json() as Promise<ImportsResponse>) : null)).catch(() => null);
        if (s && s.status.state !== "running") {
          if (!stop) { setBusy(null); if (s.status.state === "done" && s.status.added > 0) done.current?.(s.status.added); }
          return;
        }
      }
      if (!stop) setBusy(null);
    })();
    return () => { stop = true; };
  }, []);
  return busy;
}
