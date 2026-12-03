"use client";
import { formatMoney } from "../lib/tournament";
import { useWallet } from "../lib/wallet";

/** Solde de jetons, toujours visible dans l'en-tête : un clic ouvre le portefeuille. */
export function BalancePill() {
  const w = useWallet();
  if (!w) return null;
  return (
    <a href="/portefeuille" title="Mon portefeuille" aria-label={`Solde : ${formatMoney(w.balanceCents, "PLAY")}`}
      className="tabular flex items-center gap-1 rounded-lg border border-gold/40 bg-gold/10 px-2 py-1 text-xs font-semibold text-gold hover:bg-gold/20">
      <span aria-hidden>🪙</span>{formatMoney(w.balanceCents, "PLAY")}
    </a>
  );
}
