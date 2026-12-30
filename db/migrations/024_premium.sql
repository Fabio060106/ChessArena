-- Premium : l'abonnement à l'entraînement, activé à la main par l'organisateur après un paiement
-- (virement, Lydia, espèces…). Chaque activation est une période de `pass_subscriptions` ; on garde
-- ce qui a été encaissé pour tenir le livre des recettes. Une activation retirée reste dans le livre.
ALTER TABLE pass_subscriptions
  ADD COLUMN amount_cents INTEGER CHECK (amount_cents IS NULL OR (amount_cents >= 0 AND amount_cents <= 10000000)),
  ADD COLUMN method       TEXT CHECK (method IS NULL OR method IN ('virement', 'lydia', 'wero', 'especes', 'carte', 'autre')),
  ADD COLUMN note         TEXT CHECK (note IS NULL OR length(note) <= 200),
  ADD COLUMN granted_by   TEXT,
  ADD COLUMN revoked_at   TIMESTAMPTZ;

-- Réglages du site modifiables depuis l'espace organisateur.
CREATE TABLE site_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- tant que l'organisateur ne l'active pas, l'entraînement reste ouvert à tous
INSERT INTO site_settings (key, value, updated_by) VALUES ('premium', '{"enforced": false}', 'migration:024');
