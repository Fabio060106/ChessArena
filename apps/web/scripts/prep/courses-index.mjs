// Catalogue des cours d'ouverture (les « armes ») pour la page Répertoire : à relancer après chaque reconstruction de cours.
// Usage : npx tsx scripts/prep/courses-index.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { courseLines } from "../../lib/course.ts";

const DIR = new URL("../../public/courses/", import.meta.url).pathname;
const courses = [];
for (const f of readdirSync(DIR).sort()) {
  if (!f.endsWith(".json") || f === "index.json" || f.endsWith(".models.json")) continue;
  const c = JSON.parse(readFileSync(DIR + f, "utf8"));
  if (c.kind === "game") continue;
  let positions = 0;
  const walk = (n) => { positions++; for (const k of n.k ?? []) walk(k); };
  walk(c.tree);
  courses.push({ id: c.id, title: c.title, side: c.side, lines: courseLines(c).length, positions: positions - 1, pitch: c.intro.split(/(?<=[.!?])\s/)[0] });
}
writeFileSync(DIR + "index.json", JSON.stringify({ courses }, null, 1));
console.log(courses.map((c) => `${c.id} (${c.side}) : ${c.lines} variantes`).join("\n"));
