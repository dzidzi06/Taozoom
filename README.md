# Taozoom

Tableau de bord public de suivi de l'écosystème Bittensor.

## Contenu du dépôt

- `src/src/` : copie fidèle de l'arborescence frontend et Vercel observée dans le dernier déploiement.
- `src/src/assets/` : CSS et JavaScript de l'application (subnets, santé, flux owners, Root Basket et métriques Taoswap).
- `src/src/api/` : fonctions API Vercel (data, economics, health, taoswap-summary).
- `src/src/index.html` et `src/src/vercel.json` : page d'entrée et rewrites du déploiement.
- `src/` : première copie de sauvegarde lisible de l'application.
- `supabase/functions/` : code source des Edge Functions Supabase actuellement déployées, y compris les endpoints Discord retirés conservés pour historique (HTTP 410).
- `supabase/migrations/` : 13 migrations extraites de l'historique réel du projet.
- `supabase/schema/current-catalog.json` : inventaire du schéma, colonnes, contraintes, index, politiques RLS, extensions, migrations et cron jobs.
- `docs/` : architecture, exploitation et procédure de récupération.
- `.env.example` : noms des variables attendues avec valeurs fictives uniquement.

## Déploiement

Le projet Vercel existant s'appelle `taozoom`. Avant de relier le dépôt et déclencher un nouveau build, vérifier le **Root Directory** et sélectionner le dossier qui contient directement `index.html`, `assets/`, `api/` et `vercel.json`. Le chemin du déploiement source observé est `src/src/`; il est conservé tel quel dans le dépôt.

## Sécurité

Aucune clé API réelle, clé service_role, valeur Supabase Vault ou jeton collector ne doit être commité. Configurer les secrets dans Vercel Environment Variables, Supabase Edge Function Secrets ou Supabase Vault.

## Limites de cette sauvegarde

Le dépôt conserve le code et la configuration nécessaires à la reconstruction. Il ne contient pas les lignes de données de production, les valeurs des secrets, les sessions OAuth ni les données détenues par les fournisseurs externes. Le catalogue de schéma est un instantané de la structure au moment de l'export, pas un dump de données.
