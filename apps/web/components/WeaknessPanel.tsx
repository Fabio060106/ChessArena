"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Engine, pvToSan, scoreToCp, terminalScore } from "../lib/engine";
import { loadMasterMeta, masterEval, masterMoves, type MasterMove } from "../lib/masterDb";
import type { EvalEntry, RepNode, Tree } from "../lib/repertoire";
import { byMove, engineTodo, findWeaknesses, type Weakness, type WeaknessKind } from "../lib/weaknesses";

const DEPTH = 16;
const afterFen = (fen: string, uci: string) => { const c = new Chess(fen); try { c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return c.fen(); } catch { return null; } };
const EVALS_KEY = "arena.evals.v1";
const KIND: Record<WeaknessKind, { label: string; cls: string }> = {
  hole: { label: "Trou", cls: "bg-gold/15 text-gold" },
  danger: { label: "Réponse dangereuse", cls: "bg-danger/15 text-danger" },
  error: { label: "Coup douteux", cls: "bg-danger/15 text-danger" },
  underperforms: { label: "Sous-performe", cls: "bg-[#fb923c]/15 text-[#fb923c]" },
  short: { label: "Ligne trop courte", cls: "bg-neon/10 text-neon" },
};

function loadEvals(): Record<string, EvalEntry> {
  try { return JSON.parse(localStorage.getItem(EVALS_KEY) ?? "{}") as Record<string, EvalEntry>; } catch { return {}; }
}
function saveEvals(e: Record<string, EvalEntry>) {
  try {
    const keys = Object.keys(e);
    const kept = keys.length > 6000 ? Object.fromEntries(keys.slice(-6000).map((k) => [k, e[k]!])) : e;
    localStorage.setItem(EVALS_KEY, JSON.stringify(kept));
  } catch { /* stockage plein ou indisponible */ }
}

/**
 * Les faiblesses du répertoire, du 1er au 15e coup : trous, coups douteux (Stockfish), coups qui sous-performent chez
 * les maîtres, lignes qui s'arrêtent trop tôt. Une frise par numéro de coup, puis la liste par priorité.
 */
export function WeaknessPanel({ tree, paths, title, checkShort, myMoves, seedEvals, onShow }: {
  tree: Tree; paths: ReadonlyMap<string, readonly string[]>; title: string; checkShort: boolean;
  myMoves?: (n: RepNode) => ReadonlyArray<{ uci: string; san: string }>;
  /** évaluations déjà connues (analyse des parties) */
  seedEvals?: Readonly<Record<string, EvalEntry>>;
  onShow: (sans: string[]) => void;
}) {
  const [masters, setMasters] = useState<Map<string, MasterMove[]> | null>(null);
  const [hasMaster, setHasMaster] = useState<boolean | null>(null);
  const [evals, setEvals] = useState<Record<string, EvalEntry>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [move, setMove] = useState<number | null>(null);
  const [kind, setKind] = useState<WeaknessKind | null>(null);
  const [all, setAll] = useState(false);
  const engineRef = useRef<Engine | null>(null);
  const stopRef = useRef(false);

  useEffect(() => { setEvals({ ...(seedEvals ?? {}), ...loadEvals() }); }, [seedEvals]);
  useEffect(() => () => { stopRef.current = true; engineRef.current?.terminate(); }, []);

  // les coups des maîtres à chaque position du répertoire (jusqu'au 15e coup)
  useEffect(() => {
    let live = true;
    setMasters(null);
    void (async () => {
      const meta = await loadMasterMeta();
      if (!live) return;
      setHasMaster(!!meta);
      const m = new Map<string, MasterMove[]>();
      if (meta) {
        const nodes = [...tree.nodes.values()].filter((n) => n.ply < 30);
        await Promise.all(nodes.map(async (n) => { const ms = await masterMoves(n.fen); if (ms.length) m.set(n.key, ms); }));
        // les positions après une réponse adverse non prévue : pour dire quoi préparer
        const kids: string[] = [];
        for (const n of nodes) {
          if ((n.fen.split(" ")[1] === "b" ? "b" : "w") === tree.color) continue;
          const covered = new Set(n.moves.map((x) => x.uci));
          for (const x of m.get(n.key) ?? []) if (!covered.has(x.uci) && (x.share >= 5 || x.games >= 15)) { const f = afterFen(n.fen, x.uci); if (f) kids.push(f); }
        }
        await Promise.all(kids.map(async (f) => { const ms = await masterMoves(f); if (ms.length) m.set(f.split(" ").slice(0, 4).join(" "), ms); }));
        // évaluations précalculées hors ligne (positions les plus jouées) : Stockfish juge déjà sans calcul sur l'appareil
        const pre: Record<string, EvalEntry> = {};
        const mineFens = nodes.filter((n) => (n.fen.split(" ")[1] === "b" ? "b" : "w") === tree.color).flatMap((n) => [n.fen, ...n.moves.map((x) => afterFen(n.fen, x.uci)).filter((f): f is string => !!f)]);
        await Promise.all(mineFens.map(async (f) => {
          const e = await masterEval(f);
          if (e) pre[f.split(" ").slice(0, 4).join(" ")] = { cp: e[0], best: e[1], bestSan: (() => { try { return new Chess(f).move({ from: e[1].slice(0, 2), to: e[1].slice(2, 4), promotion: e[1][4] }).san; } catch { return null; } })(), depth: e[2] };
        }));
        if (live && Object.keys(pre).length) setEvals((x) => { const n = { ...x }; for (const [k, v] of Object.entries(pre)) if (!n[k] || n[k]!.depth < v.depth) n[k] = v; return n; });
      }
      if (live) setMasters(m);
    })();
    return () => { live = false; };
  }, [tree]);

  const weaknesses = useMemo(() => (masters ? findWeaknesses(tree, paths, masters, evals, { checkShort, myMoves }) : []), [tree, paths, masters, evals, checkShort, myMoves]);
  const todo = useMemo(() => engineTodo(tree, evals, 30, myMoves), [tree, evals, myMoves]);
  const counts = byMove(weaknesses);
  const maxCount = Math.max(1, ...counts);
  const shown = weaknesses.filter((w) => (move === null || w.moveNo === move) && (kind === null || w.kind === kind));
  const kinds = (Object.keys(KIND) as WeaknessKind[]).map((k) => [k, weaknesses.filter((w) => w.kind === k).length] as const).filter(([, n]) => n > 0);

  const runEngine = async () => {
    if (progress) { stopRef.current = true; return; }
    stopRef.current = false;
    const eng = (engineRef.current ??= new Engine());
    const list = engineTodo(tree, evals, 30, myMoves);
    const found: Record<string, EvalEntry> = {};
    setProgress({ done: 0, total: list.length });
    for (let i = 0; i < list.length && !stopRef.current; i++) {
      const fen = list[i]!;
      const k = fen.split(" ").slice(0, 4).join(" ");
      const term = terminalScore(fen);
      if (term) found[k] = { cp: scoreToCp(term), best: null, bestSan: null, depth: 99 };
      else {
        const l = await eng.analyse(fen, DEPTH);
        if (l) found[k] = { cp: scoreToCp(l.score), best: l.pv[0] ?? null, bestSan: l.pv[0] ? pvToSan(fen, [l.pv[0]])[0] ?? null : null, depth: l.depth };
      }
      setProgress({ done: i + 1, total: list.length });
      if (i % 10 === 9 || i === list.length - 1) {
        const batch = { ...found };
        setEvals((e) => { const n = { ...e, ...batch }; saveEvals(n); return n; });
      }
    }
    const batch = { ...found };
    setEvals((e) => { const n = { ...e, ...batch }; saveEvals(n); return n; });
    setProgress(null);
  };

  if (hasMaster === false) return <div className="panel p-4 text-sm text-muted">La base de maîtres n'est pas installée sur ce serveur.</div>;
  if (!masters) return <div className="panel p-4 text-sm text-muted">Comparaison de ton répertoire avec la base de maîtres…</div>;

  return (
    <section className="flex flex-col gap-3" aria-label="Faiblesses du répertoire">
      <div className="panel p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-bold">{title}</h2>
          <span className="text-xs text-muted">{weaknesses.length} point{weaknesses.length > 1 ? "s" : ""} à travailler · coups 1 à 15</span>
        </div>
        {/* frise : nombre de faiblesses par numéro de coup */}
        <div className="mt-3 grid grid-cols-[repeat(15,minmax(0,1fr))] gap-1" role="group" aria-label="Faiblesses par coup">
          {counts.map((n, i) => (
            <button key={i} type="button" onClick={() => setMove(move === i + 1 ? null : i + 1)} aria-pressed={move === i + 1}
              className={`flex flex-col items-center rounded-md py-1 text-[11px] ${move === i + 1 ? "ring-1 ring-neon" : ""}`}
              title={`Coup ${i + 1} : ${n} faiblesse${n > 1 ? "s" : ""}`}>
              <span className="flex h-10 w-full items-end justify-center rounded-sm bg-surface-2">
                <span className={`w-full rounded-sm ${n ? "bg-danger/70" : ""}`} style={{ height: `${n ? 15 + (85 * n) / maxCount : 0}%` }} />
              </span>
              <span className="tabular mt-0.5 text-muted">{i + 1}</span>
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {kinds.map(([k, n]) => (
            <button key={k} type="button" onClick={() => setKind(kind === k ? null : k)} aria-pressed={kind === k}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${KIND[k].cls} ${kind === k ? "ring-1 ring-current" : ""}`}>{KIND[k].label} · {n}</button>
          ))}
          {(move !== null || kind !== null) && <button type="button" onClick={() => { setMove(null); setKind(null); }} className="text-xs text-muted underline">tout voir</button>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-surface-2 p-2 text-xs text-muted">
          <span className="min-w-0 flex-1">
            {progress ? `Stockfish vérifie tes coups… ${progress.done}/${progress.total} (profondeur ${DEPTH})`
              : todo.length ? `Stockfish n'a pas encore vérifié ${todo.length} position${todo.length > 1 ? "s" : ""} : sans lui, seuls les maîtres jugent.`
              : "Tous tes coups ont été vérifiés par Stockfish."}
          </span>
          {(todo.length > 0 || progress) && (
            <button type="button" onClick={() => void runEngine()} className="rounded-lg border border-neon/50 px-3 py-1.5 font-semibold text-neon">{progress ? "Arrêter" : "Vérifier avec Stockfish"}</button>
          )}
          {progress && <div className="h-1 w-full overflow-hidden rounded bg-ink"><div className="h-full bg-neon" style={{ width: `${(100 * progress.done) / Math.max(1, progress.total)}%` }} /></div>}
        </div>
      </div>

      {shown.length === 0 && <div className="panel p-4 text-sm text-muted">{weaknesses.length ? "Rien pour ce filtre." : "Aucune faiblesse repérée : ton répertoire couvre ce que jouent les maîtres et leurs coups lui réussissent."}</div>}
      <ul className="flex flex-col gap-2">
        {(all ? shown : shown.slice(0, 25)).map((w) => <WeaknessCard key={w.id} w={w} onShow={onShow} />)}
      </ul>
      {!all && shown.length > 25 && <button type="button" onClick={() => setAll(true)} className="self-center rounded-lg border border-line px-3 py-1.5 text-sm text-muted">Voir les {shown.length - 25} autres</button>}
    </section>
  );
}

function WeaknessCard({ w, onShow }: { w: Weakness; onShow: (sans: string[]) => void }) {
  const k = KIND[w.kind];
  const reach = w.reach >= 0.995 ? "dans toutes tes parties" : w.reach >= 0.01 ? `dans ~${Math.round(100 * w.reach)} % de tes parties` : "rarement";
  return (
    <li className="panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${k.cls}`}>{k.label}</span>
        <span className="tabular text-[11px] text-muted">coup {w.moveNo} · tu y arrives {reach}</span>
      </div>
      <p className="mt-1 text-sm font-semibold">{w.title}</p>
      <p className="mt-0.5 text-[13px] text-muted">{w.detail}</p>
      {w.fix && <p className="mt-0.5 text-[13px]">→ {w.fix}</p>}
      <button type="button" onClick={() => onShow(w.move && (w.kind === "hole" || w.kind === "danger") ? [...w.before, w.move] : w.before)} className="mt-2 text-xs font-semibold text-neon hover:underline">Voir la position →</button>
    </li>
  );
}
