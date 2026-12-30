"use client";
import { useEffect, useState } from "react";

/**
 * Premium : l'abonnement à l'entraînement. Le paiement se fait en dehors du site (virement, Lydia…) ;
 * l'organisateur active ensuite le compte depuis son espace. Les prix ne sont écrits qu'ici.
 */
export interface Plan { id: string; label: string; days: number; cents: number; founder?: boolean }

export const PLANS: readonly Plan[] = [
  { id: "mois", label: "1 mois", days: 31, cents: 700 },
  { id: "an", label: "1 an", days: 365, cents: 6000 },
  { id: "fondateur-mois", label: "Fondateur · 1 mois", days: 31, cents: 499, founder: true },
  { id: "fondateur-an", label: "Fondateur · 1 an", days: 365, cents: 4900, founder: true },
];

/** Places au tarif fondateur (affiché sur la page des tarifs). */
export const FOUNDER_SEATS = 50;

export const euros = (cents: number) =>
  (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: cents % 100 ? 2 : 0 });

/** Prix mensuel équivalent d'une formule (« soit 6,67 €/mois »). */
export const perMonth = (p: Plan) => euros(Math.round((p.cents * 30.44) / p.days));

export const PAY_METHODS: ReadonlyArray<readonly [string, string]> = [
  ["lydia", "Lydia"], ["virement", "Virement"], ["wero", "Wero"], ["especes", "Espèces"], ["carte", "Carte"], ["autre", "Autre"],
];

/** Ce que donne Premium (page des tarifs, verrou des outils). */
export const PREMIUM_FEATURES: ReadonlyArray<readonly [string, string]> = [
  ["📚", "Mes livres : tes livres d'échecs en cours, règles, diagrammes et exercices, avec le coach et l'ordinateur"],
  ["♞", "Mes ouvertures : tes fichiers ChessBase, Lichess ou PGN rejoués de mémoire, révisions espacées"],
  ["🎯", "Mes erreurs : les positions où tu as fauté dans tes parties, en exercices"],
  ["🥊", "Sparring : un adversaire à ton niveau, depuis n'importe quelle position"],
  ["📅", "La séance du jour, ta série et tes progrès"],
];

export interface PremiumState {
  /** l'entraînement est-il payant en ce moment ? */
  enforced: boolean;
  /** ce compte a-t-il accès à l'entraînement ? */
  premium: boolean;
  /** abonnement (payé, offert ou essai) en cours */
  active: boolean;
  endsAt: string | null;
  source: "beta_trial" | "paid" | "gift" | null;
  trialAvailable: boolean;
  trialDays: number;
  admin: boolean;
}

const KEY = "arena.premium";
let cache: PremiumState | null = null;
let inflight: Promise<PremiumState | null> | null = null;
const subs = new Set<(v: PremiumState) => void>();

function stored(): PremiumState | null {
  try { const raw = localStorage.getItem(KEY); return raw ? (JSON.parse(raw) as PremiumState) : null; } catch { return null; }
}

/** Relit l'état (après l'essai gratuit, par exemple). */
export function loadPremium(): Promise<PremiumState | null> {
  if (inflight) return inflight;
  inflight = fetch("/api/pass", { cache: "no-store" })
    .then(async (r) => (r.ok ? ((await r.json()) as Partial<PremiumState>) : null))
    .then((d) => {
      if (!d) return null;
      const v: PremiumState = {
        enforced: d.enforced === true, premium: d.premium !== false, active: d.active === true, endsAt: d.endsAt ?? null,
        source: d.source ?? null, trialAvailable: d.trialAvailable === true, trialDays: d.trialDays ?? 0, admin: d.admin === true,
      };
      cache = v;
      try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* rien */ }
      for (const f of subs) f(v);
      return v;
    })
    .catch(() => null)
    .finally(() => { inflight = null; });
  return inflight;
}

/** L'état Premium du joueur connecté ; null tant qu'on ne sait pas (et qu'aucune réponse n'est en mémoire). */
export function usePremium(): PremiumState | null {
  const [v, setV] = useState<PremiumState | null>(() => cache);
  useEffect(() => {
    if (!cache) { const s = stored(); if (s) setV(s); }
    subs.add(setV);
    void loadPremium();
    return () => { subs.delete(setV); };
  }, []);
  return v;
}

/** Démarre l'essai gratuit ; renvoie un message d'erreur, ou null si c'est fait. */
export async function startTrial(): Promise<string | null> {
  const r = await fetch("/api/pass", { method: "POST" }).catch(() => null);
  if (r?.ok) { await loadPremium(); return null; }
  const e = ((await r?.json().catch(() => ({}))) as { error?: string } | undefined)?.error;
  return e === "TRIAL_USED" ? "Tu as déjà utilisé ton essai gratuit." : e === "TRIAL_CLOSED" ? "L'essai gratuit n'est pas proposé en ce moment." : "Le serveur ne répond pas : réessaie dans une minute.";
}

export const untilLabel = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";
