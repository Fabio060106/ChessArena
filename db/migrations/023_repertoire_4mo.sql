-- Le document de répertoire porte aussi les livres de « Mes livres » : un manuel de finales complet,
-- ses règles, ses exposés et la progression dépassent 1 Mo. Le serveur plafonne le JSON compact à 4 Mo
-- (REPERTOIRE_MAX_BYTES) ; la forme texte de jsonb ajoute des espaces, d'où une marge en base.
-- Données d'entraînement uniquement : aucun lien avec les soldes ni les parties à mise.
ALTER TABLE user_repertoire DROP CONSTRAINT IF EXISTS user_repertoire_data_check;
ALTER TABLE user_repertoire ADD CONSTRAINT user_repertoire_data_check CHECK (octet_length(data::text) <= 8388608);
