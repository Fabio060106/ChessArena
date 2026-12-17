// Liste « id|fen » des cartes, pour scripts/finales/check.mts
import { FINALES } from "../../lib/finales.ts";
for (const c of FINALES) console.log(`${c.id}|${c.fen}`);
