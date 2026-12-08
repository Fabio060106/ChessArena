/**
 * Leela Zero dans le navigateur (public/leela/worker.js) : réseau lc0 10×128 et recherche MCTS. Le réseau (15 Mo) et le
 * moteur d'inférence se téléchargent la première fois qu'on l'allume, puis restent en cache.
 */
export interface LeelaLine {
  uci: string;
  visits: number;
  /** espérance de gain - perte, du point de vue des Blancs (−1 … +1) */
  q: number;
  /** gain / nulle / perte des Blancs (0 … 1) */
  wdl: [number, number, number];
  pv: string[];
}
export interface LeelaInfo { nodes: number; done: boolean; lines: LeelaLine[] }

type Raw = { type: "info"; id: number; nodes: number; done: boolean; stm?: "w" | "b"; lines: Array<{ uci: string; visits: number; q: number; wdl: [number, number, number]; pv: string[] }> } | { type: "error"; message: string };

export class Leela {
  private w: Worker;
  private id = 0;
  private cb: ((i: LeelaInfo) => void) | null = null;
  onError: ((m: string) => void) | null = null;
  constructor() {
    this.w = new Worker("/leela/worker.js", { type: "module" });
    this.w.onmessage = (e: MessageEvent<Raw>) => {
      const m = e.data;
      if (m.type === "error") { this.onError?.(m.message); return; }
      if (m.id !== this.id || !this.cb) return;
      const white = (m.stm ?? "w") === "w";
      this.cb({
        nodes: m.nodes, done: m.done,
        lines: m.lines.map((l) => ({ uci: l.uci, visits: l.visits, pv: l.pv, q: white ? l.q : -l.q, wdl: white ? l.wdl : [l.wdl[2], l.wdl[1], l.wdl[0]] })),
      });
    };
    this.w.onerror = () => this.onError?.("Leela n'a pas pu démarrer sur ce navigateur.");
  }
  /** fens : l'historique de la partie jusqu'à la position à analyser (Leela s'en sert, comme lc0). */
  analyse(fens: string[], onInfo: (i: LeelaInfo) => void, maxNodes = 2000) {
    this.id++; this.cb = onInfo;
    this.w.postMessage({ type: "start", id: this.id, fens, maxNodes });
  }
  stop() { this.id++; this.cb = null; this.w.postMessage({ type: "stop" }); }
  terminate() { this.w.terminate(); }
}

/** Score de Leela affiché comme lc0 : en pions, à partir de l'espérance (formule de lc0). */
export const leelaCp = (q: number) => Math.round(90 * Math.tan(1.5637541897 * Math.max(-0.999, Math.min(0.999, q))));
