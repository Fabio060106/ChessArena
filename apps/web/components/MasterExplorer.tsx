"use client";
import { useEffect, useState } from "react";
import { Chess } from "chess.js";
import { baseGameHeads, baseGameIds, baseGameMoves, loadMasterMeta, masterMoves, type BaseGame, type MasterMeta, type MasterMove } from "../lib/masterDb";
import { MasterTable } from "./MasterTable";

/**
 * La base de parties dans l'analyse : les coups joués par les maîtres dans la position affichée (clic : on le joue), et les
 * meilleures parties passées par cette position, avec les joueurs (clic : la suite de la partie s'ajoute à l'analyse).
 */
export function MasterExplorer({ fen, side, playLine }: { fen: string; side: "w" | "b"; playLine?: (ucis: string[]) => void }) {
  const [meta, setMeta] = useState<MasterMeta | null>(null);
  const [moves, setMoves] = useState<MasterMove[]>([]);
  useEffect(() => { void loadMasterMeta().then(setMeta); }, []);
  useEffect(() => {
    let off = false;
    void masterMoves(fen).then((m) => { if (!off) setMoves(m); });
    return () => { off = true; };
  }, [fen]);
  if (!meta) return null;
  const epd = fen.split(" ").slice(0, 4).join(" ");
  // la suite d'une partie à partir de la position affichée (en UCI)
  const continuation = (moves: string[]): string[] => {
    const c = new Chess();
    let at = -1;
    for (let i = 0; i < moves.length; i++) {
      if (c.fen().split(" ").slice(0, 4).join(" ") === epd) { at = i; break; }
      try { c.move(moves[i]!); } catch { return []; }
    }
    if (at < 0) return [];
    const out: string[] = [];
    for (const s of moves.slice(at)) { try { const m = c.move(s); out.push(m.from + m.to + (m.promotion ?? "")); } catch { break; } }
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
      <RefGames fen={fen} onPick={(_, m) => { const u = continuation(m); if (u.length) playLine?.(u); }} />
    </section>
  );
}

const PAGE = 25;
/**
 * Toutes les parties de la base passées par la position, de la plus forte à la plus faible : joueurs, Elo, tournoi, année,
 * résultat. On les affiche par pages ; un clic charge les coups de la partie.
 */
export function RefGames({ fen, onPick, hint = "Clique sur une partie : sa suite s'ajoute à l'analyse comme variante." }: { fen: string; onPick: (g: BaseGame, moves: string[]) => void; hint?: string }) {
  const [ids, setIds] = useState<number[] | null>(null);
  const [games, setGames] = useState<BaseGame[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let off = false;
    setIds(null); setGames([]);
    void baseGameIds(fen).then(async (all) => {
      if (off) return;
      setIds(all);
      const first = await baseGameHeads(all.slice(0, PAGE));
      if (!off) setGames(first);
    });
    return () => { off = true; };
  }, [fen]);
  if (!ids || !ids.length) return null;
  const more = async () => {
    setBusy(true);
    const next = await baseGameHeads(ids.slice(games.length, games.length + PAGE));
    setGames((g) => [...g, ...next]); setBusy(false);
  };
  const res = (r: string) => (r === "1-0" ? "1-0" : r === "0-1" ? "0-1" : "½-½");
  return (
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
            {ids.length.toLocaleString("fr-FR")} partie{ids.length > 1 ? "s" : ""} dans cette position <span className="normal-case tracking-normal">· les plus fortes d'abord</span>
          </h3>
          <ul className="mt-1 divide-y divide-line/60 text-sm">
            {games.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => void baseGameMoves(g.id).then((m) => onPick(g, m))} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 py-1.5 text-left hover:bg-surface-2/60" title="Rejouer cette partie">
                  <span className="min-w-0 truncate"><b>{g.white}</b>{g.whiteElo ? <span className="text-muted"> {g.whiteElo}</span> : null} – <b>{g.black}</b>{g.blackElo ? <span className="text-muted"> {g.blackElo}</span> : null}<span className="block truncate text-xs text-muted">{g.event}{g.year ? ` · ${g.year}` : ""}</span></span>
                  <span className="tabular text-xs font-semibold">{res(g.result)}</span>
                </button>
              </li>
            ))}
          </ul>
          {games.length < ids.length && (
            <button type="button" disabled={busy} onClick={() => void more()} className="mt-1 w-full rounded-lg border border-line py-1.5 text-xs font-semibold text-muted hover:border-neon hover:text-text disabled:opacity-60">
              {busy ? "Chargement…" : `Voir ${Math.min(PAGE, ids.length - games.length)} de plus (${(ids.length - games.length).toLocaleString("fr-FR")} restantes)`}
            </button>
          )}
          <p className="mt-1 text-[11px] text-muted">{hint}</p>
        </div>
  );
}
