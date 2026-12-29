"use client";
import { useEffect, useRef, useState } from "react";
import { canUseThreads, Engine, ENGINE_MT_URL, ENGINE_NAME, formatScore, pvToSan, scoreToCp, terminalScore, winPct, type EngineLine } from "../lib/engine";
import { frSan } from "../lib/course";

// on pousse jusqu'à la profondeur 40 : les suites se mettent à jour à chaque profondeur atteinte
const DEPTH = 40;
const HASH_MB = 128;
const LINES_KEY = "arena.courseEngineLines";

/**
 * L'ordinateur dans la lecture d'un cours ou d'un fichier (comme le moteur de ChessBase) : l'évaluation et les meilleures
 * suites de la position affichée, recalculées à chaque coup. Le moteur tourne dans le navigateur et s'éteint avec le
 * bouton ou en quittant la page.
 */
export function CourseEngine({ fen, onBest, onOff, analyseHref, newTab = false }: {
  fen: string;
  /** les suites s'ouvrent dans un nouvel onglet (pour ne pas quitter un entraînement) */
  newTab?: boolean;
  /** meilleur coup (UCI) pour la flèche sur l'échiquier */
  onBest: (uci: string | null) => void;
  onOff: () => void;
  /** lien vers l'analyse libre de la position avec une suite (UCI) */
  analyseHref: (pv: string[]) => string;
}) {
  const eng = useRef<Engine | null>(null);
  const [failed, setFailed] = useState(false);
  const [lines, setLines] = useState<EngineLine[]>([]);
  const [multi, setMulti] = useState(3);
  // plusieurs cœurs si le navigateur le permet (bien plus rapide pour aller loin), sinon un seul
  const [threads, setThreads] = useState(0);
  useEffect(() => { try { const v = Number(localStorage.getItem(LINES_KEY)); if (v >= 1 && v <= 5) setMulti(v); } catch { /* rien */ } }, []);
  const [mt, setMt] = useState<boolean | null>(null);
  useEffect(() => { setMt(canUseThreads()); }, []);
  useEffect(() => {
    if (mt === null) return;
    const n = mt ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)) : 1;
    try {
      // si la version multi-thread ne démarre pas, on repasse sur la version simple
      eng.current = mt ? new Engine(ENGINE_MT_URL, HASH_MB, { threads: n, onError: () => setMt(false) }) : new Engine(undefined, HASH_MB);
      setThreads(n);
    } catch { if (mt) setMt(false); else setFailed(true); }
    return () => { eng.current?.terminate(); eng.current = null; onBest(null); };
  }, [mt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const e = eng.current;
    setLines([]); onBest(null);
    if (!e || terminalScore(fen)) return;
    void e.analyseLines(fen, DEPTH, multi, (ls) => { setLines(ls); onBest(ls[0]?.pv[0] ?? null); });
  }, [fen, multi, mt]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <div className="panel p-3 text-sm text-danger">L&apos;ordinateur n&apos;a pas pu démarrer sur ce navigateur. <button type="button" onClick={onOff} className="ml-1 underline">Fermer</button></div>;
  const end = terminalScore(fen);
  const best = lines[0];
  const score = end ?? best?.score ?? null;
  const white = score ? winPct(scoreToCp(score)) : 50;
  const black = fen.split(" ")[1] === "b";
  const full = Number(fen.split(" ")[5]) || 1;
  return (
    <section className="panel flex flex-col gap-2 p-3" aria-label="Ordinateur">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-neon">{ENGINE_NAME}</span>
        <b className="tabular font-display text-lg">{score ? formatScore(score) : "…"}</b>
        <span className="tabular text-xs text-muted" title={threads ? `${threads} cœur${threads > 1 ? "s" : ""} de calcul` : undefined}>{end ? "partie terminée" : best ? `${best.depth >= DEPTH ? `profondeur ${DEPTH} ✓` : `profondeur ${best.depth}/${DEPTH}`}${threads > 1 ? ` · ${threads} cœurs` : ""}` : "calcul…"}</span>
        <span className="ml-auto flex items-center gap-1 text-xs text-muted">
          <label htmlFor="eng-lines">Suites</label>
          <select id="eng-lines" value={multi} onChange={(e) => { const v = Number(e.target.value); setMulti(v); try { localStorage.setItem(LINES_KEY, String(v)); } catch { /* rien */ } }} className="rounded border border-line bg-surface-2 px-1 py-0.5">
            {[1, 2, 3, 4, 5].map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <button type="button" onClick={onOff} className="ml-1 rounded bg-surface-2 px-2 py-0.5 hover:text-text">Éteindre</button>
        </span>
      </div>
      {/* barre d'évaluation : la part des Blancs */}
      <div className="h-1.5 overflow-hidden rounded-full bg-[#1C2233] ring-1 ring-line" aria-hidden><div className="h-full bg-[#E7ECF3] transition-all duration-500" style={{ width: `${white}%` }} /></div>
      <ol className="flex flex-col gap-0.5">
        {lines.map((l, i) => {
          const sans = pvToSan(fen, l.pv, 10);
          let n = full, b = black;
          return (
            <li key={i} className="flex gap-2 text-[13px] leading-snug">
              <span className="tabular w-11 shrink-0 font-semibold">{formatScore(l.score)}</span>
              <a href={analyseHref(l.pv)} {...(newTab ? { target: "_blank", rel: "noopener" } : {})} title="Ouvrir cette suite dans l'analyse" className="min-w-0 flex-1 hover:text-neon">
                {sans.map((san, j) => {
                  const pre = !b ? `${n}.` : j === 0 ? `${n}…` : "";
                  if (b) n++;
                  b = !b;
                  return <span key={j} className={j === 0 ? "font-semibold" : "text-muted"}>{pre}{frSan(san)}{" "}</span>;
                })}
              </a>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
