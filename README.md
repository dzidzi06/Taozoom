# TaoZoom

**Guide de référence pour reconstruire le site : [docs/REBUILD_FROM_GITHUB.md](docs/REBUILD_FROM_GITHUB.md).** Il précise l'état réel du code, de Supabase, des fonctions Edge, des migrations, des secrets et des sauvegardes.

Tableau de bord public de suivi de l'écosystème Bittensor.

## Source canonique de l'application

- `src/index.html` : interface principale.
- `src/assets/css/taozoom.css` : styles actifs.
- `src/assets/js/` : logique Accueil, Explorateur, santé, flux owners, Root Basket, métriques et Revenue.
- `src/api/` : handlers API Vercel actifs.
- `src/vercel.json` : en-têtes de sécurité et configuration Vercel de la racine applicative.

**Racine Vercel obligatoire : `src`.** Elle contient directement `index.html`, `assets/`, `api/` et `vercel.json`. Le vieux dossier imbriqué `src/src/` a été retiré de la branche `main` ; son contenu reste récupérable dans l'historique Git. Voir [la note d'archive](docs/archive/LEGACY_NESTED_SRC_ARCHIVE.md).

## Modules

L'onglet Revenue distingue owner cut, dividendes validators, TAO recyclé par inscriptions, achats owner via pool, buybacks par burn, émissions miners et flux nets des pools. Il propose les périodes 1 J, 7 J, 30 J, 90 J et 1 AN, avec agrégation de journées UTC clôturées, indication de couverture et cache de quatre heures.

Les émissions ne sont pas assimilées au chiffre d'affaires commercial. Les données non publiées ou insuffisamment couvertes restent explicitement indisponibles. Voir [la documentation Revenue](docs/REVENUE_MODULE.md).

## Services et données

- `supabase/functions/` : sources versionnées des fonctions Edge.
- `supabase/migrations/` : migrations SQL disponibles.
- `supabase/schema/` : inventaires du schéma, politiques, index, routines et tâches Cron.
- `supabase/backup/` : checkpoints JSON partiels et inventaires exportés.
- `docs/` : architecture, exploitation, inventaire et procédures de récupération.
- `.env.example` : noms des variables attendues avec valeurs fictives uniquement.

## Déploiement Vercel

Connecter le dépôt `dzidzi06/Taozoom`, branche `main`, et définir **Root Directory = `src`**. Le frontend est statique ; les routes API Vercel actives sont les fichiers sous `src/api/`. Ne pas configurer de rewrite global vers un ancien déploiement.

## Sécurité et limites

Aucune clé API réelle, clé service_role, valeur Supabase Vault ou jeton collector ne doit être commité. Les secrets doivent rester dans Vercel Environment Variables, Supabase Edge Function Secrets ou Supabase Vault.

Le dépôt conserve le code et des exports de données partiels. Il ne contient pas les valeurs des secrets, les sessions OAuth, les contenus binaires Storage ni les données détenues par les fournisseurs externes. Les instantanés JSON ne sont pas une réplication continue de la base.

Le workflow de dump PostgreSQL chiffré vers Cloudflare R2 est présent, mais n'est considéré actif qu'après configuration des secrets, une exécution réussie et un test de restauration.

## Procédure de reconstruction

Suivre [docs/REBUILD_FROM_GITHUB.md](docs/REBUILD_FROM_GITHUB.md). Ne jamais restaurer sur la production pour un test. Toute reconstruction doit être testée dans un projet Supabase et une Preview Vercel séparés avant basculement.
