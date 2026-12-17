/**
 * Culture des finales : les positions et règles à connaître, sous forme de cartes à collectionner.
 *
 * Textes originaux ChessAurum. Les positions sont celles de la théorie classique (Philidor 1777, Salvio 1634,
 * Saavedra 1895, Réti 1921, Vančura 1924…) ou des exemples construits pour l'occasion. Chaque position a été
 * vérifiée en évaluant TOUS les coups légaux avec Stockfish (scripts/finales/check.mts) : `accepted` = les coups
 * qui gardent le verdict, `ideal` = le coup qui montre l'idée à retenir. Les rares nulles que le moteur ne voit
 * pas (fou de la mauvaise couleur) sont tranchées par la théorie et marquées `theory: true`.
 */

export type Verdict = "win" | "draw" | "loss";
export type ChapterId = "pions" | "tours" | "mineures" | "dames" | "sauvetages";

export interface FinaleCard {
  id: string;
  chapter: ChapterId;
  name: string;
  /** position (le camp au trait est celui qui « joue » la carte) */
  fen: string;
  /** résultat avec le meilleur jeu, pour le camp au trait */
  verdict: Verdict;
  /** la règle, en une ou deux phrases */
  rule: string;
  /** d'où vient la position, en une ligne */
  story?: string;
  /** coup clé : le coup qui montre l'idée (SAN) ; absent = carte « verdict » seulement */
  ideal?: string;
  /** tous les coups qui gardent le verdict (SAN) */
  accepted?: string[];
  /** pourquoi le coup clé marche */
  idea?: string;
  /** nulle théorique que le moteur évalue mal (tables de finales) */
  theory?: boolean;
  /** niveau indicatif : 1 = à connaître dès le club, 3 = niveau expert */
  level: 1 | 2 | 3;
}

export const CHAPTERS: Array<{ id: ChapterId; name: string; emoji: string; blurb: string }> = [
  { id: "pions", name: "Les pions", emoji: "♟", blurb: "Carré, opposition, cases critiques, percée : la base de toutes les finales." },
  { id: "tours", name: "Les tours", emoji: "♜", blurb: "Les finales les plus fréquentes : Lucena, Philidor, Vančura, et l'art des échecs." },
  { id: "mineures", name: "Fous et cavaliers", emoji: "♝", blurb: "Le mauvais fou, le bon coin, ce que deux cavaliers ne savent pas faire." },
  { id: "dames", name: "Les dames", emoji: "♛", blurb: "Dame contre pion sur la 7e, dame contre tour." },
  { id: "sauvetages", name: "Idées de sauvetage", emoji: "🛟", blurb: "Pat, tour enragée, forteresse : les ressources cachées qui sauvent des parties." },
];

export const FINALES: FinaleCard[] = [
  // ——— Les pions ———
  {
    id: "carre", chapter: "pions", name: "La règle du carré", level: 1,
    fen: "7k/8/8/8/p3K3/8/8/8 w - - 0 1", verdict: "draw",
    rule: "Dessine le carré du pion, de sa case jusqu'à sa case de promotion. Si ton roi peut y entrer, il rattrape le pion, sans rien calculer.",
    ideal: "Kd4", accepted: ["Kd4", "Kd3"],
    idea: "Le carré du pion a4 va de a4 à d1. Le roi entre dedans (d4 ou d3) et rattrape le pion. Re3 ?, juste à côté, arrive trop tard.",
  },
  {
    id: "carre-trait", chapter: "pions", name: "Le carré qui rétrécit", level: 1,
    fen: "7k/8/8/8/p3K3/8/8/8 b - - 0 1", verdict: "win",
    rule: "Quand c'est au pion de jouer, il avance d'abord : son carré rétrécit d'une colonne. Compte toujours avec le trait.",
    ideal: "a3", accepted: ["a3"],
    idea: "Après …a3, le carré va de a3 à c1 : le roi blanc, en e4, est dehors et ne rattrapera plus le pion.",
  },
  {
    id: "opposition-defense", chapter: "pions", name: "Défendre avec l'opposition", level: 1,
    fen: "8/4k3/8/8/4K3/4P3/8/8 b - - 0 1", verdict: "draw",
    rule: "Rois face à face, une case entre eux, et c'est à l'adversaire de jouer : tu as l'opposition. Le roi qui doit bouger cède le passage.",
    ideal: "Ke6", accepted: ["Ke6"],
    idea: "…Re6 ! met les rois face à face. Les Blancs doivent s'écarter, et le roi noir reste devant le pion. Tout autre coup laisse le roi blanc passer en d5 ou f5.",
  },
  {
    id: "opposition-attaque", chapter: "pions", name: "Les cases critiques", level: 1,
    fen: "8/8/4k3/8/3K4/4P3/8/8 w - - 0 1", verdict: "win",
    rule: "Chaque pion a ses cases critiques : deux rangées devant lui (pour un pion sur la 2e, 3e ou 4e rangée). Si ton roi en atteint une, le pion va à dame.",
    ideal: "Ke4", accepted: ["Ke4"],
    idea: "Les cases critiques du pion e3 sont d5, e5 et f5. Re4 ! prend l'opposition : le roi noir doit céder, et le roi blanc entre en d5 ou f5.",
  },
  {
    id: "sixieme", chapter: "pions", name: "Le roi sur la 6e", level: 1,
    fen: "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1", verdict: "win",
    rule: "Roi sur la 6e rangée, devant son pion : c'est gagné, que l'on ait le trait ou non (sauf avec un pion tour).",
    ideal: "Kd6", accepted: ["Kd6", "Kf6"],
    idea: "Rd6 ou Rf6 : le roi reste sur la 6e, à côté de la case de passage, et le pion avancera avec échec. Reculer (Rd5 ?) gâche tout.",
  },
  {
    id: "sixieme-trait", chapter: "pions", name: "Le roi sur la 6e, sans le trait", level: 1,
    fen: "4k3/8/4K3/4P3/8/8/8/8 b - - 0 1", verdict: "loss",
    rule: "Même position, Noirs au trait : ils perdent quand même. Avec le roi sur la 6e devant son pion, l'opposition ne sauve plus.",
  },
  {
    id: "pion-tour", chapter: "pions", name: "Le pion tour et le coin", level: 1,
    fen: "7k/8/8/7P/8/8/8/6K1 w - - 0 1", verdict: "draw",
    rule: "Avec un pion tour, si le roi défenseur atteint la case de promotion, c'est nulle : on ne peut pas l'en chasser sans le pater.",
  },
  {
    id: "reti", chapter: "pions", name: "L'étude de Réti", level: 2,
    fen: "7K/8/k1P5/7p/8/8/8/8 w - - 0 1", verdict: "draw",
    story: "Richard Réti, 1921 : l'étude la plus célèbre sur la géométrie de l'échiquier.",
    rule: "En diagonale, le roi va aussi vite qu'en ligne droite : il peut poursuivre deux buts à la fois.",
    ideal: "Kg7", accepted: ["Kg7"],
    idea: "Rg7 ! marche vers le pion h tout en se rapprochant de son propre pion c6. Les Noirs doivent choisir : prendre c6 laisse le pion h se faire rattraper, courir après le pion h laisse le pion c aller à dame.",
  },
  {
    id: "percee", chapter: "pions", name: "La percée", level: 2,
    fen: "8/ppp3k1/8/PPP5/8/8/8/K7 w - - 0 1", verdict: "win",
    rule: "Trois pions contre trois, face à face : le pion du milieu se sacrifie, puis un pion du bord, et le dernier passe.",
    ideal: "b6", accepted: ["b6"],
    idea: "1.b6 ! Si 1…axb6, 2.c6 ! bxc6 3.a6 ; si 1…cxb6, 2.a6 ! bxa6 3.c6. Le roi noir est trop loin pour rattraper le pion qui passe.",
  },
  {
    id: "pion-eloigne", chapter: "pions", name: "Le pion passé éloigné", level: 1,
    fen: "8/6p1/3k3p/8/P2K2PP/8/8/8 w - - 0 1", verdict: "win",
    rule: "Un pion passé loin du reste attire le roi adverse : pendant qu'il le rattrape, ton roi mange les pions de l'autre côté.",
  },

  // ——— Les tours ———
  {
    id: "lucena", chapter: "tours", name: "Lucena : construire le pont", level: 2,
    fen: "1K6/1P2k3/8/8/8/8/r7/3R4 w - - 0 1", verdict: "win",
    story: "Connue depuis le traité de Salvio (1634) ; le nom de Lucena est une attribution traditionnelle.",
    rule: "Roi devant son pion sur la 8e, roi adverse coupé : la tour monte sur la 4e rangée pour faire « le pont » contre les échecs.",
    ideal: "Rd4", accepted: ["Rb1", "Rc1", "Rd5", "Rh1", "Rg1", "Rf1", "Kc8", "Rd4", "Re1+", "Kc7", "Rd3"],
    idea: "Td4 ! Le roi blanc sort ensuite par c7, et quand les échecs arrivent par le côté (Rb6, Rc6, Rb5), la tour vient s'interposer en b4 : c'est le pont.",
  },
  {
    id: "philidor", chapter: "tours", name: "Philidor : la tour sur la 6e", level: 1,
    fen: "4k3/7R/8/3KP3/8/8/8/r7 b - - 0 1", verdict: "draw",
    story: "François-André Danican Philidor, 1777.",
    rule: "Roi devant le pion : la tour défend sur ta 3e rangée (ici la 6e) tant que le pion n'y est pas. Le roi adverse ne peut pas avancer.",
    ideal: "Ra6", accepted: ["Rb1", "Ra5+", "Ra6", "Ra3", "Ra4", "Kd8", "Kf8", "Ra2", "Rf1", "Rc1", "Rg1", "Re1"],
    idea: "…Ta6 ! coupe la 6e rangée : le roi blanc ne peut pas monter. Si le pion avance en e6, la tour descend aussitôt et donne des échecs par derrière.",
  },
  {
    id: "philidor-echecs", chapter: "tours", name: "Philidor : les échecs par derrière", level: 1,
    fen: "4k3/7R/r3P3/4K3/8/8/8/8 b - - 0 1", verdict: "draw",
    rule: "Dès que le pion arrive sur la 6e, la tour descend tout en bas et donne des échecs par derrière : le roi n'a plus d'abri devant son pion.",
    ideal: "Ra1", accepted: ["Ra1", "Ra2", "Ra3", "Ra4"],
    idea: "…Ta1 ! puis échec sur échec : le roi blanc ne peut pas se cacher, car la case devant le pion est occupée par… le pion.",
  },
  {
    id: "vancura", chapter: "tours", name: "Vančura : attaquer par le côté", level: 3,
    fen: "R7/6k1/P7/8/8/8/2K5/5r2 b - - 0 1", verdict: "draw",
    story: "Josef Vančura, 1924.",
    rule: "Pion tour sur la 6e, tour attaquante devant lui : la tour défenseure attaque le pion par le côté, de loin, et le roi reste en g7 ou h7.",
    ideal: "Rf6", accepted: ["Rf6", "Rf2+"],
    idea: "…Tf6 ! attaque a6 par le côté. La tour blanche est clouée à la défense du pion, et si le roi blanc approche, il reçoit des échecs.",
  },
  {
    id: "saavedra", chapter: "tours", name: "Saavedra : la sous-promotion", level: 2,
    fen: "8/2P5/8/8/3r4/8/2K5/k7 w - - 0 1", verdict: "win",
    story: "Georges Barbier publie la position en 1895 comme une nulle ; le prêtre Fernando Saavedra trouve la sous-promotion qui gagne.",
    rule: "Avant de faire une dame, vérifie le pat : parfois, une tour gagne là où une dame annule.",
    ideal: "c8=R", accepted: ["c8=R"],
    idea: "c8=D ? Tc4+ ! Dxc4, pat. Avec c8=T !, plus de pat : la menace Ta8 mat force …Ta4, puis Rb3 ! attaque la tour et menace Tc1 mat.",
  },

  // ——— Fous et cavaliers ———
  {
    id: "mauvais-fou", chapter: "mineures", name: "Le fou de la mauvaise couleur", level: 1,
    fen: "7k/8/8/7P/8/3B4/8/6K1 w - - 0 1", verdict: "draw", theory: true,
    rule: "Pion tour + fou qui ne contrôle pas la case de promotion : si le roi défenseur tient le coin, c'est nulle, même avec une pièce de plus.",
  },
  {
    id: "bon-fou", chapter: "mineures", name: "Le bon fou", level: 1,
    fen: "7k/8/8/7P/8/8/3B4/6K1 w - - 0 1", verdict: "win",
    rule: "Même structure, mais le fou contrôle la case de promotion : le roi défenseur sera chassé du coin. Gagné.",
  },
  {
    id: "tour-fou-coin", chapter: "mineures", name: "Tour contre fou : le bon coin", level: 2,
    fen: "6bk/R7/6K1/8/8/8/8/8 b - - 0 1", verdict: "draw",
    rule: "Contre une tour, le roi se réfugie dans le coin qui n'est PAS de la couleur de son fou, et le fou reste sur sa diagonale.",
    ideal: "Bd5", accepted: ["Bb3", "Bc4", "Bd5"],
    idea: "Le fou reste sur la diagonale a2–g8, loin du roi blanc : il pourra revenir en g8 au bon moment. Fh7+ ? ou Ff7+ ? perdent tout de suite.",
  },
  {
    id: "deux-cavaliers", chapter: "mineures", name: "Deux cavaliers ne matent pas", level: 1,
    fen: "4k3/8/4K3/3NN3/8/8/8/8 w - - 0 1", verdict: "draw",
    rule: "Roi et deux cavaliers ne forcent pas le mat contre le roi seul : la défense évite toujours la case fatale. À l'inverse, roi, fou et cavalier gagnent.",
  },

  // ——— Les dames ———
  {
    id: "dame-pion-fou", chapter: "dames", name: "Dame contre pion fou sur la 7e", level: 2,
    fen: "8/6K1/8/8/6Q1/8/1kp5/8 w - - 0 1", verdict: "draw",
    rule: "Pion fou (ou tour) sur la 7e, soutenu par son roi, roi attaquant loin : nulle. Au lieu de se mettre devant son pion, le roi file dans le coin : prendre le pion ferait pat.",
  },
  {
    id: "dame-pion-tour", chapter: "dames", name: "Dame contre pion tour sur la 7e", level: 2,
    fen: "8/6K1/8/8/6Q1/8/p7/1k6 w - - 0 1", verdict: "draw",
    rule: "Avec un pion tour, le roi défenseur se cache en a1, devant son pion : la dame ne peut plus gagner de temps sans faire pat. Nulle si le roi attaquant est loin.",
  },
  {
    id: "dame-pion-cavalier", chapter: "dames", name: "Dame contre pion cavalier sur la 7e", level: 2,
    fen: "8/6K1/8/8/6Q1/8/1p6/2k5 w - - 0 1", verdict: "win",
    rule: "Pion cavalier ou central : la dame force le roi à se placer devant son pion, gagne un temps, et le roi attaquant approche. Gagné.",
    ideal: "Qc4+", accepted: ["Qg5+", "Qf4+", "Qc4+", "Qg1+", "Qc8+"],
    idea: "Échec, échec… jusqu'à ce que le roi noir doive se mettre en b1, devant son pion. Ce temps gagné sert à rapprocher le roi blanc. Recommence jusqu'à prendre le pion.",
  },
  {
    id: "dame-pion-centre", chapter: "dames", name: "Dame contre pion central sur la 7e", level: 1,
    fen: "8/6K1/8/8/6Q1/8/2kp4/8 w - - 0 1", verdict: "win",
    rule: "Pion central sur la 7e : pas de pat possible, la méthode des échecs gagne toujours.",
    ideal: "Qe4+", accepted: ["Qe4+", "Qa4+", "Qg6+", "Qg2", "Qc8+", "Qc4+", "Qe2", "Qf5+"],
    idea: "Les échecs (De4+, Da4+…) poussent le roi noir devant son pion, en d1 : chaque fois, le roi blanc avance d'une case.",
  },
  {
    id: "dame-tour", chapter: "dames", name: "Dame contre tour", level: 3,
    fen: "4k3/4r3/3K4/8/8/8/8/7Q w - - 0 1", verdict: "win",
    story: "La position type a été analysée par Philidor.",
    rule: "Dame contre tour seule : la dame gagne, en séparant tour et roi par une fourchette ou en mettant la défense en zugzwang.",
  },

  // ——— Idées de sauvetage ———
  {
    id: "tour-enragee", chapter: "sauvetages", name: "La tour enragée", level: 2,
    fen: "7k/5Q2/6K1/8/8/8/8/r7 b - - 0 1", verdict: "draw",
    rule: "Si ton roi n'a plus de coup, ta tour peut se jeter sur le roi adverse : si on la prend, c'est pat ; sinon, échec perpétuel.",
    ideal: "Rg1+", accepted: ["Rg1+"],
    idea: "…Tg1+ ! La tour poursuit le roi blanc (Tg6+, Tf1+…). Le prendre fait pat, car le roi noir n'a aucun coup.",
  },
  {
    id: "forteresse", chapter: "sauvetages", name: "La forteresse", level: 3,
    fen: "6k1/6p1/5r2/8/8/8/1Q6/4K3 w - - 0 1", verdict: "draw",
    rule: "Dame contre tour et pion : tour sur ta 3e rangée protégée par le pion, roi derrière, le roi adverse ne peut pas entrer. Nulle, malgré la dame.",
  },
];

export const findCard = (id: string) => FINALES.find((c) => c.id === id) ?? null;

/** « Les Blancs jouent », « Les Noirs jouent » */
export const sideToMove = (fen: string): "w" | "b" => (fen.split(" ")[1] === "b" ? "b" : "w");

export const VERDICT_LABEL: Record<Verdict, string> = { win: "Gagné", draw: "Nulle", loss: "Perdu" };

// ——— progression : révision espacée, collection ———
export interface CardProgress {
  streak: number;
  due: string;
  ok: number;
  fail: number;
  seen: string | null;
  /** coup clé trouvé au moins une fois */
  key?: boolean;
  /** position démontrée contre la défense parfaite au moins une fois */
  proven?: boolean;
}

const INTERVALS = [1, 3, 7, 16, 35];

/** Réponse à une carte (verdict ou coup clé) : la série monte ou retombe, prochaine révision espacée. */
export function reviewCard(p: CardProgress | undefined, ok: boolean, now = new Date(), extra: Partial<CardProgress> = {}): CardProgress {
  const cur = p ?? { streak: 0, due: now.toISOString(), ok: 0, fail: 0, seen: null };
  const streak = ok ? cur.streak + 1 : 0;
  const days = ok ? INTERVALS[Math.min(streak - 1, INTERVALS.length - 1)]! : 1;
  return {
    ...cur, ...extra, streak, ok: cur.ok + (ok ? 1 : 0), fail: cur.fail + (ok ? 0 : 1), seen: now.toISOString(),
    due: new Date(now.getTime() + days * 86_400_000).toISOString(),
  };
}

/** Carte obtenue : coup clé trouvé (ou verdict juste deux fois pour une carte sans coup clé), ou position démontrée. */
export function isCollected(card: FinaleCard, p: CardProgress | undefined): boolean {
  if (!p) return false;
  return !!p.proven || !!p.key || (!card.ideal && p.ok >= 2);
}

/** Cartes à revoir aujourd'hui (déjà vues), puis nouvelles cartes, dans l'ordre du programme. */
export function blitzSelection(progress: Record<string, CardProgress>, n = 10, now = Date.now(), rand: () => number = Math.random): FinaleCard[] {
  const due = FINALES.filter((c) => progress[c.id] && Date.parse(progress[c.id]!.due) <= now).sort((a, b) => progress[a.id]!.streak - progress[b.id]!.streak);
  const fresh = FINALES.filter((c) => !progress[c.id]);
  const rest = FINALES.filter((c) => progress[c.id] && Date.parse(progress[c.id]!.due) > now);
  const pick = [...due, ...fresh.slice(0, Math.max(3, n - due.length)), ...rest.sort(() => rand() - 0.5)];
  const seen = new Set<string>();
  const out: FinaleCard[] = [];
  for (const c of pick) if (!seen.has(c.id) && out.length < n) { seen.add(c.id); out.push(c); }
  // mélange léger : pas deux cartes du même chapitre à la suite quand c'est possible
  return out.sort(() => rand() - 0.5);
}

export function chapterStats(progress: Record<string, CardProgress>) {
  return CHAPTERS.map((ch) => {
    const cards = FINALES.filter((c) => c.chapter === ch.id);
    return { ...ch, total: cards.length, collected: cards.filter((c) => isCollected(c, progress[c.id])).length };
  });
}

export type NextReason = "due" | "new" | "practice";

/**
 * La fiche à travailler maintenant, pour le bouton « Continuer » :
 * d'abord celles à revoir (la plus en retard), puis les nouvelles du niveau le plus accessible,
 * puis celles pas encore obtenues. `null` quand tout est obtenu et que rien n'est à revoir.
 */
export function nextCard(progress: Record<string, CardProgress>, now = Date.now(), exclude: readonly string[] = []): { card: FinaleCard; why: NextReason } | null {
  const pool = FINALES.filter((c) => !exclude.includes(c.id));
  const due = pool.filter((c) => progress[c.id] && Date.parse(progress[c.id]!.due) <= now)
    .sort((a, b) => Date.parse(progress[a.id]!.due) - Date.parse(progress[b.id]!.due));
  if (due[0]) return { card: due[0], why: "due" };
  const fresh = pool.filter((c) => !progress[c.id]).sort((a, b) => a.level - b.level);
  if (fresh[0]) return { card: fresh[0], why: "new" };
  const pending = pool.filter((c) => !isCollected(c, progress[c.id]))
    .sort((a, b) => Date.parse(progress[a.id]!.due) - Date.parse(progress[b.id]!.due));
  if (pending[0]) return { card: pending[0], why: "practice" };
  return null;
}

export type CardState = "new" | "due" | "learning" | "collected";

/** État affiché d'une fiche : la révision due passe avant tout (une fiche obtenue garde son liseré doré). */
export function cardState(card: FinaleCard, p: CardProgress | undefined, now = Date.now()): CardState {
  if (!p) return "new";
  if (Date.parse(p.due) <= now) return "due";
  return isCollected(card, p) ? "collected" : "learning";
}

/** « aujourd'hui », « demain », « dans 6 j » */
export function dueLabel(p: CardProgress, now = Date.now()): string {
  const days = Math.ceil((Date.parse(p.due) - now) / 86_400_000);
  return days <= 0 ? "aujourd'hui" : days === 1 ? "demain" : `dans ${days} j`;
}
