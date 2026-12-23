"use client";
import { useState } from "react";
import type { Diagram } from "../../lib/library";
import { ruleOfDiagram } from "../../lib/bookCourse";

/**
 * La propriété du livre que ce diagramme illustre, à portée de main pendant qu'on regarde ou qu'on rejoue.
 * `hidden` : repliée derrière un bouton (pendant « rejouer de mémoire », pour ne pas souffler la réponse).
 */
export function RuleCard({ diagram, hidden = false }: { diagram?: Diagram; hidden?: boolean }) {
  const [open, setOpen] = useState(!hidden);
  const r = diagram ? ruleOfDiagram(diagram) : null;
  if (!r) return null;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="self-start rounded-lg border border-gold/40 px-3 py-1.5 font-sans text-xs font-semibold text-gold hover:bg-gold/10">📜 Voir la propriété</button>;
  return (
    <div className="rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 font-sans text-sm leading-relaxed" aria-label="La propriété">
      <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-gold">📜 {r.title ?? "La propriété"}</p>
      <p className="mt-0.5">{r.body}</p>
    </div>
  );
}
