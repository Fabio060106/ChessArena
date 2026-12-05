import { readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
const lines = (readFileSync("/home/claude/prep/part1.txt","utf8")+readFileSync("/home/claude/prep/part2.txt","utf8")).trim().split("\n");
let prev = [], out = [], bad = 0;
for (const l of lines) {
  const [h, k, ...rest] = l.trim().split(" ");
  const moves = [...prev.slice(0, Number(k)), ...rest];
  prev = moves;
  const c = new Chess(); let ok = true;
  for (const m of moves) { try { c.move(m); } catch { ok = false; break; } }
  if (!ok) { bad++; console.log("BAD", l); continue; }
  out.push({ side: h[0] === "W" ? "w" : "b", res: h[1], opp: Number(h.slice(2)), moves });
}
writeFileSync("/home/claude/prep/games.json", JSON.stringify(out));
console.log(out.length, "ok,", bad, "bad; white", out.filter(g=>g.side==="w").length);
