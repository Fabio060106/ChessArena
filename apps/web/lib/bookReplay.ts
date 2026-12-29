/**
 * « Rejouer d'ici » dans les entraînements du livre : en remontant les coups (← ou ‹), on choisit une position passée
 * et l'exercice reprend à cet endroit (les coups qui comptent sont redemandés).
 */

const key = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

/**
 * Le demi-coup de la ligne affiché par une position passée. `keys[i]` : la position après `i` demi-coups de la ligne ;
 * `back` : de combien de positions on a reculé. On essaie d'abord la correspondance exacte (une position par coup),
 * puis la dernière occurrence de la position avant le coup actuel (après une réfutation montrée, par exemple).
 * null : la position n'est pas sur la ligne (un coup de réfutation).
 */
export function plyOfView(keys: readonly string[], ply: number, fen: string, back: number): number | null {
  const k = key(fen);
  const guess = ply - back;
  if (guess >= 0 && guess < keys.length && keys[guess] === k) return guess;
  for (let i = Math.min(ply, keys.length - 1); i >= 0; i--) if (keys[i] === k) return i;
  return null;
}

/**
 * Où reprendre quand on revient au demi-coup `target` de la ligne `li`. Après l'écart de la variante, on reste dans la
 * variante. Avant l'écart, on retourne dans la ligne d'où part la variante (celle qui passe par cette position et suit
 * le plus longtemps la ligne actuelle) ; si elle n'est pas dans la liste, on reprend au début de la variante.
 */
export function replayPoint(lines: ReadonlyArray<{ path: readonly number[]; start: number }>, li: number, target: number): { li: number; ply: number } {
  const cur = lines[li];
  if (!cur || target >= cur.start) return { li, ply: target };
  let best = -1, shared = -1;
  lines.forEach((l, k) => {
    if (k === li || l.start > target) return;
    let s = 0;
    while (s < l.path.length && s < cur.path.length && l.path[s] === cur.path[s]) s++;
    if (s >= target && s > shared) { best = k; shared = s; }
  });
  return best >= 0 ? { li: best, ply: target } : { li, ply: cur.start };
}

/** Les positions (clés) d'une ligne : après 0, 1, 2… demi-coups. */
export function lineKeys(fens: readonly string[]): string[] {
  return fens.map(key);
}
