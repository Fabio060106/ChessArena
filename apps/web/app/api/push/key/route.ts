import { NextResponse } from "next/server";
import { secret } from "../../../../lib/betaSession";
import { vapidKeys } from "../../../../lib/vapid";

export const dynamic = "force-dynamic";

/** Clé publique des notifications (pour s'abonner au rappel du soir). */
export async function GET() {
  const key = secret();
  if (!key) return NextResponse.json({ error: "indisponible" }, { status: 503 });
  return NextResponse.json({ key: vapidKeys(key).publicKey }, { headers: { "cache-control": "public, max-age=3600" } });
}
