"use client";
import { useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { useMe } from "../../hooks/useMe";
import { FOUNDER_SEATS, PLANS, PREMIUM_FEATURES, euros, perMonth, startTrial, untilLabel, usePremium } from "../../lib/premium";

const FREE = ["Parties en ligne, toutes cadences", "Défis entre amis et clubs", "Tournois de club", "Analyse de tes parties avec Stockfish", "Vision : coordonnées, à l'aveugle, cavalier"];

/** Les tarifs de Premium et comment s'abonner (paiement à l'organisateur, accès activé à la main). */
export default function PremiumPage() {
  const me = useMe();
  const p = usePremium();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const month = PLANS.find((x) => x.id === "mois")!;
  const year = PLANS.find((x) => x.id === "an")!;
  const fMonth = PLANS.find((x) => x.id === "fondateur-mois")!;
  const fYear = PLANS.find((x) => x.id === "fondateur-an")!;
  const saving = Math.round((1 - year.cents / (month.cents * 12)) * 100);
  const trial = async () => { setBusy(true); setErr(null); const e = await startTrial(); setBusy(false); if (e) setErr(e); };

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Premium" active="/moi" />
      <div className="mx-auto flex max-w-[1000px] flex-col gap-4 px-3 sm:px-5">
        <section className="panel relative overflow-hidden border-gold/40 p-5 sm:p-6" aria-label="Premium">
          <div className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-gold/15 blur-3xl" />
          <p className="text-xs font-semibold text-gold">⭐ ChessAurum Premium</p>
          <h1 className="mt-1 max-w-[22ch] font-display text-3xl font-bold leading-tight sm:text-4xl">Tout l&apos;entraînement, pour progresser pour de bon</h1>
          <p className="mt-2 max-w-[62ch] text-sm text-muted">Tes livres, tes ouvertures et tes erreurs de partie deviennent des exercices, avec le coach et l&apos;ordinateur dans chaque position. Jouer reste gratuit.</p>
          {p?.active && p.source !== "beta_trial" && <p className="mt-3 inline-block rounded-lg bg-gold/15 px-3 py-1.5 text-sm font-semibold text-gold">Tu es Premium jusqu&apos;au {untilLabel(p.endsAt)}.</p>}
          {p?.active && p.source === "beta_trial" && <p className="mt-3 inline-block rounded-lg bg-neon/15 px-3 py-1.5 text-sm font-semibold text-neon">Essai gratuit en cours, jusqu&apos;au {untilLabel(p.endsAt)}.</p>}
          {p && !p.enforced && !p.active && <p className="mt-3 inline-block rounded-lg bg-surface-2 px-3 py-1.5 text-sm text-muted">En ce moment, l&apos;entraînement est encore ouvert à tous : profites-en.</p>}
        </section>

        <ul className="grid gap-3 sm:grid-cols-3" aria-label="Formules">
          <li className="panel flex flex-col gap-2 p-4">
            <h2 className="font-semibold">Mensuel</h2>
            <p><b className="font-display text-3xl">{euros(month.cents)}</b> <span className="text-sm text-muted">/ mois</span></p>
            <p className="text-xs text-muted">Pour essayer sur la durée, sans engagement.</p>
          </li>
          <li className="panel relative flex flex-col gap-2 border-gold/60 p-4 ring-1 ring-gold/40">
            <span className="absolute -top-2.5 right-3 rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-ink">−{saving} %</span>
            <h2 className="font-semibold text-gold">Annuel</h2>
            <p><b className="font-display text-3xl">{perMonth(year)}</b> <span className="text-sm text-muted">/ mois</span></p>
            <p className="text-xs text-muted">Payé en une fois : {euros(year.cents)} pour l&apos;année. Le meilleur choix pour une saison de tournois.</p>
          </li>
          <li className="panel flex flex-col gap-2 p-4">
            <h2 className="font-semibold">Membre fondateur</h2>
            <p><b className="font-display text-3xl">{euros(fMonth.cents)}</b> <span className="text-sm text-muted">/ mois</span> <span className="text-sm text-muted">ou {euros(fYear.cents)} / an</span></p>
            <p className="text-xs text-muted">Pour les {FOUNDER_SEATS} premiers abonnés : ce prix reste le tien tant que tu renouvelles.</p>
          </li>
        </ul>

        <div className="grid gap-3 md:grid-cols-[3fr_2fr]">
          <section className="panel p-4" aria-label="Ce que donne Premium">
            <h2 className="font-semibold text-gold">Avec Premium</h2>
            <ul className="mt-2 flex flex-col gap-2 text-sm">
              {PREMIUM_FEATURES.map(([icon, text]) => <li key={text} className="flex gap-2"><span aria-hidden>{icon}</span><span>{text}</span></li>)}
            </ul>
          </section>
          <section className="panel p-4" aria-label="Toujours gratuit">
            <h2 className="font-semibold">Toujours gratuit</h2>
            <ul className="mt-2 flex flex-col gap-2 text-sm text-muted">
              {FREE.map((x) => <li key={x} className="flex gap-2"><span aria-hidden className="text-win">✓</span><span>{x}</span></li>)}
            </ul>
          </section>
        </div>

        <section className="panel p-4 sm:p-5" aria-label="S'abonner">
          <h2 className="font-semibold">S&apos;abonner</h2>
          <ol className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
            <li className="flex gap-3"><b className="grid size-7 shrink-0 place-items-center rounded-full bg-gold/15 text-gold">1</b><span>Choisis ta formule, puis demande les coordonnées de paiement à la personne qui t&apos;a fait découvrir ChessAurum.</span></li>
            <li className="flex gap-3"><b className="grid size-7 shrink-0 place-items-center rounded-full bg-gold/15 text-gold">2</b><span>Paie par virement ou Lydia, en indiquant ton pseudo{me ? <> : <b className="font-mono text-text">{me.userId}</b></> : ""}.</span></li>
            <li className="flex gap-3"><b className="grid size-7 shrink-0 place-items-center rounded-full bg-gold/15 text-gold">3</b><span>Ton compte passe Premium dans la journée. Cette page affiche alors la date de fin.</span></li>
          </ol>
          {p?.enforced && p.trialAvailable && p.trialDays > 0 && !p.active && (
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
              <button type="button" onClick={() => void trial()} disabled={busy} className="neon-btn rounded-xl px-5 py-2.5 font-semibold disabled:opacity-60">{busy ? "Activation…" : `Essayer gratuitement ${p.trialDays} jours`}</button>
              <span className="text-xs text-muted">Sans paiement, une fois par compte.</span>
            </div>
          )}
          {err && <p role="alert" className="mt-2 text-sm text-danger">{err}</p>}
          <p className="mt-4 text-xs text-muted">Prix finaux, sans frais. Pas de renouvellement automatique : rien n&apos;est jamais prélevé, tu renouvelles si tu le souhaites. Tu as 14 jours pour changer d&apos;avis et être remboursé.</p>
        </section>
      </div>
    </main>
  );
}
