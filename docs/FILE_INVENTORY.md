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


## Backend recovery preview
- Branch: `backend-recovery`.
- Tested commit: `2f55eba8deae14d05b8c997a292b764f8cc6f37d`.
- Preview READY: https://taozoom-1wxmivz55-belgasmiramzi-1400.vercel.app/.
- Active Node routes are present under `src/api/` (repository path, inside Vercel Root Directory `src`): `data.js`, `health.js`, `taoswap-summary.js`, `economics.js`.
- The first three handlers are local source. `economics.js` remains a compatibility proxy to the older `taozoom-eh16rmn1p-belgasmiramzi-1400.vercel.app` deployment.
- `src/vercel.json` no longer rewrites `/api/*` to the production backend.
- Build status READY; live HTTP endpoint tests still pending. Production remains untouched.
