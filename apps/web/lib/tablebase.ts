/** Tables de finales (Syzygy, via l'API de Lichess) : verdict exact d'une position de 7 pièces au plus. */
export type TbCategory = "win" | "draw" | "loss";

export interface TablebaseRaw {
  category?: string;
  dtz?: number | null;
  dtm?: number | null;
  moves?: Array<{ uci: string; san: string; category?: string; dtz?: number | null; dtm?: number | null }>;
}

export interface TablebaseResult {
  /** verdict pour le camp au trait */
  category: TbCategory;
  dtm: number | null;
  /** coups du camp au trait, du meilleur au pire, avec le verdict pour LUI après le coup */
  moves: Array<{ uci: string; san: string; category: TbCategory; dtm: number | null; dtz: number | null }>;
}

/** Les « victoires maudites » (règle des 50 coups) comptent comme des nulles en partie. */
function simple(c: string | undefined): TbCategory | null {
  if (c === "win") return "win";
  if (c === "loss") return "loss";
  if (c === "draw" || c === "cursed-win" || c === "blessed-loss") return "draw";
  return null;
}
const flip = (c: TbCategory): TbCategory => (c === "win" ? "loss" : c === "loss" ? "win" : "draw");

/**
 * Normalise la réponse de Lichess. Pour chaque coup, l'API donne le verdict du point de vue du camp qui joue
 * ENSUITE (l'adversaire) : on le retourne pour l'avoir du point de vue de celui qui joue le coup.
 */
export function normalizeTablebase(raw: TablebaseRaw): TablebaseResult {
  const category = simple(raw.category) ?? "draw";
  let moves = (raw.moves ?? []).flatMap((m) => {
    const c = simple(m.category);
    return c ? [{ uci: m.uci, san: m.san, category: flip(c), dtm: m.dtm ?? null, dtz: m.dtz ?? null }] : [];
  });
  // garde-fou : si le meilleur coup contredit le verdict de la position, l'API donnait déjà notre point de vue
  if (moves[0] && category !== "draw" && moves[0].category !== category) moves = moves.map((m) => ({ ...m, category: flip(m.category) }));
  return { category, dtm: raw.dtm ?? null, moves };
}

export const pieceCount = (fen: string) => (fen.split(" ")[0] ?? "").replace(/[^a-zA-Z]/g, "").length;

const RANK: Record<TbCategory, number> = { loss: 0, draw: 1, win: 2 };
/** Le coup garde-t-il (au moins) le verdict visé ? */
export const keeps = (after: TbCategory, target: TbCategory) => RANK[after] >= RANK[target];
