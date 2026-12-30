"use client";
import { useEffect, useState } from "react";
import { OfficialBanner } from "../../components/OfficialBanner";
import type { TournamentCard, TournamentsPageResponse } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { useMe } from "../../hooks/useMe";
import { TC_LABEL } from "../../lib/social";
import { formatMoney } from "../../lib/tournament";
import { useWallet } from "../../lib/wallet";
import { useStakes } from "../../lib/stakesOpen";
import { STAKES_TAB } from "../../lib/features";

const INTRO_KEY = "arena.mises.intro";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "dès que c'est complet");

/**
 * Le pôle « Mises » : tout ce qui se joue avec des jetons, et rien d'autre. Ton solde, les tournois à entrée qui
 * arrivent, créer le tien entre amis, et les règles en clair. En or partout, pour ne jamais confondre avec le gratuit.
 */
export default function MisesPage() {
  // pôle masqué (lib/features.ts) : un ancien lien ou un raccourci mène à Jouer
  useEffect(() => { if (!STAKES_TAB) window.location.replace("/play"); }, []);
  const me = useMe();
  const w = useWallet();
  const [list, setList] = useState<TournamentCard[] | null>(null);
  const [intro, setIntro] = useState(false);
  useEffect(() => { try { setIntro(localStorage.getItem(INTRO_KEY) !== "1"); } catch { setIntro(true); } }, []);
  useEffect(() => {
    if (!me) return;
    let alive = true;
    const load = () => void fetch("/api/tournaments", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as TournamentsPageResponse) : null))
      .then((d) => { if (alive && d) setList([...d.running, ...d.upcoming].filter((t) => t.buyInCents > 0 || t.addedCents > 0)); })
      .catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, [me]);
  const stakes = useStakes(STAKES_TAB);
  if (!me || !STAKES_TAB) return null;
  // fermé tant que l'administrateur n'organise pas de tournoi à mises (l'onglet reste visible, verrouillé)
  if (stakes && !stakes.open) return (
    <main className="arena-app pb-16">
      <PageHeader title="Mises" active="/mises" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-3 sm:px-5">
        <section className="panel flex flex-col items-start gap-3 border-gold/40 p-5" aria-label="Mises fermées">
          <h1 className="font-display text-2xl font-bold text-gold [text-shadow:0_0_12px_currentColor] sm:text-3xl">🔒 Mises fermées pour l&apos;instant</h1>
          <p className="max-w-[60ch] text-sm text-muted">Les mises s&apos;ouvrent seulement quand ChessAurum organise un tournoi à mises. L&apos;onglet « Mises » s&apos;allume alors, avec un point doré : il suffit d&apos;y revenir.</p>
          <a href="/play" className="rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-surface-2">Jouer gratuitement en attendant</a>
        </section>
      </div>
    </main>
  );
  const closeIntro = () => { setIntro(false); try { localStorage.setItem(INTRO_KEY, "1"); } catch { /* rien */ } };

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Mises" active="/mises" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-3 sm:px-5">
        <section className="panel relative overflow-hidden border-gold/40 p-4 sm:p-5" aria-label="Mises">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-bold text-gold sm:text-3xl">Mises</h1>
              <p className="mt-1 max-w-[60ch] text-sm text-muted">Les tournois avec une entrée et une dotation. Pendant la bêta, on joue en jetons, sans valeur réelle.</p>
            </div>
            <a href="/portefeuille" className="rounded-xl border border-gold/50 bg-gold/10 px-4 py-2 text-right hover:bg-gold/15">
              <span className="block text-[11px] font-semibold uppercase tracking-[.12em] text-muted">Mon solde</span>
              <span className="tabular block font-display text-2xl font-bold text-gold">{w ? formatMoney(w.balanceCents, "PLAY") : "…"}</span>
            </a>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href="/tournois" className="rounded-xl bg-gold px-5 py-3 text-base font-semibold text-ink hover:brightness-110">Rejoindre un tournoi</a>
            <a href="/play?onglet=tournoi" className="rounded-xl border border-gold/50 px-5 py-3 text-base font-semibold text-gold hover:bg-gold/10">Créer un tournoi entre amis</a>
          </div>
        </section>
        <OfficialBanner />

        {intro && (
          <section className="panel flex flex-col gap-3 border-gold/30 p-4" aria-label="Comment ça marche">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">Comment ça marche</h2>
              <button type="button" onClick={closeIntro} className="rounded-lg px-2 py-1 text-sm text-muted hover:text-text">J&apos;ai compris ✕</button>
            </div>
            <ol className="grid gap-2 sm:grid-cols-3">
              {[
                ["1", "Tu choisis un tournoi", "L'entrée, la dotation et la cadence sont affichées avant de t'inscrire. Rien n'est prélevé sans ta confirmation."],
                ["2", "Tu joues tes parties", "Suisse ou élimination directe. Toute aide extérieure est interdite : chaque partie est contrôlée."],
                ["3", "Le podium est payé", "Les gains arrivent sur ton solde, après le contrôle fair-play."],
              ].map(([n, t, x]) => (
                <li key={n} className="flex gap-3 rounded-xl bg-surface-2/50 p-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gold/20 font-display font-bold text-gold">{n}</span>
                  <span className="min-w-0"><b className="block text-sm">{t}</b><span className="text-xs text-muted">{x}</span></span>
                </li>
              ))}
            </ol>
            <p className="text-xs text-muted">Réservé aux 18 ans et plus. <a href="/fair-play" className="font-semibold text-gold hover:underline">Règles et fair-play</a> · <a href="/conditions" className="font-semibold text-gold hover:underline">Conditions</a></p>
          </section>
        )}

        <section className="panel flex flex-col gap-2 p-3 sm:p-4" aria-label="Tournois à mise">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-semibold">Les prochains tournois à mise</h2>
            <a href="/tournois" className="text-sm font-semibold text-gold hover:underline">Tous les tournois →</a>
          </div>
          {list === null ? <p className="text-sm text-muted">Chargement…</p> : !list.length ? (
            <p className="text-sm text-muted">Aucun tournoi à mise pour l&apos;instant. <a href="/play?onglet=tournoi" className="font-semibold text-gold hover:underline">Crée le tien</a> et envoie le lien à tes amis.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {list.slice(0, 6).map((t) => (
                <li key={t.id}>
                  <a href={`/tournoi/${t.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-surface-2/50 px-3 py-2.5 hover:bg-surface-2">
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-sm">{t.name ?? `Tournoi de ${t.createdBy ?? "?"}`}{t.status === "running" ? <span className="ml-2 text-xs font-semibold text-win">● en cours</span> : null}</b>
                      <span className="text-xs text-muted">{TC_LABEL[t.timeControl]} · {t.players}/{t.size} joueurs · {t.status === "running" ? "commencé" : when(t.startsAt)}</span>
                    </span>
                    <span className="tabular text-right text-xs">
                      <span className="block font-semibold text-gold">{formatMoney(t.prizePoolCents, t.currency)} à gagner</span>
                      <span className="text-muted">entrée {t.buyInCents ? formatMoney(t.buyInCents, t.currency) : "gratuite"}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="grid gap-2 sm:grid-cols-3" aria-label="Raccourcis">
          {[
            ["/portefeuille", "🪙", "Mes jetons", "Solde, mouvements, recharge."],
            ["/pass", "⭐", "Pass ChessAurum", "Commission réduite et freerolls réservés."],
            ["/fair-play", "🛡", "Règles et fair-play", "Ce qui est contrôlé, comment les gains sont versés."],
          ].map(([href, icon, t, x]) => (
            <a key={href} href={href} className="panel flex items-start gap-3 p-3 hover:border-gold/50">
              <span className="text-xl" aria-hidden>{icon}</span>
              <span className="min-w-0"><b className="block text-sm">{t}</b><span className="text-xs text-muted">{x}</span></span>
            </a>
          ))}
        </section>
      </div>
    </main>
  );
}
