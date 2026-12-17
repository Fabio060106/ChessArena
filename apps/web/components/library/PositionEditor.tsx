"use client";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { PieceDefs, PieceSvg, PIECE_NAMES } from "../Pieces";
import { boardVars } from "../../lib/boardThemes";
import { useSettings } from "../../lib/settings";
import { fenFromPlacement, formatPieces, parsePieces, placementFromFen, positionProblem, type Placement } from "../../lib/library";
import type { PieceCode } from "../../lib/moves";

const FILES = "abcdefgh";
type Tool = PieceCode | "erase" | "move";
const PALETTE: PieceCode[] = ["wk", "wq", "wr", "wb", "wn", "wp", "bk", "bq", "br", "bb", "bn", "bp"];

/**
 * Recopier un diagramme de livre, vite : cliquer les cases avec une pièce choisie, ou taper la liste des pièces
 * comme sous les diagrammes (« Rb8 Td1 b7 »), ou coller un FEN. Le trait et le sens de l'échiquier se règlent d'un clic.
 */
export function PositionEditor({ fen, onChange }: { fen: string; onChange: (fen: string) => void }) {
  const [s] = useSettings();
  const board = useMemo(() => placementFromFen(fen), [fen]);
  const turn: "w" | "b" = fen.split(" ")[1] === "b" ? "b" : "w";
  const [tool, setTool] = useState<Tool>("wk");
  const [held, setHeld] = useState<string | null>(null);
  const [flip, setFlip] = useState(false);
  const [texts, setTexts] = useState({ w: formatPieces(board, "w"), b: formatPieces(board, "b") });
  const [editing, setEditing] = useState<"w" | "b" | null>(null);
  const [fenText, setFenText] = useState(fen);
  const [fenBad, setFenBad] = useState(false);
  // l'échiquier a changé : les listes et le FEN suivent (sauf le champ en cours de frappe)
  useEffect(() => {
    setTexts((t) => ({ w: editing === "w" ? t.w : formatPieces(board, "w"), b: editing === "b" ? t.b : formatPieces(board, "b") }));
    setFenText(fen); setFenBad(false);
  }, [fen, board]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (b: Placement, t = turn) => onChange(fenFromPlacement(b, t));
  const click = (sq: string) => {
    const b: Placement = new Map(board);
    if (tool === "move") {
      if (!held) { if (b.has(sq)) setHeld(sq); return; }
      const pc = b.get(held);
      if (pc && held !== sq) { b.delete(held); b.set(sq, pc); commit(b); }
      setHeld(null);
      return;
    }
    if (tool === "erase") { if (b.delete(sq)) commit(b); return; }
    if (b.get(sq) === tool) { b.delete(sq); commit(b); return; }
    // un seul roi par camp : poser le roi le déplace
    if (tool[1] === "k") for (const [k, v] of b) if (v === tool) b.delete(k);
    b.set(sq, tool);
    commit(b);
  };
  const typed = (color: "w" | "b", text: string) => {
    setTexts((t) => ({ ...t, [color]: text }));
    const { pieces } = parsePieces(text, color);
    const b: Placement = new Map([...board].filter(([, c]) => c[0] !== color));
    for (const p of pieces) if (!(p.code[1] === "p" && /[18]$/.test(p.square))) b.set(p.square, p.code);
    commit(b);
  };
  const bad = { w: parsePieces(texts.w, "w").bad, b: parsePieces(texts.b, "b").bad };
  const problem = positionProblem(fen);
  const vars = boardVars(s.boardTheme, s.palette) as CSSProperties;

  const cells = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const f = flip ? 7 - x : x, r = flip ? y : 7 - y;
    const sq = `${FILES[f]}${r + 1}`, code = board.get(sq);
    cells.push(
      <button key={sq} type="button" onClick={() => click(sq)} aria-label={`${sq}${code ? ` : ${PIECE_NAMES[code[1] as keyof typeof PIECE_NAMES]} ${code[0] === "w" ? "blanc" : "noir"}` : ""}`}
        style={{ background: (f + r) % 2 ? "var(--sq-light)" : "var(--sq-dark)", position: "relative" }}
        className={`touch-manipulation ${held === sq ? "outline outline-2 -outline-offset-2 outline-neon" : ""}`}>
        {code && <span style={{ position: "absolute", inset: "5%" }}><PieceSvg code={code} set={s.pieceSet} /></span>}
        {x === 0 && <span className="pointer-events-none absolute left-0.5 top-0 text-[9px] font-semibold opacity-60">{r + 1}</span>}
        {y === 7 && <span className="pointer-events-none absolute bottom-0 right-0.5 text-[9px] font-semibold opacity-60">{FILES[f]}</span>}
      </button>,
    );
  }
  const toolBtn = (t: Tool, label: string, content: React.ReactNode) => (
    <button key={t} type="button" onClick={() => { setTool(t); setHeld(null); }} aria-pressed={tool === t} aria-label={label} title={label}
      className={`grid size-9 place-items-center rounded-lg sm:size-10 ${tool === t ? "bg-neon/20 ring-2 ring-neon" : "bg-surface-2/70 hover:bg-surface-2"}`}>{content}</button>
  );

  return (
    <div className="flex flex-col gap-3">
      <div style={{ ...vars, aspectRatio: "1", borderRadius: 6, overflow: "hidden" }} className="grid grid-cols-8 grid-rows-8 select-none">
        <PieceDefs />
        {cells}
      </div>
      <div style={vars} className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Pièces à poser">
        {PALETTE.map((c) => toolBtn(c, `Poser : ${PIECE_NAMES[c[1] as keyof typeof PIECE_NAMES]} ${c[0] === "w" ? "blanc" : "noir"}`, <span className="size-7 sm:size-8"><PieceSvg code={c} set={s.pieceSet} /></span>))}
        {toolBtn("move", "Déplacer une pièce", <span className="text-base">✋</span>)}
        {toolBtn("erase", "Gomme", <span className="text-base">⌫</span>)}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Trait :</span>
        <div role="radiogroup" aria-label="Trait" className="flex rounded-lg bg-surface-2/70 p-0.5">
          {(["w", "b"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={turn === t} onClick={() => commit(board, t)}
              className={`rounded-md px-3 py-1 text-xs font-semibold ${turn === t ? "bg-neon/20 text-neon" : "text-muted hover:text-text"}`}>{t === "w" ? "Blancs" : "Noirs"}</button>
          ))}
        </div>
        <button type="button" onClick={() => setFlip((x) => !x)} className="rounded-lg border border-line px-3 py-1 text-xs hover:border-neon/50">⇅ Retourner</button>
        <button type="button" onClick={() => commit(new Map(), turn)} className="rounded-lg border border-line px-3 py-1 text-xs hover:border-danger/60">Vider</button>
      </div>
      {(["w", "b"] as const).map((c) => (
        <label key={c} className="flex flex-col gap-1 text-xs">
          <span className="text-muted">{c === "w" ? "Blancs" : "Noirs"} <span className="opacity-70">(R roi, D dame, T tour, F fou, C cavalier ; pion sans lettre)</span></span>
          <input value={texts[c]} onFocus={() => setEditing(c)} onBlur={() => setEditing(null)} onChange={(e) => typed(c, e.target.value)}
            placeholder={c === "w" ? "Rb8 Td1 b7" : "Re7 Ta2"} spellCheck={false} autoCapitalize="off" autoComplete="off"
            className={`rounded-lg border bg-surface-2/60 px-3 py-2 font-mono text-sm outline-none focus:border-neon/60 ${bad[c].length ? "border-gold" : "border-line"}`} />
          {bad[c].length > 0 && <span className="text-gold">Je ne comprends pas : {bad[c].join(", ")}</span>}
        </label>
      ))}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted">FEN</summary>
        <input value={fenText} spellCheck={false} autoCapitalize="off" autoComplete="off"
          onChange={(e) => {
            const v = e.target.value.trim();
            setFenText(e.target.value);
            const parts = v.split(/\s+/);
            if (parts[0] && parts[0].split("/").length === 8) { setFenBad(false); onChange(fenFromPlacement(placementFromFen(v), parts[1] === "b" ? "b" : "w")); }
            else setFenBad(true);
          }}
          className={`mt-1 w-full rounded-lg border bg-surface-2/60 px-3 py-2 font-mono text-xs outline-none focus:border-neon/60 ${fenBad ? "border-gold" : "border-line"}`} />
      </details>
      {problem && board.size > 0 && <p role="status" className="text-xs text-gold">{problem}</p>}
    </div>
  );
}
