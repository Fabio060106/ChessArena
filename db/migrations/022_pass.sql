-- Pass ChessAurum : abonnement mensuel (commission réduite sur les tournois payants,
-- freerolls réservés, entraînement complet). Une ligne par période d'abonnement.
CREATE TABLE pass_subscriptions (
  id         BIGSERIAL PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  source     TEXT NOT NULL CHECK (source IN ('beta_trial', 'paid', 'gift')),
  starts_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at    TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX pass_subscriptions_user ON pass_subscriptions (user_id, ends_at DESC);
-- un seul essai gratuit par joueur
CREATE UNIQUE INDEX pass_subscriptions_one_trial ON pass_subscriptions (user_id) WHERE source = 'beta_trial';
