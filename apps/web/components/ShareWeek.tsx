"use client";
import { weekQuery, weekText, type WeekCard } from "../lib/week";
import { ShareSheet } from "./ShareSheet";

/** « Partager ma semaine » : parties, Elo, jours d'entraînement, en une image (ni adversaires ni parties). */
export function ShareWeek({ card, className = "" }: { card: WeekCard; className?: string }) {
  return (
    <ShareSheet title="Partager ma semaine" label="📣 Partager ma semaine" className={className} filename="chessaurum-ma-semaine.png"
      note="Le lien ouvre une page avec ton image et une invitation à essayer le site. Ni tes adversaires, ni tes parties, ni tes fichiers n'y figurent."
      build={(name) => { const c: WeekCard = { ...card, u: name }; const q = weekQuery(c); return { img: `/api/og/semaine?${q}`, link: `/bilan?${q}`, text: weekText(c) }; }} />
  );
}
