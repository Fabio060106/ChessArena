import { Chess } from "chess.js";
import type { RepertoireDef } from "./repertoireBook";
import { epdOf } from "./openingBook";
import type { MasterMove } from "./masterDb";

/**
 * Bilan d'un répertoire face à la pratique des maîtres : ce qui est concret et actionnable, pas des généralités.
 * - Trous : des réponses adverses fréquentes chez les maîtres que le répertoire ne prévoit pas.
 * - À reconsidérer : des coups du répertoire rares chez les maîtres, ou qui y scorent nettement moins bien qu'une alternative.
 * - Confirmés : les coups du répertoire que les maîtres jouent eux-mêmes.
 */

export interface AuditPosition {
  epd: string;
  fen: string;
  /** coups (SAN) depuis la position initiale */
  before: string[];
  /** au trait : le camp du répertoire ? */
  mine: boolean;
  /** coups prévus par le répertoire (UCI → SAN) */
  rep: Map<string, string>;
}

export interface AuditGap { before: string[]; move: string; share: number; games: number; score: number }
export interface AuditDoubt { before: string[]; move: string; share: number; score: number | null; alt: string; altShare: number; altScore: number; reason: "rare" | "score" }
export interface Audit { gaps: AuditGap[]; doubts: AuditDoubt[]; confirmed: number; checked: number }

/** Toutes les positions des lignes du répertoire, avec les coups qu'il y prévoit. */
export function auditPositions(sections: readonly RepertoireDef[], side: "w" | "b"): AuditPosition[] {
  const map = new Map<string, AuditPosition>();
  for (const r of sections) for (const l of r.lines) {
    const c = new Chess();
    const before: string[] = [];
    for (const san of l.moves.split(" ")) {
      const fen = c.fen();
      const epd = epdOf(fen);
      const p = map.get(epd) ?? { epd, fen, before: [...before], mine: c.turn() === side, rep: new Map() };
      map.set(epd, p);
      const m = c.move(san);
      p.rep.set(m.from + m.to + (m.promotion ?? ""), m.san);
      before.push(m.san);
    }
  }
  return [...map.values()];
}

const scoreOf = (m: MasterMove, c: "w" | "b") => Math.round((c === "w" ? m.white : m.black) + m.draw / 2);

/** Seuils : assez de parties pour que le constat ne soit pas du bruit. */
export const AUDIT = { minTotal: 40, gapShare: 10, gapGames: 20, rareShare: 5, scoreGap: 7, minGames: 15 } as const;

/**
 * `elsewhere` : coups (« epd|uci ») déjà couverts par les autres répertoires du même camp — un choix d'ouverture
 * dans les tout premiers coups (1.d4 pour un répertoire contre 1.e4) n'est pas un trou.
 */
export function auditRepertoire(positions: readonly AuditPosition[], masters: ReadonlyMap<string, readonly MasterMove[]>, side: "w" | "b", elsewhere: ReadonlySet<string> = new Set()): Audit {
  const known = new Set(positions.map((p) => p.epd));
  const gaps: AuditGap[] = [];
  const doubts: AuditDoubt[] = [];
  let confirmed = 0, checked = 0;
  for (const p of positions) {
    const ms = masters.get(p.epd) ?? [];
    const total = ms.reduce((s, m) => s + m.games, 0);
    if (total < AUDIT.minTotal) continue;
    if (!p.mine) {
      const opp = side === "w" ? "b" : "w";
      if (!p.before.length) continue; // le premier coup adverse : c'est le choix du répertoire, pas un trou
      for (const m of ms) if (!p.rep.has(m.uci) && m.share >= AUDIT.gapShare && m.games >= AUDIT.gapGames) {
        if (p.before.length <= 2 && elsewhere.has(`${p.epd}|${m.uci}`)) continue;
        // transposition : la position d'après est déjà dans le répertoire
        const c = new Chess(p.fen);
        try { c.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] }); } catch { continue; }
        if (known.has(epdOf(c.fen()))) continue;
        gaps.push({ before: p.before, move: m.san, share: m.share, games: m.games, score: scoreOf(m, opp) });
      }
      continue;
    }
    // mes coups : comparés à ce que jouent les maîtres
    const ranked = [...ms].filter((m) => m.games >= Math.max(AUDIT.minGames, total * 0.05)).sort((a, b) => scoreOf(b, side) - scoreOf(a, side));
    for (const [uci, san] of p.rep) {
      checked++;
      const mine = ms.find((m) => m.uci === uci);
      const alt = ranked.find((m) => m.uci !== uci);
      const myScore = mine && mine.games >= AUDIT.minGames ? scoreOf(mine, side) : null;
      // les tout premiers coups définissent l'ouverture choisie (2.Bf4 du système de Londres) : pas de doute là-dessus
      if (p.before.length < 4) { confirmed++; continue; }
      if (!mine || mine.share < AUDIT.rareShare) {
        const popular = [...ms].sort((a, b) => b.games - a.games).find((m) => m.uci !== uci);
        if (popular) doubts.push({ before: p.before, move: san, share: mine?.share ?? 0, score: myScore, alt: popular.san, altShare: popular.share, altScore: scoreOf(popular, side), reason: "rare" });
      } else if (myScore !== null && alt && mine.share < 35 && alt.share >= 15 && alt.games >= 50 && scoreOf(alt, side) - myScore >= AUDIT.scoreGap) {
        // un coup que la majorité des maîtres jouent n'est pas « à reconsidérer » sur un écart de score
        doubts.push({ before: p.before, move: san, share: mine.share, score: myScore, alt: alt.san, altShare: alt.share, altScore: scoreOf(alt, side), reason: "score" });
      } else confirmed++;
    }
  }
  // les plus fréquents d'abord : c'est là que l'adversaire ira
  gaps.sort((a, b) => b.games - a.games);
  doubts.sort((a, b) => (b.altScore - (b.score ?? b.altScore - 5)) - (a.altScore - (a.score ?? a.altScore - 5)));
  return { gaps: gaps.slice(0, 8), doubts: doubts.slice(0, 6), confirmed, checked };
}

/** « 1.e4 e5 2.Nf3 » à partir de la liste des coups. */
export function movesLabel(before: readonly string[], next?: string): string {
  const all = next ? [...before, next] : [...before];
  return all.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${s}` : i === 0 ? `1…${s}` : s)).join(" ");
}

/** Coups couverts par les autres répertoires du même camp (pour ne pas signaler un choix d'ouverture comme un trou). */
export function auditElsewhere(all: readonly RepertoireDef[], repId: string, side: "w" | "b"): Set<string> {
  const out = new Set<string>();
  for (const r of all) if (r.id !== repId && r.side === side) for (const p of auditPositions([r], side)) for (const uci of p.rep.keys()) out.add(`${p.epd}|${uci}`);
  return out;
}

/**
 * Positions du répertoire PERSONNEL d'un joueur (arbre tiré de ses parties) :
 * - à son trait : le coup qu'il joue (son choix de répertoire, sinon le plus fréquent) ;
 * - au trait adverse : toutes les réponses qu'il a déjà rencontrées.
 * Seulement les positions vues dans au moins `minGames` parties : ses vraies lignes, pas un accident.
 */
export function auditPositionsFromTree(
  nodes: Iterable<{ key: string; fen: string; ply: number; total: number; moves: ReadonlyArray<{ uci: string; san: string }> }>,
  paths: ReadonlyMap<string, readonly string[]>,
  side: "w" | "b",
  chosen: (key: string) => { uci: string; san: string } | null,
  minGames = 2,
  maxPly = 20,
): AuditPosition[] {
  const out: AuditPosition[] = [];
  for (const n of nodes) {
    const before = paths.get(n.key);
    if (!before || n.total < minGames || n.ply >= maxPly || !n.moves.length) continue;
    const mine = (n.fen.split(" ")[1] ?? "w") === side;
    const rep = new Map<string, string>();
    if (mine) { const c = chosen(n.key) ?? n.moves[0]!; rep.set(c.uci, c.san); }
    else for (const m of n.moves) rep.set(m.uci, m.san);
    out.push({ epd: epdOf(n.fen), fen: n.fen, before: [...before], mine, rep });
  }
  return out;
}
