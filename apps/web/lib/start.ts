import type { StartGoal } from "./settings";

/**
 * Premier passage guidé, comme sur les sites récents : une question à l'inscription (ce qui t'amène), puis une
 * liste « Bien démarrer » de 4 ou 5 étapes, la première déjà cochée. Chaque étape se coche toute seule quand le
 * joueur l'a vraiment faite (rien à déclarer) ; la liste mène au premier vrai résultat, pas à une visite guidée.
 */

export const GOALS: ReadonlyArray<{ id: StartGoal; icon: string; title: string; desc: string }> = [
  { id: "jouer", icon: "⚔️", title: "Jouer des parties", desc: "Un adversaire de ton niveau en quelques secondes, en bullet, blitz ou rapide." },
  { id: "tournois", icon: "🏆", title: "Des tournois avec mon club ou mes amis", desc: "Rejoindre un club, s'inscrire au tournoi du soir, inviter ses amis." },
  { id: "ouvertures", icon: "📚", title: "Apprendre mes ouvertures", desc: "Tes fichiers ChessBase ou Lichess, rejoués de mémoire jusqu'à les savoir." },
  { id: "tactique", icon: "🎯", title: "Progresser en tactique", desc: "Les positions que tu as ratées dans tes propres parties, à retrouver." },
];

export type StepId = "account" | "game" | "fix" | "friend" | "club" | "tournament" | "file" | "session" | "reminder" | "tactic" | "install";

export const STEPS: Record<StepId, { title: string; desc: string; href: string; cta: string }> = {
  account: { title: "Créer ton compte", desc: "C'est fait !", href: "/profil", cta: "Mon profil" },
  game: { title: "Jouer ta première partie", desc: "Choisis une cadence : un adversaire arrive en quelques secondes.", href: "/play", cta: "Jouer" },
  fix: { title: "Corriger tes fautes", desc: "Après une partie, retrouve le coup que tu n'as pas vu.", href: "/tactique", cta: "Corriger" },
  friend: { title: "Ajouter un ami", desc: "Défiez-vous, et suivez vos séries d'entraînement.", href: "/amis", cta: "Ajouter" },
  club: { title: "Rejoindre ou créer ton club", desc: "Classement interne, tournois du club, fichiers partagés.", href: "/clubs", cta: "Voir les clubs" },
  tournament: { title: "T'inscrire à un tournoi", desc: "Le tournoi officiel du soir, ou celui de ton club.", href: "/tournois", cta: "Voir les tournois" },
  file: { title: "Ajouter ton premier fichier", desc: "Importe tes fichiers ChessBase, Lichess ou PGN, ou prends un répertoire tout fait.", href: "/repertoire", cta: "Ajouter" },
  session: { title: "Faire ta première séance", desc: "Quelques lignes rejouées de mémoire, 5 minutes suffisent.", href: "/repertoire/seance", cta: "Commencer" },
  reminder: { title: "Activer le rappel du soir", desc: "Une notification vers 19 h les jours où tu ne t'es pas entraîné.", href: "/repertoire", cta: "Activer" },
  tactic: { title: "Résoudre tes premières positions", desc: "Tirées de tes parties : le coup que tu n'as pas vu.", href: "/tactique", cta: "Résoudre" },
  install: { title: "Installer l'application", desc: "Sur l'écran d'accueil de ton téléphone, en plein écran.", href: "#installer", cta: "Installer" },
};

export const PLANS: Record<StartGoal, StepId[]> = {
  jouer: ["account", "game", "fix", "friend", "install"],
  tournois: ["account", "club", "tournament", "friend", "install"],
  ouvertures: ["account", "file", "session", "reminder", "install"],
  tactique: ["account", "game", "tactic", "reminder", "install"],
};

/** Ce que le site sait déjà du joueur (aucune déclaration : on regarde ce qu'il a vraiment fait). */
export interface StartFacts {
  games: number;
  tournament: boolean;
  friends: number;
  clubs: number;
  files: number;
  trainedDays: number;
  reminder: boolean;
  /** positions corrigées (tactique, erreurs de répertoire) */
  solved: number;
  installed: boolean;
}

export function stepDone(id: StepId, f: StartFacts): boolean {
  switch (id) {
    case "account": return true;
    case "game": return f.games > 0;
    case "fix": case "tactic": return f.solved > 0;
    case "friend": return f.friends > 0;
    case "club": return f.clubs > 0;
    case "tournament": return f.tournament;
    case "file": return f.files > 0;
    case "session": return f.trainedDays > 0;
    case "reminder": return f.reminder;
    case "install": return f.installed;
  }
}

/** La liste du joueur : l'installation seulement sur téléphone (sur ordinateur, l'étape n'a pas de sens). */
export function startProgress(goal: StartGoal, f: StartFacts, mobile: boolean) {
  const steps = PLANS[goal].filter((id) => id !== "install" || mobile).map((id) => ({ id, ...STEPS[id], done: stepDone(id, f) }));
  const done = steps.filter((s) => s.done).length;
  return { steps, done, total: steps.length, next: steps.find((s) => !s.done) ?? null, complete: done === steps.length };
}
