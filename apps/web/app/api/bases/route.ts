import { NextResponse, type NextRequest } from "next/server";
import { proxyToGameServer } from "../../../lib/gameServerApi";

export const dynamic = "force-dynamic";
/** le serveur de jeu gratuit peut mettre ~1 min à se réveiller */
export const maxDuration = 60;

/** Bases d'ouvertures du joueur connecté. */
export async function GET(req: NextRequest) {
  return proxyToGameServer(req, "/account/bases");
}

/** Enregistre les bases (lignes importées de ses PGN). */
export async function PUT(req: NextRequest) {
  const body = await req.text();
  if (body.length > 4_300_000) return NextResponse.json({ error: "trop volumineux" }, { status: 413 });
  return proxyToGameServer(req, "/account/bases", { method: "PUT", body });
}
