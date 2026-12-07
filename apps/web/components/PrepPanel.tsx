"use client";
import { useEffect, useMemo, useState } from "react";
import type { Color, ImportsResponse } from "@chessarena/shared";
import { StaticBoard } from "./StaticBoard";

/**
 * Prépa approfondie d'un joueur, calculée hors ligne (scripts/prep) sur ses parties Lichess importées :
 * uniquement les positions encore théoriques, ses coups à corriger et des armes jouables.
 * Fichiers : public/prep/index.json ({ accounts: { pseudo_en_minuscules: fichier } }) et public/prep/<fichier>.json.
 */
interface Master { san: string; games: number; share: number; white: number; draw: number; elo: number }
interface PrepError { side: Color; line: string; fen: string; move: string; best: string; moveLabel: string; bestLabel: string; uci: string | null; bestUci: string | null; times: number; score: number; sfBest: number; sfMine: number; lzLoss: number | null; why: string; bestPv: string; masters: Master[] }
interface PrepReply { san: string; p: number; cp: number; gain: number; verdict: string }
interface PrepWeapon { side: Color; line: string; fen: string; move: string; mainMove: string; moveLabel: string; uci: string | null; games: number; total: number; sf: number; sfBest: number; lzGap: number | null; why: string; pvTxt: string; replies: PrepReply[]; masters: Master[]; plays: string[] }
interface PrepConcept { id: string; side: Color; title: string; line: string; fen: string; move: string; moveLabel: string; idea: string; stat: string; traps: Array<{ move: string; line: string; eval: string }>; defences: Array<{ move: string; eval: string; text: string }>; order: string; plan: string; source: string }
interface PrepFile { concepts?: PrepConcept[]; lede: string; figs: Array<{ v: string; l: string }>; errors: PrepError[]; weapons: PrepWeapon[]; foot: string }

const P = (cp: number) => (cp >= 0 ? "+" : "−") + (Math.abs(cp) / 100).toFixed(2);
const sideTxt = (c: Color) => (c === "w" ? "Blancs" : "Noirs");
const sansOf = (line: string) => line.split(" ").filter((t) => t && !/^\d+\.+$/.test(t)).map((t) => t.replace(/^\d+\.+/, ""));
const RED = "#e0442b", GREEN = "#2fae4a";

export function PrepPanel({ onShow, account }: { onShow: (sans: string[], side: Color) => void; account?: string }) {
  const [state, setState] = useState<{ account: string | null; prep: PrepFile | null; accounts: string[] } | null>(null);
  const [kind, setKind] = useState<"concept" | "err" | "wep">("concept");
  const [side, setSide] = useState<Color | "all">("all");
  const [limit, setLimit] = useState(12);

  useEffect(() => {
    let off = false;
    void (async () => {
      const imp = account ? null : (await fetch("/api/imports", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as ImportsResponse | null;
      const index = (await fetch("/prep/index.json").then((r) => (r.ok ? r.json() : null)).catch(() => null)) as { accounts: Record<string, string> } | null;
      const accounts = account ? [account] : imp?.accounts ?? [];
      const hit = accounts.find((a) => index?.accounts[a.toLowerCase()]);
      const prep = hit ? ((await fetch(`/prep/${index!.accounts[hit.toLowerCase()]}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as PrepFile | null) : null;
      if (!off) setState({ account: hit ?? null, prep, accounts });
    })();
    return () => { off = true; };
  }, [account]);

  const list = useMemo(() => {
    if (!state?.prep) return [];
    if (kind === "concept") return [];
    const src = kind === "err" ? state.prep.errors : state.prep.weapons;
    return (src as Array<PrepError | PrepWeapon>).filter((x) => side === "all" || x.side === side);
  }, [state, kind, side]);

  if (!state) return <div className="panel p-4 text-sm text-muted">Chargement de ta prépa…</div>;
  if (!state.prep) {
    return (
      <div className="panel flex flex-col gap-2 p-4 text-sm">
        <h2 className="font-display text-base font-semibold">Ta prépa approfondie</h2>
        <p className="text-muted">Stockfish, Leela et Maia passent au crible les positions encore théoriques de tes parties : les coups que tu joues et qui perdent quelque chose, et des armes rares mais solides qui piègent les joueurs de ton niveau. Le calcul prend environ une heure par joueur ; il est fait pour les comptes Lichess importés.</p>
        <p className="text-muted">{state.accounts.length ? `Compte importé : ${state.accounts.join(", ")}. Ta prépa n'est pas encore calculée.` : "Commence par importer tes parties Lichess (rubrique Importer)."}</p>
      </div>
    );
  }
  const p = state.prep;
  return (
    <div className="flex flex-col gap-3">
      <section className="panel flex flex-col gap-3 p-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Ta prépa · {state.account}</h2>
          <p className="mt-1 text-sm text-muted">{p.lede}</p>
        </div>
        <a href="/repertoire/cours/london" className="flex items-center justify-between gap-3 rounded-lg border border-gold/50 bg-gold/10 px-3 py-2.5 hover:bg-gold/15">
          <span><b className="font-display">Ton arme : le système de Londres</b><span className="block text-xs text-muted">Le cours complet avec les Blancs : toutes les défenses, plans, et toutes les variantes à rejouer.</span></span>
          <span className="shrink-0 text-sm font-semibold text-gold">Ouvrir le cours →</span>
        </a>
        <a href="/repertoire/cours/noirs" className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2.5 hover:border-gold/50">
          <span><b className="font-display">Avec les Noirs : Sicilienne …e6 et gambit Benko</b><span className="block text-xs text-muted">Ton répertoire noir approfondi : la Kan contre 1.e4, le Benko contre 1.d4 c4, …Db6 contre le Londres.</span></span>
          <span className="shrink-0 text-sm font-semibold text-gold">Ouvrir le cours →</span>
        </a>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-line/60 sm:grid-cols-4">
          {p.figs.map((f) => <div key={f.l} className="bg-surface p-3"><div className="font-display text-2xl font-bold tabular">{f.v}</div><div className="text-xs text-muted">{f.l}</div></div>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-lg bg-surface-2 p-1" role="group" aria-label="Rubrique">
            {([["concept", `Concepts (${p.concepts?.length ?? 0})`], ["err", `À corriger (${p.errors.length})`], ["wep", `Armes (${p.weapons.length})`]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setLimit(12); }} className={`rounded-md px-3 py-1.5 text-sm font-semibold ${kind === k ? "bg-ink text-text ring-1 ring-neon/40" : "text-muted hover:text-text"}`}>{l}</button>
            ))}
          </div>
          <div className="flex gap-1" role="group" aria-label="Couleur">
            {(["all", "w", "b"] as const).map((c) => (
              <button key={c} type="button" aria-pressed={side === c} onClick={() => setSide(c)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${side === c ? "border-neon/60 bg-neon/10 text-neon" : "border-line text-muted hover:text-text"}`}>{c === "all" ? "Tout" : `Avec les ${sideTxt(c)}`}</button>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted">{kind === "concept" ? "Les idées de jeu qui valent une vraie étude : analysées en profondeur (arbre complet, Stockfish et Leela), avec les pièges, les défenses correctes et le plan." : kind === "err" ? "Classés par fréquence × gravité. Flèche rouge : ton coup ; flèche verte : le coup à jouer." : "Coups rares chez les maîtres, aussi bons que le principal pour Stockfish et Leela, après lesquels les réponses naturelles d'un joueur 2000-2400 (Maia) sont souvent fautives."}</p>
      </section>

      {kind === "concept" && (p.concepts ?? []).filter((c) => side === "all" || c.side === side).map((c) => <ConceptCard key={c.id} c={c} onShow={onShow} />)}
      {kind !== "concept" && list.length === 0 && <div className="panel p-4 text-sm text-muted">Rien de ce côté.</div>}
      {list.slice(0, limit).map((x, i) => (kind === "err" ? <ErrCard key={i} e={x as PrepError} onShow={onShow} /> : <WepCard key={i} w={x as PrepWeapon} onShow={onShow} />))}
      {list.length > limit && <button type="button" onClick={() => setLimit((l) => l + 12)} className="panel p-3 text-sm font-semibold text-neon hover:underline">Voir les suivants ({list.length - limit})</button>}
      <p className="px-1 text-xs text-muted">{p.foot}</p>
    </div>
  );
}

function Masters({ ms, mark }: { ms: Master[]; mark: string }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-muted">Ce que jouent les maîtres ici</summary>
      <table className="mt-1 w-full tabular">
        <tbody>
          {ms.map((m) => (
            <tr key={m.san} className="border-b border-line/50">
              <td className={`py-1 ${m.san === mark ? "font-bold" : ""}`}>{m.san}</td>
              <td className="py-1 text-right">{m.games} · {m.share} %</td>
              <td className="w-24 py-1 pl-2"><div className="flex h-2 overflow-hidden rounded"><i style={{ width: `${m.white}%`, background: "#e9e9e2" }} /><i style={{ width: `${m.draw}%`, background: "#8a8f80" }} /><i style={{ width: `${100 - m.white - m.draw}%`, background: "#2b2b2b" }} /></div></td>
              <td className="py-1 text-right text-muted">{m.elo}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Shell({ fen, side, arrows, children, line, onShow }: { fen: string; side: Color; arrows: Array<{ uci: string | null; color: string }>; children: React.ReactNode; line: string; onShow: (s: string[], side: Color) => void }) {
  return (
    <article className="panel grid gap-3 p-3 sm:grid-cols-[180px_minmax(0,1fr)]">
      <div className="w-full max-w-[260px]"><StaticBoard fen={fen} orientation={side} arrows={arrows} /></div>
      <div className="min-w-0">
        <p className="text-xs text-muted [overflow-wrap:anywhere]">{sideTxt(side)} · {line || "position de départ"}</p>
        {children}
        <button type="button" onClick={() => onShow(sansOf(line), side)} className="mt-2 text-xs font-semibold text-neon hover:underline">Voir la position dans l&apos;explorer →</button>
      </div>
    </article>
  );
}

function ErrCard({ e, onShow }: { e: PrepError; onShow: (s: string[], side: Color) => void }) {
  return (
    <Shell fen={e.fen} side={e.side} line={e.line} onShow={onShow} arrows={[{ uci: e.uci, color: RED }, { uci: e.bestUci, color: GREEN }]}>
      <h3 className="mt-1 font-display text-lg font-semibold"><span style={{ color: RED }}>{e.moveLabel}?!</span> → <span style={{ color: GREEN }}>{e.bestLabel}</span></h3>
      <p className="mt-1 text-sm">{e.why}</p>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        <span className="rounded border border-line px-2 py-0.5">Stockfish : {P(e.sfMine)} au lieu de {P(e.sfBest)}</span>
        {e.lzLoss != null && <span className="rounded border border-line px-2 py-0.5">Leela : {e.lzLoss} point{e.lzLoss > 1 ? "s" : ""} de score de moins qu&apos;avec {e.best}</span>}
        <span className="rounded border border-line px-2 py-0.5">Joué {e.times}× · {e.score} %</span>
      </div>
      <p className="mt-2 rounded-r border-l-2 border-win bg-win/10 px-2 py-1 text-xs [overflow-wrap:anywhere]">{e.bestPv}</p>
      <Masters ms={e.masters} mark={e.best} />
    </Shell>
  );
}

function WepCard({ w, onShow }: { w: PrepWeapon; onShow: (s: string[], side: Color) => void }) {
  return (
    <Shell fen={w.fen} side={w.side} line={w.line} onShow={onShow} arrows={[{ uci: w.uci, color: GREEN }]}>
      <h3 className="mt-1 font-display text-lg font-semibold"><span style={{ color: GREEN }}>{w.moveLabel}!?</span> <span className="text-sm font-normal text-muted">au lieu de {w.mainMove}</span></h3>
      <p className="mt-1 text-sm">{w.why}</p>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        <span className="rounded border border-line px-2 py-0.5">Stockfish : {P(w.sf)} (principal {P(w.sfBest)})</span>
        {w.lzGap != null && <span className="rounded border border-line px-2 py-0.5">Leela : {w.lzGap <= 0 ? `aussi bon que ${w.mainMove}, ou mieux` : `${w.lzGap} point${w.lzGap > 1 ? "s" : ""} de score de moins que ${w.mainMove}`}</span>}
        <span className="rounded border border-line px-2 py-0.5">Maîtres : {w.games ? `${w.games} parties sur ${w.total}` : "jamais joué"}</span>
      </div>
      {w.replies.length > 0 && (
        <div className="mt-2 text-xs">
          <p className="font-semibold">Ce que répondrait un joueur 2000-2400</p>
          <ul className="mt-1">
            {w.replies.map((r) => <li key={r.san} className="grid grid-cols-[3.5em_3em_minmax(0,1fr)] gap-2 border-b border-line/50 py-0.5"><b>{r.san}</b><span className="tabular">{r.p} %</span><span className={r.gain >= 60 ? "text-danger" : "text-muted"}>{r.verdict}</span></li>)}
          </ul>
        </div>
      )}
      <p className="mt-2 rounded-r border-l-2 border-win bg-win/10 px-2 py-1 text-xs [overflow-wrap:anywhere]">{w.pvTxt}</p>
      <Masters ms={w.masters} mark={w.move} />
    </Shell>
  );
}

function ConceptCard({ c, onShow }: { c: PrepConcept; onShow: (s: string[], side: Color) => void }) {
  return (
    <article className="panel flex flex-col gap-3 p-4">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
        <div className="w-full max-w-[300px]"><StaticBoard fen={c.fen} orientation={c.side} arrows={[{ uci: c.move, color: GREEN }]} /></div>
        <div className="min-w-0">
          <p className="text-xs text-muted [overflow-wrap:anywhere]">{sideTxt(c.side)} · {c.line}</p>
          <h3 className="mt-1 font-display text-xl font-semibold">{c.title} <span style={{ color: GREEN }}>{c.moveLabel}</span></h3>
          <p className="mt-2 text-sm">{c.idea}</p>
          <p className="mt-2 rounded-lg bg-gold/10 px-3 py-2 text-sm">{c.stat}</p>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <section>
          <h4 className="text-sm font-semibold">Les réponses naturelles qui perdent</h4>
          <ul className="mt-1 text-sm">
            {c.traps.map((t) => <li key={t.move} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-line/50 py-1.5"><span><b>{t.move}</b> {t.line}</span><span className="whitespace-nowrap font-semibold tabular text-danger">{t.eval}</span></li>)}
          </ul>
        </section>
        <section>
          <h4 className="text-sm font-semibold">Les défenses correctes, et quoi jouer</h4>
          <ul className="mt-1 text-sm">
            {c.defences.map((d) => <li key={d.move} className="border-b border-line/50 py-1.5"><b>{d.move}</b> <span className="tabular text-muted">({d.eval})</span> {d.text}</li>)}
          </ul>
        </section>
      </div>
      <p className="text-sm"><b>Avec ton ordre de coups : </b>{c.order}</p>
      <p className="rounded-r border-l-2 border-win bg-win/10 px-3 py-2 text-sm"><b>Le plan à retenir : </b>{c.plan}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => onShow(sansOf(c.line), c.side)} className="text-xs font-semibold text-neon hover:underline">Voir la position dans l&apos;explorer →</button>
        <span className="text-xs text-muted">{c.source}</span>
      </div>
    </article>
  );
}
