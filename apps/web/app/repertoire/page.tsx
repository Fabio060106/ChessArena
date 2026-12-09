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
  return { learned, due };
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

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Répertoire" active="/repertoire" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-6 px-3 sm:px-5">
        <ol className="grid gap-2 text-sm sm:grid-cols-3" aria-label="Comment ça marche">
          {[["1", "Choisis", "ton arme (Blancs ou Noirs), ou importe ton propre fichier ChessBase ou PGN."], ["2", "Lis puis rejoue", "chaque ligne : tu la lis une fois, puis tu joues tes coups de mémoire, l'échiquier répond."], ["3", "Reviens chaque jour", "le site te redemande les lignes au bon moment, jusqu'à ce que tu les saches par cœur."]].map(([n, t, d]) => (
            <li key={n} className="flex gap-2 rounded-xl bg-surface-2/60 p-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-neon/15 text-xs font-bold text-neon">{n}</span><span><b>{t}</b> <span className="text-muted">{d}</span></span></li>
          ))}
        </ol>

        <section aria-labelledby="armes">
          <h2 id="armes" className="mb-2 font-display text-lg font-semibold">Tes armes</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {weapons.map(({ side, choices, current }) => {
              if (!current) return <div key={side} className="panel p-4 text-sm text-muted">Chargement…</div>;
              const p = progressOf(doc, current.id);
              return (
                <article key={side} className={`panel flex flex-col gap-2 p-4 ${side === "w" ? "border-gold/40" : ""}`}>
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                    <span className={`inline-block size-3 rounded-sm border border-line ${side === "w" ? "bg-[#E7ECF3]" : "bg-[#1C2233]"}`} />
                    Avec les {sideLabel(side)}
                  </div>
                  <h3 className="font-display text-xl font-bold leading-tight">{current.title}</h3>
                  <p className="text-sm text-muted">{current.pitch}</p>
                  <p className="tabular text-sm"><b>{current.lines}</b> variantes · <b className="text-win">{p.learned}</b> apprises{p.due ? <> · <b className="text-gold">{p.due}</b> à revoir aujourd'hui</> : null}</p>
                  <div className="mt-1 flex flex-wrap gap-2">
                    <a href={`/repertoire/cours/${current.id}#seance`} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">{p.learned || p.due ? "Séance du jour" : "Commencer"}</a>
                    <a href={`/repertoire/cours/${current.id}`} className="rounded-lg border border-neon/50 px-3 py-1.5 text-sm font-semibold text-neon">Lire le cours</a>
                    {choices.length > 1 && (
                      <select value={current.id} onChange={(e) => pick(side, e.target.value)} aria-label={`Arme avec les ${sideLabel(side)}`} className="rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm">
                        {choices.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                      </select>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="fichiers">
          <h2 id="fichiers" className="mb-2 font-display text-lg font-semibold">Tes fichiers à mémoriser</h2>
          {basesErr === "fail" ? (
            <div className="panel flex flex-col items-start gap-2 p-4 text-sm">
              <p>Impossible de charger tes fichiers pour l'instant. Ils sont bien gardés dans ton compte : réessaie dans un instant.</p>
              <button type="button" onClick={() => setRetry((n) => n + 1)} className="neon-btn rounded-lg px-3 py-1.5 font-semibold">Réessayer</button>
            </div>
          ) : (
            <>
              {basesErr && !bases && <p className="mb-2 text-sm text-muted">{basesErr}</p>}
              <BasesManager doc={bases} onChange={setBases} progress={(id) => progressOf(doc, `base-${id}`)} />
            </>
          )}
        </section>

        <section aria-labelledby="parties">
          <h2 id="parties" className="mb-2 font-display text-lg font-semibold">Parties commentées</h2>
          <a href="/parties" className="panel flex flex-wrap items-center justify-between gap-2 p-4 hover:border-neon/50">
            <span><b>Championnat du monde 2026, Gukesh – Sindarov</b><span className="block text-sm text-muted">Chaque partie commentée comme par un coach : les moments clés, les plans, les erreurs et ce qu'il fallait jouer.</span></span>
            <span className="text-sm font-semibold text-neon">Voir les parties →</span>
          </a>
        </section>
      </div>
    </main>
  );
}
