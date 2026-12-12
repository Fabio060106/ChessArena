"use client";
import { useEffect, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { useMe } from "../../hooks/useMe";
import { monthlySavingsCents, passLabel, type PassInfo } from "../../lib/pass";

const euros = (cents: number) => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const pct = (bps: number) => `${(bps / 100).toLocaleString("fr-FR")}\u00a0%`;

/**
 * Pass ChessAurum : l'abonnement des joueurs de tournois. Commission réduite (la différence revient sur le solde
 * à la fin de chaque tournoi payant), deux freerolls par mois, entraînement complet.
 * Pendant la bêta : essai gratuit de 30 jours, en jetons.
 */
export default function PassPage() {
  const me = useMe();
  const [info, setInfo] = useState<PassInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(12);
  const [entry, setEntry] = useState(500);

  useEffect(() => {
    if (!me) return;
    fetch("/api/pass", { cache: "no-store" }).then(async (r) => (r.ok ? setInfo((await r.json()) as PassInfo) : setErr("Le serveur ne répond pas : réessaie dans une minute."))).catch(() => setErr("Le serveur ne répond pas : réessaie dans une minute."));
  }, [me]);

  const start = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/pass", { method: "POST" });
      if (!r.ok) { setErr(r.status === 409 ? "Ton essai gratuit a déjà été utilisé." : "Impossible d'activer le Pass pour l'instant."); return; }
      const st = (await r.json()) as Partial<PassInfo>;
      setInfo((x) => (x ? { ...x, ...st, trialAvailable: false } : x));
    } finally { setBusy(false); }
  };

  if (!me) return null;
  const rake = info?.rakeBps ?? 1000, passRake = info?.passRakeBps ?? 700;
  const saved = monthlySavingsCents(count, entry, rake, passRake);
  return (
    <main className="arena-app">
      <PageHeader title="Pass ChessAurum" active="/portefeuille" />
      <div className="mx-auto flex max-w-2xl flex-col gap-3 px-3 pb-12 pt-2">
        <section className="panel relative overflow-hidden border-gold/50 p-5" aria-label="Pass ChessAurum">
          <div className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-gold/20 blur-2xl" />
          <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-gold">🎟️ Abonnement</p>
          <h1 className="mt-1 font-display text-3xl font-bold">Joue plus de tournois, paie moins de commission.</h1>
          <p className="mt-2 text-sm text-muted">Pour ceux qui jouent régulièrement les tournois payants : le Pass se rembourse tout seul avec la commission économisée.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {info?.active ? (
              <span className="rounded-full bg-win/15 px-3 py-1.5 text-sm font-semibold text-win">✓ {passLabel(info)}</span>
            ) : info?.trialAvailable ? (
              <button onClick={start} disabled={busy} className="neon-btn rounded-lg px-4 py-2.5 font-semibold disabled:opacity-50">
                {busy ? "Activation…" : `Essayer ${info.trialDays} jours gratuitement`}
              </button>
            ) : info ? (
              <span className="text-sm text-muted">Essai déjà utilisé : l'abonnement payant arrive avec l'ouverture du site.</span>
            ) : <span className="text-sm text-muted">Chargement…</span>}
            {info?.trialAvailable && !info.active && <span className="text-xs text-muted">Bêta : sans carte, sans engagement, en jetons.</span>}
          </div>
          {err && <p role="alert" className="mt-2 text-sm text-danger">{err}</p>}
        </section>

        <section className="grid gap-3 sm:grid-cols-3" aria-label="Avantages">
          <div className="panel p-4">
            <p className="text-2xl">💸</p>
            <h2 className="mt-1 font-semibold">Commission {pct(rake)} → {pct(passRake)}</h2>
            <p className="mt-1 text-sm text-muted">Sur chaque tournoi payant terminé, la différence revient sur ton solde. Tu la vois dans ton portefeuille.</p>
          </div>
          <div className="panel p-4">
            <p className="text-2xl">🎟️</p>
            <h2 className="mt-1 font-semibold">2 freerolls par mois</h2>
            <p className="mt-1 text-sm text-muted">Le 1er et le 15 à 19 h : entrée gratuite, dotation offerte par le site, réservés aux abonnés.</p>
          </div>
          <div className="panel p-4">
            <p className="text-2xl">🎯</p>
            <h2 className="mt-1 font-semibold">Entraînement complet</h2>
            <p className="mt-1 text-sm text-muted">Répertoire, Arme secrète, Tactique et finales tirées de tes parties, sans limite.</p>
          </div>
        </section>

        <section className="panel p-4" aria-label="Calcul des économies">
          <h2 className="font-semibold">Combien tu économises</h2>
          <label className="mt-3 block text-sm" htmlFor="count">Tournois payants par mois : <b className="tabular">{count}</b></label>
          <input id="count" type="range" min={1} max={60} value={count} onChange={(e) => setCount(Number(e.target.value))} className="w-full accent-[var(--color-gold)]" />
          <label className="mt-2 block text-sm" htmlFor="entry">Entrée moyenne : <b className="tabular">{euros(entry)}</b></label>
          <input id="entry" type="range" min={100} max={5000} step={100} value={entry} onChange={(e) => setEntry(Number(e.target.value))} className="w-full accent-[var(--color-gold)]" />
          <p className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-sm">
            Commission économisée : <b className="tabular text-gold">{euros(saved)}</b> par mois, plus deux freerolls dotés.
          </p>
        </section>

        <section className="panel p-4 text-sm" aria-label="Questions">
          <h2 className="mb-2 font-semibold">Questions</h2>
          <dl className="flex flex-col gap-2">
            <div><dt className="font-semibold">Quand la remise est-elle versée ?</dt><dd className="text-muted">À la fin de chaque tournoi payant auquel tu as participé, directement sur ton solde.</dd></div>
            <div><dt className="font-semibold">Et pendant la bêta ?</dt><dd className="text-muted">Tout se joue en jetons sans valeur : l'essai gratuit te fait découvrir le Pass, sans carte et sans engagement.</dd></div>
            <div><dt className="font-semibold">Les règles du jeu changent-elles ?</dt><dd className="text-muted">Non : mêmes tournois, mêmes adversaires, même contrôle fair-play pour tout le monde. Le Pass réduit seulement la commission et ouvre les freerolls.</dd></div>
          </dl>
        </section>
      </div>
    </main>
  );
}
