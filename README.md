# Taozoom

Tableau de bord public de suivi de l'écosystème Bittensor.

## Source de l'application
- `src/index.html` : interface principale.
- `src/assets/css/taozoom.css` : styles.
- `src/assets/js/` : logique Subnets, santé, flux owners, Root Basket et métriques Taoswap.
- `src/vercel.json` : proxy des routes API vers le backend actuellement en service.
- `src/vercel.json` : règles de proxy API.

**Répertoire source à utiliser pour reconstruire le site : `src`.** Il contient directement `index.html`, `assets/`, `api/` et `vercel.json`. Le dossier imbriqué `src/src/` est une ancienne copie redondante et ne doit pas être sélectionné comme racine de déploiement.

## Services et données
- `supabase/functions/` : cinq fonctions Edge actives sauvegardées.
- `supabase/migrations/` : migrations conservées pour le schéma et les collecteurs utilisés.
- `supabase/schema/` : inventaire du schéma, politiques, index, routines et tâches Cron.
- `supabase/backup/data/` : instantanés JSON des tables applicatives exportées.
- `docs/` : architecture, exploitation, inventaire et procédure de récupération.
- `.env.example` : noms des variables attendues avec valeurs fictives uniquement.

## Déploiement Vercel
Connecter le dépôt `dzidzi06/Taozoom` et définir **Root Directory = `src`**. Aucun build command n'est requis pour le frontend statique ; les routes API et les rewrites sont dans ce répertoire.

## Sécurité et limites
Aucune clé API réelle, clé service_role, valeur Supabase Vault ou jeton collector ne doit être commité. Les secrets doivent rester dans Vercel Environment Variables, Supabase Edge Function Secrets ou Supabase Vault.

Le dépôt conserve le code et une sauvegarde des données exportées. Il ne contient pas les valeurs des secrets, les sessions OAuth, les contenus binaires Storage ni les données détenues par les fournisseurs externes. Les instantanés JSON ne sont pas une réplication continue de la base.