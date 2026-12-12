-- Anti-triche v3 : signaux par position (MultiPV 2), file d'analyse sans Redis,
-- contrôle des gains avant retrait, empreintes de connexion pour l'intégrité des tournois.

-- ════════════════════════════════════════════════════════════════════════════
-- Signaux v3 par joueur et par partie (NULL pour les analyses antérieures)
-- ════════════════════════════════════════════════════════════════════════════
ALTER TABLE anticheat_player_stats
  ADD COLUMN critical_moves       INT,
  ADD COLUMN critical_found       INT,
  ADD COLUMN deep_moves           INT,
  ADD COLUMN deep_matched         INT,
  ADD COLUMN top2_matched         INT,
  ADD COLUMN blunders             INT,
  ADD COLUMN time_difficulty_corr DOUBLE PRECISION;

-- ════════════════════════════════════════════════════════════════════════════
-- File d'analyse dans PostgreSQL (mode « inprocess » : le serveur de jeu analyse lui-même,
-- sans Redis ni service séparé). Une ligne par (partie, profondeur demandée) ; 0 = automatique.
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE analysis_jobs (
  id              BIGSERIAL PRIMARY KEY,
  game_id         UUID NOT NULL,
  requested_depth INT  NOT NULL DEFAULT 0 CHECK (requested_depth >= 0),
  reason          TEXT NOT NULL CHECK (reason IN ('post_game', 'confirm', 'manual', 'clearance')),
  priority        INT  NOT NULL DEFAULT 10,          -- plus petit = plus urgent
  request         JSONB,                             -- absent pour une réanalyse : rechargée depuis la base
  status          TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts        INT  NOT NULL DEFAULT 0,
  last_error      TEXT,
  run_after       TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (game_id, requested_depth)
);
CREATE INDEX analysis_jobs_ready ON analysis_jobs (priority, created_at) WHERE status = 'queued';

-- ════════════════════════════════════════════════════════════════════════════
-- Empreintes de connexion (intégrité des tournois : multi-comptes, collusion).
-- Jamais l'adresse IP en clair : un condensat salé (HMAC côté serveur), conservé 90 jours.
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE session_fingerprints (
  user_id    TEXT NOT NULL REFERENCES users(id),
  kind       TEXT NOT NULL CHECK (kind IN ('ip', 'device')),
  hash       CHAR(64) NOT NULL,
  first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen  TIMESTAMPTZ NOT NULL DEFAULT now(),
  hits       INT NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, kind, hash)
);
CREATE INDEX session_fingerprints_hash ON session_fingerprints (kind, hash);

-- Alertes d'intégrité (multi-comptes, partie arrangée, sandbagging) : revue humaine.
CREATE TABLE integrity_alerts (
  id          BIGSERIAL PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('shared_fingerprint', 'soft_play', 'sandbagging', 'chip_dumping')),
  users       TEXT[] NOT NULL,
  game_ids    UUID[] NOT NULL DEFAULT '{}',
  tournament_id UUID,
  score       INT NOT NULL DEFAULT 0,
  details     JSONB NOT NULL DEFAULT '{}',
  dedupe_key  TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'confirmed')),
  reviewed_by TEXT,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX integrity_alerts_open ON integrity_alerts (created_at DESC) WHERE status = 'open';
