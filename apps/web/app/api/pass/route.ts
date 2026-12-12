import { type NextRequest } from "next/server";
import { proxyToGameServer } from "../../../lib/gameServerApi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Pass ChessAurum : état de l'abonnement du joueur connecté. */
export async function GET(req: NextRequest) {
  return proxyToGameServer(req, "/account/pass");
}

/** Démarre l'essai gratuit de la bêta. */
export async function POST(req: NextRequest) {
  return proxyToGameServer(req, "/account/pass/trial", { method: "POST", body: "{}" });
}
