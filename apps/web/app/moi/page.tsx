"use client";
import { PageHeader } from "../../components/PageHeader";
import { DisplaySettings } from "../../components/SiteNav";
import { useMe } from "../../hooks/useMe";
import { formatMoney } from "../../lib/tournament";
import { useWallet } from "../../lib/wallet";
import { STAKES_TAB } from "../../lib/features";

/** Le pôle « Moi » : ton profil, tes parties, tes jetons, tes réglages d'affichage, et la déconnexion. */
export default function MoiPage() {
  const me = useMe();
  const w = useWallet();
  if (!me) return null;
  const links: Array<[string, string, string, string, boolean?]> = [
    ["/profil", "👤", "Mon profil", "Ton Elo, tes résultats, ce que voient les autres."],
    ["/history", "♟", "Mes parties", "Toutes tes parties, à rejouer et analyser avec Stockfish."],
    ...(STAKES_TAB ? [
      ["/portefeuille", "🪙", "Mes jetons", w ? `Solde : ${formatMoney(w.balanceCents, "PLAY")}` : "Solde et mouvements.", true],
      ["/pass", "⭐", "Pass ChessAurum", "Commission réduite, freerolls réservés.", true],
    ] as Array<[string, string, string, string, boolean?]> : []),
    ["/premium", "⭐", "Premium", "Ton abonnement à l'entraînement.", true],
    ["/fair-play", "🛡", "Fair-play", "Ce qui est interdit et ce que le site contrôle."],
    ["/conditions", "📄", "Conditions", "Les règles de la bêta."],
  ];
  return (
    <main className="arena-app pb-16">
      <PageHeader title="Moi" active="/moi" />
      <div className="mx-auto flex max-w-[900px] flex-col gap-4 px-3 sm:px-5">
        <section className="panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5" aria-label="Mon compte">
          <div>
            <h1 className="font-display text-2xl font-bold">{me.userId}</h1>
            <p className="text-sm text-muted">Ton compte ChessAurum</p>
          </div>
          <button type="button" onClick={() => void fetch("/api/session", { method: "DELETE" }).finally(() => { window.location.href = "/"; })}
            className="rounded-lg border border-line px-3 py-2 text-sm text-muted hover:border-danger/60 hover:text-danger">Se déconnecter</button>
        </section>
        <ul className="grid gap-2 sm:grid-cols-2" aria-label="Mes pages">
          {links.map(([href, icon, title, text, gold]) => (
            <li key={href}>
              <a href={href} className={`panel flex items-start gap-3 p-3 transition ${gold ? "hover:border-gold/50" : "hover:border-neon/50"}`}>
                <span aria-hidden className="text-xl">{icon}</span>
                <span className="min-w-0"><b className={`block text-sm ${gold ? "text-gold" : ""}`}>{title}</b><span className="text-xs text-muted">{text}</span></span>
              </a>
            </li>
          ))}
        </ul>
        <section className="panel flex flex-col gap-2 p-4" aria-label="Affichage">
          <h2 className="font-display text-lg font-semibold">Affichage</h2>
          <p className="text-xs text-muted">Thème clair ou sombre, échiquier, pièces, taille du texte, et l&apos;appli sur ton écran d&apos;accueil.</p>
          <DisplaySettings />
        </section>
      </div>
    </main>
  );
}
