// Lecture directe des bases ChessBase dans le navigateur : archive .cbv
// (base transférable) ou fichiers .cbh + .cbg (+ .cbp/.cbt pour les noms).
// Le résultat est un PGN avec toutes les variantes, sans commentaires ni
// flèches : l'outil d'entraînement ne garde que les coups.
//
// Format de l'archive .cbv : d'après cbvault (licence MIT).
// Décodage des coups .cbg : d'après cbh2pgn (licence MIT, © 2022 Dominik Klein).

import { Chess } from "chess.js";
import { DEOBFUSCATE_2B, MOVE_CODES } from "./chessbaseTables";

export interface ChessbaseFile {
  name: string;
  data: Uint8Array;
}

export interface ChessbaseResult {
  pgn: string;
  games: number;
  skipped: number;
  errors: string[];
}

// ---------------------------------------------------------------------------
// Archive .cbv

const ENTRY_SIZE = 173;
const DIRECTORY_OFFSET = 8;

function u32le(b: Uint8Array, at: number): number {
  return (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
}

function u32be(b: Uint8Array, at: number): number {
  return ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
}

function u24be(b: Uint8Array, at: number): number {
  return (b[at] << 16) | (b[at + 1] << 8) | b[at + 2];
}

class Out {
  buf: Uint8Array;
  len = 0;
  constructor(size: number) {
    this.buf = new Uint8Array(Math.max(16, size));
  }
  private grow(extra: number) {
    if (this.len + extra <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.len + extra));
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  push(v: number) {
    this.grow(1);
    this.buf[this.len++] = v;
  }
  bytes(src: Uint8Array) {
    this.grow(src.length);
    this.buf.set(src, this.len);
    this.len += src.length;
  }
  fill(v: number, n: number) {
    this.grow(n);
    this.buf.fill(v, this.len, this.len + n);
    this.len += n;
  }
  copyBack(offset: number, n: number) {
    const from = this.len - offset;
    if (from < 0) throw new Error("référence LZ hors du flux");
    this.grow(n);
    // Copie octet par octet : les références peuvent se chevaucher.
    for (let i = 0; i < n; i++) this.buf[this.len + i] = this.buf[from + i];
    this.len += n;
  }
  result(): Uint8Array {
    return this.buf.subarray(0, this.len);
  }
}

function lzDecode(input: Uint8Array, out: Out) {
  let at = 0;
  while (at < input.length) {
    if (at + 2 > input.length) {
      out.push(input[at]);
      break;
    }
    const control = input[at] | (input[at + 1] << 8);
    at += 2;
    const leading = control === 0 ? 16 : Math.clz32(control) - 16;
    if (leading > 0) {
      const run = Math.min(leading, input.length - at);
      out.bytes(input.subarray(at, at + run));
      at += run;
      if (run < leading) break;
    }
    for (let bit = 15 - leading; bit >= 0; bit--) {
      if (at >= input.length) break;
      const tag = input[at];
      if ((control & (1 << bit)) === 0) {
        out.push(tag);
        at++;
        continue;
      }
      at++;
      const high = tag >> 4;
      const low = tag & 0x0f;
      if (high === 0) {
        if (at >= input.length) break;
        out.fill(input[at], low + 3);
        at++;
      } else if (high === 1) {
        if (at + 1 >= input.length) break;
        out.fill(input[at + 1], low + (input[at] << 4) + 0x13);
        at += 2;
      } else if (high === 2) {
        if (at + 1 >= input.length) break;
        out.copyBack((input[at] << 4) + low + 3, input[at + 1] + 0x10);
        at += 2;
      } else {
        if (at >= input.length) break;
        out.copyBack((input[at] << 4) + low + 3, high);
        at++;
      }
    }
  }
}

function huffmanDecode(body: Uint8Array, out: Out) {
  let pos = 0;
  let acc = 0;
  let held = 0;
  const fill = (want: number) => {
    while (held < want) {
      acc = ((acc << 8) | (pos < body.length ? body[pos] : 0)) & 0xffffff;
      pos++;
      held += 8;
    }
  };
  const read = (n: number): number => {
    if (n === 0) return 0;
    if (n > 16) return (read(n - 16) << 16) | read(16);
    fill(n);
    held -= n;
    return (acc >>> held) & ((1 << n) - 1);
  };
  const want = read(16);
  if (want === 0) return;
  const table = new Uint16Array(1 << 15);
  let kraft = 0;
  for (let symbol = 0; symbol < 256; symbol++) {
    const n = read(4);
    if (n === 0) continue;
    kraft += 1 << (16 - n);
    const path = read(n);
    const base = path << (15 - n);
    table.fill((n << 8) | symbol, base, base + (1 << (15 - n)));
  }
  if (kraft !== 1 << 16) throw new Error("table de Huffman incomplète");
  for (let produced = 0; produced < want; produced++) {
    fill(15);
    const entry = table[(acc >>> (held - 15)) & 0x7fff];
    const len = entry >> 8;
    if (len === 0) throw new Error("code de Huffman inconnu");
    held -= len;
    out.push(entry & 0xff);
  }
}

function decodeStream(stream: Uint8Array, size: number): Uint8Array {
  const out = new Out(size);
  let at = 0;
  while (at < stream.length) {
    if (at + 4 > stream.length) throw new Error("bloc tronqué");
    const payloadLen = stream[at] | (stream[at + 1] << 8);
    at += 4;
    const payload = stream.subarray(at, at + payloadLen);
    if (payload.length < payloadLen || payloadLen === 0) throw new Error("bloc tronqué");
    at += payloadLen;
    const mode = payload[0];
    const body = payload.subarray(1);
    if (mode === 0) out.bytes(body);
    else if (mode === 1) lzDecode(body, out);
    else if (mode === 2) huffmanDecode(body, out);
    else if (mode === 3) {
      const stage = new Out(body.length * 2);
      huffmanDecode(body, stage);
      lzDecode(stage.result(), out);
    } else throw new Error(`mode de compression inconnu (${mode})`);
  }
  return out.result();
}

/** Ouvre une base transférable ChessBase (.cbv) et rend ses fichiers. */
export function unpackCbv(data: Uint8Array): ChessbaseFile[] {
  if (data.length < DIRECTORY_OFFSET + ENTRY_SIZE || data[0] !== 0x08 || data[1] !== 0x00 || data[4] !== 0xad || data[6] !== 0x03) {
    throw new Error("Ce fichier n'est pas une base transférable ChessBase (.cbv).");
  }
  const first = u32le(data, DIRECTORY_OFFSET + 128);
  const count = Math.floor((first - DIRECTORY_OFFSET) / ENTRY_SIZE);
  if (count <= 0 || count > 4096) throw new Error("Archive .cbv illisible (protégée par mot de passe ?).");
  const names = new TextDecoder("utf-8");
  const files: ChessbaseFile[] = [];
  for (let i = 0; i < count; i++) {
    const rec = data.subarray(DIRECTORY_OFFSET + i * ENTRY_SIZE, DIRECTORY_OFFSET + (i + 1) * ENTRY_SIZE);
    const nul = rec.indexOf(0);
    if (nul <= 0 || nul > 128) throw new Error("Archive .cbv illisible.");
    const name = names.decode(rec.subarray(0, nul));
    const offset = u32le(rec, 128);
    const packed = u32le(rec, 132);
    const size = u32le(rec, 136);
    if (offset + packed > data.length) throw new Error("Archive .cbv tronquée.");
    const ext = name.toLowerCase().split(".").pop() ?? "";
    // Seuls l'index, les parties, les joueurs et les tournois nous servent.
    if (!["cbh", "cbg", "cbp", "cbt"].includes(ext) || name.includes("\\")) continue;
    files.push({ name, data: decodeStream(data.subarray(offset, offset + packed), size) });
  }
  return files;
}

// ---------------------------------------------------------------------------
// Parties .cbh/.cbg

type Square = [number, number]; // [colonne, rangée]
// Types de pièces de cbh2pgn : 1 D, 2 C, 3 F, 4 T (blancs), 5–8 (noirs), 9/10 rois, 11/12 pions.
const W_QUEEN = 1, W_KNIGHT = 2, W_BISHOP = 3, W_ROOK = 4, B_QUEEN = 5, B_KNIGHT = 6, B_BISHOP = 7, B_ROOK = 8;
const W_KING = 9, B_KING = 10, W_PAWN = 11, B_PAWN = 12;
// Code de pièce des tables (0 roi, 1 dame, 2 tour, 3 fou, 4 cavalier, 5 pion) → type blanc / noir.
const WHITE_OF = [W_KING, W_QUEEN, W_ROOK, W_BISHOP, W_KNIGHT, W_PAWN];
const BLACK_OF = [B_KING, B_QUEEN, B_ROOK, B_BISHOP, B_KNIGHT, B_PAWN];

interface Board {
  /** pos[x][y] = [type, numéro] ou null */
  pos: ([number, number] | null)[][];
  /** list[type][numéro] = case */
  list: (Square | null)[][];
}

function cloneBoard(b: Board): Board {
  return {
    pos: b.pos.map((col) => col.map((c) => (c ? ([c[0], c[1]] as [number, number]) : null))),
    list: b.list.map((l) => l.map((s) => (s ? ([s[0], s[1]] as Square) : null))),
  };
}

function emptyBoard(): Board {
  return {
    pos: Array.from({ length: 8 }, () => Array<[number, number] | null>(8).fill(null)),
    list: Array.from({ length: 13 }, () => Array<Square | null>(8).fill(null)),
  };
}

function put(b: Board, type: number, x: number, y: number) {
  const l = b.list[type];
  let n = type === W_KING || type === B_KING ? 0 : l.findIndex((s) => s === null);
  if (n < 0) n = 7;
  l[n] = [x, y];
  b.pos[x][y] = [type, n];
}

function initialBoard(): Board {
  const b = emptyBoard();
  const back = [W_ROOK, W_KNIGHT, W_BISHOP, W_QUEEN, W_KING, W_BISHOP, W_KNIGHT, W_ROOK];
  for (let x = 0; x < 8; x++) {
    put(b, back[x], x, 0);
    put(b, W_PAWN, x, 1);
    put(b, B_PAWN, x, 6);
    put(b, back[x] + (back[x] === W_KING ? 1 : 4), x, 7);
  }
  return b;
}

const FEN_OF: Record<number, string> = {
  [W_QUEEN]: "Q", [W_KNIGHT]: "N", [W_BISHOP]: "B", [W_ROOK]: "R", [W_KING]: "K", [W_PAWN]: "P",
  [B_QUEEN]: "q", [B_KNIGHT]: "n", [B_BISHOP]: "b", [B_ROOK]: "r", [B_KING]: "k", [B_PAWN]: "p",
};
const SETUP_CODES: Record<string, number> = {
  "10001": W_KING, "10010": W_QUEEN, "10011": W_KNIGHT, "10100": W_BISHOP, "10101": W_ROOK, "10110": W_PAWN,
  "11001": B_KING, "11010": B_QUEEN, "11011": B_KNIGHT, "11100": B_BISHOP, "11101": B_ROOK, "11110": B_PAWN,
};

/** Position de départ d'une partie qui ne part pas de la position initiale. */
function setupPosition(g: Uint8Array): { board: Board; fen: string } {
  const b = emptyBoard();
  let bits = "";
  for (let i = 4; i < 28; i++) bits += g[i].toString(2).padStart(8, "0");
  let s = 0;
  for (let sq = 0; sq < 64 && s < bits.length; sq++) {
    if (bits[s] === "0") {
      s++;
      continue;
    }
    const type = SETUP_CODES[bits.slice(s, s + 5)];
    if (!type) throw new Error("position de départ illisible");
    put(b, type, sq >> 3, sq & 7);
    s += 5;
  }
  const ep = g[1] & 7;
  const black = (g[1] & 0x10) !== 0;
  const c = g[2];
  let fen = "";
  for (let y = 7; y >= 0; y--) {
    let empty = 0;
    for (let x = 0; x < 8; x++) {
      const p = b.pos[x][y];
      if (!p) empty++;
      else {
        if (empty) fen += empty;
        empty = 0;
        fen += FEN_OF[p[0]];
      }
    }
    if (empty) fen += empty;
    if (y) fen += "/";
  }
  const castle = (c & 2 ? "K" : "") + (c & 1 ? "Q" : "") + (c & 8 ? "k" : "") + (c & 4 ? "q" : "");
  const epSq = ep > 0 ? "abcdefgh"[ep - 1] + (black ? "3" : "6") : "-";
  fen += ` ${black ? "b" : "w"} ${castle || "-"} ${epSq} 0 ${Math.max(1, g[3])}`;
  return { board: b, fen };
}

const SQ = (x: number, y: number) => "abcdefgh"[x] + (y + 1);

interface Node {
  san: string;
  children: Node[];
}

function removeFromList(b: Board, type: number, nr: number) {
  // Les pièces d'un même type sont renumérotées après une prise (sauf rois et pions).
  if (type === W_KING || type === B_KING || type === W_PAWN || type === B_PAWN) return;
  const l = b.list[type];
  for (let n = nr; n < 7; n++) l[n] = l[n + 1];
  l[7] = null;
  for (let x = 0; x < 8; x++)
    for (let y = 0; y < 8; y++) {
      const p = b.pos[x][y];
      if (p && p[0] === type && p[1] > nr) p[1]--;
    }
}

/** Décode les coups d'une partie (.cbg) en arbre de coups. */
function decodeMoves(bytes: Uint8Array, board: Board, fen: string | null, maxPly: number): { root: Node; error: string | null } {
  const chess = fen ? new Chess(fen) : new Chess();
  const root: Node = { san: "", children: [] };
  let node = root;
  let dead = false;
  let ply = 0;
  let error: string | null = null;
  const stack: { node: Node; board: Board; fen: string; dead: boolean; ply: number }[] = [];
  let processed = 0;

  const play = (fx: number, fy: number, tx: number, ty: number, promo?: string) => {
    const mv = chess.move({ from: SQ(fx, fy), to: SQ(tx, ty), promotion: promo });
    const child = { san: mv.san, children: [] };
    node.children.push(child);
    node = child;
    // Au-delà de la profondeur utile, on ne fait plus que suivre les codes.
    if (++ply >= maxPly) dead = true;
  };

  for (let idx = 0; idx < bytes.length; idx++) {
    const tkn = (bytes[idx] - processed + 512) % 256;
    const special = tkn === 0x29 || tkn === 0xdc || tkn === 0x0c || tkn === 0x9f;
    if (!special) processed = (processed + 1) % 256;
    if (tkn === 0x9f) continue;
    if (tkn === 0xaa) {
      dead = true; // coup nul : la suite de cette ligne n'est pas jouable
      continue;
    }
    if (tkn === 0xdc) {
      stack.push({ node, board: dead ? board : cloneBoard(board), fen: dead ? "" : chess.fen(), dead, ply });
      continue;
    }
    if (tkn === 0x0c) {
      if (idx < bytes.length - 1 && stack.length) {
        const s = stack.pop()!;
        node = s.node;
        board = s.board;
        dead = s.dead;
        ply = s.ply;
        if (!dead) chess.load(s.fen);
      }
      continue;
    }
    if (tkn === 0x29) {
      if (idx + 2 >= bytes.length) break;
      const hi = DEOBFUSCATE_2B[(bytes[idx + 1] - processed + 512) % 256];
      const lo = DEOBFUSCATE_2B[(bytes[idx + 2] - processed + 512) % 256];
      processed = (processed + 1) % 256;
      idx += 2;
      if (dead) continue;
      const m = (hi << 8) | lo;
      const src = m & 0x3f, dst = (m >> 6) & 0x3f, promoCode = (m >> 12) & 3;
      const [x, y] = [src >> 3, src & 7];
      const [x1, y1] = [dst >> 3, dst & 7];
      try {
        const p = board.pos[x][y];
        if (!p) throw new Error("case de départ vide");
        const t = board.pos[x1][y1];
        board.pos[x][y] = null;
        if (t) removeFromList(board, t[0], t[1]);
        const promoting = (p[0] === W_PAWN && y1 === 7) || (p[0] === B_PAWN && y1 === 0);
        let promo: string | undefined;
        if (promoting) {
          promo = "qrbn"[promoCode];
          const white = p[0] === W_PAWN;
          const type = [white ? W_QUEEN : B_QUEEN, white ? W_ROOK : B_ROOK, white ? W_BISHOP : B_BISHOP, white ? W_KNIGHT : B_KNIGHT][promoCode];
          put(board, type, x1, y1);
        } else {
          board.pos[x1][y1] = p;
          board.list[p[0]][p[1]] = [x1, y1];
        }
        play(x, y, x1, y1, promo);
      } catch (e) {
        dead = true;
        error ??= `coup illisible (${(e as Error).message})`;
      }
      continue;
    }
    if (dead) continue;
    const code = MOVE_CODES[tkn];
    if (code < 0) continue;
    const kind = code >>> 24;
    const nr = (code >> 16) & 0xff;
    let dx = ((code >> 8) & 0xff) << 24 >> 24;
    let dy = (code & 0xff) << 24 >> 24;
    const white = chess.turn() === "w";
    const type = (white ? WHITE_OF : BLACK_OF)[kind];
    if (kind === 5 && !white) {
      dx = -dx; // les coups de pion sont codés du point de vue du joueur
      dy = -dy;
    }
    try {
      const from = board.list[type][nr];
      if (!from) throw new Error("pièce absente");
      const [x, y] = from;
      const x1 = (x + dx + 8) % 8;
      const y1 = (y + dy + 8) % 8;
      const target = board.pos[x1][y1];
      board.pos[x][y] = null;
      if (target) removeFromList(board, target[0], target[1]);
      else if (kind === 5 && x1 !== x) {
        // Prise en passant : le pion pris disparaît de sa case.
        board.pos[x1][y] = null;
      }
      board.pos[x1][y1] = [type, nr];
      board.list[type][nr] = [x1, y1];
      if (kind === 0 && (tkn === 0x76 || tkn === 0xb5)) {
        const row = white ? 0 : 7;
        const [rx, rx1] = tkn === 0x76 ? [7, 5] : [0, 3];
        const rook = white ? W_ROOK : B_ROOK;
        board.pos[rx][row] = null;
        const ri = board.list[rook].findIndex((s) => s && s[0] === rx && s[1] === row);
        if (ri >= 0) {
          board.list[rook][ri] = [rx1, row];
          board.pos[rx1][row] = [rook, ri];
        }
      }
      // Promotion codée sur un octet : toujours en dame.
      const promo = kind === 5 && (y1 === 7 || y1 === 0) ? "q" : undefined;
      if (promo) put(board, white ? W_QUEEN : B_QUEEN, x1, y1);
      play(x, y, x1, y1, promo);
    } catch (e) {
      dead = true;
      error ??= `coup illisible (${(e as Error).message})`;
    }
  }
  return { root, error };
}

/** Arbre de coups → texte PGN avec variantes. */
function movesToPgn(root: Node, startPly: number): string {
  const parts: string[] = [];
  const num = (ply: number, force: boolean) => {
    const n = Math.floor(ply / 2) + 1;
    if (ply % 2 === 0) return `${n}. `;
    return force ? `${n}... ` : "";
  };
  const line = (node: Node, ply: number, force: boolean) => {
    let cur = node;
    let p = ply;
    let f = force;
    while (cur.children.length) {
      const [main, ...alts] = cur.children;
      parts.push(num(p, f) + main.san);
      for (const alt of alts) {
        parts.push("(" + num(p, true) + alt.san);
        line(alt, p + 1, false);
        parts[parts.length - 1] += ")";
      }
      f = alts.length > 0;
      cur = main;
      p++;
    }
  };
  line(root, startPly, true);
  return parts.join(" ");
}

function textAt(b: Uint8Array, at: number, len: number): string {
  const raw = b.subarray(at, Math.min(b.length, at + len));
  const end = raw.indexOf(0);
  const bytes = end >= 0 ? raw.subarray(0, end) : raw;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
  } catch {
    return new TextDecoder("windows-1252").decode(bytes).trim();
  }
}

function playerName(cbp: Uint8Array | undefined, nr: number): string {
  if (!cbp || cbp.length < 32) return "?";
  const base = (cbp[0x18] === 4 ? 32 : 28) + nr * 67;
  if (base + 59 > cbp.length) return "?";
  const last = textAt(cbp, base + 9, 30);
  const first = textAt(cbp, base + 39, 20);
  return [last, first].filter(Boolean).join(", ") || "?";
}

function eventName(cbt: Uint8Array | undefined, nr: number): string {
  if (!cbt || cbt.length < 32) return "?";
  const base = (cbt[0x18] === 4 ? 32 : 28) + nr * 99;
  if (base + 49 > cbt.length) return "?";
  return textAt(cbt, base + 9, 40) || "?";
}

const pgnTag = (k: string, v: string) => `[${k} "${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;

/** Convertit une base ChessBase (.cbh + .cbg, et .cbp/.cbt si présents) en PGN. */
export function chessbaseToPgn(files: ChessbaseFile[], maxGames = 5000, maxPly = 80): ChessbaseResult {
  const byExt = (e: string) => files.find((f) => f.name.toLowerCase().endsWith("." + e))?.data;
  const cbh = byExt("cbh");
  const cbg = byExt("cbg");
  if (!cbh || !cbg) throw new Error("Il faut au moins les fichiers .cbh et .cbg de la base.");
  const cbp = byExt("cbp");
  const cbt = byExt("cbt");
  const out: string[] = [];
  const errors: string[] = [];
  let skipped = 0;
  const records = Math.floor(cbh.length / 46);
  for (let i = 1; i < records && out.length < maxGames; i++) {
    const r = cbh.subarray(i * 46, (i + 1) * 46);
    if ((r[0] & 1) === 0 || (r[0] & 0x80) !== 0) continue; // pas une partie, ou supprimée
    const off = u32be(r, 1);
    if (off + 4 > cbg.length) {
      skipped++;
      continue;
    }
    const info = u32be(cbg, off);
    const len = info & 0x00ffffff;
    const notInitial = (info & 0x40000000) !== 0;
    if (info & 0x80000000 || info & 0x0a000000 || info & 0x04000000 || off + len > cbg.length) {
      skipped++; // partie non codée, Chess960 ou codage spécial
      continue;
    }
    const g = cbg.subarray(off + 4, off + len);
    let board: Board;
    let fen: string | null = null;
    let moves: Uint8Array;
    try {
      if (notInitial) {
        const s = setupPosition(g);
        board = s.board;
        fen = s.fen;
        moves = g.subarray(28);
      } else {
        board = initialBoard();
        moves = g;
      }
    } catch (e) {
      skipped++;
      errors.push(`Partie ${i} : ${(e as Error).message}`);
      continue;
    }
    const { root, error } = decodeMoves(moves, board, fen, maxPly);
    if (error) errors.push(`Partie ${i} : ${error}`);
    if (!root.children.length) {
      skipped++;
      continue;
    }
    const date = u24be(r, 24);
    const y = date >> 9, m = (date >> 5) & 15, d = date & 31;
    const res = r[27] === 2 ? "1-0" : r[27] === 1 ? "1/2-1/2" : r[27] === 0 ? "0-1" : "*";
    const tags = [
      pgnTag("Event", eventName(cbt, u24be(r, 15))),
      pgnTag("Date", `${y ? String(y).padStart(4, "0") : "????"}.${m ? String(m).padStart(2, "0") : "??"}.${d ? String(d).padStart(2, "0") : "??"}`),
      pgnTag("White", playerName(cbp, u24be(r, 9))),
      pgnTag("Black", playerName(cbp, u24be(r, 12))),
      pgnTag("Result", res),
    ];
    if (fen) tags.push(pgnTag("SetUp", "1"), pgnTag("FEN", fen));
    const startPly = fen ? (Math.max(1, Number(fen.split(" ")[5])) - 1) * 2 + (fen.split(" ")[1] === "b" ? 1 : 0) : 0;
    out.push(`${tags.join("\n")}\n\n${movesToPgn(root, startPly)} ${res}\n`);
  }
  return { pgn: out.join("\n"), games: out.length, skipped, errors: errors.slice(0, 20) };
}

/** Point d'entrée : un .cbv seul, ou les fichiers .cbh/.cbg/.cbp/.cbt d'une base. */
export function readChessbase(files: ChessbaseFile[], maxGames?: number, maxPly?: number): ChessbaseResult {
  const cbv = files.find((f) => f.name.toLowerCase().endsWith(".cbv"));
  return chessbaseToPgn(cbv ? unpackCbv(cbv.data) : files, maxGames, maxPly);
}

export const isChessbaseName = (name: string) => /\.(cbv|cbh|cbg|cbp|cbt)$/i.test(name);
