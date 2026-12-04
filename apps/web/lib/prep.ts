import type { Color, OpeningStat, PlayerOpenings } from "@chessarena/shared";

/**
 * Préparer une partie contre un joueur précis : croiser SON arbre d'ouvertures (parties du site) avec le TIEN.
 * - la ligne la plus probable : à ton trait ton coup habituel, au sien son coup le plus fréquent ;
 * - où il te sort de ta préparation (ou toi de la sienne) ;
 * - ses points faibles : les coups après lesquels il marque peu.
 */

/** Ton arbre : clé = coups SAN depuis le départ, valeur = tes coups (et ceux de tes adversaires) les plus joués d'abord. */
export type MyTree = ReadonlyMap<string, ReadonlyArray<{ san: string; count: number }>>;

export interface PrepStep { san: string; by: "me" | "him"; /** part (%) de ses parties / des tiennes à cette position */ share: number; games: number }
export interface PrepLine {
  myColor: Color;
  steps: PrepStep[];
  /** pourquoi la ligne s'arrête */
  end: "my-prep" | "his-prep" | "depth";
  /** au trait adverse, ses autres réponses fréquentes (≥ 20 %) le long de la ligne : à connaître aussi */
  branches: Array<{ before: string[]; san: string; share: number; games: number }>;
  /** ses coups qui lui réussissent mal (score ≤ 35 %, au moins 2 parties), dans la couleur qu'il aura */
  weak: Array<{ before: string[]; san: string; score: number; games: number }>;
  /** nombre de ses parties avec la couleur qu'il aura contre toi */
  hisGames: number;
}

const share = (list: readonly { games?: number; count?: number }[], i: number) => {
  const n = (x: { games?: number; count?: number }) => x.games ?? x.count ?? 0;
  const total = list.reduce((s, x) => s + n(x), 0);
  return total ? Math.round((100 * n(list[i]!)) / total) : 0;
};

export function probableLine(mine: MyTree, his: PlayerOpenings, myColor: Color, maxPly = 14): PrepLine {
  const histree: Record<string, OpeningStat[]> = myColor === "w" ? his.black : his.white;
  const steps: PrepStep[] = [];
  const branches: PrepLine["branches"] = [];
  const before: string[] = [];
  let end: PrepLine["end"] = "depth";
  for (let ply = 0; ply < maxPly; ply++) {
    const key = before.join(" ");
    const myTurn = (ply % 2 === 0) === (myColor === "w");
    if (myTurn) {
      const opts = mine.get(key);
      if (!opts?.length) { end = "my-prep"; break; }
      steps.push({ san: opts[0]!.san, by: "me", share: share(opts, 0), games: opts[0]!.count });
      before.push(opts[0]!.san);
    } else {
      const opts = histree[key];
      if (!opts?.length) { end = "his-prep"; break; }
      opts.forEach((o, i) => { if (i > 0 && share(opts, i) >= 20 && o.games >= 2) branches.push({ before: [...before], san: o.san, share: share(opts, i), games: o.games }); });
      steps.push({ san: opts[0]!.san, by: "him", share: share(opts, 0), games: opts[0]!.games });
      before.push(opts[0]!.san);
    }
  }
  // ses coups faibles (dans la couleur qu'il aura contre toi)
  const weak: PrepLine["weak"] = [];
  const hisColor: Color = myColor === "w" ? "b" : "w";
  for (const [k, opts] of Object.entries(histree)) {
    const ply = k ? k.split(" ").length : 0;
    if ((ply % 2 === 0) !== (hisColor === "w")) continue; // seulement ses coups à lui
    for (const o of opts) if (o.games >= 2 && o.points / o.games <= 0.35) weak.push({ before: k ? k.split(" ") : [], san: o.san, score: Math.round((100 * o.points) / o.games), games: o.games });
  }
  weak.sort((a, b) => a.score - b.score || b.games - a.games);
  const hisGames = (histree[""] ?? []).reduce((s, o) => s + o.games, 0);
  return { myColor, steps, end, branches: branches.slice(0, 5), weak: weak.slice(0, 4), hisGames };
}

/** « 1.e4 c5 2.Nf3 » */
export function numberedSans(sans: readonly string[], start = 0): string {
  return sans.map((s, i) => { const p = start + i; return p % 2 === 0 ? `${p / 2 + 1}.${s}` : i === 0 ? `${Math.floor(p / 2) + 1}…${s}` : s; }).join(" ");
}
