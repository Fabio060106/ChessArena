import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, readSession, secret } from "../../../lib/betaSession";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BYTES = 4_000_000;

/**
 * Récupère le PGN d'une étude Lichess publique (tous les chapitres, ou un seul ; sans compte Lichess, l'API ne lit que
 * les études publiques, pas les non répertoriées ni les privées), sans
 * commentaires ni pendules : seuls les coups et les variantes comptent pour l'entraînement. Réservé aux joueurs connectés.
 */
export async function GET(req: NextRequest) {
  const key = secret();
  if (!key || !readSession(req.cookies.get(SESSION_COOKIE)?.value, key)) return NextResponse.json({ error: "Connecte-toi pour importer une étude." }, { status: 401 });
  const url = req.nextUrl.searchParams.get("url") ?? "";
  const m = url.match(/^(?:https?:\/\/)?(?:[a-z]{2}\.)?lichess\.org\/study\/([A-Za-z0-9]{8})(?:\/([A-Za-z0-9]{8}))?/);
  if (!m) return NextResponse.json({ error: "Ce lien n'est pas une étude Lichess (lichess.org/study/…)." }, { status: 400 });
  const path = m[2] ? `${m[1]}/${m[2]}` : m[1];
  let r: Response;
  try {
    r = await fetch(`https://lichess.org/api/study/${path}.pgn?clocks=false&comments=false&variations=true&orientation=true`, {
      headers: { accept: "application/x-chess-pgn" },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json({ error: "Lichess ne répond pas. Réessaie dans un instant." }, { status: 502 });
  }
  if (r.status === 404 || r.status === 403 || r.status === 401) return NextResponse.json({ error: "Étude introuvable, privée ou non répertoriée : sur Lichess, passe-la en « publique », ou télécharge son PGN (Partager et exporter → PGN de l'étude) et importe le fichier." }, { status: 404 });
  if (r.status === 429) return NextResponse.json({ error: "Lichess limite les requêtes : réessaie dans une minute." }, { status: 429 });
  if (!r.ok) return NextResponse.json({ error: `Lichess a répondu ${r.status}.` }, { status: 502 });
  const pgn = await r.text();
  if (pgn.length > MAX_BYTES) return NextResponse.json({ error: "Étude trop volumineuse." }, { status: 413 });
  return new NextResponse(pgn, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
