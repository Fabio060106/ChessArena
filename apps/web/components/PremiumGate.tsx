"use client";
import { useState, type ReactNode } from "react";
import { PageHeader } from "./PageHeader";
import { PREMIUM_FEATURES, PLANS, euros, perMonth, startTrial, usePremium } from "../lib/premium";

/**
 * Verrou des outils d'entraînement. Tant que l'organisateur n'a pas activé « faire payer l'entraînement »,
 * tout le monde passe. Ensuite : les comptes Premium (payé, offert, essai) et les organisateurs.
 * Tant qu'on ne sait pas (serveur qui se réveille), l'outil s'affiche : un abonné n'est jamais bloqué par une panne.
 */
export function PremiumGate({ title, active, children }: { title: string; active: string; children: ReactNode }) {
  const p = usePremium();
  if (!p || p.premium) return <>{children}</>;
  return (
    <main className="arena-app pb-16">
      <PageHeader title={title} active={active} />
      <div className="mx-auto max-w-[760px] px-3 sm:px-5">
        <PremiumPitch title={title} trialAvailable={p.trialAvailable} trialDays={p.trialDays} />
      </div>
    </main>
  );
}

/** La carte « réservé à Premium » : ce que ça donne, l'essai gratuit, les tarifs. */
export function PremiumPitch({ title, trialAvailable, trialDays }: { title: string; trialAvailable: boolean; trialDays: number }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const month = PLANS.find((x) => x.id === "mois")!;
  const year = PLANS.find((x) => x.id === "an")!;
  const trial = async () => {
    setBusy(true); setErr(null);
    const e = await startTrial();
    setBusy(false);
    if (e) setErr(e);
  };
  return (
    <section className="panel flex flex-col gap-4 border-gold/40 p-5" aria-label="Réservé à Premium">
      <div>
        <p className="text-xs font-semibold text-gold">⭐ ChessAurum Premium</p>
        <h1 className="mt-1 font-display text-2xl font-bold sm:text-3xl">{title} : réservé à Premium</h1>
        <p className="mt-1 text-sm text-muted">Jouer, les tournois, les amis et les clubs restent gratuits. Premium ouvre tout l&apos;entraînement :</p>
      </div>
      <ul className="flex flex-col gap-1.5 text-sm">
        {PREMIUM_FEATURES.map(([icon, text]) => <li key={text} className="flex gap-2"><span aria-hidden>{icon}</span><span>{text}</span></li>)}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        {trialAvailable && trialDays > 0 && (
          <button type="button" onClick={() => void trial()} disabled={busy} className="neon-btn rounded-xl px-5 py-2.5 font-semibold disabled:opacity-60">
            {busy ? "Activation…" : `Essayer gratuitement ${trialDays} jours`}
          </button>
        )}
        <a href="/premium" className="rounded-xl border border-gold/50 px-5 py-2.5 font-semibold text-gold hover:bg-gold/10">
          S&apos;abonner : {euros(month.cents)}/mois, ou {perMonth(year)}/mois à l&apos;année
        </a>
      </div>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </section>
  );
}
