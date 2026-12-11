/** Proposer d'installer le site sur l'écran d'accueil : quand, et comment (invite du navigateur ou marche à suivre iPhone). */

export type InstallState = { views: number; shown?: number; dismissedAt?: number; installed?: boolean };
/** le bandeau s'affiche sur 3 pages au plus, puis se met en pause (comme « Plus tard ») */
export const MAX_SHOWN = 3;
export const INSTALL_KEY = "ca.install.v1";
const PAUSE = 14 * 24 * 3600 * 1000;

/** iPhone / iPad (les iPad récents se disent « Macintosh » mais ont un écran tactile). */
export function isIos(ua: string, touchPoints = 0): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/** Pages où un bandeau gênerait (partie en cours, exercice) : on n'en affiche pas. */
export function calmPage(path: string): boolean {
  return !/^\/(play|partie|analyse|defi|direct|tactique|repertoire\/(cours|seance|test))(\/|$)/.test(path);
}

/** Le bandeau s'affiche dès la 2e page vue, puis plus pendant 14 jours si on clique « Plus tard ». */
export function shouldOffer(s: InstallState, now = Date.now()): boolean {
  if (s.installed) return false;
  if (s.dismissedAt && now - s.dismissedAt < PAUSE) return false;
  return s.views >= 2;
}

export function readInstall(raw: string | null): InstallState {
  try {
    const x = JSON.parse(raw ?? "{}") as Partial<InstallState>;
    return { views: typeof x.views === "number" && x.views >= 0 ? x.views : 0, ...(typeof x.shown === "number" && x.shown > 0 ? { shown: x.shown } : {}), ...(typeof x.dismissedAt === "number" ? { dismissedAt: x.dismissedAt } : {}), ...(x.installed === true ? { installed: true } : {}) };
  } catch { return { views: 0 }; }
}

/** Le bandeau vient d'être montré : au 3e affichage sans réponse, pause de 14 jours. */
export function markShown(s: InstallState, now = Date.now()): InstallState {
  const shown = (s.shown ?? 0) + 1;
  return shown >= MAX_SHOWN ? { ...s, shown: 0, dismissedAt: now } : { ...s, shown };
}

/** « Plus tard » : pause de 14 jours, et on recompte les affichages ensuite. */
export const dismiss = (s: InstallState, now = Date.now()): InstallState => ({ ...s, shown: 0, dismissedAt: now });
