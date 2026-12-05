import { readFileSync, existsSync } from "node:fs";
import { Chess } from "chess.js";
import { shardOf } from "../../lib/masterDb.ts";
const games = JSON.parse(readFileSync("/home/claude/prep/games.json","utf8"));
const ROOT = new URL("../..", import.meta.url).pathname;
const shards = new Map();
const rows = (epd) => { const sh = shardOf(epd); if (!shards.has(sh)) shards.set(sh, existsSync(`${ROOT}public/master/s/${sh}.json`) ? JSON.parse(readFileSync(`${ROOT}public/master/s/${sh}.json`,"utf8")) : {}); return shards.get(sh)[epd] ?? []; };
const epd = (c) => c.fen().split(" ").slice(0,4).join(" ");
for (const T of [10, 20, 50]) {
  const mine = new Map(), opp = new Map();
  for (const g of games) { const c = new Chess(); for (const m of g.moves) { const e = epd(c); const tot = rows(e).reduce((a,r)=>a+r[1],0); if (tot < T) break; const myTurn = c.turn() === g.side; (myTurn ? mine : opp).set(e, (myTurn?mine:opp).get(e)+1||1); c.move(m); } }
  console.log(T, "mes positions", mine.size, "adverses", opp.size);
}
console.log(JSON.stringify(rows("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -").slice(0,3)));
