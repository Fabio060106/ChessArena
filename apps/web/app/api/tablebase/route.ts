import { NextResponse, type NextRequest } from "next/server";
import { Chess } from "chess.js";
import { SESSION_COOKIE, readSession, secret } from "../../../lib/betaSession";
import { normalizeTablebase, pieceCount, type TablebaseRaw } from "../../../lib/tablebase";

export const dynamic = "force-dynamic";

/**
 * Tables de finales (7 pièces au plus) : relais vers l'API publique de Lichess, réservé aux joueurs connectés,
 * mis en cache un jour (une position ne change pas de verdict). Sert à « Démontre-le » : défense parfaite.
 */
export async function GET(req: NextRequest) {
  const key = secret();
  if (!key || !readSession(req.cookies.get(SESSION_COOKIE)?.value, key)) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  const fen = (req.nextUrl.searchParams.get("fen") ?? "").trim();
  try { new Chess(fen); } catch { return NextResponse.json({ error: "position invalide" }, { status: 400 }); }
  if (pieceCount(fen) > 7) return NextResponse.json({ error: "plus de 7 pièces" }, { status: 422 });
  try {
    const r = await fetch(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`, { signal: AbortSignal.timeout(5_000), next: { revalidate: 86_400 } });
    if (!r.ok) return NextResponse.json({ error: "tables indisponibles" }, { status: 502 });
    const body = normalizeTablebase((await r.json()) as TablebaseRaw);
    return NextResponse.json(body, { headers: { "cache-control": "public, max-age=86400, s-maxage=86400" } });
  } catch {
    return NextResponse.json({ error: "tables indisponibles" }, { status: 502 });
  }
}
