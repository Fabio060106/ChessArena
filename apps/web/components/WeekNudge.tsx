"use client";
import { useEffect, useState } from "react";
import { weekKey } from "../lib/week";

/**
 * Le lundi et le mardi : « Ton bilan de la semaine est prêt ». Une seule fois par semaine (disparaît dès que le
 * bilan est ouvert, ou d'un clic sur ×).
 */
export function WeekNudge({ className = "" }: { className?: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const now = new Date();
    if (now.getDay() !== 1 && now.getDay() !== 2) return;
    try {
      const k = weekKey(now);
      if (localStorage.getItem("ca.week.seen") !== k && localStorage.getItem("ca.week.nudge") !== k) setShow(true);
    } catch { /* rien */ }
  }, []);
  if (!show) return null;
  const close = () => { try { localStorage.setItem("ca.week.nudge", weekKey(new Date())); } catch { /* rien */ } setShow(false); };
  return (
    <div className={className}>
      <div className="panel flex items-center gap-3 border-neon/40 p-3">
        <span aria-hidden className="text-2xl">📊</span>
        <a href="/semaine" className="min-w-0 flex-1">
          <b className="block text-sm">Ton bilan de la semaine est prêt</b>
          <span className="block text-xs text-muted">Parties, Elo, jours d&apos;entraînement, et l&apos;ouverture qui t&apos;a coûté le plus.</span>
        </a>
        <a href="/semaine" className="neon-btn shrink-0 rounded-lg px-3 py-2 text-sm font-semibold">Voir</a>
        <button type="button" onClick={close} aria-label="Plus tard" className="shrink-0 px-1 text-lg leading-none text-muted hover:text-text">×</button>
      </div>
    </div>
  );
}
