# Taozoom

Tableau de bord public de suivi de l'écosystème Bittensor.

## Source de l'application
- `src/index.html` : interface principale.
- `src/assets/css/taozoom.css` : styles.
- `src/assets/js/` : logique Subnets, santé, flux owners, Root Basket et métriques Taoswap.
- `src/vercel.json` : règles de proxy API vers le backend actuellement en service.

**Répertoire source à utiliser pour reconstruire le site : `src`.** Il contient directement `index.html`, `assets/` et `vercel.json`. Le dossier imbriqué `src/src/` est une ancienne copie redondante et ne doit pas être sélectionné comme racine de déploiement.

## Services et données
- `supabase/functions/` : cinq fonctions Edge actives sauvegardées.
- `supabase/migrations/` : migrations conservées pour le schéma et les collecteurs utilisés.
- `supabase/schema/` : inventaire du schéma, politiques, index, routines et tâches Cron.
- `supabase/backup/data/` : instantanés JSON des tables applicatives exportées.
- `docs/` : architecture, exploitation, inventaire et procédure de récupération.
- `.env.example` : noms des variables attendues avec valeurs fictives uniquement.

## Déploiement Vercel
Connecter le dépôt `dzidzi06/Taozoom` et définir **Root Directory = `src`**. Aucun build command n'est requis pour le frontend statique ; les rewrites API sont dans ce répertoire.

## Sécurité et limites
Aucune clé API réelle, clé service_role, valeur Supabase Vault ou jeton collector ne doit être commité. Les secrets doivent rester dans Vercel Environment Variables, Supabase Edge Function Secrets ou Supabase Vault.

Le dépôt conserve le code et une sauvegarde des données exportées. Il ne contient pas les valeurs des secrets, les sessions OAuth, les contenus binaires Storage ni les données détenues par les fournisseurs externes. Les instantanés JSON ne sont pas une réplication continue de la base.

## Test de reconstruction
Une Preview Vercel a été construite depuis la branche `main` de ce dépôt. La page, les assets CSS/JS, les routes API relayées et le proxy Taoswap ont répondu lors du test. La production n'a pas été modifiée.
