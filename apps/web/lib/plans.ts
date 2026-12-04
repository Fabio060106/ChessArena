import type { Theme } from "./positional";

/** Plans des lignes de répertoire (scripts/find-plans.mjs) : suite du moteur et ce qu'elle rapporte positionnellement. */
export interface LinePlan {
  /** centipions du point de vue du camp du répertoire */
  eval: number;
  /** Leela : gains / nulles / pertes (‰) pour le camp du répertoire */
  leela?: [number, number, number] | null;
  plan: string[];
  /** pièces qui font la différence (valeur mesurée par le réseau de Stockfish, par rapport aux autres pièces de leur camp) */
  pieces?: Array<{ text: string; good: boolean }>;
  gains: Theme[];
  concessions: Theme[];
  assets: Theme[];
  counter: Theme[];
}
export interface PlansFile { builtAt: string; depth: number; source: string; reps: Record<string, Record<string, LinePlan>> }

let loading: Promise<PlansFile | null> | null = null;
export function loadPlans(): Promise<PlansFile | null> {
  loading ??= fetch("/plans.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return loading;
}

/** L'évaluation lisible, vue du joueur du répertoire : en ouverture, ±0,3 c'est l'équilibre. */
export function evalLabel(cp: number): string {
  const v = (Math.abs(cp) / 100).toLocaleString("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const sign = cp >= 0 ? "+" : "−";
  if (Math.abs(cp) < 30) return `équilibré (${sign}${v})`;
  if (Math.abs(cp) < 80) return cp > 0 ? `léger plus pour toi (${sign}${v})` : `léger plus pour l'adversaire (${sign}${v})`;
  return cp > 0 ? `avantage pour toi (${sign}${v})` : `avantage pour l'adversaire (${sign}${v})`;
}
