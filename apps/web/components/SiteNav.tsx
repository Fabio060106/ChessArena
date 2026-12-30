"use client";
import { AppearanceButton } from "./AppearancePanel";
import { PoleIcon } from "./PoleIcon";
import { InstallBanner, InstallMenuItem } from "./InstallApp";
import { QuickSearch, SearchButton, openQuickSearch } from "./QuickSearch";
import { ThemeToggle } from "./ThemeToggle";
import { ChallengeCenter } from "./ChallengeCenter";
import { useSettings } from "../lib/settings";
import { useStakes } from "../lib/stakesOpen";
import { STAKES_TAB } from "../lib/features";
import { useEffect, useState } from "react";

export type PoleId = "jouer" | "mises" | "progresser" | "amis" | "moi";
type Pole = { id: PoleId; href: string; label: string; short: string; gold?: boolean; links: ReadonlyArray<readonly [string, string]> };

/**
 * Le site en cinq pôles, les mêmes sur téléphone et sur ordinateur. Deux pôles de jeu bien séparés : « Jouer »
 * (gratuit, en bleu) et « Mises » (jetons, en or) ; puis Progresser, Amis et clubs, Moi. Chaque pôle a ses pages,
 * affichées sous les onglets : on sait toujours où l'on est.
 */
const ALL_POLES: readonly Pole[] = [
  { id: "jouer", href: "/play", label: "Jouer", short: "Jouer", links: [["/play", "Partie rapide"], ["/amis", "Défier un ami"], ["/classement", "Classement"]] },
  { id: "mises", href: "/mises", label: "Mises", short: "Mises", gold: true, links: [["/mises", "Accueil"], ["/tournois", "Tournois"], ["/portefeuille", "Mes jetons"], ["/pass", "Pass"], ["/fair-play", "Fair-play"]] },
  { id: "progresser", href: "/progresser", label: "Progresser", short: "Progresser", links: [["/progresser", "Séance du jour"], ["/repertoire", "Mes ouvertures"], ["/tactique", "Mes erreurs"], ["/bibliotheque", "Mes livres"], ["/analyse", "Analyse"]] },
  { id: "amis", href: "/amis", label: "Amis et clubs", short: "Amis", links: [["/amis", "Mes amis"], ["/clubs", "Clubs"]] },
  { id: "moi", href: "/moi", label: "Moi", short: "Moi", links: [["/moi", "Mon compte"], ["/history", "Mes parties"], ["/profil", "Mon profil"]] },
];

/** Les pôles affichés : sans « Mises » tant que l'interrupteur STAKES_TAB est coupé (lib/features.ts). */
export const POLES: readonly Pole[] = STAKES_TAB ? ALL_POLES : ALL_POLES.filter((p) => p.id !== "mises");

/** Le pôle d'une page (son adresse ou le début de son adresse). */
export function poleOf(path: string | undefined): PoleId | null {
  if (!path) return null;
  const extra: Record<string, PoleId> = { "/tournoi": STAKES_TAB ? "mises" : "jouer", "/tournois": STAKES_TAB ? "mises" : "jouer", "/portefeuille": "moi", "/pass": "moi", "/fair-play": "moi", "/club": "amis", "/defi": "jouer", "/partie": "moi", "/conditions": "moi", "/organisateur": "moi", "/admin": "moi" };
  for (const p of POLES) if (p.href === path || p.links.some(([h]) => h === path)) {
    // « Défier un ami » mène aux amis : la page Amis appartient au pôle Amis
    if (p.id === "jouer" && path === "/amis") continue;
    return p.id;
  }
  const head = `/${path.split("/")[1] ?? ""}`;
  if (extra[head]) return extra[head];
  for (const p of POLES) if (p.links.some(([h]) => h !== "/" && path.startsWith(`${h}/`))) return p.id;
  return null;
}

/** Navigation : les cinq pôles (barre d'onglets en bas sur téléphone), et sous eux les pages du pôle ouvert. */
export function SiteNav({ active }: { active?: string }) {
  useSettings(); // applique l'interface choisie (sobre, texte plus grand) sur chaque page
  const pole = POLES.find((p) => p.id === poleOf(active)) ?? null;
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
  const tone = (p: Pole, on: boolean) => (on ? (p.gold ? "text-gold" : "text-neon") : "text-muted");
  // « Mises » reste visible, en or et en surbrillance, mais ne s'ouvre que quand l'administrateur organise un tournoi à mises
  const stakes = useStakes(STAKES_TAB); // pôle masqué : aucun appel
  const locked = (p: Pole) => p.id === "mises" && !stakes?.open;
  const [tip, setTip] = useState(false);
  useEffect(() => { if (!tip) return; const t = setTimeout(() => setTip(false), 4500); return () => clearTimeout(t); }, [tip]);
  const glow = "[text-shadow:0_0_10px_currentColor]";
  return (
    <nav aria-label="Navigation" className="mx-auto max-w-[1400px] px-2 pb-2 sm:px-3 lg:px-6">
      {/* téléphone : les cinq pôles, fixés en bas */}
      <ul className={`fixed inset-x-0 bottom-0 z-[80] flex border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur transition-transform duration-200 sm:hidden ${hidden ? "pointer-events-none translate-y-full" : ""}`} aria-label="Pôles">
        {POLES.map((p) => (
          <li key={p.id} className="flex-1">
            {locked(p) ? (
              <button type="button" aria-disabled="true" onClick={() => setTip(true)} title="Ouvert seulement pendant un tournoi à mises organisé par ChessAurum"
                className={`relative flex h-14 w-full cursor-not-allowed flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-gold ${glow}`}>
                <PoleIcon name={p.id} className="size-[22px]" />{p.short}
                <span aria-hidden className="absolute right-[calc(50%-20px)] top-1.5 text-[10px] [text-shadow:none]">🔒</span>
              </button>
            ) : (
              <a href={p.href} aria-current={pole?.id === p.id ? "page" : undefined}
                className={`relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${p.id === "mises" ? `text-gold ${glow}` : tone(p, pole?.id === p.id)}`}>
                <PoleIcon name={p.id} className="size-[22px]" />{p.short}
                {p.id === "mises" && <span aria-label="tournoi à mises ouvert" className="absolute right-[calc(50%-18px)] top-2 size-2 animate-pulse rounded-full bg-gold" />}
              </a>
            )}
          </li>
        ))}
      </ul>
      {/* ordinateur : les cinq pôles en haut */}
      <div className="hidden items-center gap-1 sm:flex">
        <ul className="flex gap-1" aria-label="Pôles">
          {POLES.map((p) => {
            const on = pole?.id === p.id;
            if (locked(p)) return (
              <li key={p.id}>
                <button type="button" aria-disabled="true" onClick={() => setTip(true)} title="Ouvert seulement pendant un tournoi à mises organisé par ChessAurum"
                  className={`flex cursor-not-allowed items-center gap-1.5 whitespace-nowrap rounded-lg bg-gold/[.07] px-3 py-1.5 text-sm font-semibold text-gold ring-1 ring-gold/40 ${glow}`}>
                  <PoleIcon name={p.id} className="size-[18px]" />{p.label}<span aria-hidden className="text-xs [text-shadow:none]">🔒</span>
                </button>
              </li>
            );
            return (
              <li key={p.id}>
                <a href={p.href} aria-current={on ? "page" : undefined}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold ${on ? `bg-surface-2 ring-1 ${p.gold ? "text-gold ring-gold/50" : "text-text ring-neon/40"}` : `hover:bg-surface-2 ${p.gold ? "text-gold/80 hover:text-gold" : "text-muted hover:text-text"}`}`}>
                  <PoleIcon name={p.id} className="size-[18px]" />{p.label}
                  {p.id === "mises" && <span aria-label="tournoi à mises ouvert" className="size-2 animate-pulse rounded-full bg-gold" />}
                </a>
              </li>
            );
          })}
        </ul>
        <span className="ml-auto flex items-center gap-1"><SearchButton /><ThemeToggle compact /><AppearanceButton compact /></span>
      </div>
      {/* les pages du pôle ouvert (défilent sur téléphone) */}
      {pole && pole.links.length > 1 && (
        <ul className="mt-2 flex gap-1 overflow-x-auto [scrollbar-width:none]" aria-label={`Pages : ${pole.label}`}>
          <li className="sm:hidden"><button type="button" onClick={() => openQuickSearch()} aria-label="Rechercher" className="grid h-[26px] place-items-center rounded-full border border-line px-2.5 text-muted"><PoleIcon name="search" className="size-3.5" /></button></li>
          {pole.links.map(([href, label]) => {
            const on = active === href || (href !== "/" && !!active && active.startsWith(`${href}/`));
            return (
              <li key={href} className="shrink-0">
                <a href={href} aria-current={on ? "page" : undefined}
                  className={`block whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${on ? (pole.gold ? "bg-gold/15 text-gold" : "bg-neon/15 text-neon") : "text-muted hover:bg-surface-2 hover:text-text"}`}>{label}</a>
              </li>
            );
          })}
        </ul>
      )}
      {tip && (
        <p role="status" className="fixed inset-x-3 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-[90] mx-auto max-w-md rounded-xl border border-gold/50 bg-ink/95 px-4 py-3 text-sm shadow-2xl backdrop-blur sm:bottom-auto sm:top-16">
          <b className="text-gold">🔒 Mises fermées pour l&apos;instant.</b> L&apos;onglet s&apos;ouvre quand ChessAurum organise un tournoi à mises : il s&apos;allume alors, avec un point doré.
        </p>
      )}
      <ChallengeCenter />
      <InstallBanner />
      <QuickSearch />
    </nav>
  );
}

/** Réglages d'affichage regroupés (page « Moi ») : thème, apparence, installation de l'appli. */
export function DisplaySettings() {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1"><ThemeToggle /><AppearanceButton /></div>
      <InstallMenuItem />
    </div>
  );
}

/** Bouton « retourner l'échiquier » (raccourci clavier : F). */
export function FlipButton({ onFlip, className = "" }: { onFlip: () => void; className?: string }) {
  return (
    <button type="button" onClick={onFlip} title="Retourner l'échiquier (touche F)" aria-label="Retourner l'échiquier"
      className={`rounded-lg bg-surface-2 px-2.5 py-1.5 text-sm text-muted hover:text-text ${className}`}>⇅</button>
  );
}
