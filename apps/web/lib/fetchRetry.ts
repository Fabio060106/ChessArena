// Le serveur de jeu gratuit s'endort : la première requête peut échouer ou mettre près d'une minute.
// On réessaie au lieu de croire que le joueur n'a rien (et surtout au lieu d'écraser ses données par du vide).

const DELAYS = [2_000, 5_000, 10_000, 15_000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const retryable = (status: number) => status === 0 || status === 408 || status === 429 || status >= 500;

/** GET JSON avec nouvelles tentatives ; `onWait` est appelé quand on attend le réveil du serveur. */
export async function getJson<T>(url: string, onWait?: (attempt: number) => void): Promise<{ ok: true; data: T } | { ok: false; status: number }> {
  for (let i = 0; ; i++) {
    let status = 0;
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (r.ok) return { ok: true, data: (await r.json()) as T };
      status = r.status;
    } catch { /* réseau */ }
    if (!retryable(status) || i >= DELAYS.length) return { ok: false, status };
    onWait?.(i + 1);
    await sleep(DELAYS[i]!);
  }
}

/** PUT JSON avec nouvelles tentatives ; rend vrai si c'est enregistré. */
export async function putJson(url: string, data: unknown, onWait?: (attempt: number) => void): Promise<{ ok: boolean; status: number }> {
  const body = JSON.stringify({ data });
  for (let i = 0; ; i++) {
    let status = 0;
    try {
      const r = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body, keepalive: body.length < 60_000 });
      if (r.ok) return { ok: true, status: r.status };
      status = r.status;
    } catch { /* réseau */ }
    if (!retryable(status) || i >= DELAYS.length) return { ok: false, status };
    onWait?.(i + 1);
    await sleep(DELAYS[i]!);
  }
}
