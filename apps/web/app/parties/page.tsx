"use client";
import { useEffect, useState } from "react";
import { PageHeader } from "../../components/PageHeader";

type G = { dir: string; id: string; event: string; white: string; black: string; result: string; moves: string; annotated?: string };

/** Les parties commentées par le coach (championnat du monde et grandes parties). */
export default function PartiesPage() {
  const [games, setGames] = useState<G[] | null>(null);
  useEffect(() => { fetch("/reviews/index.json").then((r) => (r.ok ? r.json() : { games: [] })).then((d: { games: G[] }) => setGames(d.games)).catch(() => setGames([])); }, []);
  const res = (r: string) => r.replace("1/2-1/2", "½-½");
  return (
    <main className="arena-app">
      <PageHeader title="Parties commentées" active="/repertoire" />
      <div className="mx-auto max-w-3xl px-3 py-4 sm:px-5">
        <h1 className="font-display text-2xl font-bold">Parties commentées</h1>
        <p className="mt-1 text-sm text-muted">Les grandes parties racontées comme dans un livre : les plans, les moments clés, les variantes et les diagrammes, vérifiés par Stockfish et Leela.</p>
        <ul className="mt-4 flex flex-col gap-2">
          {(games ?? []).map((g) => (
            <li key={`${g.dir}-${g.id}`}>
              {g.annotated ? (
                <a href={`/parties/${g.annotated}`} className="panel flex items-center justify-between gap-3 p-3 hover:border-gold/50">
                  <span className="min-w-0"><b>{g.white}</b> – <b>{g.black}</b> <span className="tabular ml-1 text-gold">{res(g.result)}</span><span className="block truncate text-xs text-muted">{g.event} · partie {g.id.replace(/^G/, "")}</span></span>
                  <span className="shrink-0 text-sm font-semibold text-gold">Lire →</span>
                </a>
              ) : (
                <div className="panel flex items-center justify-between gap-3 p-3 opacity-70">
                  <span className="min-w-0"><b>{g.white}</b> – <b>{g.black}</b> <span className="tabular ml-1">{res(g.result)}</span><span className="block truncate text-xs text-muted">{g.event} · partie {g.id.replace(/^G/, "")}</span></span>
                  <span className="shrink-0 text-xs text-muted">commentaire en préparation</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
