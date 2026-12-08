import { describe, expect, it } from "vitest";
import { chessbaseToPgn, readChessbase, unpackCbv } from "./chessbase";
import { MOVE_CODES } from "./chessbaseTables";

// Petit encodeur de test : l'inverse des tables du lecteur, pour fabriquer une
// base ChessBase synthétique (aucune donnée réelle d'utilisateur).
const KIND: Record<string, number> = { K: 0, Q: 1, R: 2, B: 3, N: 4, P: 5 };
function token(kind: string, nr: number, dx: number, dy: number): number {
  // Cavaliers et pions : décalages signés ; autres pièces : décalages modulo 8.
  const signed = (KIND[kind] << 24) | (nr << 16) | ((dx & 0xff) << 8) | (dy & 0xff);
  const modular = (KIND[kind] << 24) | (nr << 16) | (((dx + 8) % 8) << 8) | ((dy + 8) % 8);
  const t = MOVE_CODES.indexOf(signed) >= 0 ? MOVE_CODES.indexOf(signed) : MOVE_CODES.indexOf(modular);
  if (t < 0) throw new Error(`pas de code pour ${kind}${nr} ${dx},${dy}`);
  return t;
}
type Tok = number | "DC" | "0C";
function encode(tokens: Tok[]): number[] {
  let processed = 0;
  return tokens.map((t) => {
    if (t === "DC") return (0xdc + processed) % 256;
    if (t === "0C") return (0x0c + processed) % 256;
    const b = (t + processed) % 256;
    processed = (processed + 1) % 256;
    return b;
  });
}

function buildBase(): { cbh: Uint8Array; cbg: Uint8Array } {
  // 1.e4 e5 (1…c5 2.Cf3) 2.Cf3 Cc6 3.Fb5 — les pions noirs sont codés de leur point de vue.
  const moves = encode([
    token("P", 4, 0, 2), // e4
    "DC",
    token("P", 4, 0, 2), // …e5
    token("N", 1, -1, 2), // Cf3 (g1→f3)
    token("N", 0, 1, -2), // …Cc6 (b8→c6)
    token("B", 1, -4, 4), // Fb5 (f1→b5)
    "0C",
    token("P", 2, 0, 2), // …c5
    token("N", 1, -1, 2), // Cf3
    "0C",
  ]);
  const len = 4 + moves.length;
  const cbg = new Uint8Array(26 + len);
  const off = 26;
  cbg[off] = (len >> 24) & 0x3f;
  cbg[off + 1] = (len >> 16) & 0xff;
  cbg[off + 2] = (len >> 8) & 0xff;
  cbg[off + 3] = len & 0xff;
  cbg.set(moves, off + 4);
  const cbh = new Uint8Array(46 * 2);
  const r = 46;
  cbh[r] = 1; // une partie
  cbh[r + 1] = 0; cbh[r + 2] = 0; cbh[r + 3] = 0; cbh[r + 4] = off;
  const date = (2024 << 9) | (5 << 5) | 17;
  cbh[r + 24] = date >> 16; cbh[r + 25] = (date >> 8) & 0xff; cbh[r + 26] = date & 0xff;
  cbh[r + 27] = 2; // 1-0
  return { cbh, cbg };
}

/** Archive .cbv minimale : un bloc LZ de littéraux par fichier. */
function buildCbv(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const streams = files.map((f) => {
    const body: number[] = [];
    for (let i = 0; i < f.data.length; i += 16) {
      const chunk = Array.from(f.data.subarray(i, i + 16));
      body.push(0, 0, ...chunk); // mot de contrôle nul : 16 octets recopiés tels quels
    }
    const payload = [1, ...body]; // mode 1 = LZ
    return [payload.length & 0xff, payload.length >> 8, 0, 0, ...payload];
  });
  const pool = 8 + 173 * files.length;
  const total = pool + streams.reduce((a, s) => a + s.length, 0);
  const out = new Uint8Array(total);
  out.set([0x08, 0x00, files.length, 0x00, 0xad, 0x00, 0x03, 0x00]);
  let at = pool;
  files.forEach((f, i) => {
    const rec = 8 + i * 173;
    out.set(new TextEncoder().encode(f.name), rec);
    const dv = new DataView(out.buffer);
    dv.setUint32(rec + 128, at, true);
    dv.setUint32(rec + 132, streams[i].length, true);
    dv.setUint32(rec + 136, f.data.length, true);
    out.set(streams[i], at);
    at += streams[i].length;
  });
  return out;
}

describe("lecteur ChessBase", () => {
  it("décode les coups et les variantes d'une partie .cbh/.cbg", () => {
    const { cbh, cbg } = buildBase();
    const r = chessbaseToPgn([{ name: "t.cbh", data: cbh }, { name: "t.cbg", data: cbg }]);
    expect(r.games).toBe(1);
    expect(r.errors).toEqual([]);
    expect(r.pgn).toContain('[Date "2024.05.17"]');
    expect(r.pgn).toContain('[Result "1-0"]');
    expect(r.pgn).toContain("1. e4 e5 (1... c5 2. Nf3) 2. Nf3 Nc6 3. Bb5 1-0");
  });

  it("ouvre une archive .cbv et limite la profondeur", () => {
    const { cbh, cbg } = buildBase();
    const cbv = buildCbv([{ name: "Test.cbh", data: cbh }, { name: "Test.cbg", data: cbg }, { name: "Test.ini", data: new Uint8Array(5) }]);
    expect(unpackCbv(cbv).map((f) => f.name)).toEqual(["Test.cbh", "Test.cbg"]);
    const r = readChessbase([{ name: "Test.cbv", data: cbv }], 10, 3);
    expect(r.pgn).toContain("1. e4 e5 (1... c5 2. Nf3) 2. Nf3 1-0");
  });

  it("refuse un fichier qui n'est pas une base transférable", () => {
    expect(() => unpackCbv(new TextEncoder().encode("[Event \"x\"]\n1. e4 *".padEnd(400, " ")))).toThrow(/transférable/);
  });
});
