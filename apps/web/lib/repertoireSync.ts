import { getJson, putJson } from "./fetchRetry";
import { asDoc, mergeDocs, type RepertoireDoc } from "./repertoire";

/**
 * Enregistre ta progression sans écraser ce qui a été fait ailleurs entre-temps (autre onglet, téléphone) : on relit
 * la version du serveur, on fusionne, puis on enregistre. `base` : la dernière version que cet appareil savait
 * enregistrée. Rend la version enregistrée (à garder comme nouvelle base).
 */
export async function saveRepertoire(snap: RepertoireDoc, base: RepertoireDoc | null): Promise<{ ok: true; saved: RepertoireDoc } | { ok: false; status: number }> {
  const r = await getJson<{ data: unknown }>("/api/repertoire");
  const merged = r.ok ? mergeDocs(snap, asDoc(r.data.data), base) : snap;
  const p = await putJson("/api/repertoire", merged);
  return p.ok ? { ok: true, saved: merged } : { ok: false, status: p.status };
}

/** Après un enregistrement : la version courante (peut-être modifiée pendant l'envoi) avec ce qui venait d'ailleurs. */
export function afterSave(cur: RepertoireDoc | null, snap: RepertoireDoc, saved: RepertoireDoc): RepertoireDoc | null {
  if (!cur || saved === snap) return cur;
  return cur === snap ? saved : mergeDocs(cur, saved, snap);
}

/** Un exercice sans fiche à réviser (Vision…) compte quand même dans ta série : on ajoute le jour, sans rien d'autre. */
export async function markTrainingDay(now = new Date()): Promise<void> {
  const { addDay, dayOf } = await import("./repertoire");
  const r = await getJson<{ data: unknown }>("/api/repertoire");
  if (!r.ok) return;
  const base = asDoc(r.data.data);
  if (base.days?.includes(dayOf(now))) return;
  await saveRepertoire({ ...base, days: addDay(base.days, now) }, base);
}
