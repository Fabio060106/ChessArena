"use client";
import { useEffect, useState } from "react";
import { PageHeader } from "../../components/PageHeader";

type G = { dir: string; id: string; event: string; white: string; black: string; result: string; moves: string; annotated?: string };

/** Les parties commentées par le coach (championnat du monde et grandes parties). */
export default function PartiesPage() {
  const [games, setGames] = useState<G[] | null>(null);
  useEffect(() => { fetch("/reviews/index.json").then((r) => (r.ok ? r.json() : { games: [] })).then((d: { games: G[] }) => setGames(d.games)).catch(() => setGames([])); }, []);
  const res = (r: string) => r.replace("1/2-1/2", "½-½");
  // score du match (Sindarov – Gukesh) après chaque partie du championnat du monde
  const score = (() => {
    const m = new Map<string, string>(); let s = 0, k = 0;
    const half = (x: number) => (x >= 1 || x % 1 === 0 ? `${Math.floor(x)}` : "") + (x % 1 ? "½" : "");
    for (const g of [...(games ?? [])].filter((x) => x.dir === "wc2026").sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))) {
      const sw = g.white.startsWith("Sindarov");
      const p = g.result === "1-0" ? (sw ? [1, 0] : [0, 1]) : g.result === "0-1" ? (sw ? [0, 1] : [1, 0]) : [0.5, 0.5];
      s += p[0]!; k += p[1]!;
      m.set(g.id, `${half(s)}–${half(k)}`);
    }
    return m;
  })();
  return (
    <main className="arena-app">
      <PageHeader title="Parties commentées" active="/parties" />
      <div className="mx-auto max-w-3xl px-3 py-4 sm:px-5">
        <h1 className="font-display text-2xl font-bold">Parties commentées</h1>
        <p className="mt-1 text-sm text-muted">Les grandes parties racontées comme dans un livre : les plans, les moments clés, les variantes et les diagrammes, vérifiés par Stockfish et Leela.</p>
        {(games ?? []).some((g) => g.dir === "wc2026") && (
          <section className="panel mt-4 flex items-center gap-3 border-gold/40 p-4" aria-label="Le match">
            <span aria-hidden className="text-3xl">👑</span>
            <span className="min-w-0">
              <b className="block font-display text-lg">Championnat du monde 2026 : Sindarov bat Gukesh 7½–5½</b>
              <span className="block text-sm text-muted">Genève, 24 novembre – 10 décembre 2026. Javokhir Sindarov devient le 19e champion du monde incontesté, avec une partie d&apos;avance. Les 13 parties, commentées.</span>
            </span>
          </section>
        )}
        <ul className="mt-4 flex flex-col gap-2">
          {(games ?? []).map((g) => (
            <li key={`${g.dir}-${g.id}`}>
              {g.annotated ? (
                <a href={`/parties/${g.annotated}`} className="panel flex items-center justify-between gap-3 p-3 hover:border-gold/50">
                  <span className="min-w-0"><b>{g.white}</b> – <b>{g.black}</b> <span className="tabular ml-1 text-gold">{res(g.result)}</span><span className="block truncate text-xs text-muted">{g.event} · partie {g.id.replace(/^G/, "")}{score.get(g.id) && g.dir === "wc2026" ? ` · Sindarov ${score.get(g.id)} Gukesh` : ""}</span></span>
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
