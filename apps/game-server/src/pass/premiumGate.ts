import type pg from "pg";

/**
 * L'interrupteur « faire payer l'entraînement ». Coupé : tout le monde a accès à l'entraînement (bêta).
 * Activé : seuls les comptes Premium (payé, offert ou essai en cours) et les organisateurs y ont accès.
 * Source de vérité : `site_settings.premium` ; lu au plus toutes les 30 s.
 */
export interface PremiumGate {
  enforced(): Promise<boolean>;
  set(enforced: boolean, by: string): Promise<void>;
}

export class PgPremiumGate implements PremiumGate {
  private cache: { at: number; v: boolean } | null = null;
  constructor(private readonly pool: pg.Pool) {}

  async enforced(): Promise<boolean> {
    if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache.v;
    try {
      const r = await this.pool.query<{ value: { enforced?: unknown } }>("SELECT value FROM site_settings WHERE key = 'premium'");
      const v = r.rows[0]?.value?.enforced === true;
      this.cache = { at: Date.now(), v };
      return v;
    } catch {
      // base pas encore migrée : on reste ouvert, comme avant
      return false;
    }
  }

  async set(enforced: boolean, by: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO site_settings (key, value, updated_by, updated_at) VALUES ('premium', $1, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [JSON.stringify({ enforced }), by],
    );
    this.cache = { at: Date.now(), v: enforced };
  }
}

export class InMemoryPremiumGate implements PremiumGate {
  constructor(private v = false) {}
  async enforced() { return this.v; }
  async set(enforced: boolean, _by?: string) { this.v = enforced; }
}
