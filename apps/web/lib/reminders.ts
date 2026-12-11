/**
 * Rappel quotidien : chaque soir, une notification aux joueurs qui l'ont activé et qui ne se sont pas encore
 * entraînés aujourd'hui (dans leur fuseau horaire), avec leur série de jours en jeu.
 */
export interface PushSub { endpoint: string; keys: { p256dh: string; auth: string } }
export interface ReminderSettings { on: boolean; tz: string; subs: Record<string, PushSub> }

/** Identifiant court d'un abonnement (un par appareil / navigateur). */
export function subId(endpoint: string): string {
  let h = 5381;
  for (let i = 0; i < endpoint.length; i++) h = ((h * 33) ^ endpoint.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** La date du jour (AAAA-MM-JJ) dans un fuseau horaire ; fuseau inconnu : Paris. */
export function localDay(now: Date, tz: string, shift = 0): string {
  const d = new Date(now.getTime() + shift * 86_400_000);
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d); }
  catch { return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d); }
}

/** Qui reçoit le rappel ce soir, et quoi : seulement ceux qui ne se sont pas encore entraînés aujourd'hui. */
export function planReminders(users: ReadonlyArray<{ userId: string; reminder: unknown; days: unknown }>, now = new Date()) {
  const out: Array<{ userId: string; subs: PushSub[]; title: string; body: string }> = [];
  for (const u of users) {
    const r = u.reminder as Partial<ReminderSettings> | null;
    if (!r || r.on !== true || !r.subs || typeof r.subs !== "object") continue;
    const subs = Object.values(r.subs).filter((s): s is PushSub => !!s && typeof s.endpoint === "string" && /^https:\/\//.test(s.endpoint) && !!s.keys?.p256dh && !!s.keys?.auth);
    if (!subs.length) continue;
    const tz = typeof r.tz === "string" ? r.tz : "Europe/Paris";
    const days = new Set(Array.isArray(u.days) ? u.days.filter((x): x is string => typeof x === "string") : []);
    if (days.has(localDay(now, tz))) continue;
    let streak = 0;
    while (days.has(localDay(now, tz, -(streak + 1)))) streak++;
    out.push({
      userId: u.userId, subs,
      title: streak >= 2 ? `🔥 Ta série de ${streak} jours est en jeu` : "Ta séance du jour t'attend",
      body: streak >= 2 ? "Quelques minutes suffisent pour la garder : tes erreurs d'hier d'abord." : "Quelques minutes sur ChessAurum : tes erreurs d'hier d'abord, puis tes lignes et ta tactique.",
    });
  }
  return out;
}
