/** Icônes au trait des cinq pôles (et de la recherche) : nettes à toutes les tailles, à la couleur du texte. */
export type IconName = "jouer" | "mises" | "progresser" | "amis" | "moi" | "search";

const PATHS: Record<IconName, string> = {
  // un pion
  jouer: "M12 3.5a2.6 2.6 0 0 1 1.6 4.65c1.5.6 2.3 1.6 2.3 2.85h-2.1c.2 2.5 1.2 4.4 2.9 5.8H7.3c1.7-1.4 2.7-3.3 2.9-5.8H8.1c0-1.25.8-2.25 2.3-2.85A2.6 2.6 0 0 1 12 3.5ZM6 20.5h12",
  // une pile de jetons
  mises: "M4 7.5c0 1.66 3.58 3 8 3s8-1.34 8-3-3.58-3-8-3-8 1.34-8 3Zm0 0v4.5c0 1.66 3.58 3 8 3s8-1.34 8-3V7.5M4 12v4.5c0 1.66 3.58 3 8 3s8-1.34 8-3V12",
  // une courbe qui monte
  progresser: "M3.5 17.5l5.5-5.5 4 4 7.5-7.5M15 8.5h5.5V14",
  // deux personnes
  amis: "M9 11a3.25 3.25 0 1 0 0-6.5A3.25 3.25 0 0 0 9 11Zm-6 8.5c.4-3.2 2.9-5.5 6-5.5s5.6 2.3 6 5.5M16 4.8a3.25 3.25 0 0 1 0 6.2m2.2 3.6c1.6.8 2.6 2.6 2.8 4.9",
  // une personne
  moi: "M12 11.5a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5Zm-7 9c.5-3.9 3.4-6.5 7-6.5s6.5 2.6 7 6.5",
  // une loupe
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm4.75-1.75L20 20",
};

export function PoleIcon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

const NAV: Record<"first" | "prev" | "next" | "last", string> = {
  first: "M7 6v12M17 6l-6 6 6 6",
  prev: "M15 6l-6 6 6 6",
  next: "M9 6l6 6-6 6",
  last: "M17 6v12M7 6l6 6-6 6",
};

/** Flèches de navigation dans les coups (début, précédent, suivant, fin). */
export function NavIcon({ to, className = "size-4" }: { to: keyof typeof NAV; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={`inline-block ${className}`} aria-hidden>
      <path d={NAV[to]} />
    </svg>
  );
}
