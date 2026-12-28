"use client";
import { useMemo, type CSSProperties } from "react";
import type { Color } from "@chessarena/shared";
import { boardFromFen } from "../lib/moves";
import { boardVars } from "../lib/boardThemes";
import { useSettings } from "../lib/settings";
import { PieceDefs, PieceSvg } from "./Pieces";

export interface BoardArrow { uci: string | null | undefined; color: string }

const FILES = "abcdefgh";

/** Diagramme fixe (pas de coups possibles) aux couleurs de l'échiquier choisi, avec des flèches. */
export function StaticBoard({ fen, orientation = "w", arrows = [], marks = [], label }: { fen: string; orientation?: Color; arrows?: BoardArrow[]; marks?: ReadonlyArray<{ square: string; color: string }>; label?: string }) {
  const [s] = useSettings();
  const map = useMemo(() => boardFromFen(fen), [fen]);
  const vars = boardVars(s.boardTheme, s.palette) as CSSProperties;
  const flip = orientation === "b";
  const xy = (sq: string): [number, number] => { const f = FILES.indexOf(sq[0]!), r = Number(sq[1]) - 1; return flip ? [7 - f, r] : [f, 7 - r]; };
  const cells = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const f = flip ? 7 - x : x, r = flip ? y : 7 - y;
    const sq = `${FILES[f]}${r + 1}`, code = map.get(sq);
    cells.push(
      <div key={sq} style={{ background: (f + r) % 2 ? "var(--sq-light)" : "var(--sq-dark)", position: "relative" }}>
        {marks.filter((m) => m.square === sq).map((m) => <div key={m.color} style={{ position: "absolute", inset: 0, background: m.color, opacity: 0.45 }} />)}
        {code && <div style={{ position: "absolute", inset: "4%" }}><PieceSvg code={code} set={s.pieceSet} /></div>}
      </div>,
    );
  }
  return (
    <div role="img" aria-label={label ?? "Échiquier"} style={{ ...vars, position: "relative", aspectRatio: "1", flexShrink: 0, borderRadius: 6, overflow: "hidden" }}>
      <PieceDefs />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(8,1fr)", gridTemplateRows: "repeat(8,1fr)", width: "100%", height: "100%" }}>{cells}</div>
      <svg viewBox="0 0 80 80" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} aria-hidden>
        {arrows.filter((a) => a.uci).map((a, i) => {
          const [fx, fy] = xy(a.uci!.slice(0, 2)), [tx, ty] = xy(a.uci!.slice(2, 4));
          const x1 = fx * 10 + 5, y1 = fy * 10 + 5, x2 = tx * 10 + 5, y2 = ty * 10 + 5;
          const d = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / d, uy = (y2 - y1) / d, ex = x2 - ux * 3.2, ey = y2 - uy * 3.2;
          return (
            <g key={i} opacity={0.88}>
              <line x1={x1} y1={y1} x2={ex} y2={ey} stroke={a.color} strokeWidth={2.1} strokeLinecap="round" />
              <polygon points={`${x2},${y2} ${ex - uy * 2.6},${ey + ux * 2.6} ${ex + uy * 2.6},${ey - ux * 2.6}`} fill={a.color} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
