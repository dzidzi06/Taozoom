# Taozoom

Tableau de bord public de suivi de l'écosystème Bittensor.

## Contenu du dépôt
- `src/src/` : copie fidèle de l'arborescence frontend et Vercel observée dans le dernier déploiement.
- `src/src/assets/` : CSS et JavaScript de l'application (subnets, santé, flux owners, Root Basket et métriques Taoswap).
- `src/src/api/` : fonctions API Vercel (data, economics, health, taoswap-summary).
- `src/src/index.html` et `src/src/vercel.json` : page d'entrée et rewrites du déploiement.
- `src/` : première copie de sauvegarde lisible de l'application.
- `supabase/functions/` : fonctions Edge actives du projet.
- `supabase/migrations/` : migrations conservées pour le schéma et les collecteurs actuellement utilisés.
- `supabase/schema/current-catalog.json` : inventaire du schéma, colonnes, contraintes, index, politiques RLS, extensions, migrations et cron jobs.
- `docs/` : architecture, exploitation, inventaire et procédure de récupération.
- `.env.example` : noms des variables attendues avec valeurs fictives uniquement.

## Déploiement
Le projet Vercel existant s'appelle `taozoom`. Le dossier qui contient directement `index.html`, `assets/`, `api/` et `vercel.json` est le répertoire racine à utiliser pour le déploiement.

## Sécurité
Aucune clé API réelle, clé service_role, valeur Supabase Vault ou jeton collector ne doit être commité. Configurer les secrets dans Vercel Environment Variables, Supabase Edge Function Secrets ou Supabase Vault.

## Limites de cette sauvegarde
Le dépôt conserve le code et la configuration nécessaires à la reconstruction. Il ne contient pas les lignes de données de production, les valeurs des secrets, les sessions OAuth ni les données détenues par les fournisseurs externes. Le catalogue de schéma est un instantané de la structure au moment de l'export, pas un dump de données.
