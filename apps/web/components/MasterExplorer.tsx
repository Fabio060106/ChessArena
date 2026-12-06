"use client";
import { useEffect, useState } from "react";
import { Chess } from "chess.js";
import { baseGames, loadMasterMeta, masterMoves, type BaseGame, type MasterMeta, type MasterMove } from "../lib/masterDb";
import { MasterTable } from "./MasterTable";

/**
 * La base de parties dans l'analyse : les coups joués par les maîtres dans la position affichée (clic : on le joue), et les
 * meilleures parties passées par cette position, avec les joueurs (clic : la suite de la partie s'ajoute à l'analyse).
 */
export function MasterExplorer({ fen, side, playLine }: { fen: string; side: "w" | "b"; playLine?: (ucis: string[]) => void }) {
  const [meta, setMeta] = useState<MasterMeta | null>(null);
  const [moves, setMoves] = useState<MasterMove[]>([]);
  const [games, setGames] = useState<BaseGame[] | null>(null);
  useEffect(() => { void loadMasterMeta().then(setMeta); }, []);
  useEffect(() => {
    let off = false;
    setGames(null);
    void masterMoves(fen).then((m) => { if (!off) setMoves(m); });
    void baseGames(fen).then((g) => { if (!off) setGames(g); });
    return () => { off = true; };
  }, [fen]);
  if (!meta) return null;
  const epd = fen.split(" ").slice(0, 4).join(" ");
  // la suite d'une partie à partir de la position affichée (en UCI)
  const continuation = (g: BaseGame): string[] => {
    const c = new Chess();
    let at = -1;
    for (let i = 0; i < g.moves.length; i++) {
      if (c.fen().split(" ").slice(0, 4).join(" ") === epd) { at = i; break; }
      try { c.move(g.moves[i]!); } catch { return []; }
    }
    if (at < 0) return [];
    const out: string[] = [];
    for (const s of g.moves.slice(at)) { try { const m = c.move(s); out.push(m.from + m.to + (m.promotion ?? "")); } catch { break; } }
    return out;
  };
  return (
    <section className="panel flex flex-col gap-3 p-3" aria-label="Base de parties">
      <div>
        <h2 className="font-display text-sm font-semibold">Base de parties <span className="font-normal text-muted">· {meta.games.toLocaleString("fr-FR")} parties de maîtres</span></h2>
        {moves.length ? (
          <div className="mt-2"><MasterTable meta={meta} moves={moves} side={side} highlight={new Set()} onPlay={(uci) => playLine?.([uci])} /></div>
        ) : <p className="mt-1 text-sm text-muted">Position absente de la base (moins de 5 parties de maîtres).</p>}
      </div>
      {games && games.length > 0 && <RefGames games={games} onPick={(g) => { const u = continuation(g); if (u.length) playLine?.(u); }} />}
    </section>
  );
}

/** Parties de référence : joueurs, Elo, tournoi, année, résultat. */
export function RefGames({ games, onPick, hint = "Clique sur une partie : sa suite s'ajoute à l'analyse comme variante." }: { games: BaseGame[]; onPick: (g: BaseGame) => void; hint?: string }) {
  const res = (r: string) => (r === "1-0" ? "1-0" : r === "0-1" ? "0-1" : "½-½");
  return (
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Parties de référence</h3>
          <ul className="mt-1 divide-y divide-line/60 text-sm">
            {games.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => onPick(g)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 py-1.5 text-left hover:bg-surface-2/60" title="Ajouter la suite de cette partie à l'analyse">
                  <span className="min-w-0 truncate"><b>{g.white}</b>{g.whiteElo ? <span className="text-muted"> {g.whiteElo}</span> : null} – <b>{g.black}</b>{g.blackElo ? <span className="text-muted"> {g.blackElo}</span> : null}<span className="block truncate text-xs text-muted">{g.event}{g.year ? ` · ${g.year}` : ""}</span></span>
                  <span className="tabular text-xs font-semibold">{res(g.result)}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted">{hint}</p>
        </div>
  );
}
