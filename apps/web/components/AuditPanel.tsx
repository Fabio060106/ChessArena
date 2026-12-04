"use client";
import { movesLabel, type Audit } from "../lib/masterAudit";

/** Bilan face aux maîtres : trous de préparation et coups contestés, chacun cliquable pour voir la position. */
export function AuditPanel({ audit, games, onShow, title = "Ton répertoire face aux maîtres" }: { audit: Audit; games: number; onShow: (moves: string, label: string, at?: number) => void; title?: string }) {
  const pct = audit.checked ? Math.round((100 * audit.confirmed) / audit.checked) : 0;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface-2/40 p-3" aria-label="Bilan face aux maîtres">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-neon">{title}</h2>
        <span className="tabular text-xs text-muted">{games.toLocaleString("fr-FR")} parties</span>
      </div>
      <p className="text-sm"><b className="tabular text-win">{pct} %</b> de tes coups sont joués et réussissent chez les maîtres <span className="text-muted">({audit.confirmed}/{audit.checked} vérifiés)</span>.</p>
      {audit.gaps.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-gold">⚠️ Trous dans ta préparation</h3>
          <p className="mb-1 text-[11px] text-muted">Réponses fréquentes chez les maîtres que ton répertoire ne prévoit pas. Touche une ligne pour la voir.</p>
          <ul className="flex flex-col gap-1">
            {audit.gaps.map((g, i) => (
              <li key={i}>
                <button type="button" onClick={() => onShow([...g.before, g.move].join(" "), `Trou : ${movesLabel(g.before, g.move)}`)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-2">
                  <span className="min-w-0 flex-1">{movesLabel(g.before)} <b className="text-text">{movesLabel(g.before, g.move).slice(movesLabel(g.before).length).trim()}</b></span>
                  <span className="tabular shrink-0 rounded-md bg-gold/15 px-1.5 py-0.5 text-xs font-semibold text-gold" title={`${g.games} parties`}>{g.share} %</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {audit.doubts.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-semibold text-gold">🔍 Coups à reconsidérer</h3>
          <ul className="flex flex-col gap-1">
            {audit.doubts.map((d, i) => (
              <li key={i}>
                <button type="button" onClick={() => onShow([...d.before, d.move].join(" "), `À reconsidérer : ${movesLabel(d.before, d.move)}`)}
                  className="w-full rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-2">
                  <span>{movesLabel(d.before)} <b>{movesLabel(d.before, d.move).slice(movesLabel(d.before).length).trim()}</b></span>
                  <span className="block text-xs text-muted">{d.reason === "rare"
                    ? `Joué par ${d.share} % des maîtres ; ils préfèrent ${d.alt} (${d.altShare} %, ${d.altScore} % de score)`
                    : `${d.score} % de score chez les maîtres, contre ${d.altScore} % pour ${d.alt} (${d.altShare} % des parties)`}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!audit.gaps.length && !audit.doubts.length && <p className="text-sm text-muted">Aucun trou ni coup contesté : ton répertoire couvre ce que jouent les maîtres.</p>}
    </div>
  );
}

