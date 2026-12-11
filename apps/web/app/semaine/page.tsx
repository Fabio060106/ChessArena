"use client";
import { useEffect, useMemo, useState } from "react";
import { Chess } from "chess.js";
import type { GameHistoryItem, RepertoireGame } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { ShareWeek } from "../../components/ShareWeek";
import { useMe } from "../../hooks/useMe";
import { getJson } from "../../lib/fetchRetry";
import { familyOf, loadOpeningBook, type OpeningBook } from "../../lib/openingBook";
import { asDoc, dayOf, type RepertoireDoc } from "../../lib/repertoire";
import { addDays, diff, tcLabel, weekCardOf, weekHeadline, weekKey, weekStart, weekSummary, type WeekSummary } from "../../lib/week";

const LETTERS = ["L", "M", "M", "J", "V", "S", "D"];
const DAY_NAMES = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const range = (start: Date) => {
  const end = addDays(start, 6);
  const f = (d: Date, month: boolean) => d.toLocaleDateString("fr-FR", month ? { day: "numeric", month: "long" } : { day: "numeric" });
  return `du ${f(start, start.getMonth() !== end.getMonth())} au ${f(end, true)}`;
};

/** Famille d'ouverture d'une partie (livre d'ouvertures), ou null. */
function openingOfWith(book: OpeningBook) {
  return (pgn: string): string | null => {
    try {
      const ch = new Chess();
      ch.loadPgn(pgn);
      const moves = ch.history({ verbose: true }).slice(0, 30);
      const fens = [moves[0]?.before ?? new Chess().fen(), ...moves.map((m) => m.after)];
      const name = book.trace(fens, moves.map((m) => m.from + m.to + (m.promotion ?? ""))).deepest?.name;
      return name ? familyOf(name) : null;
    } catch { return null; }
  };
}

/**
 * « Ma semaine » : le bilan du lundi au dimanche. En haut, une phrase ; puis les 7 jours, 4 chiffres comparés à la
 * semaine d'avant, ce qu'il faut retenir (l'ouverture qui coûte, la plus belle victoire) et une seule action claire.
 */
export default function WeekPage() {
  const me = useMe();
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [games, setGames] = useState<RepertoireGame[]>([]);
  const [history, setHistory] = useState<GameHistoryItem[] | null>(null);
  const [book, setBook] = useState<OpeningBook | null>(null);
  const [waking, setWaking] = useState(false);
  const [which, setWhich] = useState<"cur" | "prev" | null>(null);
  const now = useMemo(() => new Date(), []);
  const curStart = useMemo(() => weekStart(now), [now]);
  const prevStart = useMemo(() => addDays(curStart, -7), [curStart]);

  useEffect(() => {
    if (!me) return;
    void getJson<{ data: unknown; games?: RepertoireGame[] }>("/api/repertoire", () => setWaking(true)).then((r) => {
      if (r.ok) { setDoc(asDoc(r.data.data)); setGames(r.data.games ?? []); } else setDoc(asDoc(null));
    });
    // l'historique, page par page, jusqu'au début de la semaine d'avant (pour comparer)
    void (async () => {
      const all: GameHistoryItem[] = [];
      let before: string | undefined;
      const limit = addDays(prevStart, -7).getTime();
      for (let i = 0; i < 6; i++) {
        const r = await getJson<{ games: GameHistoryItem[] }>(`/api/history${before ? `?before=${encodeURIComponent(before)}` : ""}`, () => setWaking(true));
        if (!r.ok) break;
        all.push(...r.data.games);
        const last = r.data.games[r.data.games.length - 1];
        if (r.data.games.length < 30 || !last || new Date(last.endedAt).getTime() < limit) break;
        before = last.endedAt;
      }
      setHistory(all);
      setWaking(false);
    })();
    void loadOpeningBook().then(setBook);
    try { localStorage.setItem("ca.week.seen", weekKey(now)); } catch { /* rien */ }
  }, [me, prevStart, now]);

  const openingOf = useMemo(() => (book ? openingOfWith(book) : undefined), [book]);
  const cur = useMemo(() => (history && doc ? weekSummary({ start: curStart, history, games, doc, openingOf }) : null), [history, doc, games, openingOf, curStart]);
  const prev = useMemo(() => (history && doc ? weekSummary({ start: prevStart, history, games, doc, openingOf }) : null), [history, doc, games, openingOf, prevStart]);
  const before = useMemo(() => (history && doc ? weekSummary({ start: addDays(prevStart, -7), history, games, doc }) : null), [history, doc, games, prevStart]);
  // par défaut : la semaine en cours, sauf si elle est encore vide (lundi matin) et que la précédente ne l'est pas
  const shown = which ?? (cur && !cur.active && prev?.active ? "prev" : "cur");
  const s = shown === "cur" ? cur : prev;
  const ref = shown === "cur" ? prev : before;
  const start = shown === "cur" ? curStart : prevStart;
  const today = dayOf(now);

  return (
    <main className="arena-app pb-20">
      <PageHeader title="Ma semaine" active="/semaine" />
      <div className="mx-auto flex max-w-[900px] flex-col gap-4 px-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Semaine" className="flex rounded-xl bg-surface-2 p-1 text-sm">
            {([["cur", "Cette semaine"], ["prev", "Semaine dernière"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={shown === k} onClick={() => setWhich(k)}
                className={`rounded-lg px-3 py-1.5 font-semibold ${shown === k ? "bg-surface text-text shadow ring-1 ring-neon/40" : "text-muted hover:text-text"}`}>{l}</button>
            ))}
          </div>
          <span className="text-sm text-muted">{range(start)}</span>
        </div>

        {!s ? (
          <div className="panel p-5 text-sm text-muted" role="status">{waking ? "Le serveur se réveille (jusqu'à une minute)… ton bilan arrive." : "Chargement de ta semaine…"}</div>
        ) : (
          <>
            <h1 className="font-display text-xl font-bold leading-snug sm:text-3xl sm:leading-tight">{weekHeadline(s, shown === "cur")}</h1>

            <section aria-label="Les 7 jours" className="panel grid grid-cols-7 gap-1 p-3">
              {s.days.map((d, i) => {
                const future = d > today;
                return (
                  <div key={d} className="flex flex-col items-center gap-1" title={`${DAY_NAMES[i]} : ${s.trained[i] ? "entraînement" : "pas d'entraînement"}${s.played[i] ? ", parties jouées" : ""}`}>
                    <span className={`text-xs ${d === today ? "font-bold text-neon" : "text-muted"}`}>{LETTERS[i]}</span>
                    <span aria-hidden className={`grid size-9 place-items-center rounded-full text-base sm:size-11 ${s.trained[i] ? "bg-gold text-ink" : future ? "border border-dashed border-line" : "bg-surface-2"} ${d === today ? "ring-2 ring-neon/60" : ""}`}>{s.trained[i] ? "🔥" : ""}</span>
                    <span aria-hidden className={`size-1.5 rounded-full ${s.played[i] ? "bg-neon" : "bg-transparent"}`} />
                  </div>
                );
              })}
              <p className="col-span-7 mt-1 flex flex-wrap justify-center gap-x-4 text-[11px] text-muted"><span>🔥 entraînement</span><span><span className="mr-1 inline-block size-1.5 rounded-full bg-neon align-middle" />parties jouées</span></p>
            </section>

            <section aria-label="Chiffres de la semaine" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Tile label="Parties" value={String(s.games.n)} sub={s.games.n ? `${s.games.w} V · ${s.games.d} N · ${s.games.l} D` : "aucune partie"} delta={ref ? diff(s.games.n, ref.games.n) : null} />
              <EloTile s={s} />
              <Tile label="Entraînement" value={`${s.trained.filter(Boolean).length}/7`} sub="jours" delta={ref ? diff(s.trained.filter(Boolean).length, ref.trained.filter(Boolean).length) : null} />
              <Tile label="Lignes revues" value={String(s.lines)} sub={[s.clean !== null ? `${s.clean} % sans faute` : null, s.fixed ? `${s.fixed} position${s.fixed > 1 ? "s" : ""} corrigée${s.fixed > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ") || "répertoire et tactique"} delta={ref ? diff(s.lines, ref.lines) : null} />
            </section>

            {ref?.active && <p className="-mt-2 px-1 text-[11px] text-muted">▲ ▼ : par rapport à la semaine d&apos;avant.</p>}

            {(s.costly || s.bestWin) && (
              <section aria-label="À retenir" className="grid gap-2 sm:grid-cols-2">
                {s.costly && (
                  <a href={`/history?g=${s.costly.lastGameId}`} className="panel flex items-start gap-3 p-4 transition hover:border-danger/50">
                    <span aria-hidden className="text-2xl">📉</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold uppercase tracking-wider text-muted">L&apos;ouverture qui t&apos;a coûté le plus</span>
                      <b className="block truncate">{s.costly.name}</b>
                      <span className="block text-sm text-muted">{s.costly.games} partie{s.costly.games > 1 ? "s" : ""} · {String(s.costly.points).replace(".", ",")}/{s.costly.games}{s.costly.elo ? ` · ${s.costly.elo > 0 ? "+" : "−"}${Math.abs(s.costly.elo)} Elo` : ""}</span>
                      <span className="mt-1 block text-sm font-semibold text-neon">Revoir la dernière →</span>
                    </span>
                  </a>
                )}
                {s.bestWin && (
                  <a href={`/history?g=${s.bestWin.gameId}`} className="panel flex items-start gap-3 p-4 transition hover:border-win/50">
                    <span aria-hidden className="text-2xl">🏆</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold uppercase tracking-wider text-muted">Ta plus belle victoire</span>
                      <b className="block truncate">contre {s.bestWin.opponent} ({s.bestWin.rating})</b>
                      <span className="mt-1 block text-sm font-semibold text-neon">La revoir →</span>
                    </span>
                  </a>
                )}
              </section>
            )}

            <section aria-label="Et maintenant" className="flex flex-wrap items-center gap-2">
              <a href="/repertoire/seance" className="neon-btn rounded-xl px-5 py-3 text-base font-semibold">▶ {shown === "prev" || !s.active ? "Lancer ma semaine : séance du jour" : "Séance du jour"}</a>
              <a href="/play" className="rounded-xl border border-line px-4 py-3 text-sm font-semibold text-muted hover:text-text">Jouer une partie</a>
              {s.active && <ShareWeek card={weekCardOf(s, null)} className="ml-auto rounded-xl border border-gold/50 px-4 py-3 text-sm font-semibold text-gold hover:bg-gold/10" />}
            </section>
            <p className="text-xs text-muted">Le bilan compte la semaine du lundi au dimanche, à l&apos;heure de ton appareil. Il est visible de toi seul.</p>
          </>
        )}
      </div>
    </main>
  );
}

function Tile({ label, value, sub, delta, cls = "" }: { label: string; value: string; sub: string; delta: string | null; cls?: string }) {
  return (
    <div className="panel flex flex-col gap-0.5 p-3">
      <span className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</span>
      <span className="flex items-baseline gap-2"><b className={`tabular font-display text-2xl sm:text-3xl ${cls}`}>{value}</b>{delta && delta !== "=" && <span className="tabular text-xs text-muted" title="par rapport à la semaine d'avant">{delta.startsWith("+") ? "▲" : "▼"}&#8239;{delta.slice(1)}</span>}</span>
      <span className="text-xs text-muted">{sub}</span>
    </div>
  );
}

function EloTile({ s }: { s: WeekSummary }) {
  const e = s.elo[0];
  if (!e) return <Tile label="Elo" value="—" sub="aucune partie classée" delta={null} />;
  const others = s.elo.slice(1).filter((x) => x.delta);
  return (
    <Tile label="Elo" value={`${e.delta > 0 ? "+" : e.delta < 0 ? "−" : ""}${Math.abs(e.delta)}`} cls={e.delta > 0 ? "text-win" : e.delta < 0 ? "text-danger" : ""}
      sub={`${tcLabel(e.tc)}${e.after ? ` · ${e.after}` : ""}${others.length ? ` · ${others.map((x) => `${x.delta > 0 ? "+" : "−"}${Math.abs(x.delta)} ${tcLabel(x.tc)}`).join(", ")}` : ""}`} delta={null} />
  );
}
