"use client";
import { formatMoney } from "../lib/tournament";
import { useWallet } from "../lib/wallet";

/** Solde de jetons, toujours visible dans l'en-tête : un clic ouvre le portefeuille. */
export function BalancePill() {
  const w = useWallet();
  if (!w) return null;
  return (
    <a href="/portefeuille" title="Mon portefeuille" aria-label={`Solde : ${formatMoney(w.balanceCents, "PLAY")}`}
      className="tabular flex shrink-0 items-center whitespace-nowrap gap-1 rounded-lg border border-gold/40 bg-gold/10 px-2 py-1 text-xs font-semibold text-gold hover:bg-gold/20">
      <span aria-hidden>🪙</span>
      <span className="sm:hidden">{(w.balanceCents / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })}</span>
      <span className="hidden sm:inline">{formatMoney(w.balanceCents, "PLAY")}</span>
    </a>
  );
}
