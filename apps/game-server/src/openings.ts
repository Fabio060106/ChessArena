import type { OpeningStat, PlayerOpenings, RepertoireGame } from "@chessarena/shared";

/** Coups SAN d'un PGN (en-têtes, commentaires, variantes et numéros retirés). */
export function sansOf(pgn: string): string[] {
  const body = pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, " ").replace(/\{[^}]*\}/g, " ").replace(/;[^\n]*/g, " ");
  // variantes imbriquées
  let s = body, prev = "";
  while (s !== prev) { prev = s; s = s.replace(/\([^()]*\)/g, " "); }
  return s.split(/\s+/).filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t) && !/^\$\d+$/.test(t)).map((t) => t.replace(/^\d+\.+/, "")).filter(Boolean);
}

/**
 * Arbre d'ouvertures d'un joueur : pour chaque couleur, à chaque position (suite de coups depuis le départ), les coups
 * joués ensuite (les siens et ceux de ses adversaires), avec le nombre de parties et ses points. Limité aux premiers coups.
 */
export function openingTree(pseudo: string, games: readonly RepertoireGame[], maxPly = 14): PlayerOpenings {
  const tree: Record<"w" | "b", Map<string, Map<string, OpeningStat>>> = { w: new Map(), b: new Map() };
  for (const g of games) {
    const sans = sansOf(g.pgn).slice(0, maxPly);
    const pts = g.outcome === "win" ? 1 : g.outcome === "draw" ? 0.5 : 0;
    for (let i = 0; i < sans.length; i++) {
      const key = sans.slice(0, i).join(" ");
      const node = tree[g.color].get(key) ?? new Map<string, OpeningStat>();
      tree[g.color].set(key, node);
      const st = node.get(sans[i]!) ?? { san: sans[i]!, games: 0, points: 0 };
      st.games++; st.points += pts;
      node.set(sans[i]!, st);
    }
  }
  const out = (m: Map<string, Map<string, OpeningStat>>) => Object.fromEntries([...m].map(([k, v]) => [k, [...v.values()].sort((a, b) => b.games - a.games)]));
  return { pseudo, games: games.length, white: out(tree.w), black: out(tree.b) };
}
