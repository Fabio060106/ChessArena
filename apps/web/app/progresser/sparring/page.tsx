"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Chess } from "chess.js";
import { PageHeader } from "../../../components/PageHeader";
import { PlayOut } from "../../../components/library/PlayOut";

const START = new Chess().fen();

export default function SparringPage() {
  return <Suspense><Sparring /></Suspense>;
}

/**
 * Sparring : une partie contre un adversaire à ton niveau (1200 à 2200, l'intuition de Leela, ou la défense parfaite),
 * depuis la position de départ ou n'importe quelle position (FEN). Reprise de coup, changement de camp, l'ordi te dit
 * quand un coup laisse filer le résultat.
 */
function Sparring() {
  const q = useSearchParams();
  const given = (() => { const f = q.get("fen"); if (!f) return null; try { return new Chess(f).fen(); } catch { return null; } })();
  const [fen, setFen] = useState<string | null>(given);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  if (fen) return <main className="arena-app"><PlayOut key={fen} fen={fen} title={fen === START ? "Sparring · position de départ" : "Sparring · ta position"} onDone={() => setFen(null)} /></main>;
  const load = () => {
    const t = text.trim();
    try { setFen(new Chess(t).fen()); setErr(null); } catch {
      try { const c = new Chess(); c.loadPgn(t); setFen(c.fen()); setErr(null); } catch { setErr("Ni un FEN ni un PGN valide."); }
    }
  };
  return (
    <main className="arena-app pb-16">
      <PageHeader title="Sparring" active="/progresser" />
      <div className="mx-auto flex max-w-[800px] flex-col gap-4 px-3 sm:px-5">
        <section className="panel relative overflow-hidden p-4 sm:p-5">
          <div className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-neon/15 blur-3xl" />
          <h1 className="font-display text-2xl font-bold sm:text-3xl">♟ Sparring</h1>
          <p className="mt-1 max-w-[62ch] text-sm text-muted">Une partie contre un adversaire à ta mesure : 1200, 1500, 1800, 2200, l&apos;intuition très humaine de Leela, ou la défense parfaite. Tu peux reprendre tes coups, changer de camp, et l&apos;ordi te prévient quand un coup laisse filer le résultat.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => setFen(START)} className="neon-btn rounded-xl px-5 py-2.5 font-semibold">Jouer depuis le début ▶</button>
          </div>
        </section>
        <section className="panel flex flex-col gap-2 p-4">
          <p className="font-display text-base font-semibold">Ou depuis ta position</p>
          <p className="text-xs text-muted">Colle un FEN (une position de ton livre, de ta partie) ou un PGN : on part de sa dernière position.</p>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} spellCheck={false} placeholder="8/8/1KP5/3r4/8/8/8/k7 w - - 0 1"
            className="resize-y rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 font-mono text-xs outline-none focus:border-neon/60" />
          {err && <p className="text-sm text-danger">{err}</p>}
          <button type="button" onClick={load} disabled={!text.trim()} className="self-start rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:border-neon/50 disabled:opacity-40">Jouer cette position ▶</button>
        </section>
        <a href="/progresser" className="text-sm text-muted hover:text-text">← Progresser</a>
      </div>
    </main>
  );
}
