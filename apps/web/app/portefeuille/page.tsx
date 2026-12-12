"use client";
import type { WalletEntry } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { useMe } from "../../hooks/useMe";
import { formatMoney } from "../../lib/tournament";
import { dayLabel, useWallet } from "../../lib/wallet";

const ICON: Record<WalletEntry["kind"], string> = { gift: "🎁", duel: "⚔️", tournament: "🏆", refund: "↩︎", other: "•" };
const pct = (bps: number) => `${(bps / 100).toLocaleString("fr-FR")} %`;

/**
 * Portefeuille de jetons : solde, ce qui a fait bouger le solde (mises, gains, entrées, remboursements, recharges),
 * et les règles en clair (commissions des duels et des tournois, recharge du jour).
 */
export default function WalletPage() {
  const me = useMe();
  const w = useWallet();
  if (!me) return null;
  const groups: Array<[string, WalletEntry[]]> = [];
  for (const e of w?.entries ?? []) {
    const k = dayLabel(e.at);
    const g = groups.at(-1);
    if (g && g[0] === k) g[1].push(e); else groups.push([k, [e]]);
  }
  return (
    <main className="arena-app">
      <PageHeader title="Portefeuille" active="/portefeuille" />
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-3 pb-10 pt-2">
        <section className="panel relative overflow-hidden border-gold/40 p-5" aria-label="Solde">
          <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-gold/15 blur-2xl" />
          <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">Solde</p>
          <p className="tabular font-display text-4xl font-bold text-gold">{w ? formatMoney(w.balanceCents, "PLAY") : "…"}</p>
          <p className="mt-1 text-xs text-muted">Jetons de la bêta, sans valeur. Les mêmes règles s'appliqueront à l'argent réel.</p>
          <div className="mt-3 flex gap-2">
            <a href="/play" className="neon-btn flex-1 rounded-lg px-3 py-2 text-center text-sm font-semibold">Duel avec mise</a>
            <a href="/tournois" className="flex-1 rounded-lg border border-gold/50 px-3 py-2 text-center text-sm font-semibold text-gold">Tournois payants</a>
          </div>
          <a href="/pass" className="mt-3 block rounded-lg border border-line px-3 py-2 text-xs text-muted hover:border-gold/50">🎟️ <b className="text-text">Pass ChessAurum</b> : commission réduite sur chaque tournoi payant et deux freerolls par mois →</a>
        </section>

        {w && (
          <section className="panel p-4 text-sm" aria-label="Règles">
            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[.14em] text-muted">Comment ça marche</h2>
            <ul className="flex flex-col gap-1.5">
              <li>⚔️ <b>Duel</b> : chacun mise la même somme ; le gagnant prend le pot, moins {pct(w.duelRakeBps)} de commission. Nulle : pot partagé.</li>
              <li>🏆 <b>Tournoi</b> : les entrées forment la dotation, moins {pct(w.tournamentRakeBps)} de commission ; le podium est payé. Une dotation garantie ajoutée par le site n'est jamais commissionnée.</li>
              <li>↩︎ Partie annulée avant le 2e coup, tournoi annulé ou désinscription : mise remboursée en entier.</li>
              <li>🛡️ Adversaire banni pour triche : ta perte contre lui t'est remboursée. Les gains sont retirables après contrôle de tes parties. <a href="/fair-play" className="text-neon underline-offset-2 hover:underline">Charte fair-play</a></li>
              <li>🎁 Solde sous {formatMoney(w.dailyTopUp.belowCents, "PLAY")} : +{formatMoney(w.dailyTopUp.amountCents, "PLAY")} offerts à ta première connexion de la journée.</li>
            </ul>
          </section>
        )}

        <section className="panel p-4" aria-label="Mouvements">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[.14em] text-muted">Mouvements</h2>
          {!w ? <p className="text-sm text-muted">Chargement…</p> : groups.length === 0 ? <p className="text-sm text-muted">Aucun mouvement pour l'instant.</p> : (
            <div className="flex flex-col gap-3">
              {groups.map(([day, list]) => (
                <div key={day}>
                  <p className="mb-1 text-xs font-semibold capitalize text-muted">{day}</p>
                  <ul className="flex flex-col divide-y divide-line">
                    {list.map((e, i) => {
                      const row = (
                        <>
                          <span className="w-6 text-center" aria-hidden>{ICON[e.kind]}</span>
                          <span className="min-w-0 flex-1 truncate">{e.label}</span>
                          <span className="tabular text-xs text-muted">{new Date(e.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
                          <span className={`tabular w-24 text-right font-semibold ${e.amountCents >= 0 ? "text-win" : "text-text"}`}>
                            {e.amountCents >= 0 ? "+" : "−"}{formatMoney(Math.abs(e.amountCents), "PLAY")}
                          </span>
                        </>
                      );
                      return (
                        <li key={`${e.at}-${i}`}>
                          {e.href ? <a href={e.href} className="flex items-center gap-2 py-2 text-sm hover:text-neon">{row}</a> : <div className="flex items-center gap-2 py-2 text-sm">{row}</div>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
