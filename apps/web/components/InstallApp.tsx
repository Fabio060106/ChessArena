"use client";
import { useEffect, useRef, useState } from "react";
import { calmPage, dismiss, INSTALL_KEY, isIos, markShown, readInstall, shouldOffer, type InstallState } from "../lib/install";

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
declare global { interface Window { __bip?: BIP | null } }

const load = (): InstallState => { try { return readInstall(localStorage.getItem(INSTALL_KEY)); } catch { return { views: 0 }; } };
const store = (s: InstallState) => { try { localStorage.setItem(INSTALL_KEY, JSON.stringify(s)); } catch { /* navigation privée */ } };

/** Peut-on installer le site, et comment : invite du navigateur (Android, Chrome, Edge) ou marche à suivre (iPhone). */
export function useInstall() {
  const [kind, setKind] = useState<"prompt" | "ios" | null>(null);
  const [iosHelp, setIosHelp] = useState(false);
  useEffect(() => {
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    if (standalone) return;
    const upd = () => setKind(window.__bip ? "prompt" : isIos(navigator.userAgent, navigator.maxTouchPoints) ? "ios" : null);
    upd();
    const on = (e: Event) => { e.preventDefault(); window.__bip = e as BIP; upd(); };
    const done = () => { window.__bip = null; store({ ...load(), installed: true }); setKind(null); };
    window.addEventListener("beforeinstallprompt", on);
    window.addEventListener("appinstalled", done);
    return () => { window.removeEventListener("beforeinstallprompt", on); window.removeEventListener("appinstalled", done); };
  }, []);
  const install = async () => {
    if (kind === "ios") { setIosHelp(true); return; }
    const p = window.__bip;
    if (!p) return;
    await p.prompt().catch(() => undefined);
    const c = await p.userChoice.catch(() => ({ outcome: "dismissed" as const }));
    window.__bip = null;
    if (c.outcome === "accepted") { store({ ...load(), installed: true }); setKind(null); }
  };
  return { kind, install, iosHelp, closeIosHelp: () => setIosHelp(false) };
}

/** Le bouton « Partager » de Safari, dessiné pour qu'on le reconnaisse. */
const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden className="inline-block align-[-3px] text-neon" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H16" /><path d="M12 3v12" /><path d="M8.5 6.5 12 3l3.5 3.5" />
  </svg>
);

/** iPhone : pas d'invite automatique, on montre les 3 gestes. */
export function IosInstallHelp({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[120]" role="dialog" aria-modal="true" aria-label="Installer sur l'iPhone">
      <button type="button" aria-label="Fermer" className="absolute inset-0 bg-ink/70" onClick={onClose} />
      <div className="panel absolute inset-x-3 bottom-3 mx-auto max-w-md p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl">
        <div className="mb-3 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="" width={44} height={44} className="rounded-xl" />
          <div><p className="font-display text-base font-semibold">Installer ChessAurum</p><p className="text-xs text-muted">Trois gestes, sans passer par l&apos;App Store.</p></div>
        </div>
        <ol className="flex flex-col gap-2.5 text-sm">
          <li className="flex gap-2"><b className="w-5 shrink-0 text-neon">1</b><span>Touche <ShareIcon /> <b>Partager</b>, en bas de Safari (en haut sur iPad).</span></li>
          <li className="flex gap-2"><b className="w-5 shrink-0 text-neon">2</b><span>Descends et choisis <b>« Sur l&apos;écran d&apos;accueil »</b>.</span></li>
          <li className="flex gap-2"><b className="w-5 shrink-0 text-neon">3</b><span>Touche <b>Ajouter</b>, puis ouvre ChessAurum depuis son icône : plein écran, et le rappel du soir peut arriver.</span></li>
        </ol>
        <button type="button" onClick={onClose} className="neon-btn mt-4 w-full rounded-lg py-2.5 text-sm font-semibold">J&apos;ai compris</button>
      </div>
    </div>
  );
}

/** Entrée « Installer l'application » (menu Plus du téléphone). */
export function InstallMenuItem() {
  const { kind, install, iosHelp, closeIosHelp } = useInstall();
  if (!kind && !iosHelp) return null;
  return (
    <>
      {kind && <button type="button" onClick={() => void install()} className="rounded-lg px-3 py-3 text-left text-sm font-semibold text-neon hover:bg-surface-2">📲 Installer l&apos;application</button>}
      {iosHelp && <IosInstallHelp onClose={closeIosHelp} />}
    </>
  );
}

/** Bandeau du téléphone, au-dessus des onglets : dès la 2e page vue, jamais pendant une partie ou un exercice. */
export function InstallBanner() {
  const { kind, install, iosHelp, closeIosHelp } = useInstall();
  const [show, setShow] = useState(false);
  useEffect(() => {
    const s = load();
    const next = { ...s, views: s.views + 1 };
    store(next);
    setShow(calmPage(window.location.pathname) && shouldOffer(next));
  }, []);
  const later = () => { store(dismiss(load())); setShow(false); };
  // un affichage compté par page (au 3e sans réponse, le bandeau se met en pause)
  const counted = useRef(false);
  useEffect(() => { if (show && kind && !counted.current) { counted.current = true; store(markShown(load())); } }, [show, kind]);
  return (
    <>
      {show && kind && (
        <div role="region" aria-label="Installer l'application" className="fixed inset-x-2 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-[85] flex items-center gap-3 rounded-2xl border border-neon/40 bg-surface/95 p-3 shadow-2xl backdrop-blur sm:hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="" width={40} height={40} className="shrink-0 rounded-xl" />
          <span className="min-w-0 flex-1 text-sm leading-tight"><b className="block">Installe ChessAurum</b><span className="text-xs text-muted">Plein écran, en un tap depuis l&apos;accueil, et le rappel du soir.</span></span>
          <button type="button" onClick={() => void install().then(() => { if (kind === "prompt") setShow(false); })} className="neon-btn shrink-0 rounded-lg px-3 py-2 text-sm font-semibold">Installer</button>
          <button type="button" onClick={later} aria-label="Plus tard" className="shrink-0 rounded-lg px-1.5 py-1 text-lg leading-none text-muted hover:text-text">×</button>
        </div>
      )}
      {iosHelp && <IosInstallHelp onClose={() => { closeIosHelp(); later(); }} />}
    </>
  );
}
