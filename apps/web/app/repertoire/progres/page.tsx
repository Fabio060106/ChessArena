"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Chess } from "chess.js";
import type { BasesDoc, Color } from "@chessarena/shared";
import { PageHeader } from "../../../components/PageHeader";
import { StaticBoard } from "../../../components/StaticBoard";
import { RepertoireTabs } from "../../../components/RepertoireTabs";
import { ShareStreak } from "../../../components/ShareStreak";
import { streakCardOf } from "../../../lib/streakShare";
import { ActivityBars, ForecastBars, Heatmap, ProgressCurve } from "../../../components/ProgressCharts";
import { asBases, sideLabel } from "../../../lib/bases";
import { frSan } from "../../../lib/course";
import { filesOf } from "../../../lib/files";
import { activityOf, asDoc, bestStreakOf, curveOf, forecastOf, LINE_MASTERED, masteryOf, MISTAKE_MASTERED, streakOf, topMistakes, type RepertoireDoc } from "../../../lib/repertoire";
import { getJson } from "../../../lib/fetchRetry";
import { tacticsOf, weakThemes } from "../../../lib/tactics";

type Weapon = { id: string; title: string; side: Color; lines: number };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/** Une position d'erreur : le diagramme, le coup joué (flèche rouge) et le bon coup (flèche verte). */
function errorBoard(before: string, played: string, expected: string) {
  const c = new Chess();
  try { for (const s of before.split(" ").filter(Boolean)) c.move(s); } catch { return null; }
  const fen = c.fen();
  const uci = (san: string) => { if (!san) return null; try { const m = new Chess(fen).move(san); return m.from + m.to; } catch { return null; } };
  const n = Math.floor(before.split(" ").filter(Boolean).length / 2) + 1;
  return { fen, played: uci(played), expected: uci(expected), moveNo: `${n}${c.turn() === "w" ? "." : "…"}` };
}

/**
 * « Mes progrès » : ce que tu sais déjà, ce qui reste fragile et ta régularité. Lignes maîtrisées par fichier,
 * tes erreurs les plus fréquentes, ta courbe de progression et ce qui t'attend les prochains jours.
 */
export default function ProgresPage() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [bases, setBases] = useState<BasesDoc | null>(null);
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [catalog, setCatalog] = useState<Weapon[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const back = () => router.replace(`/?next=${encodeURIComponent("/repertoire/progres")}`);
    fetch("/api/session", { cache: "no-store" }).then(async (r) => (r.ok ? setMe(((await r.json()) as { userId: string }).userId) : back())).catch(back);
  }, [router]);
  useEffect(() => {
    if (!me) return;
    const wait = () => setErr("Le serveur se réveille, tes progrès arrivent (jusqu'à une minute)…");
    void Promise.all([getJson<{ data: unknown }>("/api/bases", wait), getJson<{ data: unknown }>("/api/repertoire", wait)]).then(([b, r]) => {
      if (!b.ok || !r.ok) { setErr("fail"); return; }
      setErr(null); setBases(asBases(b.data.data)); setDoc(asDoc(r.data.data));
    });
    void fetch("/courses/index.json").then((r) => (r.ok ? r.json() : { courses: [] })).then((d: { courses: Weapon[] }) => setCatalog(d.courses)).catch(() => {});
  }, [me]);

  const files = useMemo(() => (bases ? filesOf(bases) : []), [bases]);
  const view = useMemo(() => {
    if (!doc || !bases) return null;
    const now = new Date();
    const rows = files.map((f) => {
      const keys = f.lines.map((l) => `${f.course.id}:${l.moves}`);
      const m = masteryOf(doc, keys, now.getTime());
      const errors = Object.entries(doc.mistakes ?? {}).filter(([k, c]) => k.startsWith(`${f.course.id}|`) && Date.parse(c.due) <= now.getTime()).length;
      return { id: f.course.id, href: `/repertoire/cours/${f.course.id}`, name: f.base.name, side: f.base.side as Color, keys, m, errors, weapon: false };
    });
    // les cours de l'Arme secrète, s'ils ont été commencés
    for (const w of catalog) {
      const keys = Object.keys(doc.drills ?? {}).filter((k) => k.startsWith(`${w.id}:`));
      if (!keys.length) continue;
      const m = masteryOf(doc, keys, now.getTime());
      const errors = Object.entries(doc.mistakes ?? {}).filter(([k, c]) => k.startsWith(`${w.id}|`) && Date.parse(c.due) <= now.getTime()).length;
      rows.push({ id: w.id, href: `/repertoire/cours/${w.id}`, name: w.title, side: w.side, keys, m: { ...m, total: Math.max(w.lines, keys.length), fresh: Math.max(0, w.lines - keys.length) }, errors, weapon: true });
    }
    const allKeys = rows.flatMap((r) => r.keys);
    const tot = rows.reduce((a, r) => ({ total: a.total + r.m.total, mastered: a.mastered + r.m.mastered, seen: a.seen + r.m.total - r.m.fresh, due: a.due + r.m.due, ok: a.ok + r.m.ok, fail: a.fail + r.m.fail, errors: a.errors + r.errors }), { total: 0, mastered: 0, seen: 0, due: 0, ok: 0, fail: 0, errors: 0 });
    const act30 = activityOf(doc, 30, now);
    const l30 = act30.reduce((a, d) => a + d.l, 0), ok30 = act30.reduce((a, d) => a + d.ok, 0);
    const streak = streakOf(doc, now);
    const curve = curveOf(doc, 30, now);
    // le dernier point de la courbe, c'est où tu en es maintenant
    const seenNow = Object.keys(doc.drills ?? {}).length;
    const masteredNow = Object.values(doc.drills ?? {}).filter((d) => d.streak >= LINE_MASTERED).length;
    curve.points[curve.points.length - 1] = { ...curve.points[curve.points.length - 1]!, seen: seenNow, mastered: masteredNow };
    const names = new Map(rows.map((r) => [r.id, r]));
    const top = topMistakes(doc, (id) => names.has(id), 8).map((t) => ({ ...t, row: names.get(t.courseId)!, board: errorBoard(t.before, t.played, t.expected[0] ?? "") }));
    const allMistakes = Object.entries(doc.mistakes ?? {}).filter(([k]) => names.has(k.split("|")[0]!));
    // le fichier le plus fragile : le plus bas taux de réussite (au moins 5 révisions)
    const fragile = rows.filter((r) => r.m.ok + r.m.fail >= 5).sort((a, b) => a.m.ok / (a.m.ok + a.m.fail) - b.m.ok / (b.m.ok + b.m.fail))[0];
    return {
      month: activityOf(doc, now.getDate(), now).filter((d) => d.active).length,
      tacticsDue: tacticsOf(doc, now.getTime()).due.length,
      week: (() => {
        const a = activityOf(doc, 14, now), cur = a.slice(7), prev = a.slice(0, 7);
        const sum = (x: typeof a, k: "l" | "f") => x.reduce((t, d) => t + d[k], 0);
        const c = curveOf(doc, 8, now).points;
        // le gain de lignes maîtrisées n'a de sens que si le journal remonte à il y a une semaine
        const firstNoted = Object.keys(doc.log ?? {}).filter((k) => doc.log![k]!.s !== undefined).sort()[0];
        const m = firstNoted && c[0] && firstNoted <= c[0].day ? masteredNow - c[0].mastered : 0;
        return { l: sum(cur, "l"), prevL: sum(prev, "l"), f: sum(cur, "f"), m, known: curve.known > 0 };
      })(),
      testBest: (doc.tests ?? []).filter((t) => t.n >= 5).reduce<number | null>((a, t) => Math.max(a ?? 0, pct(t.ok, t.n)), null),
      rows, tot, streak, best: Math.max(bestStreakOf(doc), streak.days), act30, rate30: l30 ? pct(ok30, l30) : null, l30,
      heat: activityOf(doc, 7 * 20, now), forecast: forecastOf(doc, allKeys, 7, now), curve, top,
      mistakes: { total: allMistakes.length, mastered: allMistakes.filter(([, c]) => c.streak >= MISTAKE_MASTERED).length },
      fragile: fragile && pct(fragile.m.ok, fragile.m.ok + fragile.m.fail) < 90 ? { ...fragile, rate: pct(fragile.m.ok, fragile.m.ok + fragile.m.fail) } : null,
    };
  }, [doc, bases, files, catalog]);

  const loading = !view;
  return (
    <main className="arena-app pb-16">
      <PageHeader title="Mes progrès" active="/repertoire" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-3 sm:px-5">
        <RepertoireTabs active="stats" />
        <a href="/semaine" className="panel flex items-center gap-3 p-3 transition hover:border-neon/50"><span aria-hidden className="text-xl">📊</span><span className="min-w-0 flex-1"><b className="block text-sm">Ma semaine</b><span className="block text-xs text-muted">Ton bilan du lundi au dimanche : parties, Elo, entraînement.</span></span><span className="text-sm font-semibold text-neon">Voir →</span></a>

        {loading ? (
          <div className="panel p-5 text-sm text-muted">
            {err === "fail" ? <span className="flex flex-col items-start gap-2"><span>Impossible de charger tes progrès pour l&apos;instant.</span><button type="button" onClick={() => window.location.reload()} className="neon-btn rounded-lg px-3 py-1.5 font-semibold text-text">Réessayer</button></span> : err ?? "Chargement de tes progrès…"}
          </div>
        ) : !view.rows.length ? (
          <div className="panel flex flex-col items-start gap-3 p-6">
            <h1 className="font-display text-2xl font-bold">Mes progrès</h1>
            <p className="text-sm text-muted">Importe ton premier fichier ChessBase ou Lichess : tes lignes maîtrisées, tes erreurs les plus fréquentes et ta courbe de progression s&apos;afficheront ici.</p>
            <a href="/repertoire" className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Importer un fichier</a>
          </div>
        ) : (
          <>
            <header className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <h1 className="font-display text-3xl font-bold leading-tight sm:text-4xl">
                  {view.tot.mastered ? <><span className="text-gold">{view.tot.mastered}</span> ligne{view.tot.mastered > 1 ? "s" : ""} maîtrisée{view.tot.mastered > 1 ? "s" : ""} sur {view.tot.total}</> : view.tot.seen ? <>{plural(view.tot.seen, "ligne")} déjà travaillée{view.tot.seen > 1 ? "s" : ""} sur {view.tot.total}</> : <>{view.tot.total} lignes à apprendre</>}
                </h1>
                <p className="mt-1 text-sm text-muted">
                  {view.tot.due + view.tot.errors > 0 ? <>Aujourd&apos;hui : {view.tot.errors > 0 && <b className="text-danger">{plural(view.tot.errors, "erreur")} </b>}{view.tot.errors > 0 && view.tot.due > 0 ? "et " : ""}{view.tot.due > 0 && <b className="text-text">{plural(view.tot.due, "ligne")} </b>}à revoir.</> : "Rien à revoir aujourd'hui : tout est à jour."}
                  {view.fragile && <> Le plus fragile : <a href={view.fragile.href} className="font-semibold text-text hover:text-neon">{view.fragile.name}</a> ({view.fragile.rate} % sans faute).</>}
                </p>
                {view.week.known && view.week.l + view.week.f > 0 && (
                  <p className="mt-1 text-sm text-muted">Ces 7 derniers jours : <b className="text-text">{plural(view.week.l, "ligne")}</b> revue{view.week.l > 1 ? "s" : ""}{view.week.prevL ? <> ({view.week.l >= view.week.prevL ? <span className="text-win">+{view.week.l - view.week.prevL}</span> : <span className="text-danger">−{view.week.prevL - view.week.l}</span>} par rapport à la semaine d&apos;avant)</> : null}{view.week.f ? <>, <b className="text-win">{plural(view.week.f, "erreur")} corrigée{view.week.f > 1 ? "s" : ""}</b></> : null}{view.week.m > 0 ? <>, <b className="text-gold">+{view.week.m}</b> ligne{view.week.m > 1 ? "s" : ""} maîtrisée{view.week.m > 1 ? "s" : ""}</> : null}.</p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {doc && <ShareStreak card={streakCardOf(doc, me)} />}
                {view.tot.due + view.tot.errors + view.tacticsDue > 0 && <a href="/repertoire/seance" className="neon-btn shrink-0 rounded-lg px-4 py-2 text-sm font-semibold">▶ Séance du jour</a>}
              </div>
            </header>

            <section aria-label="Chiffres clés" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { k: "Série", v: `🔥 ${view.streak.days}`, sub: `jour${view.streak.days > 1 ? "s" : ""} d'affilée · record ${view.best}`, c: "text-gold" },
                { k: "Maîtrise", v: `${pct(view.tot.mastered, view.tot.total)} %`, sub: `${view.tot.mastered} / ${view.tot.total} lignes`, c: "text-text" },
                { k: "Sans faute (30 j)", v: view.rate30 !== null ? `${view.rate30} %` : view.tot.ok + view.tot.fail ? `${pct(view.tot.ok, view.tot.ok + view.tot.fail)} %` : "—", sub: view.rate30 !== null ? `sur ${plural(view.l30, "révision")}` : view.tot.ok + view.tot.fail ? "depuis le début" : "pas encore de révision", c: "text-neon" },
                { k: "Erreurs", v: `${view.mistakes.total - view.mistakes.mastered}`, sub: `à corriger · ${view.mistakes.mastered} corrigée${view.mistakes.mastered > 1 ? "s" : ""}`, c: view.mistakes.total - view.mistakes.mastered ? "text-danger" : "text-win" },
              ].map((t) => (
                <div key={t.k} className="panel min-w-0 p-4">
                  <p className="text-xs text-muted">{t.k}</p>
                  <p className={`font-display text-3xl font-bold tabular ${t.c}`}>{t.v}</p>
                  <p className="truncate text-xs text-muted">{t.sub}</p>
                </div>
              ))}
            </section>

            <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
              <section aria-label="Ta courbe de progression" className="panel min-w-0 p-4">
                <h2 className="mb-2 font-display text-base font-semibold">Ta courbe de progression</h2>
                {view.curve.points.some((p) => p.seen > 0) ? <ProgressCurve points={view.curve.points} /> : <p className="text-sm text-muted">Ta courbe se dessine dès ta première séance.</p>}
                {view.curve.known < 3 && view.curve.points.some((p) => p.seen > 0) && <p className="mt-2 text-xs text-muted">La courbe se remplit jour après jour, au fil de tes séances.</p>}
              </section>
              <section aria-label="Les 7 prochains jours" className="panel min-w-0 p-4">
                <h2 className="font-display text-base font-semibold">Les 7 prochains jours</h2>
                <p className="mb-3 text-xs text-muted">Lignes que le site te redemandera, jour par jour (sans compter les nouvelles).</p>
                <ForecastBars counts={view.forecast} />
              </section>
            </div>

            <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
              <section aria-label="Ton activité" className="panel min-w-0 p-4">
                <h2 className="mb-1 font-display text-base font-semibold">Ton activité, ces 30 derniers jours</h2>
                <ActivityBars days={view.act30} />
              </section>
              <section aria-label="Ta régularité" className="panel min-w-0 p-4">
                <h2 className="mb-3 font-display text-base font-semibold">Ta régularité</h2>
                <Heatmap days={view.heat} />
                <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-line/60 pt-3 text-center">
                  <div><dt className="text-[11px] text-muted">record</dt><dd className="font-display text-lg font-bold text-gold tabular">{view.best} j</dd></div>
                  <div><dt className="text-[11px] text-muted">ce mois-ci</dt><dd className="font-display text-lg font-bold tabular">{view.month} j</dd></div>
                  <div><dt className="text-[11px] text-muted">test éclair</dt><dd className="font-display text-lg font-bold tabular">{view.testBest !== null ? <a href="/repertoire/test" className="hover:text-neon">{view.testBest} %</a> : <a href="/repertoire/test" className="text-sm font-semibold text-neon hover:underline">essayer</a>}</dd></div>
                </dl>
              </section>
            </div>

            <section aria-label="Par fichier" className="panel p-4">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-base font-semibold">Par fichier</h2>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                  <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-gold" />maîtrisées</span>
                  <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-neon/70" />en cours</span>
                  <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-danger/80" />ratées la dernière fois</span>
                  <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-surface-2 ring-1 ring-line" />jamais vues</span>
                </div>
              </div>
              <ul className="divide-y divide-line/60">
                {[...view.rows].sort((a, b) => Number(a.weapon) - Number(b.weapon) || (a.side === b.side ? 0 : a.side === "w" ? -1 : 1) || b.m.due - a.m.due).map((r) => {
                  const steady = r.m.learning - r.m.shaky;
                  const seg = (n: number) => `${(n / Math.max(1, r.m.total)) * 100}%`;
                  return (
                    <li key={r.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 py-3 sm:grid-cols-[minmax(0,14rem)_1fr_auto]">
                      <div className="min-w-0">
                        <a href={r.href} className="block truncate text-sm font-semibold hover:text-neon">{r.name}</a>
                        <span className="text-xs text-muted">{r.weapon ? "Arme secrète · " : ""}{sideLabel(r.side)} · {plural(r.m.total, "ligne")}</span>
                      </div>
                      <div className="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                        <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line" role="img" aria-label={`${r.m.mastered} maîtrisées, ${steady} en cours, ${r.m.shaky} ratées, ${r.m.fresh} jamais vues`}>
                          <span className="bg-gold" style={{ width: seg(r.m.mastered) }} />
                          <span className="bg-neon/70" style={{ width: seg(steady) }} />
                          <span className="bg-danger/80" style={{ width: seg(r.m.shaky) }} />
                        </div>
                        <p className="mt-1 text-xs text-muted tabular"><b className="text-gold">{r.m.mastered}</b> maîtrisée{r.m.mastered > 1 ? "s" : ""} · {steady + r.m.shaky} en cours · {r.m.fresh} jamais vue{r.m.fresh > 1 ? "s" : ""}{r.m.ok + r.m.fail ? <> · {pct(r.m.ok, r.m.ok + r.m.fail)} % sans faute</> : null}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {r.errors > 0 && <a href={`${r.href}#erreurs`} className="rounded-lg px-2 py-1 text-xs font-semibold text-danger hover:bg-danger/10">✗ {r.errors}</a>}
                        <a href={`${r.href}#seance`} className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-muted hover:border-neon/60 hover:text-text">{r.m.due ? `Revoir ${r.m.due}` : r.m.fresh ? "Continuer" : "Rejouer"}</a>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {doc && (() => { const tt = tacticsOf(doc); if (!tt.all.length) return null; const w = weakThemes(tt.all).filter((x) => x.missed > 0).slice(0, 3); return (
              <section aria-label="Tactique" className="panel flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold">Tactique</h2>
                  <p className="text-sm text-muted">{tt.all.length} position{tt.all.length > 1 ? "s" : ""} ratée{tt.all.length > 1 ? "s" : ""} dans tes parties · <b className="text-win">{tt.mastered}</b> maîtrisée{tt.mastered > 1 ? "s" : ""}{tt.due.length ? <> · <b className="text-neon">{tt.due.length}</b> à revoir</> : null}</p>
                </div>
                {w.length > 0 && <div className="flex flex-wrap items-center gap-1.5 text-xs"><span className="text-muted">À travailler :</span>{w.map((x) => <span key={x.theme} className="rounded-full bg-danger/10 px-2.5 py-1 font-semibold text-danger">{x.theme} · {x.missed}</span>)}</div>}
                <a href="/tactique" className="ml-auto text-sm font-semibold text-neon hover:underline">Ouvrir la Tactique →</a>
              </section>
            ); })()}

            <section aria-label="Tes erreurs les plus fréquentes" className="panel p-4">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-base font-semibold">Tes erreurs les plus fréquentes</h2>
                <span className="text-xs text-muted">Flèche rouge : ce que tu as joué · flèche verte : ton coup</span>
              </div>
              {view.top.length ? (
                <ul className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
                  {view.top.map((t) => {
                    const done = t.streak >= MISTAKE_MASTERED;
                    return (
                      <li key={t.key} className="flex min-w-0 flex-col gap-2 rounded-xl bg-surface-2/60 p-1.5 sm:p-2.5">
                        {t.board && <StaticBoard fen={t.board.fen} orientation={t.row.side} arrows={[{ uci: t.board.played, color: "rgba(255,59,92,.9)" }, { uci: t.board.expected, color: "rgba(61,220,151,.95)" }]} label={`Position après ${t.before}`} />}
                        <div className="min-w-0 px-0.5">
                          <p className="truncate text-xs text-muted">{t.row.name}</p>
                          <p className="text-[13px] sm:text-sm">{t.played ? <>{t.board?.moveNo}<b className="text-danger">{frSan(t.played)}</b> au lieu de <b className="text-win">{frSan(t.expected[0] ?? "")}</b></> : <>Oublié : {t.board?.moveNo}<b className="text-win">{frSan(t.expected[0] ?? "")}</b></>}</p>
                          <p className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted">
                            <span>{t.weight} fois{t.src === "game" ? " en partie" : ""}</span>
                            {done ? <span className="font-semibold text-win">corrigée ✓</span> : <a href={`${t.row.href}#erreurs`} className="font-semibold text-danger hover:underline">Revoir →</a>}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="text-sm text-muted">Aucune erreur pour l&apos;instant. Chaque coup raté à l&apos;entraînement s&apos;affichera ici, avec la position.</p>}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
