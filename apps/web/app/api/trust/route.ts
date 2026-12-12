import { type NextRequest } from "next/server";
import { proxyToGameServer } from "../../../lib/gameServerApi";

export const dynamic = "force-dynamic";

/** Badges de confiance des joueurs d'un tournoi (identité vérifiée, ancienneté, nombre de parties). */
export async function GET(req: NextRequest) {
  const ids = (req.nextUrl.searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 64).map(encodeURIComponent).join(",");
  return proxyToGameServer(req, `/account/trust?ids=${ids}`);
}
