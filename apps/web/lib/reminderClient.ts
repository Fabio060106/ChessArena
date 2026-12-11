"use client";
import { subId, type PushSub } from "./reminders";

/** Ce navigateur peut-il recevoir le rappel ? (sur iPhone : seulement une fois le site ajouté à l'écran d'accueil) */
export function reminderSupport(): "ok" | "ios-install" | "no" {
  if (typeof window === "undefined") return "no";
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return ios && !standalone ? "ios-install" : "no";
  return "ok";
}

const toBytes = (b64u: string) => {
  const s = atob(b64u.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64u.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

/** Abonne cet appareil au rappel du soir ; rend l'abonnement (à enregistrer dans la progression) ou la raison du refus. */
export async function subscribeReminder(): Promise<{ id: string; sub: PushSub } | { error: string }> {
  const sup = reminderSupport();
  if (sup === "ios-install") return { error: "Sur iPhone, ajoute d'abord ChessAurum à l'écran d'accueil (Partager → Sur l'écran d'accueil), puis active le rappel depuis l'application." };
  if (sup === "no") return { error: "Ce navigateur ne reçoit pas les notifications." };
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return { error: "Les notifications sont bloquées pour ce site : autorise-les dans les réglages du navigateur." };
  try {
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const r = await fetch("/api/push/key", { cache: "no-store" });
    const { key } = (await r.json()) as { key: string };
    const s = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) });
    const j = s.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    if (!j.endpoint || !j.keys?.p256dh || !j.keys.auth) return { error: "Abonnement impossible pour l'instant." };
    return { id: subId(j.endpoint), sub: { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } } };
  } catch {
    return { error: "Abonnement impossible pour l'instant (réessaie dans un instant)." };
  }
}

/** Désabonne cet appareil ; rend l'identifiant de son abonnement (à retirer de la progression). */
export async function unsubscribeReminder(): Promise<string | null> {
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const s = await reg?.pushManager.getSubscription();
    if (!s) return null;
    const id = subId(s.endpoint);
    await s.unsubscribe();
    return id;
  } catch { return null; }
}

/** Cet appareil est-il abonné ? */
export async function deviceSubId(): Promise<string | null> {
  try {
    if (!("serviceWorker" in navigator)) return null;
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const s = await reg?.pushManager.getSubscription();
    return s ? subId(s.endpoint) : null;
  } catch { return null; }
}
