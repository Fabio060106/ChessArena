import { createHash } from "node:crypto";
import { Chess } from "chess.js";
import { pgnMainline, splitPgnGames } from "@chessarena/shared";
import type { ImportedGame, ImportSpeed } from "./lichessImport.js";

/**
 * Parties Chess.com, par l'API publique (sans compte ni clé) : la liste des archives mensuelles du joueur,
 * puis une archive par mois (JSON : une partie par objet, avec son PGN).
 */

/** Pseudo Chess.com valide (lettres, chiffres, _ et -, 3 à 25 caractères). */
export const validChesscomName = (s: string) => /^[A-Za-z0-9][A-Za-z0-9_-]{2,24}$/.test(s);

export const chesscomArchivesUrl = (base: string, username: string) =>
  `${base.replace(/\/$/, "")}/pub/player/${encodeURIComponent(username.toLowerCase())}/games/archives`;

/** Archives mensuelles, de la plus récente à la plus ancienne (adresses de l'API seulement). */
export function parseArchives(json: string, base = "https://api.chess.com"): string[] {
  try {
    const a = (JSON.parse(json) as { archives?: unknown }).archives;
    if (!Array.isArray(a)) return [];
    const root = base.replace(/\/$/, "");
    return a.filter((x): x is string => typeof x === "string" && x.startsWith(`${root}/pub/player/`) && /\/games\/\d{4}\/\d{2}$/.test(x)).reverse();
  } catch {
    return [];
  }
}

/** Cadence Chess.com → cadence du site (le « daily », par correspondance, compte comme du classique). */
const SPEED: Record<string, ImportSpeed> = { bullet: "bullet", blitz: "blitz", rapid: "rapid", daily: "classical" };
const DRAWS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

interface CcPlayer { username?: string; rating?: number; result?: string }
interface CcGame {
  url?: string; pgn?: string; end_time?: number; time_class?: string; rules?: string; initial_setup?: string;
  white?: CcPlayer; black?: CcPlayer; eco?: string;
}

const clean = (s: string | undefined, n: number) => (s ?? "").replace(/["\\\r\n]/g, "").trim().slice(0, n);

/** « https://www.chess.com/openings/Sicilian-Defense-Open-2...Nc6-3.d4 » → « Sicilian Defense Open ». */
export function openingFromEcoUrl(url: string | undefined): string | null {
  const slug = /\/openings\/([^/?#]+)/.exec(url ?? "")?.[1];
  if (!slug) return null;
  const words: string[] = [];
  for (const w of decodeURIComponent(slug).split("-")) {
    if (/^\d/.test(w) || /\.\.\./.test(w)) break;
    if (w) words.push(w);
  }
  return words.length ? words.join(" ").slice(0, 120) : null;
}

/** Identifiant stable d'une partie : « live-123456789 » ou « daily-987 » (sinon une empreinte). */
function extIdOf(g: CcGame, sans: string[]): string {
  const m = /chess\.com\/game\/(live|daily)\/(\d+)/.exec(g.url ?? "");
  if (m) return `${m[1]}-${m[2]}`;
  return createHash("sha1").update([g.end_time, g.white?.username, g.black?.username, sans.join(" ")].join("|")).digest("hex").slice(0, 24);
}

/**
 * Une archive mensuelle de Chess.com → les parties utilisables : échecs standard depuis la position initiale,
 * terminées, du joueur, dans les cadences choisies. Seuls les coups, les joueurs, la date et le résultat sont gardés.
 */
export function parseChesscomMonth(json: string, username: string, speeds: readonly ImportSpeed[]): ImportedGame[] {
  let games: CcGame[];
  try {
    const g = (JSON.parse(json) as { games?: unknown }).games;
    games = Array.isArray(g) ? (g as CcGame[]) : [];
  } catch {
    return [];
  }
  const me = username.toLowerCase();
  const out: ImportedGame[] = [];
  for (const g of games) {
    if (!g || typeof g !== "object" || (g.rules && g.rules !== "chess")) continue;
    if (g.initial_setup && g.initial_setup !== START) continue;
    const speed = SPEED[g.time_class ?? ""];
    if (!speed || !speeds.includes(speed)) continue;
    const white = g.white?.username?.toLowerCase() === me;
    const black = g.black?.username?.toLowerCase() === me;
    if (white === black || typeof g.pgn !== "string") continue;
    const mine = white ? g.white : g.black, opp = white ? g.black : g.white;
    const outcome: ImportedGame["outcome"] | null = mine?.result === "win" ? "win" : opp?.result === "win" ? "loss" : DRAWS.has(mine?.result ?? "") ? "draw" : null;
    if (!outcome) continue; // partie non terminée ou abandonnée avant le début
    const parsed = splitPgnGames(g.pgn)[0];
    if (!parsed || (parsed.tags.SetUp === "1" && parsed.tags.FEN && parsed.tags.FEN !== START)) continue;
    const c = new Chess();
    const sans: string[] = [];
    for (const san of pgnMainline(parsed.movetext)) {
      try { sans.push(c.move(san).san); } catch { break; }
    }
    if (sans.length < 4) continue;
    const result = outcome === "draw" ? "1/2-1/2" : (outcome === "win") === white ? "1-0" : "0-1";
    const at = new Date((g.end_time ?? 0) * 1000);
    const date = `${at.getUTCFullYear()}.${String(at.getUTCMonth() + 1).padStart(2, "0")}.${String(at.getUTCDate()).padStart(2, "0")}`;
    const opening = openingFromEcoUrl(g.eco ?? parsed.tags.ECOUrl);
    const tags: Array<[string, string]> = [
      ["Event", `Chess.com ${g.time_class}`], ["Site", clean(g.url, 80) || "Chess.com"], ["Date", date],
      ["White", clean(g.white?.username, 60) || "?"], ["Black", clean(g.black?.username, 60) || "?"], ["Result", result],
    ];
    if (g.white?.rating) tags.push(["WhiteElo", String(g.white.rating)]);
    if (g.black?.rating) tags.push(["BlackElo", String(g.black.rating)]);
    if (parsed.tags.ECO) tags.push(["ECO", clean(parsed.tags.ECO, 6)]);
    if (opening) tags.push(["Opening", clean(opening, 120)]);
    if (parsed.tags.TimeControl) tags.push(["TimeControl", clean(parsed.tags.TimeControl, 20)]);
    const body = sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${s}` : s)).join(" ");
    const pgn = `${tags.map(([k, v]) => `[${k} "${v}"]`).join("\n")}\n\n${body} ${result}\n`;
    if (Buffer.byteLength(pgn) > 20_000) continue;
    out.push({
      source: "chesscom", extId: extIdOf(g, sans), account: clean(mine?.username, 40) || username,
      playedAt: (g.end_time ? at : new Date()).toISOString(),
      color: white ? "w" : "b", opponent: `${clean(opp?.username, 60) || "Adversaire"}${opp?.rating ? ` (${opp.rating})` : ""}`.slice(0, 80),
      outcome, speed, opening, pgn,
    });
  }
  return out;
}

/** Téléchargement d'une page de l'API Chess.com (null si le joueur n'existe pas). */
export async function fetchChesscom(url: string): Promise<string | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30_000);
  try {
    const r = await fetch(url, { headers: { accept: "application/json", "user-agent": "ChessAurum (import de parties)" }, signal: ctl.signal });
    if (r.status === 404 || r.status === 410) return null;
    if (r.status === 429) throw new Error("RATE_LIMITED");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally { clearTimeout(t); }
}

/**
 * Les `max` parties les plus récentes : on remonte les archives mois par mois (deux ans au plus), une requête à la fois
 * (Chess.com refuse les requêtes en parallèle).
 */
export async function chesscomGames(
  fetchText: (url: string) => Promise<string | null>, base: string, username: string, max: number, speeds: readonly ImportSpeed[],
): Promise<ImportedGame[] | null> {
  const idx = await fetchText(chesscomArchivesUrl(base, username));
  if (idx === null) return null;
  const out: ImportedGame[] = [];
  for (const month of parseArchives(idx, base).slice(0, 24)) {
    const text = await fetchText(month);
    if (text) out.push(...parseChesscomMonth(text, username, speeds));
    if (out.length >= max) break;
  }
  return out.sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, max);
}
