"use client";
import { useEffect, useState } from "react";
import type { FriendView } from "@chessarena/shared";
import { getJson } from "../lib/fetchRetry";
import { streakRows } from "../lib/friendStreaks";

/**
 * Séries entre amis. `compact` : une ligne sous « Aujourd'hui » dans le répertoire ; sinon le classement complet
 * (page Amis). Seulement le nombre de jours : rien des parties ni des fichiers.
 */
export function FriendStreaks({ me, friends: given, compact = false }: { me: { userId: string; streak: number; today: boolean } | null; friends?: FriendView[] | null; compact?: boolean }) {
  const [loaded, setLoaded] = useState<FriendView[] | null>(null);
  useEffect(() => {
    if (given !== undefined) return;
    void getJson<{ friends: FriendView[] }>("/api/friends").then((r) => { if (r.ok) setLoaded(r.data.friends); });
  }, [given]);
  const friends = given ?? loaded;
  if (!friends) return null;
  const rows = streakRows(friends, me);
  const others = rows.filter((r) => !r.me);
  if (compact) {
    const top = others.filter((r) => r.streak > 0).slice(0, 4);
    if (!top.length) return null;
    const ahead = me ? top.find((r) => r.streak > me.streak) : undefined;
    return (
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span>Tes amis :</span>
        {top.map((r) => <span key={r.userId} className="whitespace-nowrap"><b className="text-text">{r.userId}</b> <span className={r.today ? "text-gold" : ""}>🔥 {r.streak}</span></span>)}
        {ahead && me && <span>· {ahead.userId} a {ahead.streak - me.streak} jour{ahead.streak - me.streak > 1 ? "s" : ""} d&apos;avance</span>}
        <a href="/amis#series" className="text-neon hover:underline">Classement →</a>
      </p>
    );
  }
  if (!others.length) return null;
  return (
    <section id="series" aria-label="Séries d'entraînement" className="panel p-4">
      <h2 className="font-display text-base font-semibold">🔥 Séries d&apos;entraînement</h2>
      <p className="mb-2 text-xs text-muted">Les jours d&apos;affilée où chacun s&apos;est entraîné (répertoire, tactique). On ne voit que ce nombre, jamais les parties ni les fichiers, et seulement entre amis qui se sont ajoutés tous les deux.</p>
      <ol className="flex flex-col divide-y divide-line/60">
        {rows.map((r, i) => (
          <li key={(r.me ? "me:" : "") + r.userId} className={`flex items-center gap-3 py-2 text-sm ${r.me ? "font-semibold" : ""}`}>
            <span className="w-5 text-right text-xs tabular text-muted">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{r.me ? "Toi" : <a href={`/profil/${encodeURIComponent(r.userId)}`} className="hover:underline">{r.userId}</a>}</span>
            <span className={`text-xs ${r.today ? "text-win" : "text-muted"}`}>{r.today ? "✓ aujourd'hui" : r.streak > 0 ? "pas encore aujourd'hui" : ""}</span>
            <b className={`w-14 text-right tabular ${r.streak > 0 ? "text-gold" : "text-muted"}`}>{r.streak > 0 ? `🔥 ${r.streak}` : "—"}</b>
          </li>
        ))}
      </ol>
      {me && !me.today && <a href="/repertoire/seance" className="mt-2 inline-block text-sm font-semibold text-neon hover:underline">Faire ma séance du jour →</a>}
    </section>
  );
}
