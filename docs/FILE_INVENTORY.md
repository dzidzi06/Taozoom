# Taozoom — sauvegarde GitHub

État vérifié le 1 décembre 2026, branche `main`.

## Fichiers présents
- 16 fichiers dans le miroir source Vercel `src/src/` (12 fichiers d'interface / assets et 4 handlers API).
- 8 Edge Functions Supabase (dont 3 endpoints Discord retirés conservés pour historique).
- 13 migrations SQL provenant de l'historique réel du projet.
- 1 inventaire JSON du schéma actuel : 10 tables, colonnes, contraintes, index, politiques RLS, extensions, migrations et 2 tâches cron.
- 3 documents d'architecture, déploiement et exploitation.
- Fichiers racine : README, .gitignore et .env.example.

Le dépôt contient 62 fichiers après ajout de ce document.

## Éléments volontairement exclus
- Données métier et historiques complets des tables Supabase : ce sont des données de production, pas du code source.
- Valeurs des secrets Supabase, Vercel, Vault, Bittensor.ai et jetons d'API.
- Tokens OAuth, sessions et credentials de comptes tiers.
- Dépendances générées et caches de build.

## Contrôle
L'arbre GitHub `main` a été relu via l'API GitHub. Les chemins source de l'application, les 4 routes API Vercel, les 8 Edge Functions, les 13 migrations et l'inventaire du schéma sont présents.
