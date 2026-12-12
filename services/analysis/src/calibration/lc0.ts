import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { Chess } from "chess.js";

/**
 * Pilote minimal de Leela Chess Zero (lc0), pour le BANC D'ESSAI anti-triche uniquement
 * (jamais en production) : il fait jouer des « joueurs honnêtes » simulés.
 *
 *  • réseaux Maia (maia-1100 … maia-1900) : probabilité qu'un humain de ce niveau joue
 *    chaque coup — on tire le coup au hasard selon ces probabilités ;
 *  • réseau Leela complet, joué à l'intuition (1 nœud) : un joueur très fort qui ne calcule pas ;
 *  • Maia 1900 + petite recherche : un joueur expert qui calcule un peu.
 */
export interface PolicyMove { uci: string; p: number }

/** lc0 note le roque « le roi prend sa tour » (e1h1) : remis en notation UCI classique (e1g1). */
function normalize(fen: string, uci: string): string {
  const piece = new Chess(fen).get(uci.slice(0, 2) as never);
  if (piece?.type !== "k") return uci;
  return ({ e1h1: "e1g1", e1a1: "e1c1", e8h8: "e8g8", e8a8: "e8c8" } as Record<string, string>)[uci] ?? uci;
}

export class Lc0 {
  private proc: ChildProcessWithoutNullStreams;
  private buf: string[] = [];
  private waiter: ((lines: string[]) => void) | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(bin: string, weights: string) {
    this.proc = spawn(bin, [`--weights=${weights}`, "--backend=eigen", "--threads=1", "--verbose-move-stats"], { stdio: "pipe" });
    const onLine = (l: string) => {
      this.buf.push(l);
      if (l.startsWith("bestmove") && this.waiter) {
        const w = this.waiter; const b = this.buf;
        this.waiter = null; this.buf = [];
        w(b);
      }
    };
    createInterface({ input: this.proc.stdout }).on("line", onLine);
    createInterface({ input: this.proc.stderr }).on("line", onLine);
    this.proc.stdin.write("uci\n");
  }

  private run(fen: string, nodes: number): Promise<string[]> {
    const job = this.chain.then(() => new Promise<string[]>((resolve, reject) => {
      this.buf = [];
      this.waiter = resolve;
      this.proc.stdin.write(`position fen ${fen}\ngo nodes ${nodes}\n`);
      setTimeout(() => { if (this.waiter === resolve) { this.waiter = null; reject(new Error("lc0 : pas de réponse")); } }, 120_000).unref();
    }));
    this.chain = job.catch(() => {});
    return job;
  }

  /** Probabilités du réseau (1 nœud), du coup le plus probable au moins probable. */
  async policy(fen: string): Promise<PolicyMove[]> {
    const lines = await this.run(fen, 1);
    const out: PolicyMove[] = [];
    for (const l of lines) {
      const m = /info string (\w{4,5})\s+\(\d+\s*\).*\(P:\s*([\d.]+)%\)/.exec(l);
      if (m && m[1] !== "node") out.push({ uci: normalize(fen, m[1]!), p: Number(m[2]) / 100 });
    }
    return out.sort((a, b) => b.p - a.p);
  }

  /** Coup choisi après une recherche de `nodes` nœuds. */
  async search(fen: string, nodes: number): Promise<string> {
    const lines = await this.run(fen, nodes);
    const best = lines.find((l) => l.startsWith("bestmove"))?.split(" ")[1];
    if (!best) throw new Error("lc0 : pas de bestmove");
    return normalize(fen, best);
  }

  quit(): void {
    this.proc.stdin.write("quit\n");
    setTimeout(() => this.proc.kill("SIGKILL"), 1000).unref();
  }
}

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tire un coup selon les probabilités (température 1), en ignorant les coups sous `floor`. */
export function sample(moves: PolicyMove[], rand: () => number, floor = 0.01): string | null {
  const kept = moves.filter((m) => m.p >= floor);
  const pool = kept.length ? kept : moves;
  const total = pool.reduce((a, m) => a + m.p, 0);
  if (!pool.length || total <= 0) return null;
  let x = rand() * total;
  for (const m of pool) { x -= m.p; if (x <= 0) return m.uci; }
  return pool.at(-1)!.uci;
}
