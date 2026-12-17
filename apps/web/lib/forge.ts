import { Chess } from "chess.js";
import { keeps, type TbCategory } from "./tablebase";

/**
 * La forge à quiz : à partir d'une simple position (un diagramme de livre, une fiche de finale), fabriquer des jeux
 * sans que personne n'ait à taper de réponse. La vérité vient d'un « oracle » : les tables de finales (exactes,
 * 7 pièces au plus) ou, à défaut, le moteur.
 *
 * Paire minimale : la même position avec UNE pièce déplacée d'une case (ou le trait donné à l'autre camp), dont le
 * verdict change. C'est ce qui apprend la frontière exacte d'une règle.
 */

export interface OracleMove { uci: string; san: string; category: TbCategory }
export interface OracleResult {
  /** verdict pour le camp au trait */
  category: TbCategory;
  /** coups du camp au trait avec le verdict pour LUI après le coup (tables seulement) */
  moves: OracleMove[] | null;
  best: string | null;
  source: "tables" | "moteur";
  /** évaluation du moteur pour le camp au trait (centipions), quand c'est lui qui juge */
  cp?: number;
  /** les tables auraient dû répondre (7 pièces au plus) mais étaient injoignables : le moteur a pris le relais */
  fallback?: boolean;
}
export type Oracle = (fen: string) => Promise<OracleResult | null>;

/** Résultat vu des Blancs : « w » les Blancs gagnent, « b » les Noirs gagnent. */
export type Outcome = "w" | "draw" | "b";

export function outcome(fen: string, category: TbCategory): Outcome {
  if (category === "draw") return "draw";
  const white = fen.split(" ")[1] !== "b";
  return (category === "win") === white ? "w" : "b";
}

/** Le moteur n'est cru que lorsqu'il est net : un gain franc, ou une égalité franche. */
export function confident(o: OracleResult | null): o is OracleResult {
  if (!o) return false;
  if (o.source === "tables") return true;
  if (o.cp === undefined) return false;
  return o.category === "draw" ? Math.abs(o.cp) <= 60 : Math.abs(o.cp) >= 400;
}

export type Tweak =
  | { kind: "move"; piece: "k" | "q" | "r" | "b" | "n" | "p"; color: "w" | "b"; from: string; to: string }
  | { kind: "turn"; to: "w" | "b" };

const FILES = "abcdefgh";
const sqName = (f: number, r: number) => `${FILES[f]}${r + 1}`;
const PRIORITY: Record<string, number> = { k: 0, p: 1, r: 2, q: 3, b: 4, n: 5 };

/** Position légale où le camp au trait peut jouer : l'autre camp n'est pas en échec, pas de pion sur la 1re/8e. */
function legal(fen: string): boolean {
  try {
    const c = new Chess(fen);
    const parts = fen.split(" ");
    parts[1] = parts[1] === "w" ? "b" : "w";
    const other = new Chess(parts.join(" "), { skipValidation: true });
    return !other.inCheck() && c.moves().length > 0;
  } catch { return false; }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Les voisines d'une position : chaque pièce déplacée d'une case (rois et pions d'abord, ce sont eux qui font les
 * règles de finale), puis le trait donné à l'autre camp. Ordre stable pour une même position, varié d'une position
 * à l'autre.
 */
export function tweaks(fen: string): Array<{ fen: string; tweak: Tweak }> {
  const [, turn = "w"] = fen.split(" ");
  const c = new Chess(fen);
  const grid = c.board(); // grid[0] = 8e rangée
  const at = (f: number, r: number) => grid[7 - r]![f];
  const out: Array<{ fen: string; tweak: Tweak; rank: number }> = [];
  const seed = hash(fen);
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const pc = at(f, r);
      if (!pc) continue;
      for (const [df, dr] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const) {
        const nf = f + df, nr = r + dr;
        if (nf < 0 || nf > 7 || nr < 0 || nr > 7 || at(nf, nr)) continue;
        if (pc.type === "p" && (nr === 0 || nr === 7)) continue;
        const n = new Chess();
        n.clear();
        for (let rr = 0; rr < 8; rr++) for (let ff = 0; ff < 8; ff++) {
          const q = at(ff, rr);
          if (q && !(ff === f && rr === r)) n.put({ type: q.type, color: q.color }, sqName(ff, rr) as never);
        }
        n.put({ type: pc.type, color: pc.color }, sqName(nf, nr) as never);
        const placement = n.fen().split(" ")[0];
        const nfen = `${placement} ${turn} - - 0 1`;
        if (!legal(nfen)) continue;
        const rank = PRIORITY[pc.type]! * 1000 + (hash(`${seed}:${f}${r}${nf}${nr}`) % 1000);
        out.push({ fen: nfen, tweak: { kind: "move", piece: pc.type, color: pc.color, from: sqName(f, r), to: sqName(nf, nr) }, rank });
      }
    }
  }
  const other = turn === "w" ? "b" : "w";
  const turned = `${fen.split(" ")[0]} ${other} - - 0 1`;
  if (legal(turned)) out.push({ fen: turned, tweak: { kind: "turn", to: other }, rank: 9000 });
  return out.sort((a, b) => a.rank - b.rank).map(({ fen: f, tweak }) => ({ fen: f, tweak }));
}

const PIECE: Record<string, [string, boolean]> = { k: ["Roi", false], q: ["Dame", true], r: ["Tour", true], b: ["Fou", false], n: ["Cavalier", false], p: ["Pion", false] };

/** « Roi noir : e7 → e6 », « Trait aux Noirs au lieu des Blancs » */
export function tweakLabel(t: Tweak): string {
  if (t.kind === "turn") return t.to === "b" ? "Trait aux Noirs au lieu des Blancs" : "Trait aux Blancs au lieu des Noirs";
  const [name, fem] = PIECE[t.piece]!;
  const col = t.color === "w" ? (fem ? "blanche" : "blanc") : (fem ? "noire" : "noir");
  return `${name} ${col} : ${t.from} → ${t.to}`;
}

export interface Pair {
  /** la position d'origine */
  a: { fen: string; category: TbCategory; outcome: Outcome };
  /** sa voisine au verdict différent */
  b: { fen: string; category: TbCategory; outcome: Outcome };
  tweak: Tweak;
  source: "tables" | "moteur";
  /** voisines essayées pour la trouver */
  probes: number;
}

/**
 * Cherche une paire minimale autour de `fen`. Les voisines sont interrogées par petits paquets ; on garde la
 * première dont le verdict (vu des Blancs) diffère, quand l'oracle est sûr de lui des deux côtés.
 * `exclude` : positions déjà proposées (pour « une autre paire »).
 */
export async function findPair(fen: string, oracle: Oracle, opts: { max?: number; batch?: number; exclude?: readonly string[]; onProbe?: (n: number) => void } = {}): Promise<Pair | null> {
  const { max = 28, batch = 4, exclude = [] } = opts;
  const base = await oracle(fen);
  if (!confident(base)) return null;
  const a = { fen, category: base.category, outcome: outcome(fen, base.category) };
  const cands = tweaks(fen).filter((t) => !exclude.includes(t.fen)).slice(0, max);
  let probes = 0;
  for (let i = 0; i < cands.length; i += batch) {
    const chunk = cands.slice(i, i + batch);
    const res = await Promise.all(chunk.map((c) => oracle(c.fen)));
    probes += chunk.length;
    opts.onProbe?.(probes);
    for (let j = 0; j < chunk.length; j++) {
      const o = res[j]!;
      if (!confident(o)) continue;
      const out = outcome(chunk[j]!.fen, o.category);
      if (out !== a.outcome) {
        return { a, b: { fen: chunk[j]!.fen, category: o.category, outcome: out }, tweak: chunk[j]!.tweak, source: base.source === "tables" && o.source === "tables" ? "tables" : "moteur", probes };
      }
    }
  }
  return null;
}

const SCORE: Record<Outcome, number> = { b: 0, draw: 1, w: 2 };

/** La question d'une paire : on demande toujours la position la meilleure pour les Blancs. */
export function pairQuestion(p: Pair): { question: string; answer: "a" | "b" } {
  const answer = SCORE[p.a.outcome] > SCORE[p.b.outcome] ? "a" : "b";
  const best = answer === "a" ? p.a.outcome : p.b.outcome;
  return { question: best === "w" ? "Dans laquelle les Blancs gagnent-ils ?" : "Dans laquelle les Blancs sauvent-ils la nulle ?", answer };
}

export const OUTCOME_LABEL: Record<Outcome, string> = { w: "Les Blancs gagnent", draw: "Nulle", b: "Les Noirs gagnent" };

/**
 * Le coup unique : quand UN seul coup garde le meilleur verdict (gain ou nulle), c'est une vraie question « trouve-le ».
 * Seules les tables le savent avec certitude.
 */
export function uniqueMove(o: OracleResult | null): OracleMove | null {
  if (!o || o.source !== "tables" || !o.moves || o.category === "loss") return null;
  const holders = o.moves.filter((m) => keeps(m.category, o.category));
  return holders.length === 1 ? holders[0]! : null;
}
