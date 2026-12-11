"use client";
import { useEffect, useState } from "react";
import { MEMO_MAX } from "../lib/repertoire";

/**
 * Ton pense-bête pour une position : une phrase à toi (« attention au clouage en g5 »), affichée à l'entraînement
 * quand tu te trompes à cet endroit. `compact` : un simple bouton qui s'ouvre.
 */
export function MemoEditor({ value, onSave, compact = false, label = "Ton pense-bête pour cette position" }: { value: string | undefined; onSave: (text: string) => void; compact?: boolean; label?: string }) {
  const [open, setOpen] = useState(!compact && !!value);
  const [text, setText] = useState(value ?? "");
  const [saved, setSaved] = useState(false);
  useEffect(() => { setText(value ?? ""); setSaved(false); if (!compact) setOpen(!!value); }, [value, compact]);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="self-start rounded-lg border border-dashed border-gold/50 px-2.5 py-1 text-xs font-semibold text-gold hover:bg-gold/10">
        📝 {value ? `Pense-bête : ${value}` : "Ajouter un pense-bête"}
      </button>
    );
  }
  const save = () => { onSave(text); setSaved(true); if (compact) setOpen(false); };
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-gold/40 bg-gold/5 p-2.5">
      <label className="text-xs font-semibold text-gold" htmlFor="memo-text">📝 {label}</label>
      <textarea id="memo-text" value={text} maxLength={MEMO_MAX} rows={2} onChange={(e) => { setText(e.target.value); setSaved(false); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } e.stopPropagation(); }}
        placeholder="ex. attention au clouage en g5 : d'abord h6" className="w-full rounded-md border border-line bg-surface-2 px-2 py-1.5 text-sm outline-none focus:border-gold/60" />
      <div className="flex items-center gap-2 text-xs">
        <button type="button" onClick={save} className="rounded-md bg-gold/20 px-2.5 py-1 font-semibold text-gold hover:bg-gold/30">Enregistrer</button>
        {value && <button type="button" onClick={() => { setText(""); onSave(""); setSaved(true); }} className="text-muted hover:text-danger">Effacer</button>}
        {compact && <button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-text">Fermer</button>}
        <span className="ml-auto text-muted">{saved ? "enregistré ✓" : "Affiché à l'entraînement si tu te trompes ici"}</span>
      </div>
    </div>
  );
}
