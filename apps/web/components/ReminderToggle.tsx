"use client";
import { useEffect, useState } from "react";
import type { RepertoireDoc } from "../lib/repertoire";
import { saveRepertoire } from "../lib/repertoireSync";
import { deviceSubId, reminderSupport, subscribeReminder, unsubscribeReminder } from "../lib/reminderClient";
import { IosInstallHelp } from "./InstallApp";

/**
 * Rappel du soir : une notification vers 19 h si tu ne t'es pas encore entraîné aujourd'hui (« ta série de 6 jours
 * est en jeu »). Un abonnement par appareil ; on l'active ou le coupe ici.
 */
export function ReminderToggle({ doc, onSaved }: { doc: RepertoireDoc; onSaved: (d: RepertoireDoc) => void }) {
  const [device, setDevice] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [iosHelp, setIosHelp] = useState(false);
  useEffect(() => { void deviceSubId().then(setDevice); }, []);
  const on = !!doc.reminder?.on && !!device && !!doc.reminder.subs[device];
  const toggle = async () => {
    setBusy(true); setMsg(null);
    try {
      if (!on) {
        const r = await subscribeReminder();
        if ("error" in r) { if (reminderSupport() === "ios-install") { setIosHelp(true); return; } setMsg({ ok: false, text: r.error }); return; }
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";
        const next: RepertoireDoc = { ...doc, reminder: { on: true, tz, subs: { ...(doc.reminder?.subs ?? {}), [r.id]: r.sub } } };
        const s = await saveRepertoire(next, doc);
        if (!s.ok) { setMsg({ ok: false, text: "Enregistrement impossible pour l'instant, réessaie." }); return; }
        setDevice(r.id); onSaved(s.saved);
        setMsg({ ok: true, text: "Rappel activé : une notification vers 19 h les jours où tu ne t'es pas encore entraîné." });
      } else {
        const id = (await unsubscribeReminder()) ?? device!;
        const { [id]: _gone, ...subs } = doc.reminder?.subs ?? {};
        const next: RepertoireDoc = { ...doc, reminder: { on: Object.keys(subs).length > 0 && !!doc.reminder?.on, tz: doc.reminder?.tz ?? "Europe/Paris", subs } };
        const s = await saveRepertoire(next, doc);
        if (s.ok) onSaved(s.saved);
        setDevice(null);
        setMsg({ ok: true, text: "Rappel coupé sur cet appareil." });
      }
    } finally { setBusy(false); }
  };
  if (device === undefined) return null;
  return (
    <span className="relative inline-flex items-center">
      <button type="button" disabled={busy} onClick={() => void toggle()} aria-pressed={on} title={on ? "Couper le rappel du soir sur cet appareil" : "Recevoir une notification le soir si tu ne t'es pas encore entraîné"}
        className={`rounded-full px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${on ? "bg-neon/15 text-neon ring-1 ring-neon/50" : "text-muted ring-1 ring-line hover:text-text"}`}>
        {on ? "🔔 Rappel du soir" : "🔕 Me rappeler le soir"}
      </button>
      {iosHelp && <IosInstallHelp onClose={() => setIosHelp(false)} />}
      {msg && <span role="status" className={`absolute right-0 top-full z-20 mt-1 w-64 rounded-lg border p-2 text-xs shadow-xl ${msg.ok ? "border-win/40 bg-surface text-text" : "border-danger/40 bg-surface text-text"}`}>{msg.text} <button type="button" onClick={() => setMsg(null)} className="ml-1 text-muted">✕</button></span>}
    </span>
  );
}
