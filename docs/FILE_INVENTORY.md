# Taozoom — sauvegarde GitHub

État vérifié le 1 décembre 2026, branche `main`.

## Fichiers présents
- Frontend complet dans `src/` : page d'entrée, CSS et scripts JavaScript.
- 4 routes API Vercel dans `src/api/`.
- 5 fonctions Edge Supabase conservées pour les services actifs.
- Migrations SQL nécessaires au schéma et aux collecteurs utilisés.
- Inventaire JSON du schéma actuel : tables, colonnes, contraintes, index, politiques RLS, extensions et tâches Cron.
- Instantanés JSON des tables applicatives exportées dans `supabase/backup/data/`.
- Documents d'architecture, déploiement, exploitation et état de sauvegarde.
- Fichiers racine : README, .gitignore et .env.example.

Les 10 fichiers frontend publiés (HTML, CSS et 8 scripts JavaScript) ont été comparés au dernier aperçu Vercel vérifié : contenus identiques.

## Répertoire de déploiement
Utiliser `src/` comme Root Directory Vercel. Le sous-dossier `src/src/` est une copie redondante d'un ancien export et n'est pas la source de déploiement.

## Éléments volontairement exclus
- Valeurs des secrets Supabase, Vercel, Vault, Bittensor.ai et jetons d'API.
- Tokens OAuth, sessions et credentials de comptes tiers.
- Dépendances générées et caches de build.

## Contrôle
L'arbre GitHub `main` a été relu. Les chemins source de l'application, les routes API Vercel, les fonctions Edge actives, les migrations conservées, les instantanés de données et l'inventaire du schéma sont présents.

## Complément d'export
Les deltas récents de `taozoom_health_history` (575 lignes) et `taozoom_collector_runs` (31 lignes), ainsi que le curseur public de rotation, sont dans `supabase/backup/data/`. Voir `supabase/backup/manifest.json`.


## Reconstruction Preview
- Dernier commit testé : `6d157c1d4e6491ab886af9ff9214c636e983a376`.
- Preview : https://taozoom-9hf15kd7t-belgasmiramzi-1400.vercel.app/ (READY).
- Contrôles effectués : page HTML, CSS, JS, `/api/data`, `/api/health`, `/api/economics`, `/api/taoswap-summary`, `/taoswap-api/network-metrics/`.
- Root Directory Vercel : `src`.
- Backend `/api/*` encore relayé vers le déploiement backend existant ; son code source complet reste à récupérer pour une reconstruction totalement autonome.
- Arborescence GitHub vérifiée : 100 fichiers, aucun chemin Discord, aucun fichier actif sous `src/api/`.
