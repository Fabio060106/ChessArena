"use client";
import { STAKES_TAB } from "../lib/features";
import { useEffect, useState } from "react";
import { useSettings } from "../lib/settings";

const KEY = "arena.welcome.v1";

/** Le joueur a joué (ou fermé la carte) : la carte de bienvenue ne revient plus sur cet appareil. */
export function markWelcomed(): void {
  try { localStorage.setItem(KEY, "1"); } catch { /* stockage indisponible : sans gravité */ }
}

/**
 * Première visite : trois façons de commencer. Disparaît après la première partie ou d'un clic.
 * (Affichée seulement quand le joueur n'est ni en partie ni en file.)
 */
export function WelcomeCard({ className = "" }: { className?: string }) {
  const [show, setShow] = useState(false);
  const [settings] = useSettings();
  useEffect(() => {
    try { setShow(localStorage.getItem(KEY) !== "1" && localStorage.getItem("ca.start.new") !== "1"); } catch { setShow(false); }
  }, []);
  // nouveau joueur avec son plan « Bien démarrer » : c'est la carte du plan qui s'affiche
  if (!show || settings.start) return null;
  const close = () => { markWelcomed(); setShow(false); };
  return (
    <div className={className}>
      <section className="panel relative p-3" aria-label="Bienvenue">
        <button type="button" onClick={close} aria-label="Fermer" className="absolute right-2 top-2 rounded-md px-2 py-0.5 text-muted hover:text-text">×</button>
        <p className="pr-6 text-sm font-semibold">Bienvenue sur ChessAurum. Ici, on joue gratuitement :</p>
        <ol className="mt-2 flex flex-col gap-1.5 text-sm">
          <li><span className="font-semibold text-neon">1.</span> Choisis une cadence : un adversaire de ton niveau en quelques secondes.</li>
          <li><span className="font-semibold text-neon">2.</span> Ou défie un ami avec un lien : il joue même sans compte.</li>
          {STAKES_TAB
            ? <li><span className="font-semibold text-gold">3.</span> L&apos;onglet <span className="font-semibold text-gold">Mises</span> s&apos;ouvre quand ChessAurum organise un tournoi à mises : il s&apos;allume alors.</li>
            : <li><span className="font-semibold text-neon">3.</span> Et dans <a href="/progresser" className="font-semibold text-neon hover:underline">Progresser</a> : tes ouvertures, tes erreurs de partie et tes livres, en exercices.</li>}
        </ol>
      </section>
    </div>
  );
}
