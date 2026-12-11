"use client";
import { streakQuery, streakText, type StreakCard } from "../lib/streakShare";
import { ShareSheet } from "./ShareSheet";

/**
 * « Partager ma série » : une image propre (série 🔥, lignes maîtrisées, réussite) à envoyer sur WhatsApp ou
 * Instagram, avec le lien du site. Rien de privé n'y figure ; le pseudo seulement si tu le veux.
 */
export function ShareStreak({ card, className = "" }: { card: StreakCard; className?: string }) {
  return (
    <ShareSheet title="Partager ma série" label="📣 Partager ma série" className={className} filename={`chessaurum-serie-${card.j}.png`}
      note="Le lien ouvre une page avec ton image et une invitation à essayer l'entraînement. Aucune de tes parties ni de tes fichiers n'y figure."
      build={(name) => { const c: StreakCard = { ...card, u: name ?? null }; const q = streakQuery(c); return { img: `/api/og/serie?${q}`, link: `/serie?${q}`, text: streakText(c) }; }} />
  );
}
