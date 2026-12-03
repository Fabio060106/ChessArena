import type { NextRequest } from "next/server";
import { proxyToGameServer } from "../../../lib/gameServerApi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Portefeuille de jetons du joueur connecté : solde, derniers mouvements, commissions. */
export async function GET(req: NextRequest) {
  return proxyToGameServer(req, "/account/wallet");
}
