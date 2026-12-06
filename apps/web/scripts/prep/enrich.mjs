// Met le rapport brut (analyze.mjs) en forme pour la page de prépa : libellés, flèches, explications, classement.
// Usage : npx tsx scripts/prep/enrich.mjs <report.json> <prep.json> [concepts.json]
// concepts.json : fiches concept rédigées à partir des arbres de scripts/prep/concept.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { positionalGains } from "../../lib/positional.ts";

const [IN, OUT, CONCEPTS] = process.argv.slice(2);
const R = JSON.parse(readFileSync(IN, "utf8"));
const P = (cp) => (cp >= 0 ? "+" : "−") + (Math.abs(cp) / 100).toFixed(2);
const winPct = (cp) => 100 / (1 + Math.exp(-0.00368208 * cp));
const other = (c) => (c === "w" ? "b" : "w");
const play = (fen, sans) => { const c = new Chess(fen); for (const s of sans) { try { c.move(s); } catch { break; } } return c.fen(); };
const uci = (fen, san) => { try { const m = new Chess(fen).move(san); return m.from + m.to + (m.promotion ?? ""); } catch { return null; } };
const plyOf = (fen) => { const [, t, , , , n] = fen.split(" "); return (Number(n) - 1) * 2 + (t === "b" ? 1 : 0); };
const label = (fen, san) => { const p = plyOf(fen); return `${Math.floor(p / 2) + 1}.${p % 2 ? ".." : ""}${san}`; };
const numbered = (fen, sans) => { let p = plyOf(fen); return sans.map((s, i) => { const t = p % 2 === 0 ? `${Math.floor(p / 2) + 1}.${s}` : i === 0 ? `${Math.floor(p / 2) + 1}...${s}` : s; p++; return t; }).join(" "); };
const themes = (a, b, side) => positionalGains(a, b, side).filter((t) => t.key !== "material" && t.weight >= 4).slice(0, 2).map((t) => t.text);
const pct = (m) => m ? `${m.share} % des parties de maîtres` : "presque jamais chez les maîtres";
const sideScore = (m, side) => (m ? (side === "w" ? m.white + m.draw / 2 : 100 - m.white - m.draw / 2) : null);

// ---- imprécisions --------------------------------------------------------------------------------------------------
const errors = R.errors
  .filter((e) => e.ply >= 4 && (e.times >= 2 || e.reach >= 3)) // pas les choix de 1er coup ni les essais isolés
  .filter((e) => e.lzLoss == null || e.lzLoss >= 2 || e.loss >= 60) // Leela doit confirmer, sauf grosse perte
  .map((e) => {
    const mBest = e.masters.find((m) => m.san === e.best), mMine = e.masters.find((m) => m.san === e.move);
    const endBest = play(e.fen, e.bestLine), endMine = play(e.fen, e.mineLine);
    const concede = themes(endBest, endMine, other(e.side));
    const gain = themes(e.fen, endBest, e.side);
    const parts = [];
    parts.push(`Tu joues ${e.move} (${e.times} fois, ${e.score} % de points). Stockfish donne ${P(e.sfMine)} contre ${P(e.sfBest)} après ${e.best}.`);
    if (e.lzLoss != null) parts.push(e.lzLoss >= 3 ? `Leela confirme : avec ton coup, tu marques en moyenne ${e.lzLoss} points de moins sur 100.` : `Leela est plus clément (${e.lzLoss} point${e.lzLoss > 1 ? "s" : ""} de moins sur 100) : l'écart est réel mais modeste.`);
    if (concede.length) parts.push(`Sur la suite principale, ton coup laisse : ${concede.join(" ; ")}.`);
    else if (gain.length) parts.push(`Avec ${e.best} : ${gain.join(" ; ")}.`);
    if (mBest) parts.push(`${e.best} : ${pct(mBest)}, ${Math.round(sideScore(mBest, e.side))} % de score pour les ${e.side === "w" ? "Blancs" : "Noirs"}${mMine ? ` ; ${e.move} : ${mMine.share} %, ${Math.round(sideScore(mMine, e.side))} %` : ` ; ${e.move} y est rare`}.`);
    else parts.push(`${e.best} est rare chez les maîtres : c'est la nuance que seul le calcul fait voir.`);
    const sev = winPct(e.sfBest * (e.side === "w" ? 1 : 1)) - winPct(e.sfMine);
    return { ...e, uci: uci(e.fen, e.move), bestUci: uci(e.fen, e.best), moveLabel: label(e.fen, e.move), bestLabel: label(e.fen, e.best), why: parts.join(" "), bestPv: `À retenir : ${numbered(e.fen, e.bestLine.slice(0, 8))}`, prio: e.reach * Math.max(2, sev) };
  })
  .sort((a, b) => b.prio - a.prio);

// ---- armes ----------------------------------------------------------------------------------------------------------
const weapons = R.weapons
  .filter((w) => w.move !== w.mainMove && w.games <= 30 && w.ply >= 4 && (w.lzGap == null || w.lzGap <= 3) && w.replies.length)
  .map((w) => {
    const fa = play(w.fen, [w.move]);
    const reps = w.replies.filter((r) => r.p >= 8).map((r) => {
      const gain = r.cp - w.sf; // ce que la réponse rend, en centipions pour le joueur
      const verdict = gain >= 100 ? `erreur : ${P(r.cp)} pour toi (${numbered(fa, r.line.slice(0, 5))})` : gain >= 60 ? `imprécision : ${P(r.cp)} pour toi` : `tient : ${P(r.cp)}`;
      return { ...r, gain, verdict };
    });
    const bad = reps.filter((r) => r.gain >= 60).reduce((a, r) => a + r.p, 0);
    const endW = play(w.fen, w.pv);
    const gains = themes(w.fen, endW, w.side);
    const parts = [];
    parts.push(w.games ? `Joué dans ${w.games} parties de maîtres seulement (${w.share} %), contre ${w.mainMove} dans l'immense majorité.` : `Jamais joué dans la base de maîtres : une vraie nouveauté.`);
    parts.push(`Stockfish : ${P(w.sf)}, contre ${P(w.sfBest)} pour ${w.mainMove}.${w.lzGap != null ? (w.lzGap <= 0 ? " Leela le juge aussi bon ou meilleur." : ` Leela le juge presque aussi bon : ${w.lzGap} point${w.lzGap > 1 ? "s" : ""} de score attendu de moins que ${w.mainMove} (sur 100).`) : ""}`);
    if (bad >= 15) parts.push(`Face à ce coup, un joueur 2000-2400 choisit une réponse fautive dans environ ${bad} % des cas.`);
    if (gains.length) parts.push(`Sur la suite principale : ${gains.join(" ; ")}.`);
    if (w.plays.includes(w.move)) parts.push(`Tu le joues déjà : garde-le.`);
    return { ...w, uci: uci(w.fen, w.move), moveLabel: label(w.fen, w.move), replies: reps, bad, why: parts.join(" "), short: parts[0], pvTxt: `Suite principale : ${numbered(w.fen, w.pv.slice(0, 8))}`, prio: (w.trap + bad) * Math.sqrt(w.reach) };
  })
  .filter((w) => w.bad >= 15 || w.trap >= 15)
  .sort((a, b) => b.prio - a.prio);

// une seule arme par position (la meilleure)
const seen = new Set();
const W = weapons.filter((w) => (seen.has(w.fen) ? false : seen.add(w.fen)));

const nW = R.games, side = (s) => (s === "w" ? "Blancs" : "Noirs");
const lede = `${R.positions} positions encore théoriques de tes ${nW} parties Lichess passées au crible de Stockfish, Leela et Maia : ${errors.length} coups à corriger et ${W.length} armes jouables dans des positions que tu atteins vraiment.`;
const out = {
  lede,
  figs: [
    { v: String(R.positions), l: "positions théoriques examinées" },
    { v: String(errors.length), l: "coups à corriger" },
    { v: String(W.length), l: "armes trouvées" },
    { v: String(nW), l: "parties analysées" },
  ],
  top: [
    ...errors.slice(0, 3).map((e) => ({ kind: "err", id: `e${errors.indexOf(e)}`, text: `${side(e.side)} : ${e.moveLabel} → ${e.best} (${e.times}× en partie)` })),
    ...W.slice(0, 3).map((w) => ({ kind: "wep", id: `w${W.indexOf(w)}`, text: `${side(w.side)} : ${w.moveLabel}!? au lieu de ${w.mainMove}` })),
  ],
  concepts: CONCEPTS ? JSON.parse(readFileSync(CONCEPTS, "utf8")) : [],
  errors, weapons: W,
  foot: `Analyse du ${new Date(R.builtAt).toLocaleDateString("fr-FR")}. Positions retenues : au moins ${R.minGames} parties dans la base de maîtres (228 015 parties classiques, 2022-2026), jusqu'au 12e coup. Stockfish 19 à profondeur 18 (5 meilleurs coups) ; Leela Chess Zero (réseau léger, 400 nœuds) en second avis ; Maia 1900 pour prédire les réponses de joueurs 2000-2400. Les pourcentages de score sont du point de vue du camp qui joue.`,
};
writeFileSync(OUT, JSON.stringify(out));
console.log(`${errors.length} à corriger, ${W.length} armes`);
