import { Chess } from "chess.js";
import { scoreToCp, type Engine } from "./engine";
import type { Oracle, OracleResult } from "./forge";
import { categoryFromCp } from "./proveIt";
import { pieceCount, type TablebaseResult } from "./tablebase";

/**
 * L'oracle du navigateur : les tables de finales (via notre relais /api/tablebase) jusqu'à 7 pièces, sinon le moteur.
 * Les réponses sont gardées en mémoire ; le moteur ne fait qu'une recherche à la fois (une nouvelle l'interromprait),
 * donc ses demandes passent l'une après l'autre.
 */
export function makeOracle(engine: () => Engine | null, depth = 16): Oracle {
  const cache = new Map<string, Promise<OracleResult | null>>();
  let chain: Promise<unknown> = Promise.resolve();

  const viaEngine = (fen: string, fallback = false): Promise<OracleResult | null> => {
    const run = chain.then(async () => {
      const e = engine();
      if (!e) return null;
      const l = await e.analyse(fen, depth);
      if (!l) return null;
      const cp = scoreToCp(l.score) * (fen.split(" ")[1] === "b" ? -1 : 1);
      return { category: categoryFromCp(cp), moves: null, best: l.pv[0] ?? null, source: "moteur", cp, ...(fallback ? { fallback } : {}) } satisfies OracleResult;
    });
    chain = run.catch(() => null);
    return run;
  };

  const ask = async (fen: string): Promise<OracleResult | null> => {
    const c = new Chess(fen);
    if (c.isCheckmate()) return { category: "loss", moves: [], best: null, source: "tables" };
    if (c.isStalemate() || c.isInsufficientMaterial()) return { category: "draw", moves: [], best: null, source: "tables" };
    if (pieceCount(fen) <= 7) {
      try {
        const r = await fetch(`/api/tablebase?fen=${encodeURIComponent(fen)}`, { cache: "force-cache" });
        if (r.ok) {
          const t = (await r.json()) as TablebaseResult;
          return { category: t.category, moves: t.moves.map((m) => ({ uci: m.uci, san: m.san, category: m.category })), best: t.moves[0]?.uci ?? null, source: "tables" };
        }
      } catch { /* le moteur prend le relais */ }
      return viaEngine(fen, true);
    }
    return viaEngine(fen);
  };

  return (fen) => {
    const key = fen.split(" ").slice(0, 4).join(" ");
    let p = cache.get(key);
    if (!p) {
      p = ask(fen);
      cache.set(key, p);
      // un échec n'est pas mis en cache : on réessaiera
      void p.then((r) => { if (!r) cache.delete(key); });
    }
    return p;
  };
}
