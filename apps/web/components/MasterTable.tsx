"use client";
import type { Color } from "@chessarena/shared";
import { scoreFor, type MasterMeta, type MasterMove } from "../lib/masterDb";

/**
 * La base de maîtres à la position affichée : chaque coup avec son nombre de parties, sa part, le résultat
 * (gains blancs / nulles / gains noirs), l'Elo moyen et la dernière année. Un clic joue le coup.
 */
export function MasterTable({ meta, moves, side, highlight, onPlay }: {
  meta: MasterMeta | null; moves: readonly MasterMove[]; side: Color;
  /** coups du répertoire (mis en avant) */
  highlight?: ReadonlySet<string>;
  onPlay: (uci: string) => void;
}) {
  if (!meta) return null;
  const total = moves.reduce((s, m) => s + m.games, 0);
  return (
    <section className="panel p-3" aria-label="Base de maîtres">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-neon">Base de maîtres</h2>
        <span className="text-[11px] text-muted">{meta.games.toLocaleString("fr-FR")} parties · Elo ≥ {meta.minElo} · {meta.years ? `${meta.years[0]}–${meta.years[1]}` : ""}</span>
      </div>
      <p className="mb-2 text-[11px] text-muted">{total ? `${total.toLocaleString("fr-FR")} parties de maîtres passent par cette position.` : "Aucune partie de maîtres dans cette position : tu es hors des sentiers battus."}</p>
      {moves.length > 0 && (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wider text-muted">
              <th className="pb-1 font-normal">Coup</th><th className="pb-1 text-right font-normal">Parties</th><th className="pb-1 pl-2 font-normal">Résultats (B · = · N)</th><th className="pb-1 text-right font-normal" title="Score pour toi">Toi</th><th className="pb-1 text-right font-normal">Elo</th>
            </tr>
          </thead>
          <tbody>
            {moves.slice(0, 10).map((m) => {
              const rep = highlight?.has(m.uci);
              return (
                <tr key={m.uci} onClick={() => onPlay(m.uci)} className={`cursor-pointer border-t border-line/40 hover:bg-surface-2 ${rep ? "bg-win/5" : ""}`}>
                  <td className="py-1 font-semibold">{m.san}{rep && <span className="ml-1 text-[10px] text-win" title="Ton répertoire">★</span>}</td>
                  <td className="tabular py-1 text-right">{m.games.toLocaleString("fr-FR")}<span className="ml-1 text-[11px] text-muted">{m.share} %</span></td>
                  <td className="py-1 pl-2">
                    <div className="flex h-3.5 w-full min-w-[80px] overflow-hidden rounded-sm text-[9px] leading-[14px]" title={`Blancs ${m.white} % · nulles ${m.draw} % · Noirs ${m.black} %`}>
                      <span className="bg-[#E7ECF3] text-center text-ink" style={{ width: `${m.white}%` }}>{m.white >= 18 ? m.white : ""}</span>
                      <span className="bg-[#7b8496] text-center text-ink" style={{ width: `${m.draw}%` }}>{m.draw >= 18 ? m.draw : ""}</span>
                      <span className="bg-[#1C2233] text-center text-text" style={{ width: `${m.black}%` }}>{m.black >= 18 ? m.black : ""}</span>
                    </div>
                  </td>
                  <td className="tabular py-1 text-right font-semibold">{scoreFor(m, side)} %</td>
                  <td className="tabular py-1 text-right text-muted">{m.elo || "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
