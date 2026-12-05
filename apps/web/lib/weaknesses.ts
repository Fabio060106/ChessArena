import { Chess } from "chess.js";
import type { Color } from "@chessarena/shared";
import type { MasterMove } from "./masterDb";
import type { EvalEntry, RepNode, Tree } from "./repertoire";
import { winPct } from "./engine";

/**
 * Les faiblesses d'un répertoire, du 1er au 15e coup, triées par ce qu'elles coûtent en pratique :
 * - « trou » : une réponse adverse fréquente (ou qui réussit bien) chez les maîtres que le répertoire ne prévoit pas ;
 * - « erreur » : un coup du répertoire que Stockfish juge nettement inférieur au meilleur ;
 * - « sous-performe » : un coup qui marque nettement moins bien chez les maîtres qu'une alternative (écart significatif) ;
 * - « s'arrête tôt » : une ligne qui s'arrête alors que la théorie des maîtres continue largement.
 * La priorité combine la gravité et la probabilité d'arriver dans la position (d'après les choix des maîtres adverses).
 */

export type WeaknessKind = "hole" | "danger" | "error" | "underperforms" | "short";

export interface Weakness {
  id: string;
  kind: WeaknessKind;
  /** demi-coups joués avant la position */
  ply: number;
  /** numéro du coup concerné (1 = premier coup) */
  moveNo: number;
  /** coups SAN depuis le départ jusqu'à la position */
  before: string[];
  /** le coup en cause (le tien, ou la réponse adverse non prévue) */
  move: string | null;
  fen: string;
  /** probabilité (0..1) d'arriver dans la position contre un adversaire qui joue comme les maîtres */
  reach: number;
  priority: number;
  title: string;
  detail: string;
  /** ce qu'il faudrait jouer / préparer */
  fix: string | null;
}

export interface WeaknessOptions {
  /** demi-coups examinés (30 = jusqu'au 15e coup) */
  maxPly?: number;
  /** signaler les lignes qui s'arrêtent tôt (une base de répertoire ; pas un arbre tiré des parties) */
  checkShort?: boolean;
  /** coups du répertoire à ton trait ; par défaut tous les coups de l'arbre */
  myMoves?: (n: RepNode) => ReadonlyArray<{ uci: string; san: string }>;
}

const key4 = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
const turn = (fen: string): Color => (fen.split(" ")[1] === "b" ? "b" : "w");
const scoreFor = (m: MasterMove, c: Color) => (c === "w" ? m.white : m.black) + m.draw / 2;
const fmt = (n: number) => n.toLocaleString("fr-FR");
const after = (fen: string, uci: string) => {
  const c = new Chess(fen);
  try { c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; }
  return c.fen();
};

/** « 1.e4 c5 2.Nf3 » ; `next` ajouté avec son numéro (« 2…Nc6 »). */
export function line(before: readonly string[], next?: string | null): string {
  const out = before.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${s}` : s));
  if (next) out.push(before.length % 2 === 0 ? `${before.length / 2 + 1}.${next}` : before.length ? next : `1…${next}`);
  return out.join(" ");
}

/**
 * Probabilité d'atteindre chaque position : à ton trait, la part de tes coups ; au trait adverse, la part du coup chez
 * les maîtres (ou dans l'arbre quand la position est trop peu jouée). Le maximum en cas de transposition.
 */
export function reachMap(tree: Tree, masters: ReadonlyMap<string, readonly MasterMove[]>): Map<string, number> {
  const start = [...tree.nodes.values()].find((n) => n.ply === 0);
  const out = new Map<string, number>();
  if (!start) return out;
  out.set(start.key, 1);
  const queue: RepNode[] = [start];
  while (queue.length) {
    const n = queue.shift()!;
    const r = out.get(n.key)!;
    const mine = turn(n.fen) === tree.color;
    const ms = masters.get(n.key) ?? [];
    const mTotal = ms.reduce((s, m) => s + m.games, 0);
    for (const m of n.moves) {
      const f = after(n.fen, m.uci);
      if (!f) continue;
      const k = key4(f);
      const child = tree.nodes.get(k);
      if (!child) continue;
      let share = n.total ? m.count / n.total : 0;
      if (!mine && mTotal >= 20) share = (ms.find((x) => x.uci === m.uci)?.games ?? 0) / mTotal;
      if (mine) share = Math.max(share, 1 / n.moves.length);
      const v = r * share;
      if (v > (out.get(k) ?? 0) + 1e-9) { out.set(k, v); queue.push(child); }
    }
  }
  return out;
}

/** Seuils : en dessous, c'est du bruit statistique. */
export const WEAK = { holeShare: 5, holeGames: 10, dangerScore: 55, dangerGames: 15, minTotal: 20, errorLoss: 7, scoreGames: 20, altGames: 30, shortGames: 60 } as const;

export function findWeaknesses(
  tree: Tree,
  paths: ReadonlyMap<string, readonly string[]>,
  masters: ReadonlyMap<string, readonly MasterMove[]>,
  evals: Readonly<Record<string, EvalEntry>> = {},
  o: WeaknessOptions = {},
): Weakness[] {
  const maxPly = o.maxPly ?? 30;
  const side = tree.color;
  const opp: Color = side === "w" ? "b" : "w";
  const reach = reachMap(tree, masters);
  const out: Weakness[] = [];
  const known = new Set(tree.nodes.keys());
  for (const n of tree.nodes.values()) {
    if (n.ply >= maxPly) continue;
    const before = paths.get(n.key);
    if (!before) continue;
    const r = reach.get(n.key) ?? 0;
    const ms = masters.get(n.key) ?? [];
    const total = ms.reduce((s, m) => s + m.games, 0);
    const moveNo = Math.floor(n.ply / 2) + 1;
    const mine = turn(n.fen) === side;
    const base = { ply: n.ply, moveNo, before: [...before], fen: n.fen, reach: r };

    if (!mine) {
      // trous : réponses adverses non prévues (pas le tout premier coup : c'est le choix de l'ouverture)
      if (n.ply === 0 || total < WEAK.minTotal || !n.moves.length) continue;
      const covered = new Set(n.moves.map((m) => m.uci));
      for (const m of ms) {
        if (covered.has(m.uci)) continue;
        const f = after(n.fen, m.uci);
        if (!f || known.has(key4(f))) continue; // transposition vers une position du répertoire
        const sc = scoreFor(m, opp);
        const frequent = m.share >= WEAK.holeShare && m.games >= WEAK.holeGames;
        const dangerous = m.games >= WEAK.dangerGames && sc >= WEAK.dangerScore;
        if (!frequent && !dangerous) continue;
        const kind: WeaknessKind = frequent ? "hole" : "danger";
        const answer = [...(masters.get(key4(f)) ?? [])].sort((a, b) => b.games - a.games)[0];
        out.push({
          ...base, id: `${n.key}|${m.uci}`, kind, move: m.san,
          priority: r * (frequent ? m.share : 3) * (dangerous ? 1.5 : 1) * 100,
          title: frequent ? `Réponse non préparée : ${line(before, m.san)}` : `Réponse dangereuse non préparée : ${line(before, m.san)}`,
          detail: `${m.share >= 1 ? m.share : "moins de 1"} % des maîtres jouent ${m.san} ici (${fmt(m.games)} parties), ${Math.round(sc)} % de score pour ${opp === "w" ? "les Blancs" : "les Noirs"}.`,
          fix: answer ? `À préparer : chez les maîtres, la réponse la plus jouée est ${answer.san} (${answer.share} % des parties, ${Math.round(scoreFor(answer, side))} % de score pour toi).` : null,
        });
      }
      continue;
    }

    // mes coups
    const mineMoves = o.myMoves ? o.myMoves(n) : n.moves;
    const ev = evals[n.key];
    for (const m of mineMoves) {
      const f = after(n.fen, m.uci);
      if (!f) continue;
      const evAfter = evals[key4(f)];
      // 1) Stockfish : ce que le coup coûte par rapport au meilleur
      if (ev && evAfter && ev.best && ev.best !== m.uci) {
        const pov = (cp: number) => (side === "w" ? winPct(cp) : 100 - winPct(cp));
        const loss = pov(ev.cp) - pov(evAfter.cp);
        if (loss >= WEAK.errorLoss) {
          const pawns = Math.abs(ev.cp - evAfter.cp) / 100;
          out.push({
            ...base, id: `${n.key}|${m.uci}|sf`, kind: "error", move: m.san,
            priority: r * loss * 6,
            title: `Coup douteux : ${line(before, m.san)}`,
            detail: `Stockfish (profondeur ${Math.min(ev.depth, evAfter.depth)}) : ${m.san} coûte ${Math.round(loss)} % de chances de gain (${pawns.toFixed(1).replace(".", ",")} pion).`,
            fix: ev.bestSan ? `Meilleur : ${ev.bestSan}.` : null,
          });
          continue;
        }
      }
      // 2) les maîtres : un écart de score significatif avec une alternative bien jouée
      if (total < WEAK.minTotal) continue;
      const my = ms.find((x) => x.uci === m.uci);
      if (!my || my.games < WEAK.scoreGames) continue;
      const alts = ms.filter((x) => x.uci !== m.uci && x.games >= WEAK.altGames).sort((a, b) => scoreFor(b, side) - scoreFor(a, side));
      const alt = alts[0];
      if (!alt) continue;
      const diff = scoreFor(alt, side) - scoreFor(my, side);
      const se = 100 * Math.sqrt(0.25 * (1 / my.games + 1 / alt.games));
      if (diff >= Math.max(6, 2 * se)) {
        out.push({
          ...base, id: `${n.key}|${m.uci}|m`, kind: "underperforms", move: m.san,
          priority: r * diff * 3,
          title: `Coup qui sous-performe : ${line(before, m.san)}`,
          detail: `${m.san} marque ${Math.round(scoreFor(my, side))} % chez les maîtres (${fmt(my.games)} parties), contre ${Math.round(scoreFor(alt, side))} % pour ${alt.san} (${fmt(alt.games)} parties).`,
          fix: `À étudier : ${alt.san}${alt.share >= 20 ? ", le choix majoritaire" : ""}.`,
        });
      }
    }
    // 3) la ligne s'arrête alors que la théorie continue
    if (o.checkShort && n.ply >= 2 && n.ply < 20) {
      if (!mineMoves.length && total >= WEAK.shortGames) {
        const top = [...ms].sort((a, b) => b.games - a.games)[0]!;
        out.push({
          ...base, id: `${n.key}|short`, kind: "short", move: null,
          priority: r * Math.min(30, total / 40),
          title: `Ta préparation s'arrête au coup ${moveNo} : ${line(before)}`,
          detail: `Les maîtres ont encore ${fmt(total)} parties à partir d'ici ; ${top.san} est joué dans ${top.share} % des cas (${Math.round(scoreFor(top, side))} % pour toi).`,
          fix: `Prolonger la ligne avec ${top.san}.`,
        });
      }
    }
  }
  return out.sort((a, b) => b.priority - a.priority);
}

/** Positions à ton trait du répertoire (et la position après chacun de tes coups) à faire analyser par Stockfish. */
export function engineTodo(tree: Tree, evals: Readonly<Record<string, EvalEntry>>, maxPly = 30, myMoves?: (n: RepNode) => ReadonlyArray<{ uci: string }>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (fen: string) => { const k = key4(fen); if (!seen.has(k) && !evals[k]) { seen.add(k); out.push(fen); } };
  const nodes = [...tree.nodes.values()].filter((n) => n.ply < maxPly && turn(n.fen) === tree.color).sort((a, b) => a.ply - b.ply);
  for (const n of nodes) {
    add(n.fen);
    for (const m of myMoves ? myMoves(n) : n.moves) { const f = after(n.fen, m.uci); if (f && !new Chess(f).isGameOver()) add(f); }
  }
  return out;
}

/** Nombre de faiblesses par numéro de coup (pour la frise 1 → 15). */
export function byMove(ws: readonly Weakness[], maxMove = 15): number[] {
  const out = Array.from({ length: maxMove }, () => 0);
  for (const w of ws) if (w.moveNo <= maxMove) out[w.moveNo - 1]!++;
  return out;
}
