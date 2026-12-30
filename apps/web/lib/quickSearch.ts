/** Recherche rapide (Ctrl+K) : les pages du site, tes fichiers, tes amis, les clubs, les tournois, un joueur. */
import { STAKES_TAB } from "./features";

export type SearchKind = "page" | "file" | "friend" | "club" | "tournament" | "player";
export type SearchItem = { kind: SearchKind; label: string; href: string; sub?: string; keywords?: string };

export const KIND_LABEL: Record<SearchKind, string> = { page: "Page", file: "Fichier", friend: "Ami", club: "Club", tournament: "Tournoi", player: "Joueur" };

const ALL_PAGES: SearchItem[] = [
  { kind: "page", label: "Jouer", href: "/play", keywords: "partie gratuite blitz bullet rapide adversaire lancer" },
  { kind: "page", label: "Mises", href: "/mises", keywords: "argent jetons tournoi payant entrée dotation gains" },
  { kind: "page", label: "Tournois", href: "/tournois", keywords: "tournoi arena suisse inscription mise" },
  { kind: "page", label: "Créer un tournoi entre amis", href: "/play?onglet=tournoi", keywords: "créer tournoi organiser amis lien" },
  { kind: "page", label: "Mes jetons", href: "/portefeuille", keywords: "portefeuille jetons argent dépôt retrait solde" },
  { kind: "page", label: "Pass ChessAurum", href: "/pass", keywords: "abonnement commission réduite rake freeroll tickets économies premium" },
  { kind: "page", label: "Fair-play", href: "/fair-play", keywords: "triche anti-triche règles sanction remboursement gains contrôle charte" },
  { kind: "page", label: "Progresser", href: "/progresser", keywords: "entraînement s'entraîner progresser outils" },
  { kind: "page", label: "Ma séance du jour", href: "/repertoire/seance", keywords: "révision quotidienne entraînement erreurs hier séance" },
  { kind: "page", label: "Mes ouvertures", href: "/repertoire", keywords: "répertoire ouvertures fichiers chessbase lichess lignes importer" },
  { kind: "page", label: "Mes erreurs", href: "/tactique", keywords: "tactique erreurs positions ratées exercices thèmes diagnostic points perdus" },
  { kind: "page", label: "Mes livres", href: "/bibliotheque", keywords: "livres livre dvoretsky diagrammes lecture forge exercices bibliothèque manuel finales" },
  { kind: "page", label: "Analyse", href: "/analyse", keywords: "stockfish moteur analyser pgn position" },
  { kind: "page", label: "Mes progrès", href: "/repertoire/progres", keywords: "statistiques série courbe maîtrise" },
  { kind: "page", label: "Test éclair", href: "/repertoire/test", keywords: "quiz test répertoire" },
  { kind: "page", label: "Amis", href: "/amis", keywords: "ami défi série inviter" },
  { kind: "page", label: "Clubs", href: "/clubs", keywords: "club équipe créer rejoindre" },
  { kind: "page", label: "Classement", href: "/classement", keywords: "elo ranking meilleurs joueurs" },
  { kind: "page", label: "Moi", href: "/moi", keywords: "compte réglages affichage thème déconnexion" },
  { kind: "page", label: "Mes parties", href: "/history", keywords: "historique parties jouées" },
  { kind: "page", label: "Mon profil", href: "/profil", keywords: "compte pseudo drapeau" },
  { kind: "page", label: "Premium", href: "/premium", keywords: "abonnement premium tarifs prix payer s'abonner essai" },
];

/** Sans le pôle « Mises » : ni Mises, ni jetons, ni Pass dans la recherche. */
const STAKES_PAGES = new Set(["/mises", "/portefeuille", "/pass"]);
export const PAGES: SearchItem[] = STAKES_TAB ? ALL_PAGES : ALL_PAGES.filter((p) => !STAKES_PAGES.has(p.href));

/** minuscules, sans accents ni ponctuation superflue */
export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9\s'-]/g, " ").replace(/\s+/g, " ").trim();

const words = (s: string) => norm(s).split(/[\s'-]+/).filter(Boolean);

/** Score d'un élément pour une recherche (0 : ne correspond pas). Chaque mot tapé doit trouver sa place. */
export function scoreItem(item: SearchItem, query: string): number {
  const q = norm(query);
  if (!q) return 0;
  const label = norm(item.label), lw = words(item.label), kw = item.keywords ? words(item.keywords) : [];
  // « erreurs » trouve « Mes erreurs » : un mot du titre qui commence comme la recherche compte presque autant
  let score = label === q ? 50 : label.startsWith(q) ? 30 : q.length >= 3 && !q.includes(" ") && lw.slice(1).some((w) => w.startsWith(q)) ? 25 : 0;
  for (const t of q.split(" ")) {
    const best = lw.some((w) => w.startsWith(t)) ? 10 : label.includes(t) ? 6 : kw.some((w) => w.startsWith(t)) ? 3 : 0;
    if (!best) return 0;
    score += best;
  }
  return score;
}

const PSEUDO = /^[A-Za-z0-9_-]{2,24}$/;

/** Les résultats, du plus pertinent au moins pertinent ; sans recherche, des raccourcis utiles. */
export function searchItems(items: readonly SearchItem[], query: string, max = 8): SearchItem[] {
  const q = query.trim();
  if (!q) {
    const pick = (h: string) => PAGES.find((p) => p.href === h)!;
    return [pick("/play"), pick("/repertoire/seance"), ...items.filter((i) => i.kind === "file").slice(0, 3), pick("/tactique"), pick("/tournois")].slice(0, max);
  }
  const KIND_ORDER: SearchKind[] = ["file", "friend", "page", "club", "tournament", "player"];
  const scored = items.map((it) => ({ it, s: scoreItem(it, q) })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || KIND_ORDER.indexOf(a.it.kind) - KIND_ORDER.indexOf(b.it.kind) || a.it.label.localeCompare(b.it.label));
  const found = scored.map((x) => x.it);
  // un nom qui commence comme une page, un fichier, un club… : c'est ça qu'on cherche, pas un joueur
  const obvious = scored.some((x) => x.s >= 30);
  const seen = new Set<string>();
  const out = found.filter((x) => (seen.has(x.href) ? false : (seen.add(x.href), true))).slice(0, max - 1);
  // un pseudo : on propose toujours son profil (sauf si c'est déjà un ami trouvé)
  if (PSEUDO.test(q) && !obvious && !out.some((x) => x.kind === "friend" && norm(x.label) === norm(q))) out.push({ kind: "player", label: `Profil de « ${q} »`, href: `/profil/${encodeURIComponent(q)}`, sub: "voir ses infos publiques" });
  return out.slice(0, max);
}
