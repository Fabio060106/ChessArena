// Leela Chess Zero (lc0) avec un réseau Maia : la probabilité qu'un joueur humain d'un niveau donné choisisse chaque coup.
// Sert à juger ce qui est « naturel » ou « tentant » pour un vrai joueur, plutôt qu'une recherche courte de Stockfish.
// Le programme lc0 et le réseau sont cherchés dans LC0_DIR (par défaut ~/lc0) : lc0 + maia-1900.pb.gz.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { Chess } from "chess.js";

/** lc0 note le roque « le roi prend sa tour » (e1h1) : on le remet en notation UCI classique (e1g1). */
function normalize(fen, uci) {
  const piece = new Chess(fen).get(uci.slice(0, 2));
  if (piece?.type !== "k") return uci;
  const castle = { e1h1: "e1g1", e1a1: "e1c1", e8h8: "e8g8", e8a8: "e8c8" };
  return castle[uci] ?? uci;
}

/** Partie finie (mat, pat) : lc0 ne répond pas toujours, on ne l'interroge pas. */
const terminal = (fen) => { try { return new Chess(fen).moves().length === 0; } catch { return true; } };

export function startMaia(level = 1900) {
  const dir = process.env.LC0_DIR ?? [`${homedir()}/lc0`, "/home/claude/lc0"].find((d) => existsSync(`${d}/lc0`)) ?? `${homedir()}/lc0`;
  const bin = `${dir}/lc0`, net = `${dir}/maia-${level}.pb.gz`;
  if (!existsSync(bin) || !existsSync(net)) return null;
  const p = spawn(bin, [`--weights=${net}`, "--backend=eigen", "--threads=1", "--verbose-move-stats"]);
  let buf = "", waiter = null;
  const onData = (d) => { buf += d; if (waiter && buf.includes("bestmove")) { const b = buf; buf = ""; const w = waiter; waiter = null; w(b); } };
  p.stdout.on("data", onData);
  p.stderr.on("data", onData);
  p.stdin.write("uci\n");
  let chain = Promise.resolve();
  const cache = new Map();
  /** [{ uci, p }] du plus probable au moins probable (p entre 0 et 1) */
  const policy = (fen) => {
    if (cache.has(fen)) return Promise.resolve(cache.get(fen));
    const run = chain.then(() => new Promise((res) => { if (terminal(fen)) return res(""); waiter = res; p.stdin.write(`position fen ${fen}\ngo nodes 1\n`); setTimeout(() => { if (waiter === res) { waiter = null; buf = ""; p.stdin.write("stop\n"); res(""); } }, 30000); })).then((out) => {
      const moves = [];
      for (const l of out.split("\n")) {
        const m = /info string (\w{4,5})\s+\(\d+\s*\).*\(P:\s*([\d.]+)%\)/.exec(l);
        if (m && m[1] !== "node") moves.push({ uci: normalize(fen, m[1]), p: Number(m[2]) / 100 });
      }
      moves.sort((a, b) => b.p - a.p);
      cache.set(fen, moves);
      return moves;
    });
    chain = run.catch(() => {});
    return run;
  };
  return { level, policy, stop: () => p.kill() };
}

/**
 * Leela Chess Zero avec un réseau expert (leela.pb.gz dans LC0_DIR) : second avis à côté de Stockfish.
 * eval(fen, nodes) → { cp, wdl: [gain, nulle, perte] en ‰, best, pv } du point de vue du camp au trait.
 */
export function startLeela() {
  const dir = process.env.LC0_DIR ?? [`${homedir()}/lc0`, "/home/claude/lc0"].find((d) => existsSync(`${d}/lc0`)) ?? `${homedir()}/lc0`;
  const bin = `${dir}/lc0`, net = `${dir}/leela.pb.gz`;
  if (!existsSync(bin) || !existsSync(net)) return null;
  const p = spawn(bin, [`--weights=${net}`, "--backend=eigen", "--threads=1"]);
  let buf = "", waiter = null;
  p.stdout.on("data", (d) => { buf += d; if (waiter && buf.includes("bestmove")) { const b = buf; buf = ""; const w = waiter; waiter = null; w(b); } });
  p.stdin.write("uci\nsetoption name UCI_ShowWDL value true\n");
  let chain = Promise.resolve();
  const cache = new Map();
  const evaluate = (fen, nodes = 400) => {
    const key = `${fen}|${nodes}`;
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    const run = chain.then(() => new Promise((res) => { if (terminal(fen)) return res(""); waiter = res; p.stdin.write(`position fen ${fen}\ngo nodes ${nodes}\n`); setTimeout(() => { if (waiter === res) { waiter = null; buf = ""; p.stdin.write("stop\n"); res(""); } }, 60000); })).then((out) => {
      let r = null;
      for (const l of out.split("\n")) {
        const m = /score (cp|mate) (-?\d+) wdl (\d+) (\d+) (\d+).* pv (.+)$/.exec(l);
        if (m) r = { cp: m[1] === "cp" ? Number(m[2]) : (Number(m[2]) > 0 ? 3000 : -3000), wdl: [Number(m[3]), Number(m[4]), Number(m[5])], pv: m[6].trim().split(" ").map((u) => normalize(fen, u)) };
      }
      if (r) r.best = r.pv[0];
      cache.set(key, r);
      return r;
    });
    chain = run.catch(() => {});
    return run;
  };
  return { evaluate, stop: () => p.kill() };
}
