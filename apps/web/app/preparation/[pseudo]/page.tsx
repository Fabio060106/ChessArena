"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Chess } from "chess.js";
import type { Color, PlayerOpenings, PlayerProfile, RepertoireResponse } from "@chessarena/shared";
import { PageHeader } from "../../../components/PageHeader";
import { WeaponCard } from "../../../components/WeaponCard";
import { useMe } from "../../../hooks/useMe";
import { analysisLink } from "../../../lib/bot";
import { epdOf } from "../../../lib/openingBook";
import { bandLabel, bandOf, weaponsForLevel } from "../../../lib/playerLevel";
import { numberedSans, probableLine, type MyTree, type PrepLine } from "../../../lib/prep";
import { loadWeapons, type Weapon } from "../../../lib/weapons";

/** Mon arbre d'ouvertures (coups SAN), par couleur, d'après mes parties. */
function myTrees(games: RepertoireResponse["games"]): Record<Color, MyTree> {
  const t: Record<Color, Map<string, Map<string, number>>> = { w: new Map(), b: new Map() };
  for (const g of games) {
    const c = new Chess();
    try { c.loadPgn(g.pgn); } catch { continue; }
    const sans = c.history().slice(0, 14);
    sans.forEach((s, i) => {
      const k = sans.slice(0, i).join(" ");
      const m = t[g.color].get(k) ?? new Map<string, number>();
      m.set(s, (m.get(s) ?? 0) + 1);
      t[g.color].set(k, m);
    });
  }
  const out = (m: Map<string, Map<string, number>>): MyTree => new Map([...m].map(([k, v]) => [k, [...v].map(([san, count]) => ({ san, count })).sort((a, b) => b.count - a.count)]));
  return { w: out(t.w), b: out(t.b) };
}

const toUcis = (sans: readonly string[]) => { const c = new Chess(); return sans.map((s) => { const m = c.move(s); return m.from + m.to + (m.promotion ?? ""); }); };
const epdsAlong = (sans: readonly string[]) => { const c = new Chess(); const out = new Set([epdOf(c.fen())]); for (const s of sans) { c.move(s); out.add(epdOf(c.fen())); } return out; };

/**
 * Préparer une partie contre un joueur : sa ligne la plus probable contre ton répertoire, où l'un de vous sort de
 * sa préparation, ses réponses alternatives, ses points faibles, et tes armes sur cette ligne, calibrées pour son niveau.
 */
export default function PrepPage() {
  const me = useMe();
  const { pseudo: raw } = useParams<{ pseudo: string }>();
  const pseudo = decodeURIComponent(raw);
  const [his, setHis] = useState<PlayerOpenings | null>(null);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [mine, setMine] = useState<RepertoireResponse | null>(null);
  const [weapons, setWeapons] = useState<Weapon[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!me) return;
    void Promise.all([
      fetch(`/api/players/${encodeURIComponent(pseudo)}/openings`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status === 404 ? "Joueur introuvable." : "Ouvertures indisponibles.")))),
      fetch(`/api/players/${encodeURIComponent(pseudo)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/repertoire", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      loadWeapons(),
    ]).then(([o, p, r, w]) => {
      setHis(o as PlayerOpenings); setProfile(p as PlayerProfile | null); setMine(r as RepertoireResponse | null);
      let perso: Weapon[] = [];
      try { perso = Object.values(JSON.parse(localStorage.getItem("arena.persoWeapons.v1") ?? "{}") as Record<string, Weapon | null>).filter((x): x is Weapon => !!x); } catch { /* rien */ }
      setWeapons([...Object.values(w?.reps ?? {}).flat(), ...perso]);
    }).catch((e: Error) => setErr(e.message));
  }, [me, pseudo]);

  const lines = useMemo(() => {
    if (!his || !mine) return null;
    const t = myTrees(mine.games);
    return (["w", "b"] as const).map((c) => probableLine(t[c], his, c));
  }, [his, mine]);
  // son niveau (meilleur classement, cadence la plus jouée) : les pièges sont choisis pour lui
  const hisRating = profile ? Object.values(profile.ratings).sort((a, b) => b.games - a.games)[0]?.rating ?? null : null;
  const band = bandOf(hisRating);

  if (!me) return null;
  return (
    <main className="arena-app">
      <PageHeader title={`Préparer ${pseudo}`} />
      <div className="mx-auto flex max-w-2xl flex-col gap-3 px-3 pb-10 pt-2">
        {err && <p role="alert" className="panel p-4 text-sm text-danger">{err}</p>}
        {!err && !lines && <p className="panel p-4 text-sm text-muted">Analyse de ses ouvertures et des tiennes…</p>}
        {his && lines && (
          <>
            <p className="text-sm text-muted">D'après ses <b className="text-text">{his.games}</b> parties sur ChessAurum et les tiennes{mine ? ` (${mine.games.length})` : ""}. {hisRating ? <>Son classement : <b className="text-text">{hisRating}</b> — pièges choisis pour les joueurs de {bandLabel(band)}.</> : null}</p>
            {lines.map((l) => <PrepCard key={l.myColor} line={l} pseudo={pseudo} weapons={weapons} band={band} />)}
          </>
        )}
      </div>
    </main>
  );
}

function PrepCard({ line, pseudo, weapons, band }: { line: PrepLine; pseudo: string; weapons: Weapon[]; band: 1100 | 1500 | 1900 }) {
  const sans = line.steps.map((s) => s.san);
  const along = useMemo(() => epdsAlong(sans), [sans.join(" ")]);
  const mineOnLine = useMemo(() => weaponsForLevel(weapons.filter((w) => w.side === line.myColor && w.kind === "arme" && along.has(epdOf(w.fen))), band).slice(0, 3), [weapons, along, band, line.myColor]);
  const open = (s: readonly string[]) => { window.location.href = analysisLink(toUcis(s)); };
  const title = line.myColor === "w" ? "Si tu as les Blancs" : "Si tu as les Noirs";
  if (!line.hisGames) {
    return (
      <section className="panel p-3" aria-label={title}>
        <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-neon">{title}</h2>
        <p className="mt-1 text-sm text-muted">{pseudo} n'a encore jamais joué les {line.myColor === "w" ? "Noirs" : "Blancs"} sur ChessAurum : pas de tendance à exploiter. Joue ton répertoire.</p>
      </section>
    );
  }
  return (
    <section className="panel flex flex-col gap-2 p-3" aria-label={title}>
      <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-neon">{title}</h2>
      <div>
        <p className="text-xs font-semibold text-muted">La partie la plus probable</p>
        <p className="mt-1 flex flex-wrap gap-1 text-[13px]">
          {line.steps.map((s, i) => (
            <span key={i} title={s.by === "him" ? `${pseudo} : ${s.share} % de ses parties` : `toi : ${s.share} % de tes parties`}
              className={`rounded px-1.5 py-0.5 ${s.by === "him" ? "bg-gold/15 text-gold" : "bg-neon/10 text-neon"}`}>
              {numberedSans([s.san], i)}<span className="ml-1 text-[10px] opacity-75">{s.share}%</span>
            </span>
          ))}
        </p>
        <p className="mt-1.5 text-[13px]">
          {line.end === "my-prep" && <>Ici, <b>tu n'as plus de coup habituel</b> : c'est le moment à préparer.</>}
          {line.end === "his-prep" && <>Ici, <b>{pseudo} n'a jamais rencontré la position</b> : tu le sors de sa préparation.</>}
          {line.end === "depth" && <>Vous suivez tous les deux vos habitudes jusque-là.</>}
          {" "}<button type="button" onClick={() => open(sans)} className="text-neon hover:underline">Ouvrir dans l'analyse</button>
        </p>
      </div>
      {line.branches.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted">Ses autres réponses à connaître</p>
          <ul className="mt-0.5 flex flex-col gap-0.5 text-[13px]">
            {line.branches.map((b, i) => (
              <li key={i}><button type="button" onClick={() => open([...b.before, b.san])} className="text-left hover:text-neon">{numberedSans([...b.before, b.san])}</button> <span className="text-muted">· {b.share} % ({b.games} parties)</span></li>
            ))}
          </ul>
        </div>
      )}
      {line.weak.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted">Ses points faibles</p>
          <ul className="mt-0.5 flex flex-col gap-0.5 text-[13px]">
            {line.weak.map((w, i) => (
              <li key={i}><button type="button" onClick={() => open([...w.before, w.san])} className="text-left hover:text-neon">{numberedSans([...w.before, w.san])}</button> <span className="text-danger">· {w.score} % de points</span> <span className="text-muted">({w.games} parties) : vise cette position.</span></li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <p className="text-xs font-semibold text-muted">Tes armes sur cette ligne</p>
        {mineOnLine.length ? mineOnLine.map((w) => <div key={w.fen + w.uci} className="mt-1.5"><WeaponCard w={w} band={band} active={false} onShow={(m) => open(m.split(" "))} /></div>)
          : <p className="mt-0.5 text-[13px] text-muted">Aucune arme repérée sur cette ligne. Lance « Tes armes sur mesure » dans ton répertoire pour en chercher sur tes lignes.</p>}
      </div>
    </section>
  );
}
