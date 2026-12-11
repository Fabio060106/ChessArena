/** Proposer d'installer le site sur l'écran d'accueil : quand, et comment (invite du navigateur ou marche à suivre iPhone). */

export type InstallState = { views: number; dismissedAt?: number; installed?: boolean };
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
    return { views: typeof x.views === "number" && x.views >= 0 ? x.views : 0, ...(typeof x.dismissedAt === "number" ? { dismissedAt: x.dismissedAt } : {}), ...(x.installed === true ? { installed: true } : {}) };
  } catch { return { views: 0 }; }
}
