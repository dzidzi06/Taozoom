# Taozoom

**Guide de référence pour reconstruire le site : [docs/REBUILD_FROM_GITHUB.md](docs/REBUILD_FROM_GITHUB.md).** Il précise l'état réel du code, de Supabase, des fonctions Edge, des migrations, des secrets et des sauvegardes.

Tableau de bord public de suivi de l'écosystème Bittensor.

## Source de l'application
- `src/index.html` : interface principale.
- `src/assets/css/taozoom.css` : styles.
- `src/assets/js/` : logique Subnets, santé, flux owners, Root Basket, métriques Taoswap et Revenue.
- `src/vercel.json` : règles de proxy API vers le backend actuellement en service.

**Répertoire source à utiliser pour reconstruire le site : `src`.** Il contient directement `index.html`, `assets/` et `vercel.json`. Le dossier imbriqué `src/src/` est une ancienne copie redondante et ne doit pas être sélectionné comme racine de déploiement.

## Module Revenue
L'onglet Revenue distingue owner cut, dividendes validators, TAO recyclé par inscriptions, achats owner via pool, buybacks par burn, émissions miners et flux nets des pools. Il propose les périodes 1 J, 7 J, 30 J, 90 J et 1 AN, avec agrégation de journées UTC clôturées, indication de couverture et cache de quatre heures.

Les émissions ne sont pas assimilées au chiffre d'affaires commercial. Les données non publiées ou insuffisamment couvertes restent explicitement indisponibles. Voir [la documentation détaillée du module Revenue](docs/REVENUE_MODULE.md).

## Services et données
- `supabase/functions/` : fonctions Edge utilisées par l'application.
- `supabase/migrations/` : migrations conservées pour le schéma et les collecteurs utilisés.
- `supabase/schema/` : inventaire du schéma, politiques, index, routines et tâches Cron.
- `supabase/backup/data/` : instantanés JSON des tables applicatives exportées.
- `docs/` : architecture, exploitation, inventaire et procédures de récupération.
- `.env.example` : noms des variables attendues avec valeurs fictives uniquement.

## Déploiement Vercel
Connecter le dépôt `dzidzi06/Taozoom` et définir **Root Directory = `src`**. Aucun build command n'est requis pour le frontend statique ; les rewrites API sont dans ce répertoire.

## Sécurité et limites
Aucune clé API réelle, clé service_role, valeur Supabase Vault ou jeton collector ne doit être commité. Les secrets doivent rester dans Vercel Environment Variables, Supabase Edge Function Secrets ou Supabase Vault.

Le dépôt conserve le code et une sauvegarde des données exportées. Il ne contient pas les valeurs des secrets, les sessions OAuth, les contenus binaires Storage ni les données détenues par les fournisseurs externes. Les instantanés JSON ne sont pas une réplication continue de la base.

## Test de reconstruction
Une Preview Vercel a été construite depuis la branche de travail. La validation du build et des routes doit être répétée avant toute promotion. La production ne doit pas être modifiée sans autorisation explicite.
