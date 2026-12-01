# Taozoom — sauvegarde GitHub

État vérifié le 1 décembre 2026, branche `main`.

## Fichiers présents
- 16 fichiers dans le miroir source Vercel `src/src/`.
- 5 fonctions Edge Supabase conservées pour les services actifs.
- Migrations SQL nécessaires au schéma et aux collecteurs utilisés.
- 1 inventaire JSON du schéma actuel : 10 tables, colonnes, contraintes, index, politiques RLS, extensions et tâches cron.
- Documents d'architecture, déploiement et exploitation.
- Fichiers racine : README, .gitignore et .env.example.

## Éléments volontairement exclus
- Données métier et historiques complets des tables Supabase : ce sont des données de production, pas du code source.
- Valeurs des secrets Supabase, Vercel, Vault, Bittensor.ai et jetons d'API.
- Tokens OAuth, sessions et credentials de comptes tiers.
- Dépendances générées et caches de build.

## Contrôle
L'arbre GitHub `main` est relu après nettoyage. Les chemins source de l'application, les routes API Vercel, les fonctions Edge actives, les migrations conservées et l'inventaire du schéma sont présents.
