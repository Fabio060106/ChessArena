-- Bases d'ouvertures créées par le joueur dans l'outil (ses répertoires importés de ChessBase, Lichess…), document JSON.
-- Données d'entraînement uniquement : aucun lien avec les soldes ni les parties à mise.
CREATE TABLE IF NOT EXISTS user_bases (
  user_id    TEXT PRIMARY KEY REFERENCES users(id),
  data       JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (octet_length(data::text) <= 4194304)
);
