"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Color } from "@chessarena/shared";
import { PageHeader } from "../../components/PageHeader";
import { sideLabel } from "../../lib/bases";
import { asDoc, progressOf, type RepertoireDoc } from "../../lib/repertoire";
import { getJson } from "../../lib/fetchRetry";

/** Une arme : un cours d'ouverture complet (toutes les variantes analysées et commentées), pour un camp. */
type Weapon = { id: string; title: string; side: Color; lines: number; pitch: string };
const PICK_KEY = "arena.weapons.v1";

/**
 * L'arme secrète : deux répertoires complets prêts à jouer, un avec les Blancs et un avec les Noirs, analysés et
 * commentés comme par un coach, avec leurs parties modèles et les erreurs de tes parties à corriger.
 */
export default function ArmeSecretePage() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [doc, setDoc] = useState<RepertoireDoc | null>(null);
  const [catalog, setCatalog] = useState<Weapon[]>([]);
  const [picks, setPicks] = useState<Partial<Record<Color, string>>>({});

  useEffect(() => {
    const back = () => router.replace(`/?next=${encodeURIComponent("/arme-secrete")}`);
    fetch("/api/session", { cache: "no-store" })
      .then(async (r) => (r.ok ? setMe(((await r.json()) as { userId: string }).userId) : back()))
      .catch(back);
  }, [router]);
  useEffect(() => {
    if (!me) return;
    void getJson<{ data: unknown }>("/api/repertoire").then((r) => { if (r.ok) setDoc(asDoc(r.data.data)); });
  }, [me]);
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
  const todo = useMemo(() => {
    if (!doc) return null;
    const out: Array<{ key: string; title: string; what: string; href: string; cta: string }> = [];
    for (const { current } of weapons) {
      if (!current) continue;
      const p = progressOf(doc, current.id);
      if (p.due) out.push({ key: `${current.id}:due`, title: current.title, what: `${p.due} ligne${p.due > 1 ? "s" : ""} à revoir`, href: `/repertoire/cours/${current.id}#seance`, cta: "Réviser" });
      if (p.mistakes) out.push({ key: `${current.id}:err`, title: current.title, what: `${p.mistakes} erreur${p.mistakes > 1 ? "s" : ""} de tes parties à corriger`, href: `/repertoire/cours/${current.id}#erreurs`, cta: "Corriger" });
    }
    return out;
  }, [doc, weapons]);

  return (
    <main className="arena-app pb-16">
      <PageHeader title="Arme secrète" active="/arme-secrete" />
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-3 sm:px-5">
        <div>
          <h1 className="font-display text-2xl font-bold">Arme secrète</h1>
          <p className="max-w-3xl text-sm text-muted">Deux répertoires complets prêts à jouer, un avec les Blancs et un avec les Noirs : toutes les variantes analysées et commentées comme par un coach, des parties modèles de forts joueurs, et les erreurs de tes parties à corriger.</p>
        </div>

        {todo && todo.length > 0 && (
          <section aria-label="Aujourd'hui" className="panel p-4">
            <h2 className="mb-2 font-display text-base font-semibold">Aujourd&apos;hui</h2>
            <ul className="divide-y divide-line/60">
              {todo.map((t) => (
                <li key={t.key} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 text-sm"><b className="block truncate sm:inline">{t.title}</b><span className="hidden text-muted sm:inline"> · </span><span className={t.cta === "Corriger" ? "text-gold" : ""}>{t.what}</span></span>
                  <a href={t.href} className="neon-btn shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold">{t.cta}</a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="grid items-start gap-4 lg:grid-cols-2">
          {weapons.map(({ side, choices, current }) => {
            if (!current) return <div key={side} className="panel p-4 text-sm text-muted">Chargement…</div>;
            const p = progressOf(doc, current.id);
            const pct = current.lines ? Math.round((100 * Math.min(p.learned, current.lines)) / current.lines) : 0;
            return (
              <article key={side} className={`panel flex flex-col gap-3 p-5 ${side === "w" ? "border-gold/40" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                    <span className={`inline-block size-3.5 rounded-[4px] border border-line ${side === "w" ? "bg-[#E7ECF3]" : "bg-[#1C2233]"}`} aria-hidden />
                    Avec les {sideLabel(side)}
                  </span>
                  {choices.length > 1 && (
                    <select value={current.id} onChange={(e) => pick(side, e.target.value)} aria-label={`Arme avec les ${sideLabel(side)}`} className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs">
                      {choices.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                    </select>
                  )}
                </div>
                <h2 className="font-display text-2xl font-bold leading-tight">{current.title}</h2>
                <p className="text-sm text-muted">{current.pitch}</p>
                <div className="flex items-center gap-2 text-xs">
                  <span className="h-1.5 w-28 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-win" style={{ width: `${pct}%` }} /></span>
                  <span className="tabular text-muted">{p.learned}/{current.lines} variantes apprises</span>
                  {p.due > 0 && <b className="text-gold">{p.due} à revoir</b>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <a href={`/repertoire/cours/${current.id}#seance`} className="neon-btn rounded-lg px-5 py-2 text-sm font-semibold">{p.due ? "Réviser" : p.learned ? "Continuer" : "Commencer"}</a>
                  <a href={`/repertoire/cours/${current.id}`} className="rounded-lg border border-neon/50 px-3 py-2 text-sm font-semibold text-neon">Lire le cours</a>
                  <a href={`/repertoire/cours/${current.id}#plans`} className="rounded-lg border border-line px-3 py-2 text-sm font-semibold text-muted hover:text-text">Parties modèles</a>
                  {p.mistakes > 0 && <a href={`/repertoire/cours/${current.id}#erreurs`} className="rounded-lg border border-gold/60 px-3 py-2 text-sm font-semibold text-gold">Corriger mes erreurs ({p.mistakes})</a>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </main>
  );
}
