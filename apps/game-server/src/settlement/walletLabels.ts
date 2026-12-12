import type { WalletEntry } from "@chessarena/shared";
import type { HistoryEntry } from "./ledger.js";

/**
 * Libellé lisible d'un mouvement de portefeuille, d'après la clé d'idempotence du grand livre
 * (lock:<partie>, settle:<partie>, tlock:<tournoi>:…, faucet:<joueur>:daily:<jour>…), avec un lien quand il y a lieu.
 */
export function describeEntry(e: HistoryEntry): WalletEntry {
  const [kind = "", a = "", b = "", c = ""] = e.key.split(":");
  const base = { amountCents: e.amountCents, at: e.at };
  switch (kind) {
    case "faucet":
      if (b === "welcome") return { ...base, kind: "gift", label: "Jetons de bienvenue", href: null };
      if (b === "daily") return { ...base, kind: "gift", label: `Recharge du jour (${c})`, href: null };
      return { ...base, kind: "gift", label: "Jetons offerts", href: null };
    case "lock": return { ...base, kind: "duel", label: "Mise de duel", href: `/partie/${a}` };
    case "settle":
      if (a.startsWith("t-")) return { ...base, kind: "tournament", label: "Gains de tournoi", href: `/tournoi/${a.slice(2)}` };
      return { ...base, kind: "duel", label: "Gain de duel", href: `/partie/${a}` };
    case "tlock": return { ...base, kind: "tournament", label: "Entrée de tournoi", href: `/tournoi/${a}` };
    case "rakeback": return { ...base, kind: "gift", label: "Remise Pass (commission réduite)", href: `/tournoi/${a}` };
    case "tunreg": return { ...base, kind: "refund", label: "Désinscription remboursée", href: `/tournoi/${a}` };
    case "tcancel": return { ...base, kind: "refund", label: "Tournoi annulé, entrée remboursée", href: `/tournoi/${a}` };
    case "bet": case "betpay": case "bet-undo": return { ...base, kind: "other", label: "Pronostic", href: null };
    case "orphan-refund": case "fairplay-refund": return { ...base, kind: "refund", label: "Remboursement", href: null };
    case "fairplay-confiscate": return { ...base, kind: "other", label: "Retenue fair-play", href: null };
    case "deposit": return { ...base, kind: "other", label: "Dépôt", href: null };
    default: return { ...base, kind: "other", label: "Mouvement", href: null };
  }
}
