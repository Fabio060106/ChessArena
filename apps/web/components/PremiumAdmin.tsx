"use client";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { PAY_METHODS, PLANS, euros, untilLabel } from "../lib/premium";

interface BookRow {
  id: string; userId: string; source: "beta_trial" | "paid" | "gift"; startsAt: string; endsAt: string; createdAt: string;
  amountCents: number | null; method: string | null; note: string | null; grantedBy: string | null; revokedAt: string | null;
}
interface Member { userId: string; endsAt: string; source: string }
interface Data { enforced: boolean; members: Member[]; book: BookRow[] }

const input = "w-full min-w-0 rounded-lg border border-line bg-surface-2 px-3 py-2 text-text outline-none focus:border-neon/60";
const call = (action: string, extra: Record<string, unknown> = {}) =>
  fetch("/api/organizer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...extra }) });
const SOURCE: Record<string, string> = { paid: "payé", gift: "offert", beta_trial: "essai" };
const METHOD = Object.fromEntries(PAY_METHODS) as Record<string, string>;
const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR");
const durationLabel = (r: BookRow) => {
  const d = Math.round((Date.parse(r.endsAt) - Date.parse(r.startsAt)) / 86_400_000);
  return d >= 360 ? `${Math.round(d / 365)} an${d >= 720 ? "s" : ""}` : d >= 28 ? `${Math.round(d / 30.4)} mois` : `${d} j`;
};

/** Le livre des recettes en CSV (séparateur « ; », lisible par Excel en français). */
function toCsv(rows: BookRow[]): string {
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = ["Date", "Client (pseudo)", "Nature", "Montant (€)", "Moyen de paiement", "Durée", "Note", "Retiré le"];
  const lines = rows.filter((r) => r.source === "paid").map((r) => [
    day(r.createdAt), r.userId, "Abonnement Premium", r.amountCents === null ? "" : (r.amountCents / 100).toFixed(2).replace(".", ","),
    r.method ? METHOD[r.method] ?? r.method : "", durationLabel(r), r.note ?? "", r.revokedAt ? day(r.revokedAt) : "",
  ].map((x) => esc(String(x))).join(";"));
  return "\ufeff" + [head.join(";"), ...lines].join("\n");
}

/**
 * Premium dans l'espace organisateur : activer un compte après un paiement (Lydia, virement…), voir qui est abonné
 * et jusqu'à quand, le livre des recettes (export CSV), et l'interrupteur « faire payer l'entraînement ».
 */
export function PremiumAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await call("premium").catch(() => null);
    if (r?.ok) { setData((await r.json()) as Data); setErr(null); } else setErr("Impossible de charger Premium (le serveur se réveille peut-être : réessaie dans une minute).");
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <section className="panel flex flex-col gap-4 border-gold/40 p-4" aria-label="Premium">
      <div>
        <h2 className="font-semibold text-gold">⭐ Premium</h2>
        <p className="mt-1 text-sm text-muted">Quand quelqu&apos;un t&apos;a payé, active son compte ici. Chaque activation s&apos;ajoute au livre des recettes.</p>
      </div>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      {data && <>
        <Gate enforced={data.enforced} onDone={load} />
        <Grant onDone={load} />
        <Members members={data.members} onDone={load} />
        <Book rows={data.book} />
      </>}
      {!data && !err && <p className="text-sm text-muted">Chargement…</p>}
    </section>
  );
}

function Gate({ enforced, onDone }: { enforced: boolean; onDone: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const toggle = async () => { setBusy(true); await call("premium-gate", { enforced: !enforced }).catch(() => null); setBusy(false); setConfirm(false); await onDone(); };
  return (
    <div className={`rounded-lg border p-3 ${enforced ? "border-gold/50 bg-gold/5" : "border-line"}`}>
      <p className="text-sm"><b>{enforced ? "🔒 L'entraînement est réservé à Premium." : "🔓 L'entraînement est ouvert à tous (bêta)."}</b></p>
      <p className="mt-1 text-xs text-muted">
        {enforced
          ? "Seuls les comptes Premium (payé, offert ou essai) et les organisateurs ouvrent Mes livres, Mes ouvertures, Mes erreurs et le Sparring. Jouer reste gratuit."
          : "Personne ne paie pour l'instant. Active le verrou le jour où tu commences à vendre : les autres verront alors la page des tarifs et l'essai gratuit."}
      </p>
      {!confirm ? (
        <button type="button" onClick={() => setConfirm(true)} className="mt-2 rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:bg-surface-2">
          {enforced ? "Rouvrir l'entraînement à tous" : "Réserver l'entraînement à Premium"}
        </button>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span>{enforced ? "Tout le monde retrouvera l'accès. Confirmer ?" : "Les comptes non Premium perdront l'accès à l'entraînement. Confirmer ?"}</span>
          <button type="button" disabled={busy} onClick={() => void toggle()} className="neon-btn rounded-lg px-3 py-1.5 font-semibold disabled:opacity-60">Oui</button>
          <button type="button" onClick={() => setConfirm(false)} className="rounded-lg px-3 py-1.5 text-muted hover:text-text">Annuler</button>
        </div>
      )}
    </div>
  );
}

function Grant({ onDone }: { onDone: () => Promise<void> }) {
  const [target, setTarget] = useState("");
  const [plan, setPlan] = useState(PLANS[0].id);
  const [gift, setGift] = useState(false);
  const [amount, setAmount] = useState((PLANS[0].cents / 100).toFixed(2).replace(".", ","));
  const [method, setMethod] = useState("lydia");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  const p = PLANS.find((x) => x.id === plan) ?? PLANS[0];
  const pick = (id: string) => { setPlan(id); const q = PLANS.find((x) => x.id === id); if (q) setAmount((q.cents / 100).toFixed(2).replace(".", ",")); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cents = Math.round(Number(amount.replace(",", ".").replace(/\s/g, "")) * 100);
    if (!gift && !(cents >= 0 && cents <= 10_000_000)) { setRes({ ok: false, text: "Montant illisible : écris par exemple 9,99." }); return; }
    setBusy(true); setRes(null);
    const r = await call("premium-grant", { target: target.trim(), days: p.days, source: gift ? "gift" : "paid", amountCents: gift ? null : cents, method: gift ? "" : method, note: note.trim() || p.label }).catch(() => null);
    const d = (await r?.json().catch(() => ({}))) as { userId?: string; endsAt?: string; error?: string } | undefined;
    setBusy(false);
    if (r?.ok && d?.userId) {
      setRes({ ok: true, text: `${d.userId} est Premium jusqu'au ${untilLabel(d.endsAt ?? null)}.` });
      setTarget(""); setNote("");
      await onDone();
    } else setRes({ ok: false, text: d?.error === "UNKNOWN_PLAYER" ? "Ce pseudo n'existe pas." : "Impossible d'activer (serveur indisponible ?)." });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <p className="text-sm font-semibold">Activer un compte</p>
      <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="pseudo du joueur" required maxLength={24} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" className={input} aria-label="Pseudo" />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Formule">
        {PLANS.map((x) => (
          <button key={x.id} type="button" aria-pressed={plan === x.id} onClick={() => pick(x.id)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${plan === x.id ? "border-gold/60 bg-gold/10 text-gold" : "border-line text-muted hover:text-text"}`}>
            {x.label} · {euros(x.cents)}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={gift} onChange={(e) => setGift(e.target.checked)} /> Offert (pas de paiement : ami, testeur…)</label>
      {!gift && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-muted">Montant encaissé (€)
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className={`${input} mt-1`} />
          </label>
          <label className="text-xs text-muted">Payé par
            <select value={method} onChange={(e) => setMethod(e.target.value)} className={`${input} mt-1`}>
              {PAY_METHODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
      )}
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={`note (facultatif) : ${p.label}`} maxLength={200} className={input} aria-label="Note" />
      <button type="submit" disabled={busy} className="neon-btn self-start rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60">{busy ? "Activation…" : `Activer ${p.label.toLowerCase()}`}</button>
      <p className="text-xs text-muted">Si le compte est déjà Premium, la nouvelle période commence à la fin de l&apos;actuelle : rien n&apos;est perdu.</p>
      {res && <p role={res.ok ? "status" : "alert"} className={`text-sm ${res.ok ? "text-win" : "text-danger"}`}>{res.text}</p>}
    </form>
  );
}

function Members({ members, onDone }: { members: Member[]; onDone: () => Promise<void> }) {
  const [ask, setAsk] = useState<string | null>(null);
  const revoke = async (u: string) => { await call("premium-revoke", { target: u }).catch(() => null); setAsk(null); await onDone(); };
  return (
    <div>
      <p className="text-sm font-semibold">Abonnés ({members.length})</p>
      {members.length === 0 ? <p className="mt-1 text-sm text-muted">Personne pour l&apos;instant.</p> : (
        <ul className="mt-1 flex flex-col divide-y divide-line">
          {members.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <b className="min-w-0 flex-1 truncate">{m.userId}</b>
              <span className="text-xs text-muted">{SOURCE[m.source] ?? m.source} · jusqu&apos;au {day(m.endsAt)}</span>
              {ask === m.userId ? (
                <span className="flex items-center gap-1">
                  <button type="button" onClick={() => void revoke(m.userId)} className="rounded-md bg-danger/15 px-2 py-1 text-xs font-semibold text-danger">Retirer l&apos;accès</button>
                  <button type="button" onClick={() => setAsk(null)} className="px-2 py-1 text-xs text-muted">Annuler</button>
                </span>
              ) : (
                <button type="button" onClick={() => setAsk(m.userId)} className="rounded-md px-2 py-1 text-xs text-muted hover:text-danger">Retirer</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Book({ rows }: { rows: BookRow[] }) {
  const paid = useMemo(() => rows.filter((r) => r.source === "paid"), [rows]);
  const year = new Date().getFullYear();
  const total = paid.filter((r) => !r.revokedAt && new Date(r.createdAt).getFullYear() === year).reduce((a, r) => a + (r.amountCents ?? 0), 0);
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
    setHref(url);
    return () => URL.revokeObjectURL(url);
  }, [rows]);
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">Livre des recettes</p>
        <p className="text-sm">Encaissé en {year} : <b className="text-gold">{euros(total)}</b></p>
      </div>
      {paid.length === 0 ? <p className="mt-1 text-sm text-muted">Aucun paiement enregistré.</p> : (
        <div className="mt-1 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs text-muted"><tr><th className="py-1 pr-2 font-normal">Date</th><th className="pr-2 font-normal">Pseudo</th><th className="pr-2 font-normal">Durée</th><th className="pr-2 text-right font-normal">Montant</th><th className="pr-2 font-normal">Moyen</th><th className="font-normal">Note</th></tr></thead>
            <tbody className="divide-y divide-line">
              {paid.slice(0, 50).map((r) => (
                <tr key={r.id} className={r.revokedAt ? "text-muted line-through" : ""}>
                  <td className="py-1.5 pr-2 tabular-nums">{day(r.createdAt)}</td>
                  <td className="pr-2">{r.userId}</td>
                  <td className="pr-2">{durationLabel(r)}</td>
                  <td className="pr-2 text-right tabular-nums">{r.amountCents === null ? "—" : euros(r.amountCents)}</td>
                  <td className="pr-2">{r.method ? METHOD[r.method] ?? r.method : "—"}</td>
                  <td className="max-w-[16ch] truncate">{r.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {href && paid.length > 0 && <a href={href} download={`livre-des-recettes-chessaurum-${year}.csv`} className="mt-2 inline-block text-sm font-semibold text-neon hover:underline">Télécharger le livre (CSV, pour ta compta)</a>}
    </div>
  );
}
