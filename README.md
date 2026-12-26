# TaoZoom

**Observatoire indépendant de l'écosystème Bittensor — tableau de bord en français.**

Site officiel : https://taozoom.vercel.app/  
Dépôt GitHub : https://github.com/dzidzi06/Taozoom

## Pour commencer rapidement

Un ingénieur qui découvre le projet doit lire ces documents dans cet ordre :

1. [Guide ingénieur — commencer ici](docs/ENGINEERING_START_HERE.md)
2. [Architecture technique](docs/ARCHITECTURE.md)
3. [Catalogue API et cache](docs/API_CATALOG.md)
4. [Cartographie des modules](docs/MODULE_MAP.md)
5. [Audit de reconstruction Supabase](docs/SUPABASE_RECONSTRUCTION_AUDIT.md)
6. [Matrice de migration Revenue vers TaoSwap](docs/REVENUE_MIGRATION_MATRIX.md)
7. [Catalogue des sources de données](docs/DATA_SOURCES.md)
8. [Spécification des 10 critères de Notation](docs/SCORING_SPEC.md)
9. [Écarts techniques et plan de stabilisation](docs/KNOWN_GAPS.md)
10. [Runbook de reconstruction complète](docs/REBUILD_RUNBOOK.md)
11. [Reconstruction depuis GitHub — état et limites](docs/REBUILD_FROM_GITHUB.md)
12. [Exploitation et surveillance](docs/OPERATIONS.md)

Le journal des changements de structure et de règles est dans [docs/CHANGELOG_ENGINEERING.md](docs/CHANGELOG_ENGINEERING.md).

## Produit

TaoZoom permet d'explorer les subnets Bittensor, leurs prix Alpha, flux de marché, liquidité, émissions, santé, activité des owners, mineurs et validateurs, conviction, Root Basket, holders, réalisations et indicateurs économiques.

### Navigation principale
- Accueil : vue synthétique du réseau et classements.
- Explorateur : tableau des subnets et indicateurs de santé.
- Panier Root : positions et flux des validateurs Root.
- Metric : métriques réseau et historique TaoSwap.
- Revenue : données économiques déclarées et flux on-chain, présentés séparément.

### Fiche subnet
Vue d'ensemble, graphique et activité Owner, émission, Burn/Gamma, Mineurs & validateurs, Conviction, Holder, Root Basket et Réalisations. La liste active est définie dans `src/index.html` et les scripts de navigation.

## Structure technique

La racine Vercel obligatoire est **`src`** :

- `src/index.html` — entrée HTML et chargement des assets.
- `src/assets/css/taozoom.css` — styles.
- `src/assets/js/` — modules JavaScript du navigateur.
- `src/api/` — routes serverless Vercel.
- `src/vercel.json` — configuration et en-têtes.
- `supabase/functions/` — fonctions Edge.
- `supabase/migrations/` — migrations SQL versionnées.
- `supabase/schema/` — inventaires exportés.
- `supabase/backup/` — checkpoints et exports partiels.
- `docs/` — documentation technique et runbooks.

Le frontend utilise des fichiers statiques JavaScript. Ne pas déplacer les assets ni modifier les chemins sans vérifier tous les scripts et consommateurs.

## Sources de données — règle de priorité

- **TaoSwap en priorité** pour toute donnée qu'il expose avec une définition, une unité, un périmètre et une fraîcheur équivalents.
- **Bittensor.ai en secours contrôlé** ou pour les champs non fournis par TaoSwap. Ne pas l'appeler systématiquement en parallèle pour une donnée déjà disponible et validée via TaoSwap.
- **TAO Daily** pour les réalisations et annonces par subnet.
- GitHub pour l'activité des dépôts officiels.
- Flux pour la présence sociale (remplacement du suivi X).
- Sources on-chain / RPC pour vérifier les événements et les données de chaîne.

L'audit du code a retrouvé des appels Bittensor.ai encore présents dans Revenue. La migration vers TaoSwap doit être validée endpoint par endpoint ; le dépôt ne doit pas être décrit comme 100 % TaoSwap tant que cette vérification n'est pas terminée. Voir [DATA_SOURCES.md](docs/DATA_SOURCES.md).

## Notation

Dix critères de 10 % chacun : commits, Owner, conviction, Root Basket, santé Site/API, marché, réalisations TAO Daily, Burn/Buyback, mineurs rémunérés et liquidité.

Le score global n'est affiché que si les dix critères sont vérifiés. Une donnée manquante, périmée ou partielle n'est pas zéro. Une absence officielle ne peut être confirmée qu'après le délai de 30 jours et les contrôles requis.

Les règles détaillées et les écarts encore à harmoniser sont dans [SCORING_SPEC.md](docs/SCORING_SPEC.md).

## Développement local

Le frontend est servi depuis `src/`. Pour une vérification simple, lancer un serveur statique depuis ce dossier. Les routes `/api/*` nécessitent l'environnement Vercel ou un backend local compatible ; un serveur statique seul ne reproduit pas ces routes.

1. Copier `.env.example` vers un fichier local adapté uniquement si nécessaire.
2. Ajouter les variables requises dans l'environnement local ou Vercel.
3. Ne jamais utiliser de vraies clés dans un commit.
4. Tester sur une Preview Vercel et un projet Supabase séparé.

## Tests automatisés

Les règles communes Root Basket et Conviction sont testées sans dépendance externe :

```bash
node --test tests/rating-core.test.cjs
```

La CI GitHub exécute ces tests à chaque modification de la branche de reconstruction.

## Déploiement

- Dépôt : `dzidzi06/Taozoom`
- Root Directory Vercel : `src`
- Domaine officiel : `taozoom.vercel.app`

Ne jamais basculer le domaine officiel depuis une simple branche de travail. Toute mise en production exige une Preview validée et un accord explicite.

## Sécurité et sauvegardes

Aucune clé API réelle, clé service_role, valeur Supabase Vault, token collector ou credential tiers ne doit être commité. Les secrets restent dans Vercel Environment Variables, Supabase Edge Function Secrets ou Supabase Vault.

Les exports présents dans Git sont partiels. Ils ne remplacent pas un dump PostgreSQL complet et restaurable. La reconstruction intégrale doit inclure schéma, migrations manquantes, RLS, fonctions SQL, Cron, secrets recréés et test réel de restauration. Voir [REBUILD_RUNBOOK.md](docs/REBUILD_RUNBOOK.md).

## Branche de documentation / refonte

La branche `rebuild/clean-foundation-2026-12-26` a été créée depuis le commit de production `407a1170a7f2cebf0bfc2ad22d02e21999fa4995`. Elle consolide la documentation et les écarts techniques sans modifier le site officiel. Les modifications fonctionnelles ultérieures devront être isolées, testées et documentées.
