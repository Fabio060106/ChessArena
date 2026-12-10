"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { BasesDoc, Color } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { BasesManager } from "../../components/BasesManager";
import { asBases, sideLabel } from "../../lib/bases";
import { asDoc, type RepertoireDoc } from "../../lib/repertoire";
import { getJson } from "../../lib/fetchRetry";

/** Une arme : un cours d'ouverture complet (toutes les variantes analysées et commentées), pour un camp. */
type Weapon = { id: string; title: string; side: Color; lines: number; pitch: string };
const PICK_KEY = "arena.weapons.v1";

/** Lignes apprises et à revoir pour un cours ou une base (clé des lignes : « <id>:<coups> »). */
function progressOf(doc: RepertoireDoc | null, id: string) {
  const now = Date.now();
  let learned = 0, due = 0;
  for (const [k, d] of Object.entries(doc?.drills ?? {})) {
    if (!k.startsWith(`${id}:`)) continue;
    if (d.streak > 0) learned++;
    if (Date.parse(d.due) <= now) due++;
  }
  // erreurs de tes parties à corriger (clé : « <id>|<coups> »)
  let mistakes = 0;
  for (const [k, m] of Object.entries(doc?.mistakes ?? {})) if (k.startsWith(`${id}|`) && Date.parse(m.due) <= now) mistakes++;
  return { learned, due, mistakes };
}

/**
 * Le répertoire tient en deux outils : tes armes (un répertoire blanc et un répertoire noir, complets, analysés et
 * commentés comme par un coach) et tes propres fichiers ChessBase ou PGN, à rejouer pour les mémoriser.
 */
export default function RepertoirePage() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [bases, setBases] = useState<BasesDoc | null>(null);
  const [basesErr, setBasesErr] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [catalog, setCatalog] = useState<Weapon[]>([]);
  const [picks, setPicks] = useState<Partial<Record<Color, string>>>({});

  useEffect(() => {
    const back = () => router.replace(`/?next=${encodeURIComponent("/repertoire")}`);
    fetch("/api/session", { cache: "no-store" })
      .then(async (r) => (r.ok ? setMe(((await r.json()) as { userId: string }).userId) : back()))
      .catch(back);
  }, [router]);
  useEffect(() => {
    if (!me) return;
    // le serveur peut dormir : on réessaie, et on n'affiche jamais une liste vide par erreur (un import l'écraserait)
    setBasesErr(null);
    void getJson<{ data: unknown }>("/api/bases", () => setBasesErr("Le serveur se réveille, tes fichiers arrivent (jusqu'à une minute)…")).then((r) => {
      if (r.ok) { setBases(asBases(r.data.data)); setBasesErr(null); } else setBasesErr("fail");
    });
    void getJson<{ data: unknown }>("/api/repertoire").then((r) => { if (r.ok) setDoc(asDoc(r.data.data)); });
  }, [me, retry]);
  useEffect(() => {
    void fetch("/courses/index.json").then((r) => (r.ok ? r.json() : { courses: [] })).then((d: { courses: Weapon[] }) => setCatalog(d.courses)).catch(() => {});
    try { setPicks(JSON.parse(localStorage.getItem(PICK_KEY) ?? "{}")); } catch { /* rien */ }
  }, []);
  const pick = (side: Color, id: string) => {
    const next = { ...picks, [side]: id };
    setPicks(next);
    try { localStorage.setItem(PICK_KEY, JSON.stringify(next)); } catch { /* rien */ }
  };
  const weapons = useMemo(() => (["w", "b"] as const).map((side) => {
    const choices = catalog.filter((c) => c.side === side);
    return { side, choices, current: choices.find((c) => c.id === picks[side]) ?? choices[0] };
  }), [catalog, picks]);

  const [adding, setAdding] = useState<Color | boolean>(false);
  // les fichiers ne sont pas encore là : la liste reste vide plutôt que fausse (un import l'écraserait)
  const status = basesErr === "fail" ? (
    <span className="flex flex-col items-start gap-2">
      <span>Impossible de charger tes fichiers pour l&apos;instant. Ils sont bien gardés dans ton compte.</span>
      <button type="button" onClick={() => setRetry((n) => n + 1)} className="neon-btn rounded-lg px-3 py-1.5 font-semibold text-text">Réessayer</button>
    </span>
  ) : basesErr;
  // ce qu'il y a à faire aujourd'hui, toutes armes et tous fichiers confondus
  const todo = useMemo(() => {
    if (!doc) return null;
    const out: Array<{ key: string; title: string; what: string; href: string; cta: string; n: number }> = [];
    for (const { current } of weapons) {
      if (!current) continue;
      const p = progressOf(doc, current.id);
      if (p.due) out.push({ key: `${current.id}:due`, title: current.title, what: `${p.due} ligne${p.due > 1 ? "s" : ""} à revoir`, href: `/repertoire/cours/${current.id}#seance`, cta: "Réviser", n: p.due });
      if (p.mistakes) out.push({ key: `${current.id}:err`, title: current.title, what: `${p.mistakes} erreur${p.mistakes > 1 ? "s" : ""} de tes parties à corriger`, href: `/repertoire/cours/${current.id}#erreurs`, cta: "Corriger", n: p.mistakes });
    }
    for (const b of bases?.bases ?? []) {
      const p = progressOf(doc, `base-${b.id}`);
      if (p.due) out.push({ key: b.id, title: b.name, what: `${p.due} ligne${p.due > 1 ? "s" : ""} à revoir`, href: `/repertoire/cours/base-${b.id}#seance`, cta: "Réviser", n: p.due });
    }
    return out.sort((a, b) => b.n - a.n);
  }, [doc, weapons, bases]);
  const started = !!doc && Object.keys(doc.drills ?? {}).length > 0;
  const steps = (
    <ol className="grid gap-2 text-sm sm:grid-cols-3">
      {[["1", "Choisis", "ton arme dans chaque couleur, ou importe tes fichiers ChessBase, Lichess ou PGN : ils se rangent tout seuls en Blancs ou en Noirs."], ["2", "Lis puis rejoue", "chaque ligne : tu la lis une fois, puis tu joues tes coups de mémoire, l'échiquier répond."], ["3", "Reviens chaque jour", "le site te redemande les lignes au bon moment, et les erreurs de tes parties reviennent en exercices."]].map(([n, t, d]) => (
        <li key={n} className="flex gap-2 rounded-xl bg-surface-2/60 p-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-neon/15 text-xs font-bold text-neon">{n}</span><span><b>{t}</b> <span className="text-muted">{d}</span></span></li>
      ))}
    </ol>
  );

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Répertoire" active="/repertoire" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-3 sm:px-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Ton répertoire</h1>
            <p className="text-sm text-muted">Tes armes et tes fichiers, rangés par couleur. Le site te fait réviser chaque jour ce qu&apos;il faut.</p>
          </div>
          <button type="button" onClick={() => setAdding(true)} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">+ Importer un fichier</button>
        </div>
        {!started && doc && steps}

        <section aria-label="Aujourd'hui" className="panel p-4">
          <h2 className="mb-2 font-display text-base font-semibold">Aujourd&apos;hui</h2>
          {!todo ? <p className="text-sm text-muted">Chargement de ta progression…</p> : todo.length ? (
            <ul className="divide-y divide-line/60">
              {todo.slice(0, 6).map((t) => (
                <li key={t.key} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 text-sm"><b className="block truncate sm:inline">{t.title}</b><span className="hidden text-muted sm:inline"> · </span><span className={t.cta === "Corriger" ? "text-gold" : "text-text"}>{t.what}</span></span>
                  <a href={t.href} className="neon-btn shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold">{t.cta}</a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm"><b className="text-win">Rien à revoir aujourd&apos;hui ✓</b> <span className="text-muted">{started ? "Continue une arme ou un fichier pour apprendre de nouvelles lignes." : "Commence par ton arme ou importe un fichier : chaque ligne apprise reviendra ici le jour où il faut la revoir."}</span></p>
          )}
        </section>

        <BasesManager doc={bases} onChange={setBases} progress={(id) => progressOf(doc, `base-${id}`)} adding={adding} setAdding={setAdding} status={status}
          top={(side) => {
            const w = weapons.find((x) => x.side === side)!;
            const current = w.current;
            if (!current) return <div className="panel p-4 text-sm text-muted">Chargement…</div>;
            const p = progressOf(doc, current.id);
            const pct = current.lines ? Math.round((100 * Math.min(p.learned, current.lines)) / current.lines) : 0;
            return (
              <article className={`panel flex flex-col gap-2 p-4 ${side === "w" ? "border-gold/40" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gold">Ton arme · cours complet</span>
                  {w.choices.length > 1 && (
                    <select value={current.id} onChange={(e) => pick(side, e.target.value)} aria-label={`Arme avec les ${sideLabel(side)}`} className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs">
                      {w.choices.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                    </select>
                  )}
                </div>
                <h3 className="font-display text-xl font-bold leading-tight">{current.title}</h3>
                <p className="text-sm text-muted">{current.pitch}</p>
                <div className="flex items-center gap-2 text-xs">
                  <span className="h-1 w-24 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-win" style={{ width: `${pct}%` }} /></span>
                  <span className="tabular text-muted">{p.learned}/{current.lines} variantes apprises</span>
                  {p.due > 0 && <b className="text-gold">{p.due} à revoir</b>}
                </div>
                <div className="mt-1 flex flex-wrap gap-2">
                  <a href={`/repertoire/cours/${current.id}#seance`} className="neon-btn rounded-lg px-4 py-1.5 text-sm font-semibold">{p.due ? "Réviser" : p.learned ? "Continuer" : "Commencer"}</a>
                  <a href={`/repertoire/cours/${current.id}`} className="rounded-lg border border-neon/50 px-3 py-1.5 text-sm font-semibold text-neon">Lire le cours</a>
                  {p.mistakes > 0 && <a href={`/repertoire/cours/${current.id}#erreurs`} className="rounded-lg border border-gold/60 px-3 py-1.5 text-sm font-semibold text-gold">Corriger mes erreurs ({p.mistakes})</a>}
                </div>
              </article>
            );
          }} />

        {started && <details className="text-sm"><summary className="cursor-pointer text-xs text-muted">Comment ça marche</summary><div className="mt-2">{steps}</div></details>}
      </div>
    </main>
  );
}
