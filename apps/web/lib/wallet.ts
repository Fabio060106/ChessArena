"use client";
import { useEffect, useState } from "react";
import type { WalletResponse } from "@chessarena/shared";

/** À déclencher après un événement qui change le solde (fin de duel, inscription, gains) : le solde se met à jour partout. */
export const refreshWallet = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event("wallet:refresh")); };

/** Solde et mouvements du joueur, rafraîchis toutes les 30 s, au retour sur l'onglet et sur `refreshWallet()`. */
export function useWallet(): WalletResponse | null {
  const [w, setW] = useState<WalletResponse | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => void fetch("/api/wallet", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as WalletResponse) : null))
      .then((x) => { if (alive && x) setW(x); })
      .catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    const vis = () => { if (!document.hidden) load(); };
    window.addEventListener("wallet:refresh", load);
    document.addEventListener("visibilitychange", vis);
    return () => { alive = false; clearInterval(t); window.removeEventListener("wallet:refresh", load); document.removeEventListener("visibilitychange", vis); };
  }, []);
  return w;
}

/** « 12,5 jetons » → regroupement des mouvements par jour (« aujourd'hui », « hier », date). */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return "Hier";
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}
