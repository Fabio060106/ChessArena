import { Chess } from "chess.js";
import type { Color } from "@chessarena/shared";
import { epdOf } from "./openingBook";
import type { MasterMove } from "./masterDb";
import { positionalGains } from "./positional";
import type { Weapon, WeaponTrap } from "./weapons";

/**
 * Armes sur mesure, calculées dans le navigateur du joueur sur SES lignes (tirées de ses parties), y compris hors des
 * répertoires du site. Même exigence que les armes préparées : coup rare chez les maîtres, presque aussi bon que le
 * meilleur pour Stockfish, et qui tend un vrai piège ou gagne un atout structurel durable. Sinon, rien.
 */

/** Une ligne du moteur : coup, évaluation du point de vue du camp au trait, suite. */
export interface Line { uci: string; cp: number; pv: string[] }
/** Analyse MultiPV (fournie par l'appelant : Stockfish dans un Worker, ou un faux moteur dans les tests). */
export type Analyse = (fen: string, depth: number, multiPv: number) => Promise<Line[]>;

export interface Candidate { key: string; fen: string; before: string[]; played: string[]; games: number }

/** Positions où le joueur a le trait, assez fréquentes dans ses parties, pas trop profondes, pas déjà couvertes. */
export function candidatePositions(
  nodes: Iterable<{ key: string; fen: string; ply: number; total: number; moves: ReadonlyArray<{ uci: string }> }>,
  paths: ReadonlyMap<string, readonly string[]>, side: Color, known: ReadonlySet<string>, max = 10, minGames = 2,
): Candidate[] {
  const out: Candidate[] = [];
  for (const n of nodes) {
    const before = paths.get(n.key);
    if (!before || n.total < minGames || n.ply < 4 || n.ply > 18 || (n.fen.split(" ")[1] ?? "w") !== side) continue;
    if (known.has(epdOf(n.fen))) continue;
    out.push({ key: n.key, fen: n.fen, before: [...before], played: n.moves.map((m) => m.uci), games: n.total });
  }
  return out.sort((a, b) => b.games - a.games).slice(0, max);
}

const play = (fen: string, uci: string) => { const c = new Chess(fen); c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return c.fen(); };
const san = (fen: string, uci: string) => { try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return null; } };
const sans = (fen: string, pv: readonly string[], n: number) => { const c = new Chess(fen); const out: string[] = []; for (const u of pv.slice(0, n)) { try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } } return out; };

/** Rareté chez les maîtres : null si le coup est courant (> 2 %) ou si la position est trop peu jouée pour juger. */
export function masterRarity(ms: readonly MasterMove[], uci: string): Weapon["rarity"] | null {
  const total = ms.reduce((s, m) => s + m.games, 0);
  if (total < 30) return null;
  const n = ms.find((m) => m.uci === uci)?.games ?? 0;
  if (n / total > 0.02) return null;
  return { kind: n === 0 ? "inédit" : "rare", masters: n, total };
}

/**
 * Cherche une arme dans une position du joueur. `depth` : profondeur principale (les vérifications vont un peu moins loin).
 * Renvoie la meilleure trouvaille de la position, ou null.
 */
export async function findWeapon(c: Candidate, side: Color, analyse: Analyse, masters: readonly MasterMove[], depth = 14): Promise<Weapon | null> {
  const top = await analyse(c.fen, depth, 4);
  const best = top[0];
  if (!best) return null;
  let found: Weapon | null = null;
  for (const cand of top) {
    if (c.played.includes(cand.uci) && c.played[0] === cand.uci) continue; // c'est déjà son coup
    const cost = best.cp - cand.cp;
    if (cost > 30 || cand.cp < -40) continue;
    const rarity = masterRarity(masters, cand.uci);
    if (!rarity) continue;
    const after = play(c.fen, cand.uci);
    const replies = await analyse(after, depth - 2, 5); // point de vue de l'adversaire
    const def = replies[0];
    if (!def) continue;
    const holding = replies.filter((r) => def.cp - r.cp <= 50);
    const realCost = Math.max(cost, best.cp + def.cp);
    if (realCost > 30) continue;
    // réponses naturelles : recherche courte (ce que l'adversaire trouve sans calculer longtemps)
    const shallow = await analyse(after, 6, 5);
    const traps: WeaponTrap[] = [];
    for (const r of shallow.filter((x) => x.cp >= (shallow[0]?.cp ?? 0) - 40)) {
      if (holding.some((h) => h.uci === r.uci)) continue;
      const fenT = play(after, r.uci);
      const refute = (await analyse(fenT, depth - 3, 1))[0];
      if (!refute) continue;
      const evalT = refute.cp; // pour le joueur (au trait)
      const gain = evalT + def.cp;
      if (gain >= 120 && evalT >= 100) {
        const m = new Chess(after).move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] });
        traps.push({ reply: m.san, why: r === shallow[0] ? (m.captured ? "prise naturelle" : "premier réflexe") : (m.captured ? "prise tentante" : "coup tentant"), eval: evalT, gain, punish: sans(fenT, refute.pv, 7) });
      }
    }
    const hard = !!shallow[0] && !holding.some((h) => h.uci === shallow[0]!.uci);
    // gain positionnel au bout de la meilleure défense (position calme)
    const q = new Chess(after);
    let quiet = after;
    for (const u of def.pv.slice(0, 10)) { let mv; try { mv = q.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; } if (!mv.captured && !q.inCheck()) quiet = q.fen(); }
    const themes = positionalGains(c.fen, quiet, side).filter((t) => t.key !== "material").slice(0, 3);
    const DURABLE = new Set(["outpost", "isolated", "backward", "bad-bishop", "color", "passed", "bishops"]);
    const positional = realCost <= 15 && themes.some((t) => DURABLE.has(t.key) && t.weight >= 5) && themes.reduce((a, t) => a + t.weight, 0) >= 11;
    const concrete = traps.length > 0 || (hard && holding.length <= 2);
    if (!concrete && !positional) continue;
    const score = Math.min(100, Math.round(traps.reduce((a, t) => a + Math.min(25, t.gain / 12), 0) + (hard ? 15 + Math.max(0, 4 - holding.length) * 6 : 0) + Math.max(0, 25 - realCost / 2) + 10));
    const w: Weapon = {
      kind: "arme", side, rep: "perso", line: "Ta ligne", prefix: c.before.join(" "), ply: c.before.length, fen: c.fen,
      move: san(c.fen, cand.uci) ?? cand.uci, uci: cand.uci, mainMove: san(c.fen, best.uci) ?? best.uci, mainEval: best.cp, eval: -def.cp, cost: realCost,
      rarity, bestDefense: sans(after, def.pv, 8), holding: holding.map((h) => san(after, h.uci)).filter((x): x is string => !!x),
      traps: traps.sort((a, b) => b.gain - a.gain).slice(0, 3), hard, precise: null, score,
      repMove: san(c.fen, c.played[0] ?? "") ?? null, themes, ...(concrete ? {} : { style: "positionnel" as const }),
    };
    if (!found || w.score > found.score) found = w;
  }
  return found;
}
