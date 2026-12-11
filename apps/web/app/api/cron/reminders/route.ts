import { NextResponse, type NextRequest } from "next/server";
import webpush from "web-push";
import { secret, signServiceToken } from "../../../../lib/betaSession";
import { gameServerBase } from "../../../../lib/gameServerApi";
import { vapidKeys } from "../../../../lib/vapid";
import { planReminders } from "../../../../lib/reminders";

export const dynamic = "force-dynamic";
/** le serveur de jeu peut mettre près d'une minute à se réveiller */
export const maxDuration = 60;

/**
 * Tâche du soir (planifiée par Vercel, voir vercel.json) : envoie le rappel quotidien aux joueurs qui l'ont activé et
 * qui ne se sont pas encore entraînés aujourd'hui. Réservée à la tâche planifiée (CRON_SECRET, sinon l'agent Vercel).
 */
export async function GET(req: NextRequest) {
  const cron = process.env.CRON_SECRET;
  const ok = cron ? req.headers.get("authorization") === `Bearer ${cron}` : /vercel-cron/i.test(req.headers.get("user-agent") ?? "");
  if (!ok) return NextResponse.json({ error: "réservé à la tâche planifiée" }, { status: 401 });
  const key = secret();
  if (!key) return NextResponse.json({ error: "JWT_SECRET manquant" }, { status: 500 });

  // la liste des joueurs qui ont activé le rappel (le serveur de jeu peut dormir : on réessaie)
  let users: Array<{ userId: string; reminder: unknown; days: unknown }> | null = null;
  for (let i = 0; i < 4 && !users; i++) {
    try {
      const r = await fetch(`${gameServerBase()}/auth/reminders`, { method: "POST", headers: { authorization: `Bearer ${signServiceToken(key)}`, "content-type": "application/json" }, body: "{}", cache: "no-store" });
      if (r.ok) users = ((await r.json()) as { users: typeof users }).users ?? [];
    } catch { /* réveil du serveur */ }
    if (!users) await new Promise((res) => setTimeout(res, 10_000));
  }
  if (!users) return NextResponse.json({ error: "serveur de jeu injoignable" }, { status: 503 });

  const { publicKey, privateKey } = vapidKeys(key);
  webpush.setVapidDetails(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "chess-arena-97af.vercel.app"}`, publicKey, privateKey);
  const plan = planReminders(users);
  let sent = 0, failed = 0;
  await Promise.all(plan.flatMap((p) => p.subs.map(async (s) => {
    try {
      await webpush.sendNotification(s, JSON.stringify({ title: p.title, body: p.body, url: "/repertoire/seance", tag: "rappel-du-jour" }), { TTL: 6 * 3600, urgency: "normal" });
      sent++;
    } catch { failed++; }
  })));
  return NextResponse.json({ users: users.length, notified: plan.length, sent, failed });
}
