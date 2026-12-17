"use client";
import { AppearanceButton } from "./AppearancePanel";
import { InstallBanner, InstallMenuItem } from "./InstallApp";
import { QuickSearch, SearchButton, openQuickSearch } from "./QuickSearch";
import { ThemeToggle } from "./ThemeToggle";
import { ChallengeCenter } from "./ChallengeCenter";
import { useSettings } from "../lib/settings";
import { useEffect, useState } from "react";

const LINKS = [
  ["/play", "Jouer"],
  ["/tournois", "Tournois"],
  ["/clubs", "Clubs"],
  ["/analyse", "Analyse"],
  ["/direct", "En direct"],
  ["/parties", "Parties commentées"],
  ["/amis", "Amis"],
  ["/classement", "Classement"],
  ["/history", "Mes parties"],
  ["/entrainement", "Entraînement"],
  ["/repertoire", "Répertoire"],
  ["/tactique", "Tactique"],
  ["/finales", "Culture des finales"],
  ["/bibliotheque", "Ma bibliothèque"],
  ["/diagnostic", "Mon diagnostic"],
  ["/arme-secrete", "Arme secrète"],
  ["/semaine", "Ma semaine"],
  ["/portefeuille", "Portefeuille"],
  ["/profil", "Mon profil"],
] as const;

/** L'entraînement : un seul onglet sur ordinateur, avec ses outils dans un menu. */
const TRAINING = ["/entrainement", "/diagnostic", "/repertoire", "/tactique", "/finales", "/bibliotheque", "/semaine", "/arme-secrete", "/parties"] as const;
const isTraining = (h: string) => (TRAINING as readonly string[]).includes(h);
/** les outils dans l'ordre du menu (présentation d'abord) */
const TRAINING_LINKS = () => TRAINING.map((h) => [h, LINKS.find(([x]) => x === h)?.[1] ?? h] as const);
const TRAINING_HINT: Record<string, string> = {
  "/entrainement": "Présentation et accès à tous les outils",
  "/repertoire": "Tes fichiers ChessBase et Lichess à mémoriser",
  "/tactique": "Les positions ratées dans tes parties",
  "/finales": "Les positions et règles de finale à connaître par cœur",
  "/bibliotheque": "Tes livres : recopie un diagramme, la forge fabrique les exercices",
  "/diagnostic": "Où tu perds tes points, et quoi travailler en premier",
  "/semaine": "Ton bilan du lundi au dimanche",
  "/arme-secrete": "Des répertoires tout faits",
  "/parties": "Les grandes parties commentées",
};

/** Barre d'onglets du téléphone : les 4 rubriques principales, le reste dans « Plus ». */
const TABS = [
  ["/play", "Jouer", "♟"],
  ["/tournois", "Tournois", "🏆"],
  ["/clubs", "Clubs", "🏛"],
  ["/amis", "Amis", "👥"],
] as const;

/** Navigation principale : une rangée de liens (ordinateur) ; barre d'onglets en bas de l'écran (téléphone). */
export function SiteNav({ active }: { active?: (typeof LINKS)[number][0] }) {
  useSettings(); // applique l'interface choisie (sobre, texte plus grand) sur chaque page
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!more) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMore(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [more]);
  const inMore = !!active && !TABS.some(([h]) => h === active);
  // menu « Entraînement » (ordinateur) : affiché par-dessus la page, sous l'onglet
  const [train, setTrain] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    if (!train) return;
    const close = () => setTrain(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", esc);
    window.addEventListener("scroll", close, { passive: true });
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("keydown", esc); window.removeEventListener("scroll", close); window.removeEventListener("resize", close); };
  }, [train]);
  // la barre d'onglets s'efface quand on descend dans la page et revient dès qu'on remonte (ou en haut de page)
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 6) return;
      setHidden(y > last && y > 80 && y + window.innerHeight < document.documentElement.scrollHeight - 4);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <nav aria-label="Navigation" className="mx-auto max-w-[1400px] px-2 pb-2 sm:overflow-x-auto sm:px-3 lg:px-6">
      {/* téléphone : barre d'onglets fixe en bas */}
      <ul className={`fixed inset-x-0 bottom-0 z-[80] flex border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur transition-transform duration-200 sm:hidden ${hidden && !more ? "pointer-events-none translate-y-full" : ""}`} aria-label="Onglets">
        {TABS.map(([href, label, icon]) => (
          <li key={href} className="flex-1">
            <a href={href} aria-current={active === href ? "page" : undefined}
              className={`flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${active === href ? "text-neon" : "text-muted"}`}>
              <span className="text-lg leading-none" aria-hidden>{icon}</span>{label}
            </a>
          </li>
        ))}
        <li className="flex-1">
          <button type="button" onClick={() => setMore(true)} aria-expanded={more}
            className={`flex h-14 w-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${inMore ? "text-neon" : "text-muted"}`}>
            <span className="text-lg leading-none" aria-hidden>☰</span>Plus
          </button>
        </li>
      </ul>
      {more && (
        <div className="fixed inset-0 z-[95] sm:hidden" role="dialog" aria-label="Plus de rubriques">
          <button type="button" aria-label="Fermer" className="absolute inset-0 bg-ink/60" onClick={() => setMore(false)} />
          <div className="panel absolute inset-x-2 bottom-2 flex max-h-[85dvh] flex-col gap-1 overflow-y-auto p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-2xl">
            <button type="button" onClick={() => { setMore(false); openQuickSearch(); }} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2.5 text-left text-sm text-muted hover:bg-surface-2">🔍 <span>Rechercher : page, fichier, ami, club…</span></button>
            {LINKS.filter(([h]) => !TABS.some(([t]) => t === h) && !isTraining(h)).map(([href, label]) => (
              <a key={href} href={href} aria-current={active === href ? "page" : undefined}
                className={`rounded-lg px-3 py-3 text-sm font-semibold ${active === href ? "bg-surface-2 text-neon" : "text-text hover:bg-surface-2"}`}>{label}</a>
            ))}
            <p className="mt-1 border-t border-line px-3 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Entraînement</p>
            <div className="grid grid-cols-2 gap-1">
              {TRAINING_LINKS().map(([href, label]) => (
                <a key={href} href={href} aria-current={active === href ? "page" : undefined}
                  className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${active === href ? "bg-surface-2 text-neon" : "text-text hover:bg-surface-2"}`}>{href === "/entrainement" ? "Présentation" : label}</a>
              ))}
            </div>
            <InstallMenuItem />
            <div className="mt-1 flex gap-1 border-t border-line pt-2"><ThemeToggle /><AppearanceButton /></div>
          </div>
        </div>
      )}
      <ul className="hidden w-max gap-1 sm:flex">
        {LINKS.filter(([h]) => !isTraining(h) || h === "/entrainement").map(([href, label]) => href === "/entrainement" ? (
          <li key={href}>
            <button type="button" aria-expanded={!!train} aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTrain(train ? null : { left: r.left, top: r.bottom + 4 }); }}
              className={`flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold xl:px-2.5 ${active && isTraining(active) ? "bg-surface-2 text-text ring-1 ring-neon/40" : "text-muted hover:bg-surface-2 hover:text-text"}`}>
              Entraînement <span aria-hidden className="text-[10px]">▾</span>
            </button>
          </li>
        ) : (
          <li key={href}>
            <a href={href} aria-current={active === href ? "page" : undefined}
              className={`block whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold xl:px-2.5 ${active === href ? "bg-surface-2 text-text ring-1 ring-neon/40" : "text-muted hover:bg-surface-2 hover:text-text"}`}>
              {label}
            </a>
          </li>
        ))}
        <li><SearchButton /></li>
        <li><ThemeToggle compact /></li>
        <li><AppearanceButton compact /></li>
      </ul>
      {train && (
        <div className="fixed inset-0 z-[90] hidden sm:block" onClick={() => setTrain(null)}>
          <div role="menu" aria-label="Entraînement" onClick={(e) => e.stopPropagation()} className="panel absolute flex w-80 flex-col gap-0.5 p-1.5 shadow-2xl" style={{ left: Math.max(8, Math.min(train.left, window.innerWidth - 328)), top: train.top }}>
            {TRAINING_LINKS().map(([href, label]) => (
              <a key={href} role="menuitem" href={href} aria-current={active === href ? "page" : undefined}
                className={`rounded-lg px-3 py-2 ${active === href ? "bg-surface-2" : "hover:bg-surface-2"}`}>
                <span className={`block text-sm font-semibold ${active === href ? "text-neon" : "text-text"}`}>{href === "/entrainement" ? "Présentation" : label}</span>
                <span className="block text-xs text-muted">{TRAINING_HINT[href]}</span>
              </a>
            ))}
          </div>
        </div>
      )}
      <ChallengeCenter />
      <InstallBanner />
      <QuickSearch />
    </nav>
  );
}

/** Bouton « retourner l'échiquier » (raccourci clavier : F). */
export function FlipButton({ onFlip, className = "" }: { onFlip: () => void; className?: string }) {
  return (
    <button type="button" onClick={onFlip} title="Retourner l'échiquier (touche F)" aria-label="Retourner l'échiquier"
      className={`rounded-lg bg-surface-2 px-2.5 py-1.5 text-sm text-muted hover:text-text ${className}`}>⇅</button>
  );
}
