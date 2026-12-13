# Anti-triche ChessAurum — fonctionnement, mesures, limites

Mise à jour : 13 décembre 2026. Règles : `2026.10-v2` (triche flagrante) et `2026.12-v3` (tricheur partiel).

## 1. Ce que fait le système

| Étape | Où | Ce qui se passe |
|---|---|---|
| Fin de partie | serveur de jeu | La partie entre dans une file PostgreSQL (`analysis_jobs`) : elle n'est jamais perdue, même si le serveur redémarre ou s'endort. |
| Analyse | serveur de jeu (`ANALYSIS_MODE=inprocess`) ou service séparé | Stockfish, profondeur 14, deux meilleurs coups par position (MultiPV 2), à basse priorité : les parties en cours passent toujours avant. |
| Classement des coups | `services/analysis/src/metrics.ts` | **ordinaire** (plusieurs bons coups ou coup évident), **critique** (un seul coup tient, écart ≥ 1,5 pion, position encore disputée), **profond** (le moteur ne le trouve qu'en cherchant loin, et il se détache du 2e coup). |
| Règle v2 | `rules.ts` | Jeu quasi parfait sur 3 parties (ACPL < 10, coïncidence ≥ 80 %, Elo < 2000) → confirmation en profondeur 18 → gel des retraits. |
| Règle v3 | `rulesV3.ts` | Sur les 20 dernières parties : **discordance** (trop fort sur les coups critiques ou profonds pour son niveau sur les coups ordinaires) et **plafond** (au-dessus des meilleurs joueurs honnêtes observés, sous 2000 Elo). z ≥ 3 → dossier en surveillance ; z ≥ 4,5 sur au moins 60 coups → gel des retraits. |
| Intégrité | `fairplay/integrity.ts` | Même connexion ou même appareil dans un tournoi payant (empreintes HMAC, jamais l'IP en clair, 90 jours) ; nulle éclair, abandon précoce, abandon dans une position non perdue ; chute d'Elo à coups de défaites expédiées. |
| Retraits | `settlement/withdrawals.ts` + `fairplay/clearance.ts` | Un retrait part seulement si toutes les parties en argent réel du joueur sont analysées et qu'aucun dossier ni alerte n'est ouvert. Vue publique identique (« en cours de traitement »). |
| Décision | `/admin/anticheat` | Toujours humaine, avec motif écrit. « Triche » : bannissement, confiscation, remboursement des adversaires lésés. |
| Démarrage | `config.ts` | L'argent réel est refusé si aucun analyseur ne tourne. |

## 2. Banc d'essai

Faute de vraies parties de tricheurs, le système a été mesuré sur des parties simulées puis analysées exactement comme en production :

- **joueurs honnêtes** : réseaux Maia 1100 à 1900 (entraînés sur des parties humaines), Maia 1900 avec une petite recherche (niveau expert), réseau Leela joué à l'intuition (deux variantes, très fort joueur) ;
- **témoin humain réel** : les 13 parties du championnat du monde 2026 (Gukesh, Sindarov) ;
- **tricheurs** : même profil, mais Stockfish sur 10 % des coups, 25 % des coups, seulement dans les positions piégeuses (« tricheur malin »), ou sur tous les coups.

190 parties et près de 16 000 positions analysées (380 joueurs-parties). Outils : `services/analysis/scripts/simulate.ts` et `analyse-pgns.ts`.

## 3. Résultats (fenêtre de 20 parties)

| Joueurs | Mis en surveillance | Retraits gelés |
|---|---|---|
| Honnêtes 1100 à 1900, expert, très fort, champions du monde | 0 % | 0 % |
| Honnête atypique (très fort à l'intuition, inégal ailleurs) | 1 % | 0 % |
| Moteur sur tous les coups (1100 à 1900) | 99 à 100 % | 75 à 91 % |
| Moteur sur 10 à 25 % des coups | 0 à 14 % | 0 % |
| Moteur seulement dans les positions piégeuses | 0 à 2 % | 0 % |

Lecture : **aucun faux positif** mesuré, et le tricheur qui joue le moteur partout est attrapé presque à coup sûr. Le tricheur **partiel** reste sous le bruit : la marge qui protège les joueurs honnêtes atypiques (un joueur peut être meilleur dans les moments critiques sans tricher) le protège aussi.

## 4. Limites connues et prochaines étapes

1. **Calibration sur de vraies parties.** Les joueurs simulés ne sont pas des humains. Le script `calibrate.ts` sait lire la base ouverte de Lichess (des millions de parties avec pendules) : il faut autoriser `database.lichess.org` dans les réglages réseau. Les marges entre joueurs (τ) pourront alors baisser, et la détection du tricheur partiel augmentera.
2. **Le temps de réflexion** n'est pas encore utilisé par la v3 (pas de pendule dans les simulations) : il est affiché dans les dossiers (corrélation temps / difficulté).
3. **Moteur natif.** Le banc d'essai a tourné avec Stockfish compilé en WebAssembly. Le lancement du binaire officiel a été bloqué par une vérification de sécurité automatique de cet environnement : à refaire si tu le demandes, pour aller 5 à 8 fois plus vite.
4. **Production** : l'analyse intégrée demande un serveur qui ne dort pas (Render Starter, ~7 $/mois). Variables : `ANALYSIS_MODE=inprocess`, `ANALYSIS_DEPTH=14` (défaut), `ANALYSIS_PLAY=1` (analyser aussi les parties en jetons, défaut). Migrations 021 et 022 (`MIGRATE_ON_START=1`).
