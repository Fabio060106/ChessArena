"use client";
import { useState } from "react";
import { weaponCoach, weaponLabel, type Weapon } from "../lib/weapons";
import type { Band } from "../lib/playerLevel";

/** Une arme secrète (ou une surprise à connaître) : verdict, problème posé, pièges, suite à connaître. */
export function WeaponCard({ w, band, onShow, active }: { w: Weapon; band?: Band; onShow: (moves: string, label: string, at?: number) => void; active: boolean }) {
  const c = weaponCoach(w, band);
  const [open, setOpen] = useState(false);
  const line = [w.prefix, w.move, ...w.bestDefense].filter(Boolean).join(" ");
  return (
    <article className={`rounded-lg border p-2.5 ${active ? "border-neon/60" : "border-line"}`}>
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-semibold">{c.title}</h3>
        {w.style === "positionnel" && <span className="shrink-0 rounded bg-gold/15 px-1.5 py-0.5 text-[11px] font-semibold text-gold">positionnel</span>}
        <span className="shrink-0 rounded bg-neon/10 px-1.5 py-0.5 text-[11px] font-semibold text-neon" title="Note pratique : problèmes posés à l'adversaire, pièges, prix théorique">{w.score}/100</span>
      </div>
      <p className="mt-1 text-[13px]">{c.verdict}{w.leela ? " Leela confirme." : ""}</p>
      {c.problem && <p className="mt-1 text-[13px]">{c.problem}</p>}
      {w.style !== "positionnel" && c.gains.length > 0 && (
        <p className="mt-1 text-[13px]"><span className="text-win">✓</span> Et en plus : {c.gains.join(" ; ")}.</p>
      )}
      {c.traps.length > 0 && (
        <div className="mt-1.5">
          <p className="text-xs font-semibold text-danger">{w.kind === "arme" ? "Les pièges" : "Ne tombe pas dans le piège"}</p>
          <ul className="mt-0.5 list-disc pl-4 text-[13px]">{c.traps.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      )}
      <MoveLine label="La suite à connaître" moves={line.split(" ")} from={w.ply} onPick={(at) => onShow(line, weaponLabel(w), at)} />
      {w.traps.map((t, i) => {
        const tl = [w.prefix, w.move, t.reply, ...t.punish].filter(Boolean).join(" ");
        return <MoveLine key={i} label={`Piège ${w.traps.length > 1 ? i + 1 : ""}`.trim()} moves={tl.split(" ")} from={w.ply} danger onPick={(at) => onShow(tl, weaponLabel(w), at)} />;
      })}
      {open && (
        <div className="mt-1.5 text-[13px] text-muted">
          {c.idea && <p>{c.idea}</p>}
          <p className="mt-1">{c.follow}</p>
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap gap-3">
        <button type="button" onClick={() => onShow(line, weaponLabel(w), w.ply + 1)} className="text-xs font-semibold text-neon hover:underline">Voir sur l'échiquier</button>
        {w.traps[0] && <button type="button" onClick={() => onShow([w.prefix, w.move, w.traps[0]!.reply, ...w.traps[0]!.punish].join(" "), weaponLabel(w), w.ply + 2)} className="text-xs font-semibold text-neon hover:underline">Voir le piège</button>}
        <button type="button" onClick={() => setOpen((o) => !o)} className="text-xs text-muted hover:text-text">{open ? "Moins" : "Le plan en mots"}</button>
      </div>
    </article>
  );
}

/** Une ligne cliquable : chaque coup place l'échiquier sur cette position ; ensuite les flèches ← → du clavier défilent. */
function MoveLine({ label, moves, from, onPick, danger }: { label: string; moves: string[]; from: number; onPick: (ply: number) => void; danger?: boolean }) {
  return (
    <p className="mt-1.5 text-[13px] leading-relaxed">
      <span className={`mr-1 text-xs font-semibold ${danger ? "text-danger" : "text-muted"}`}>{label} :</span>
      {moves.map((m, i) => {
        if (i < from) return null;
        const num = i % 2 === 0 ? `${i / 2 + 1}.` : i === from ? `${Math.floor(i / 2) + 1}…` : "";
        return <button key={i} type="button" onClick={() => onPick(i + 1)} className={`rounded px-0.5 font-semibold hover:bg-surface-2 ${i === from ? "text-neon" : ""}`}>{num}{m}</button>;
      })}
    </p>
  );
}
