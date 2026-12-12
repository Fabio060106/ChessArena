import { describe, expect, it } from "vitest";
import type { AnalysisRequest } from "@chessarena/shared";
import { parseInfoLine, stableDepth, type EngineEval } from "./uci.js";
import { computeMoveAnalyses, aggregatePlayers, difficulty, replay, spearman, DEFAULT_METRICS } from "./metrics.js";

describe("UCI — lignes MultiPV et profondeur de stabilité", () => {
  it("lit profondeur, numéro de ligne, score et 1er coup", () => {
    expect(parseInfoLine("info depth 14 seldepth 20 multipv 2 score cp -35 nodes 1 nps 1 pv g8f6 e1g1 f8e7")).toEqual({ depth: 14, multipv: 2, cp: -35, mate: null, move: "g8f6" });
    expect(parseInfoLine("info depth 9 score mate 3 pv a1a8")).toMatchObject({ depth: 9, multipv: 1, mate: 3, move: "a1a8" });
    expect(parseInfoLine("info string NNUE evaluation")).toBeNull();
  });

  it("profondeur de stabilité : premier palier à partir duquel le coup final ne change plus", () => {
    const m = new Map([[1, "e2e4"], [2, "d2d4"], [3, "g1f3"], [4, "g1f3"], [5, "g1f3"]]);
    expect(stableDepth(m, "g1f3")).toBe(3);
    expect(stableDepth(new Map([[1, "a"], [2, "a"]]), "a")).toBe(1);
    // le coup final n'est jamais apparu en tête : 0
    expect(stableDepth(new Map([[1, "a"], [2, "b"]]), "c")).toBe(0);
    expect(stableDepth(new Map(), "a")).toBe(0);
  });
});

describe("corrélation de Spearman", () => {
  it("monotone croissante = 1, décroissante = −1, constante = null", () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [9, 7, 5, 1])).toBeCloseTo(-1);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull();
    expect(spearman([1, 2], [1, 2])).toBeNull();
  });
  it("gère les ex æquo (rangs moyens)", () => {
    expect(spearman([1, 2, 2, 3], [1, 2, 2, 3])).toBeCloseTo(1);
  });
});

describe("signaux v3 d'une partie", () => {
  // 20 demi-coups : les 16 premiers sont exclus (ouverture), on contrôle les 4 derniers
  const pgn = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7";
  const { positions, moves } = replay(pgn);
  const req: AnalysisRequest = {
    gameId: "00000000-0000-0000-0000-000000000001", pgn, timeControl: "blitz_3_0",
    players: { w: { userId: "w", rating: 1500 }, b: { userId: "b", rating: 1500 } },
    moveTimesMs: moves.map((_, i) => 1000 + i * 100), focusLoss: { w: 0, b: 0 }, currency: "PLAY",
  };

  it("position critique, coup profond, top 2 et grosse faute", () => {
    const evals: EngineEval[] = positions.map((_, i) => {
      const next = moves[i];
      const base = { cp: 20, mate: null, bestMove: next?.uci ?? "(none)", second: { cp: -10, mate: null, move: "a2a3" }, stableDepth: 3 };
      if (i === 16) return { ...base, second: { cp: -250, mate: null, move: "a2a3" }, stableDepth: 12 };  // 9.h3 : seul coup, trouvé tard
      if (i === 17) return { ...base, bestMove: "c8b7", second: { cp: 10, mate: null, move: next!.uci } }; // 9…Nb8 = 2e coup
      if (i === 18) return { ...base, cp: 30, bestMove: "a2a4" };                                          // 10.d4 : pas le meilleur
      if (i === 19) return { ...base, cp: -230 };                                                          // après 10.d4 : −2,5 pour les Blancs
      return base;
    });
    // l'éval de la position i+1 est du point de vue du camp au trait : après 10.d4 (i=19, Noirs au trait) +230 pour les Noirs
    evals[19] = { ...evals[19]!, cp: 230, second: { cp: 220, mate: null, move: "a7a5" } };
    evals[20] = { ...evals[20]!, cp: -230 };
    const a = computeMoveAnalyses(moves, positions, evals, req.moveTimesMs);
    expect(a[16]).toMatchObject({ included: true, critical: true, deep: true, gapCp: 270, stableDepth: 12, matched: true });
    expect(a[17]).toMatchObject({ critical: false, deep: false, matched: false, secondUci: moves[17]!.uci });
    expect(a[18]!.cpLoss).toBe(260);
    const [w, b] = aggregatePlayers(req, a, DEFAULT_METRICS, 18);
    expect(w).toMatchObject({ criticalMoves: 1, criticalFound: 1, deepMoves: 1, deepMatched: 1, top2Matched: 1, blunders: 1 });
    expect(b).toMatchObject({ criticalMoves: 0, deepMoves: 0, top2Matched: 2, blunders: 0, timeDifficultyCorr: null });
  });

  it("analyse ancienne (MultiPV 1) : aucun signal v3, rien d'inventé", () => {
    const evals: EngineEval[] = positions.map((_, i) => ({ cp: 20, mate: null, bestMove: moves[i]?.uci ?? "(none)" }));
    const a = computeMoveAnalyses(moves, positions, evals, req.moveTimesMs);
    expect(a[16]!.critical).toBeUndefined();
    const [w] = aggregatePlayers(req, a);
    expect(w!.criticalMoves).toBeUndefined();
    expect(w!.timeDifficultyCorr).toBeUndefined();
  });

  it("difficulté : un seul bon coup trouvé tard = difficile", () => {
    expect(difficulty({ gapCp: 300, stableDepth: 18 }, 18)).toBeCloseTo(2);
    expect(difficulty({ gapCp: 0, stableDepth: 1 }, 18)).toBeCloseTo(1 / 18);
  });
});
