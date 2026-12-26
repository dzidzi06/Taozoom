# TaoZoom

**Observatoire indépendant de l'écosystème Bittensor — tableau de bord en français.**

- Site officiel actuel : https://taozoom.vercel.app/
- Dépôt historique et source de référence : https://github.com/dzidzi06/Taozoom
- Branche de reconstruction isolée : `rebuild/taozoom-clean-2026-12-26`
- Commit de référence inspecté : `604220e886eec3a2d475de2cf805cd51910b09ad`

> La reconstruction se déroule en parallèle. Le site officiel, son domaine, le dépôt de référence et la branche de sauvegarde restent intacts.

## Démarrage ingénieur — ordre obligatoire

1. [Spécification maître du produit](docs/TAOZOOM_MASTER_SPEC.md)
2. [État de la reconstruction et tâches restantes](docs/REBUILD_STATUS.md)
3. [Matrice des dépendances](docs/DEPENDENCY_MATRIX.md)
4. [Guide ingénieur existant](docs/ENGINEERING_START_HERE.md)
5. [Architecture technique](docs/ARCHITECTURE.md)
6. [Catalogue API et cache](docs/API_CATALOG.md)
7. [Sources de données](docs/DATA_SOURCES.md)
8. [Spécification détaillée de notation](docs/SCORING_SPEC.md)
9. [Écarts techniques connus](docs/KNOWN_GAPS.md)
10. [Runbook de reconstruction complète](docs/REBUILD_RUNBOOK.md)
11. [Sauvegarde et reprise après sinistre](docs/FULL_BACKUP_AND_DISASTER_RECOVERY.md)

Les documents historiques sont conservés. En cas de divergence, vérifier le code du commit de référence, l'état live des services et la date du document avant de considérer une règle comme actuelle.

## Produit

TaoZoom permet d'explorer les subnets Bittensor, leurs prix Alpha, flux de marché, liquidité, émissions, santé, activité des Owners, mineurs et validateurs, conviction, Root Basket, holders, réalisations et indicateurs économiques.

### Navigation principale
- Accueil : vue synthétique du réseau et classements.
- Explorateur : tableau des subnets et indicateurs de santé.
- Panier Root : positions et flux des validateurs Root.
- Metric : métriques réseau et historique.
- Revenue : données économiques, en distinguant on-chain et déclaratif.

### Fiche subnet
Vue d'ensemble, graphique, émission, Burn/Gamma, Mineurs & validateurs, Conviction, Holder/Owner, Root Basket et Réalisations. Vérifier `src/index.html` et les scripts de navigation pour la liste effective.

## Architecture actuelle inspectée

La racine Vercel documentée est **`src`** :

- `src/index.html` : entrée HTML.
- `src/assets/css/` : styles.
- `src/assets/js/` : modules JavaScript navigateur.
- `src/api/` : routes serverless Vercel.
- `src/vercel.json` : configuration Vercel.
- `supabase/functions/` : fonctions Edge.
- `supabase/migrations/` : migrations SQL versionnées.
- `supabase/schema/` : inventaires exportés.
- `supabase/backup/` : checkpoints et exports partiels.
- `.github/workflows/` : tests et opérations automatisées.
- `docs/` : documentation, audits et runbooks.

L'arbre inspecté contient 222 fichiers versionnés. Il ne contient pas de `package.json` à la racine du commit de référence. Ne pas ajouter de dépendances ou de framework sans décision d'architecture documentée.

## Sources de données — priorité

- **TaoSwap** est prioritaire pour chaque donnée dont la définition, l'unité, le périmètre, la couverture et la fraîcheur sont équivalents.
- **Bittensor.ai** est un fallback contrôlé ou une source complémentaire pour les champs non couverts de manière équivalente. Pas d'appel systématique en parallèle.
- **TAO Daily** fournit les réalisations et annonces par subnet.
- **GitHub** fournit l'activité des dépôts officiels.
- **Flux** remplace l'ancien suivi social X.
- **RPC / données on-chain** servent à vérifier les événements et les mesures de chaîne.

La migration TaoSwap n'est pas considérée comme complète tant que chaque champ n'a pas été vérifié. Revenue contient encore des appels Bittensor.ai selon l'audit du code.

## Notation

Dix critères pondérés à 10 % : GitHub, Owner, Conviction, Root Basket, Santé Site/API, Marché/Flux, Réalisations TAO Daily, Burn/Buyback, Mineurs et Liquidité.

Le score global n'est publié que si les dix critères sont vérifiés. Une donnée absente, périmée, partielle ou en erreur n'est pas zéro. Une absence officielle peut devenir négative seulement après 30 jours et les contrôles requis. Les statuts gris et bleu restent neutres.

Les seuils du propriétaire et les divergences Root Basket / Conviction sont détaillés dans [la spécification maître](docs/TAOZOOM_MASTER_SPEC.md) et [SCORING_SPEC.md](docs/SCORING_SPEC.md).

## Sécurité et sauvegardes

Aucune clé API réelle, clé service_role, valeur Vault, token collector ou credential tiers ne doit être commité. Les secrets restent dans les environnements sécurisés Vercel/Supabase.

Les checkpoints présents dans Git sont partiels. Ils ne constituent pas une sauvegarde PostgreSQL complète restaurée. La reconstruction autonome exige un export du schéma live, des fonctions, Cron, secrets recréés et un test de restauration sur une infrastructure séparée.

## Règles de travail

- Ne pas modifier le site officiel pendant la reconstruction.
- Ne pas supprimer l'ancien dépôt, la sauvegarde, les branches, les fonctions ou les tables sans audit de dépendances.
- Construire et tester en Preview.
- Documenter chaque décision et chaque changement.
- Ne jamais basculer le domaine officiel sans validation explicite du propriétaire.
