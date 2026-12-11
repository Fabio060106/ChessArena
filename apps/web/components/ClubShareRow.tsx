"use client";
import { useEffect, useState } from "react";
import type { ClubSummary, UserBase } from "@chessarena/shared";

/** Dans le menu d'un fichier : le partager avec les clubs que tu as fondés (les membres l'ajoutent en un clic). */
export function ClubShareRow({ base, onChange }: { base: UserBase; onChange: (clubs: string[]) => void }) {
  const [clubs, setClubs] = useState<ClubSummary[] | null>(null);
  useEffect(() => {
    void Promise.all([fetch("/api/session", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)), fetch("/api/clubs", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))])
      .then(([s, c]) => { const me = (s as { userId?: string } | null)?.userId; setClubs(((c as { mine?: ClubSummary[] } | null)?.mine ?? []).filter((x) => x.createdBy === me)); })
      .catch(() => setClubs([]));
  }, []);
  if (!clubs?.length) return null;
  const on = new Set(base.clubs ?? []);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-muted">
      <span>Partager avec mon club :</span>
      {clubs.map((c) => (
        <button key={c.slug} type="button" aria-pressed={on.has(c.slug)} onClick={() => onChange(on.has(c.slug) ? [...on].filter((x) => x !== c.slug) : [...on, c.slug])}
          className={`rounded-md border px-2 py-0.5 font-semibold ${on.has(c.slug) ? "border-gold/60 bg-gold/10 text-gold" : "border-line hover:text-text"}`}>
          {on.has(c.slug) ? "✓ " : ""}{c.name}
        </button>
      ))}
      {on.size > 0 && <span className="basis-full text-[11px]">Les membres le voient sur la page du club et l&apos;ajoutent en un clic ; tes autres fichiers restent privés.</span>}
    </div>
  );
}
