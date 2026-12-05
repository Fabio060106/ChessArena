import { Chess } from "chess.js";
import type { RepNode, Tree } from "./repertoire";
import type { BasesDoc, Color, UserBase } from "@chessarena/shared";
import type { RepertoireDef } from "./repertoireBook";

/**
 * Bases d'ouvertures du joueur : il importe un PGN (export ChessBase, Lichess, Chessable…) avec toutes ses variantes ;
 * chaque fin de variante devient une ligne. L'outil ne range rien à sa place : il lit ce qu'il donne.
 */

export const BASE_LIMITS = { lines: 5000, plies: 40 } as const;

/** Lignes (coups SAN) d'un PGN, variantes comprises ; parties à position de départ spéciale ignorées. */
export function linesFromPgn(pgn: string, maxPly: number = BASE_LIMITS.plies): { lines: string[][]; errors: number; games: number } {
  const chunks = pgn.split(/\n(?=\s*\[Event\s)/).filter((x) => x.trim());
  const lines: string[][] = [];
  let errors = 0, games = 0;
  for (const chunk of chunks) {
    if (/\[FEN\s+"/.test(chunk) && !/\[FEN\s+"rnbqkbnr\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/RNBQKBNR w KQkq - 0 1"/.test(chunk)) continue;
    const body = chunk.replace(/^\s*\[[^\]]*\]\s*$/gm, " ");
    const tokens = body.match(/\{[^}]*\}|;[^\n]*|\(|\)|\$\d+|1-0|0-1|1\/2-1\/2|\*|\d+\.(?:\.\.)?|…|[^\s(){};]+/g) ?? [];
    if (!tokens.some((t) => /^[a-hKQRBNO]/.test(t))) continue;
    games++;
    // nœuds : coups depuis le départ, position, parent, a-t-il des enfants ?
    type N = { sans: string[]; fen: string; parent: number; kids: number };
    const nodes: N[] = [{ sans: [], fen: new Chess().fen(), parent: -1, kids: 0 }];
    let cur = 0;
    const stack: number[] = [];
    let broken = false;
    for (const raw of tokens) {
      if (broken) { if (raw === "(") stack.push(-1); else if (raw === ")") { const b = stack.pop(); if (b !== undefined && b >= 0) { cur = b; broken = false; } } continue; }
      if (/^[{;$*]/.test(raw) || /^(1-0|0-1|1\/2-1\/2|…)$/.test(raw) || /^\d+\.(\.\.)?$/.test(raw)) continue;
      if (raw === "(") { stack.push(cur); cur = nodes[cur]!.parent; if (cur < 0) { broken = true; } continue; }
      if (raw === ")") { const b = stack.pop(); if (b !== undefined && b >= 0) cur = b; continue; }
      const san = raw.replace(/^\d+\.+/, "").replace(/[!?]+$/, "").replace(/^0-0-0/, "O-O-O").replace(/^0-0/, "O-O");
      if (!san) continue;
      const n = nodes[cur]!;
      if (n.sans.length >= maxPly) continue; // trop profond : on garde la ligne jusque-là
      const c = new Chess(n.fen);
      let m;
      try { m = c.move(san, { strict: false }); } catch { errors++; broken = true; continue; }
      n.kids++;
      nodes.push({ sans: [...n.sans, m.san], fen: c.fen(), parent: cur, kids: 0 });
      cur = nodes.length - 1;
    }
    for (const n of nodes) if (n.kids === 0 && n.sans.length) lines.push(n.sans);
    if (lines.length >= BASE_LIMITS.lines) break;
  }
  // doublons et lignes contenues dans une autre
  const keys = new Set(lines.map((l) => l.join(" ")));
  const uniq = [...keys].filter((k) => ![...keys].some((o) => o !== k && o.startsWith(`${k} `)));
  return { lines: uniq.slice(0, BASE_LIMITS.lines).map((k) => k.split(" ")), errors, games };
}

/** Une base vue comme un répertoire (pour le bilan face aux maîtres et la recherche d'armes). */
export function baseAsRepertoire(b: UserBase): RepertoireDef {
  return { id: `base:${b.id}`, title: b.name, side: b.side, summary: "", ideas: [], lines: b.lines.map((moves, i) => ({ name: `Ligne ${i + 1}`, moves, note: "" })) } as RepertoireDef;
}

/** Positions de la base où le joueur a le trait (pour chercher des armes), avec le coup qu'il y joue. */
export function basePositions(b: UserBase, maxPly = 20): Array<{ key: string; fen: string; ply: number; total: number; moves: Array<{ uci: string; san: string }> }> {
  const map = new Map<string, { key: string; fen: string; ply: number; total: number; moves: Array<{ uci: string; san: string }> }>();
  for (const l of b.lines) {
    const c = new Chess();
    const sans = l.split(" ");
    for (let i = 0; i < sans.length && i < maxPly; i++) {
      const fen = c.fen();
      const key = fen.split(" ").slice(0, 4).join(" ");
      const m = c.move(sans[i]!);
      const n = map.get(key) ?? { key, fen, ply: i, total: 0, moves: [] };
      n.total++;
      if (!n.moves.some((x) => x.san === m.san)) n.moves.push({ uci: m.from + m.to + (m.promotion ?? ""), san: m.san });
      map.set(key, n);
    }
  }
  return [...map.values()];
}

/** Chemins (coups SAN) vers chaque position de la base. */
export function basePaths(b: UserBase): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const l of b.lines) {
    const c = new Chess();
    const sans = l.split(" ");
    out.set(c.fen().split(" ").slice(0, 4).join(" "), []);
    sans.forEach((s, i) => { c.move(s); const k = c.fen().split(" ").slice(0, 4).join(" "); if (!out.has(k)) out.set(k, sans.slice(0, i + 1)); });
  }
  return out;
}

/** PGN de la base, une ligne par partie (lisible par ChessBase). */
export function basePgn(b: UserBase): string {
  return b.lines.map((l, i) => {
    const moves = l.split(" ").map((s, j) => (j % 2 === 0 ? `${j / 2 + 1}. ${s}` : s)).join(" ");
    return `[Event "${b.name.replace(/"/g, "'")}"]\n[Round "${i + 1}"]\n[White "${b.side === "w" ? "Moi" : "?"}"]\n[Black "${b.side === "b" ? "Moi" : "?"}"]\n[Result "*"]\n\n${moves} *\n`;
  }).join("\n");
}

/** Une base vue comme un arbre de répertoire (mêmes outils que l'arbre tiré des parties : explorateur, faiblesses, armes). */
export function baseToTree(b: UserBase, maxPly = BASE_LIMITS.plies): Tree {
  const nodes = new Map<string, RepNode>();
  const get = (fen: string, ply: number) => {
    const key = fen.split(" ").slice(0, 4).join(" ");
    let n = nodes.get(key);
    if (!n) { n = { key, fen, ply, moves: [], total: 0 }; nodes.set(key, n); }
    return n;
  };
  for (const l of b.lines) {
    const c = new Chess();
    const sans = l.split(" ");
    for (let i = 0; i < sans.length && i < maxPly; i++) {
      const n = get(c.fen(), i);
      let m;
      try { m = c.move(sans[i]!); } catch { break; }
      const uci = m.from + m.to + (m.promotion ?? "");
      n.total++;
      const s = n.moves.find((x) => x.uci === uci);
      if (s) s.count++; else n.moves.push({ uci, san: m.san, count: 1, points: 0.5, lastAt: b.createdAt });
    }
    get(c.fen(), Math.min(sans.length, maxPly));
  }
  for (const n of nodes.values()) n.moves.sort((a, b) => b.count - a.count);
  return { color: b.side, nodes, games: b.lines.length };
}

export const emptyBases = (): BasesDoc => ({ v: 1, bases: [] });
export function asBases(x: unknown): BasesDoc {
  const d = x as Partial<BasesDoc> | null;
  return d && d.v === 1 && Array.isArray(d.bases) ? { v: 1, bases: d.bases } : emptyBases();
}
export const sideLabel = (c: Color) => (c === "w" ? "Blancs" : "Noirs");
