// Valeur réelle de chaque pièce dans une position, d'après le réseau d'évaluation de Stockfish 19 (NNUE) :
// évaluation de la position, moins l'évaluation de la même position sans cette pièce — comme les « valeurs de pièces
// dérivées du NNUE » que Stockfish affichait. Un cavalier sur un avant-poste vaut bien plus que 3, un fou enfermé bien moins.
import { spawn } from "node:child_process";
import { Chess } from "chess.js";

const ROOT = new URL("..", import.meta.url).pathname;

export function startStaticEval() {
  const p = spawn("node", [`${ROOT}../../node_modules/stockfish/bin/stockfish-19-single.js`]);
  let buf = "", waiter = null;
  p.stdout.on("data", (d) => { buf += d; if (waiter && /Final evaluation[^\n]*\n/.test(buf)) { const b = buf; buf = ""; const w = waiter; waiter = null; w(b); } });
  p.stdin.write("uci\n");
  let chain = Promise.resolve();
  /** Évaluation statique NNUE (pions, point de vue des Blancs), ou null (position en échec / invalide). */
  const evalFen = (fen) => {
    const run = chain.then(() => new Promise((res) => { waiter = res; p.stdin.write(`position fen ${fen}\neval\n`); })).then((out) => {
      const m = /NNUE evaluation\s+([+-]?\s*[\d.]+) \(white side\)/.exec(out);
      return m ? Number(m[1].replace(/\s/g, "")) : null;
    });
    chain = run.catch(() => {});
    return run;
  };
  return { evalFen, stop: () => p.kill() };
}

const NAME = { p: "pion", n: "cavalier", b: "fou", r: "tour", q: "dame" };

/** Position sans la pièce de `square` : null si elle n'est pas jouable (le camp qui n'a pas le trait serait en échec). */
function without(fen, square) {
  const c = new Chess(fen);
  c.remove(square);
  const f = c.fen();
  try {
    const t = new Chess(f);
    // le camp qui n'a pas le trait ne doit pas être en échec
    const parts = f.split(" "); parts[1] = parts[1] === "w" ? "b" : "w"; parts[3] = "-";
    if (new Chess(parts.join(" ")).inCheck()) return null;
    return t.fen();
  } catch { return null; }
}

/** [{ square, type, color, value }] : valeur (en pions) de chaque pièce hors rois, du point de vue de son camp. */
export async function pieceValues(se, fen) {
  const base = await se.evalFen(fen);
  if (base === null) return [];
  const count = fen.split(" ")[0].replace(/[^a-zA-Z]/g, "").length;
  const bucket = Math.floor((count - 1) / 4); // même découpage que le réseau de Stockfish
  const out = [];
  const board = new Chess(fen).board();
  for (const row of board) for (const x of row) {
    if (!x || x.type === "k") continue;
    const f = without(fen, x.square);
    if (!f) continue;
    const e = await se.evalFen(f);
    if (e === null) continue;
    const v = x.color === "w" ? base - e : e - base;
    out.push({ square: x.square, type: x.type, color: x.color, bucket, value: Math.round(v * 100) / 100 });
  }
  return out;
}

const NOMINAL = { p: 1, n: 3, b: 3.2, r: 5, q: 9 };

/** Valeur habituelle de chaque type (médiane sur un ensemble de positions), à l'échelle du réseau. */
export function norms(all) {
  const by = {};
  // par type ET par phase : une tour vaut plus en finale qu'en milieu de partie
  for (const v of all) { (by[`${v.type}${v.bucket}`] ??= []).push(v.value); (by[v.type] ??= []).push(v.value); }
  const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  return Object.fromEntries(Object.entries(by).filter(([, xs]) => xs.length >= 20).map(([t, xs]) => [t, med(xs)]));
}

/**
 * Les pièces qui font la différence : écart à la valeur habituelle de leur type, ramené en pions
 * (échelle du réseau convertie par la valeur nominale du type). Du plus marquant au moins marquant.
 */
export function standouts(values, nrm, min = 0.5) {
  const out = [];
  // écart brut (en pions) de chaque pièce à sa valeur habituelle…
  const raw = values.filter((v) => ["n", "b", "r"].includes(v.type)).map((v) => {
    const n = nrm[`${v.type}${v.bucket}`] ?? nrm[v.type];
    return n ? { v, d: ((v.value - n) * NOMINAL[v.type]) / n } : null;
  }).filter(Boolean);
  // …recentré sur la moyenne de son camp : le camp qui est mieux voit toutes ses pièces « valoir plus » ; on garde ce qui distingue une pièce de son armée
  const mean = { w: 0, b: 0 }, cnt = { w: 0, b: 0 };
  for (const x of raw) { mean[x.v.color] += x.d; cnt[x.v.color]++; }
  for (const c of ["w", "b"]) mean[c] = cnt[c] ? mean[c] / cnt[c] : 0;
  const rel = new Map(raw.map((x) => [x.v, x.d - mean[x.v.color]]));
  const fr = (x) => Math.abs(x).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  for (const v of values) {
    // cavaliers, fous, tours : là où la mesure dit la qualité de la pièce (un pion d'abri ou la dame mesurent surtout la sécurité du roi)
    if (!["n", "b", "r"].includes(v.type)) continue;
    const n = nrm[`${v.type}${v.bucket}`] ?? nrm[v.type];
    if (!n) continue;
    if (!rel.has(v)) continue;
    const d = Math.round(rel.get(v) * 10) / 10; // en pions, par rapport aux autres pièces du même camp
    if (Math.abs(d) < (v.type === "r" ? min + 0.2 : min)) continue;
    const fem = v.type === "r" || v.type === "q";
    const who = `${NAME[v.type]} ${v.color === "w" ? (fem ? "blanche" : "blanc") : (fem ? "noire" : "noir")} en ${v.square}`;
    out.push({ color: v.color, square: v.square, type: v.type, delta: d,
      text: d > 0 ? `${who} : environ ${fr(d)} pion de plus que les autres pièces de son camp, une pièce forte` : `${who} : environ ${fr(d)} pion de moins que les autres pièces de son camp, une pièce faible` });
  }
  return out.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}
