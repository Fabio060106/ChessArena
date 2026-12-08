// Leela Zero dans le navigateur : réseau 10×128 (lc0, GPLv3) exécuté avec onnxruntime-web, et une recherche MCTS (PUCT)
// comme celle de lc0, en plus simple. Rien n'est envoyé au serveur.
// Messages reçus : { type: "start", id, fens, maxNodes } (fens : historique de la partie jusqu'à la position), { type: "stop" }.
// Messages envoyés : { type: "info", id, nodes, done, lines: [{ uci, visits, q, wdl, pv }] }, { type: "error", message }.
import * as ort from "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.bundle.min.mjs";
import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { encode, policyIndex } from "./encode.mjs";

ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";
ort.env.wasm.numThreads = 1;

const CPUCT = 1.745, FPU = 0.33, POLICY_T = 1.359;
let session = null;
let job = 0;

async function net(fens) {
  session ??= await ort.InferenceSession.create(new URL("./leela.onnx", import.meta.url).href, { executionProviders: ["wasm"] });
  const r = await session.run({ "/input/planes": new ort.Tensor("float32", encode(fens.slice(-8)), [1, 112, 8, 8]) });
  return { policy: r["/output/policy"].data, wdl: Array.from(r["/output/wdl"].data) };
}

const keyOf = (fen) => fen.split(" ").slice(0, 4).join(" ");

/** Un nœud de l'arbre : position, coups légaux, probabilités du réseau, statistiques des arêtes (du point de vue du camp au trait). */
async function makeNode(fen, history) {
  const c = new Chess(fen);
  const stm = fen.split(" ")[1];
  const node = { fen, stm, moves: [], P: null, N: null, W: null, D: null, kids: null, value: 0, draw: 0, terminal: false };
  const moves = c.moves({ verbose: true });
  if (!moves.length) { node.terminal = true; node.value = c.isCheck() ? -1 : 0; node.draw = c.isCheck() ? 0 : 1; return node; }
  const reps = history.filter((f) => keyOf(f) === keyOf(fen)).length;
  if (c.isInsufficientMaterial() || Number(fen.split(" ")[4]) >= 100 || reps >= 2) { node.terminal = true; node.value = 0; node.draw = 1; return node; }
  const { policy, wdl } = await net(history);
  node.moves = moves.map((m) => m.from + m.to + (m.promotion ?? ""));
  const logits = node.moves.map((u) => policy[policyIndex(u, stm)] ?? -1e9);
  const mx = Math.max(...logits);
  const ex = logits.map((l) => Math.exp((l - mx) / POLICY_T));
  const s = ex.reduce((a, b) => a + b, 0);
  node.P = Float64Array.from(ex.map((e) => e / s));
  node.N = new Int32Array(node.moves.length);
  node.W = new Float64Array(node.moves.length);
  node.D = new Float64Array(node.moves.length);
  node.kids = new Array(node.moves.length).fill(null);
  node.value = wdl[0] - wdl[2];
  node.draw = wdl[1];
  return node;
}

function select(node) {
  let total = 0; let visitedQ = 0, visitedN = 0;
  for (let i = 0; i < node.N.length; i++) { total += node.N[i]; if (node.N[i]) { visitedQ += node.W[i]; visitedN += node.N[i]; } }
  const parentQ = visitedN ? visitedQ / visitedN : node.value;
  const sq = Math.sqrt(Math.max(1, total));
  let best = 0, bestS = -Infinity;
  for (let i = 0; i < node.N.length; i++) {
    const q = node.N[i] ? node.W[i] / node.N[i] : parentQ - FPU;
    const s = q + CPUCT * node.P[i] * sq / (1 + node.N[i]);
    if (s > bestS) { bestS = s; best = i; }
  }
  return best;
}

function pvFrom(node) {
  const pv = [];
  for (let n = node; n && n.N && pv.length < 12; ) {
    let b = -1; for (let i = 0; i < n.N.length; i++) if (n.N[i] && (b < 0 || n.N[i] > n.N[b])) b = i;
    if (b < 0) break;
    pv.push(n.moves[b]); n = n.kids[b];
  }
  return pv;
}

function report(id, root, nodes, done) {
  if (!root.N) { self.postMessage({ type: "info", id, nodes, done: true, lines: [], terminal: { value: root.value, draw: root.draw } }); return; }
  const order = [...root.moves.keys()].filter((i) => root.N[i] > 0).sort((a, b) => root.N[b] - root.N[a]).slice(0, 5);
  const lines = order.map((i) => {
    const n = root.N[i], q = root.W[i] / n, d = root.D[i] / n;
    const w = Math.max(0, (1 - d + q) / 2), l = Math.max(0, (1 - d - q) / 2);
    return { uci: root.moves[i], visits: n, q, wdl: [w, d, l], pv: [root.moves[i], ...pvFrom(root.kids[i])] };
  });
  self.postMessage({ type: "info", id, nodes, done, lines, stm: root.stm });
}

async function search(id, fens, maxNodes) {
  const rootFen = fens[fens.length - 1];
  const root = await makeNode(rootFen, fens);
  let nodes = 1, last = 0;
  if (root.terminal) { report(id, root, nodes, true); return; }
  while (job === id && nodes < maxNodes) {
    // descente
    const path = []; let n = root; const hist = fens.slice();
    while (true) {
      const i = select(n);
      path.push([n, i]);
      if (!n.kids[i]) {
        const c = new Chess(n.fen); const u = n.moves[i];
        c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
        hist.push(c.fen());
        n.kids[i] = await makeNode(c.fen(), hist);
        n = n.kids[i];
        break;
      }
      n = n.kids[i]; hist.push(n.fen);
      if (n.terminal) break;
    }
    // remontée : la valeur du nœud atteint est du point de vue de son camp au trait
    let v = n.value; const d = n.draw;
    for (let k = path.length - 1; k >= 0; k--) {
      const [p, i] = path[k];
      v = -v;
      p.N[i]++; p.W[i] += v; p.D[i] += d;
    }
    nodes++;
    const now = Date.now();
    if (now - last > 300) { last = now; report(id, root, nodes, false); await new Promise((r) => setTimeout(r, 0)); }
  }
  if (job === id) report(id, root, nodes, true);
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === "stop") { job++; return; }
  if (m.type === "start") {
    job = m.id;
    search(m.id, m.fens, m.maxNodes ?? 2000).catch((err) => self.postMessage({ type: "error", message: String(err?.message ?? err) }));
  }
};
