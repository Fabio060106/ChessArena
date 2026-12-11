"use client";
import { useEffect, useState } from "react";
import { streakQuery, streakText, type StreakCard } from "../lib/streakShare";

/**
 * « Partager ma série » : une image propre (série 🔥, lignes maîtrisées, réussite) à envoyer sur WhatsApp ou
 * Instagram, avec le lien du site. Rien de privé n'y figure ; le pseudo seulement si tu le veux.
 */
export function ShareStreak({ card, className = "" }: { card: StreakCard; className?: string }) {
  const [open, setOpen] = useState(false);
  const [withName, setWithName] = useState(true);
  const [square, setSquare] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(card.u);
  useEffect(() => { if (!open || name) return; fetch("/api/session", { cache: "no-store" }).then(async (r) => { if (r.ok) setName(((await r.json()) as { userId: string }).userId); }).catch(() => {}); }, [open, name]);
  useEffect(() => { if (!open) return; const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [open]);
  const c: StreakCard = { ...card, u: withName ? name : null };
  const query = streakQuery(c);
  const img = `/api/og/serie?${query}${square ? "&f=carre" : ""}`;
  const link = typeof window !== "undefined" ? `${window.location.origin}/serie?${query}` : `/serie?${query}`;
  const text = streakText(c);
  const file = async () => { const r = await fetch(img); const b = await r.blob(); return new File([b], `chessaurum-serie-${c.j}.png`, { type: "image/png" }); };
  const share = async () => {
    setMsg(null);
    try {
      const f = await file();
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [f] })) await nav.share({ files: [f], text: `${text} ${link}` });
      else if (nav.share) await nav.share({ text, url: link });
      else { await navigator.clipboard.writeText(`${text} ${link}`); setMsg("Texte et lien copiés ✓"); }
    } catch { /* partage annulé */ }
  };
  const download = async () => {
    try {
      const f = await file();
      const url = URL.createObjectURL(f);
      const a = document.createElement("a"); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { setMsg("Téléchargement impossible pour l'instant."); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(link); setMsg("Lien copié ✓"); } catch { setMsg(link); } };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className || "rounded-lg border border-gold/50 px-3 py-1.5 text-sm font-semibold text-gold hover:bg-gold/10"}>📣 Partager ma série</button>
      {open && (
        <div className="fixed inset-0 z-[120] grid place-items-center bg-ink/70 p-4 backdrop-blur-sm" role="dialog" aria-label="Partager ma série" onClick={() => setOpen(false)}>
          <div className="panel flex max-h-full w-full max-w-xl flex-col gap-3 overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg font-semibold">Partager ma série</h2><button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="text-muted hover:text-text">✕</button></div>
            <img src={img} alt={text} className={`w-full rounded-xl border border-line ${square ? "mx-auto max-w-sm" : ""}`} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={withName} onChange={(e) => setWithName(e.target.checked)} /> Afficher mon pseudo</label>
              <span className="flex gap-1 text-xs">
                <button type="button" aria-pressed={!square} onClick={() => setSquare(false)} className={`rounded-md px-2 py-1 ${!square ? "bg-neon/15 text-neon" : "text-muted"}`}>Large (WhatsApp)</button>
                <button type="button" aria-pressed={square} onClick={() => setSquare(true)} className={`rounded-md px-2 py-1 ${square ? "bg-neon/15 text-neon" : "text-muted"}`}>Carré (Instagram)</button>
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void share()} className="neon-btn rounded-lg px-4 py-2 text-sm font-semibold">Partager…</button>
              <a href={`https://wa.me/?text=${encodeURIComponent(`${text} ${link}`)}`} target="_blank" rel="noreferrer" className="rounded-lg border border-line px-3 py-2 text-sm font-semibold text-muted hover:text-text">WhatsApp</a>
              <button type="button" onClick={() => void download()} className="rounded-lg border border-line px-3 py-2 text-sm font-semibold text-muted hover:text-text">Télécharger l&apos;image</button>
              <button type="button" onClick={() => void copy()} className="rounded-lg border border-line px-3 py-2 text-sm font-semibold text-muted hover:text-text">Copier le lien</button>
            </div>
            {msg && <p role="status" className="break-all text-xs text-muted">{msg}</p>}
            <p className="text-xs text-muted">Le lien ouvre une page avec ton image et une invitation à essayer l&apos;entraînement. Aucune de tes parties ni de tes fichiers n&apos;y figure.</p>
          </div>
        </div>
      )}
    </>
  );
}
