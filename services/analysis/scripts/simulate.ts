/**
 * Banc d'essai anti-triche : parties simulées entre « joueurs honnêtes » et tricheurs.
 *
 * Les joueurs honnêtes sont simulés par des réseaux de neurones entraînés sur des parties
 * humaines (Maia, 1100 à 1900), et, pour le haut niveau, par Maia 1900 avec une petite
 * recherche (« x2200 »), par le réseau de Leela tiré au hasard selon ses probabilités (« x2500 »,
 * plus faible qu'annoncé) et par son coup préféré sans calcul (« x2600 », très fort joueur).
 * Les tricheurs jouent comme leur profil honnête, sauf quand ils consultent Stockfish :
 *
 *   p10 / p25   — 10 % / 25 % des coups après l'ouverture, au hasard ;
 *   selective   — seulement dans les positions où un seul coup tient (le tricheur « malin ») ;
 *   full        — tous les coups après l'ouverture.
 *
 * Chaque partie est ensuite analysée comme en production (Stockfish, MultiPV 2) et le détail
 * par coup est conservé : les seuils peuvent être recalculés sans relancer le moteur.
 *
 *   npx tsx scripts/simulate.ts --plan honest --shard 0/2 --out /tmp/sim/honest-0.jsonl
 *
 * Reprise automatique : les parties déjà présentes dans le fichier de sortie sont sautées.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Chess } from "chess.js";
import type { AnalysisRequest, MoveAnalysis, PlayerAnalysis } from "@chessarena/shared";
import { UciEngine } from "../src/uci.js";
import { aggregatePlayers, computeMoveAnalyses, replay, DEFAULT_METRICS, type Evaluator } from "../src/metrics.js";
import { Lc0, rng, sample } from "../src/calibration/lc0.js";

const { values: a } = parseArgs({
  options: {
    plan: { type: "string", default: "honest" },
    shard: { type: "string", default: "0/1" },
    out: { type: "string" },
    depth: { type: "string", default: "14" },
    games: { type: "string" },
    lc0: { type: "string", default: process.env.LC0 ?? "/home/claude/lc0/lc0" },
    weights: { type: "string", default: process.env.MAIA_DIR ?? "/tmp/maia/maia_weights" },
    leela: { type: "string", default: process.env.LEELA_NET ?? "/home/claude/lc0/leela.pb.gz" },
    stockfish: { type: "string", default: process.env.STOCKFISH_CMD ?? `${process.execPath} ${new URL("../../../node_modules/stockfish/bin/stockfish-19-single.js", import.meta.url).pathname}` },
  },
});
if (!a.out) throw new Error("--out requis");

type Profile = "m1100" | "m1300" | "m1500" | "m1700" | "m1900" | "x2200" | "x2500" | "x2600";
type Kind = "honest" | "p10" | "p25" | "selective" | "full";
interface Job { id: string; profile: Profile; kind: Kind; seed: number }

/** Elo nominal donné à chaque profil (celui sous lequel il est jugé par défaut). */
export const NOMINAL: Record<Profile, number> = { m1100: 1100, m1300: 1300, m1500: 1500, m1700: 1700, m1900: 1900, x2200: 2200, x2500: 2500, x2600: 2600 };

function plan(name: string, perCell: number): Job[] {
  const jobs: Job[] = [];
  const add = (profile: Profile, kind: Kind, n: number) => {
    for (let i = 0; i < n; i++) jobs.push({ id: `${profile}-${kind}-${i}`, profile, kind, seed: hash(`${profile}-${kind}-${i}`) });
  };
  if (name === "honest") for (const p of ["m1100", "m1300", "m1500", "m1700", "m1900", "x2200", "x2500"] as Profile[]) add(p, "honest", perCell);
  else if (name === "strong") add("x2600", "honest", perCell);
  else if (name === "cheat") for (const p of ["m1100", "m1500", "m1900", "x2200"] as Profile[]) for (const k of ["p10", "p25", "selective", "full"] as Kind[]) add(p, k, perCell);
  else throw new Error(`plan inconnu : ${name}`);
  return jobs;
}

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

const depth = Number(a.depth);
const [shardIdx, shardCount] = a.shard!.split("/").map(Number) as [number, number];
const jobs = plan(a.plan!, Number(a.games ?? (a.plan === "honest" ? 16 : 8))).filter((_, i) => i % shardCount === shardIdx);
const done = new Set(existsSync(a.out) ? readFileSync(a.out, "utf8").split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { id: string }).id) : []);

const sf = new UciEngine({ command: a.stockfish!, hashMb: 64, evalTimeoutMs: 120_000 });
await sf.init();
const nets = new Map<string, Lc0>();
const net = (file: string) => {
  let n = nets.get(file);
  if (!n) { n = new Lc0(a.lc0!, file); nets.set(file, n); }
  return n;
};

/** Coup d'un joueur honnête du profil donné. */
async function honestMove(profile: Profile, fen: string, ply: number, rand: () => number): Promise<string> {
  if (profile.startsWith("m")) {
    const m = sample(await net(`${a.weights}/maia-${profile.slice(1)}.pb.gz`).policy(fen), rand);
    if (m) return m;
  } else if (profile === "x2200") {
    const maia = net(`${a.weights}/maia-1900.pb.gz`);
    // ouverture variée (tirage), puis petite recherche
    if (ply < 12) { const m = sample(await maia.policy(fen), rand, 0.05); if (m) return m; }
    return maia.search(fen, 64);
  } else if (profile === "x2500") {
    const leela = net(a.leela!);
    const m = sample(await leela.policy(fen), rand, ply < 12 ? 0.05 : 0.03);
    if (m) return m;
  } else {
    // très fort joueur « à l'intuition » : le coup préféré du réseau Leela (sans calcul), ouverture variée
    const leela = net(a.leela!);
    const pol = await leela.policy(fen);
    const m = ply < 12 ? sample(pol, rand, 0.05) : pol[0]?.uci ?? null;
    if (m) return m;
  }
  return new Chess(fen).moves({ verbose: true })[0]!.lan;
}

/** Coup d'un joueur (honnête ou tricheur). */
async function playMove(job: Job | null, profile: Profile, fen: string, ply: number, rand: () => number): Promise<{ uci: string; cheated: boolean }> {
  const kind = job?.kind ?? "honest";
  if (kind !== "honest" && ply >= 16) {
    let consult = false;
    if (kind === "full") consult = true;
    else if (kind === "p10") consult = rand() < 0.1;
    else if (kind === "p25") consult = rand() < 0.25;
    else if (kind === "selective") {
      // le tricheur « malin » regarde rapidement si la position est piégeuse
      const quick = await sf.evaluate(fen, 10, { multiPv: 2 });
      const gap = quick.second ? quick.cp - quick.second.cp : 0;
      consult = gap >= 100 && Math.abs(quick.cp) <= 500 && rand() < 0.8;
    }
    if (consult) {
      const e = await sf.evaluate(fen, 16);
      if (e.bestMove && e.bestMove !== "(none)") return { uci: e.bestMove, cheated: true };
    }
  }
  return { uci: await honestMove(profile, fen, ply, rand), cheated: false };
}

async function simulate(job: Job) {
  const rand = rng(job.seed);
  const subjectColor = rand() < 0.5 ? "w" : "b";
  const board = new Chess();
  const cheatedPlies: number[] = [];
  await sf.newGame();
  let adjudicated = 0;
  for (let ply = 0; ply < 160 && !board.isGameOver(); ply++) {
    const fen = board.fen();
    const isSubject = board.turn() === subjectColor;
    const r = await playMove(isSubject ? job : null, job.profile, fen, ply, rand);
    board.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] });
    if (r.cheated) cheatedPlies.push(ply);
    // partie jouée : on arrête quand l'écart est énorme depuis un moment
    if (ply % 8 === 7 && ply > 30) {
      const q = await sf.evaluate(board.fen(), 8);
      adjudicated = Math.abs(q.cp) >= 900 ? adjudicated + 1 : 0;
      if (adjudicated >= 2) break;
    }
  }
  const pgn = board.pgn();
  const { positions, moves } = replay(pgn);
  await sf.newGame();
  const evaluate: Evaluator = (fen) => sf.evaluate(fen, depth, { multiPv: 2 });
  const evals = [];
  for (const p of positions) evals.push(p.terminal ?? (await evaluate(p.fen)));
  const times = moves.map(() => 0);
  const analyses: MoveAnalysis[] = computeMoveAnalyses(moves, positions, evals, times, DEFAULT_METRICS);
  const nominal = NOMINAL[job.profile];
  const req: AnalysisRequest = {
    gameId: job.id, pgn, timeControl: "blitz_3_2", moveTimesMs: times, focusLoss: { w: 0, b: 0 }, currency: "PLAY",
    players: { w: { userId: subjectColor === "w" ? "subject" : "opponent", rating: nominal }, b: { userId: subjectColor === "b" ? "subject" : "opponent", rating: nominal } },
  };
  const players: PlayerAnalysis[] = aggregatePlayers(req, analyses, DEFAULT_METRICS, depth);
  return { id: job.id, profile: job.profile, kind: job.kind, subjectColor, depth, plies: moves.length, result: board.isCheckmate() ? (board.turn() === "w" ? "0-1" : "1-0") : "*", cheatedPlies, pgn, moves: analyses, players };
}

const t0 = Date.now();
let n = 0;
for (const job of jobs) {
  if (done.has(job.id)) continue;
  const t = Date.now();
  const r = await simulate(job);
  appendFileSync(a.out, JSON.stringify(r) + "\n");
  n++;
  const s = r.players.find((p) => p.userId === "subject")!;
  console.log(`${job.id} ${r.plies} demi-coups, ${((Date.now() - t) / 1000).toFixed(0)} s — ACPL ${s.acpl} match ${(s.engineMatchRate * 100).toFixed(0)} % critiques ${s.criticalFound}/${s.criticalMoves} profonds ${s.deepMatched}/${s.deepMoves} triche ${r.cheatedPlies.length}`);
}
console.log(`terminé : ${n} parties en ${((Date.now() - t0) / 60000).toFixed(1)} min`);
sf.quit();
for (const x of nets.values()) x.quit();
