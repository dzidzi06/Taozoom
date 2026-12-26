# TaoZoom — guide de prise en main ingénieur

> Référence de travail créée le 26 décembre 2026 sur la branche `rebuild/clean-foundation-2026-12-26`, à partir du commit de production `407a1170a7f2cebf0bfc2ad22d02e21999fa4995`. Ce document décrit l'état du dépôt inspecté ; il ne prétend pas remplacer les contrôles live de Vercel et Supabase.

## 1. Comprendre le produit en 5 minutes

TaoZoom est un observatoire web en français de l'écosystème Bittensor. Il présente le marché TAO/Alpha, les subnets, leur santé, les mouvements des owners, les émissions, les mineurs et validateurs, le Root Basket, la conviction, les holders, les réalisations publiques et des indicateurs économiques.

Site public : https://taozoom.vercel.app/  
Dépôt : https://github.com/dzidzi06/Taozoom

Le périmètre visible dans `src/index.html` comprend les onglets principaux Accueil, Explorateur, Panier Root, Metric et Revenue. La fiche d'un subnet contient notamment Vue d'ensemble, Graphique, Émission, Burn/Gamma, Mineurs & validateurs, Conviction, Holder, Root Basket et Réalisations. Vérifier le HTML et les scripts avant de modifier cette liste.

## 2. Les cinq chemins à connaître en premier

| Chemin | Rôle |
|---|---|
| `src/index.html` | Structure HTML, navigation, conteneurs et chargement des scripts |
| `src/assets/css/taozoom.css` | Styles de l'application |
| `src/assets/js/01-app.js` | Orchestration principale, fiche subnet et nombreux rendus |
| `src/assets/js/tz-home-dashboard.js` | Accueil, données synthétiques et classement global |
| `src/assets/js/22-tz-rating.js` | Notation détaillée des 10 critères |
| `src/api/` | Routes API serverless Vercel |
| `supabase/functions/` | Collecteurs, proxys et traitements Edge |
| `supabase/migrations/` | Migrations SQL présentes dans Git |
| `supabase/schema/` | Inventaires exportés du schéma et des tâches planifiées |

Le frontend est principalement du JavaScript navigateur sans framework de build obligatoire identifié dans la racine applicative. Ne pas introduire de bundler ou de framework sans vérifier les dépendances, les chemins statiques, le cache et le comportement de Vercel.

## 3. Architecture de bout en bout

```text
Navigateur
  ├─ src/index.html + assets CSS/JS
  ├─ /api/* (routes Vercel dans src/api/)
  │    ├─ lecture des snapshots Supabase lorsque disponibles
  │    ├─ proxy / allowlist vers les fournisseurs externes
  │    └─ cache HTTP / validation des paramètres
  └─ Supabase
       ├─ PostgreSQL : snapshots, indicateurs, historique, curseurs
       ├─ Edge Functions : collecteurs, indexeurs, proxys
       └─ Cron : déclenchement et rétention
            ├─ TaoSwap : source principale visée pour les données qu'il expose
            ├─ Bittensor.ai : secours / données complémentaires non équivalentes
            ├─ TAO Daily : réalisations et annonces par subnet
            ├─ GitHub : activité des dépôts officiels
            └─ autres sources explicitement documentées par critère
```

Les flèches représentent le modèle logique. Chaque route et chaque fonction doit être vérifiée dans son code avant d'en déduire une dépendance précise.

## 4. Ordre de lecture recommandé

1. Ce fichier.
2. [ARCHITECTURE.md](ARCHITECTURE.md) — composants et flux.
3. [DATA_SOURCES.md](DATA_SOURCES.md) — source primaire, fallback et limites.
4. [SCORING_SPEC.md](SCORING_SPEC.md) — notation et règles de couleur.
5. [REBUILD_RUNBOOK.md](REBUILD_RUNBOOK.md) — reconstruction et restauration.
6. [OPERATIONS.md](OPERATIONS.md) — fonctionnement courant.
7. Le fichier du module à modifier, puis ses consommateurs et tests.

## 5. Règles d'ingénierie non négociables

- Ne jamais modifier directement la production pour tester.
- Partir du dernier commit production vérifié ou de la branche explicitement désignée.
- Créer une branche de travail dédiée et une Preview Vercel.
- Garder le domaine officiel inchangé jusqu'à validation et accord explicite.
- TaoSwap est prioritaire lorsqu'il fournit la donnée avec la même définition, le même périmètre et une fraîcheur suffisante.
- Bittensor.ai est un secours ou une source complémentaire uniquement lorsqu'aucune donnée TaoSwap équivalente et vérifiée n'est disponible.
- Ne pas multiplier les appels : mutualiser les snapshots, appliquer cache, pagination et limites de concurrence.
- Une donnée absente, périmée, partielle ou en erreur n'est pas zéro.
- Une absence officielle ne peut être confirmée qu'après le délai de 30 jours et les vérifications prévues.
- Distinguer les quantités subnet-wide, King/hotkey et coldkey Owner. Ne jamais les substituer les unes aux autres.
- Toute valeur affichée doit conserver sa source, sa date/bloc, sa fraîcheur et son statut de vérification lorsque ces informations existent.
- Ne jamais commiter de clé, token, service-role key, secret Vault ou donnée d'authentification.

## 6. Contrôles avant chaque modification

- Identifier le fichier qui produit la donnée et tous ses consommateurs.
- Vérifier les routes API et la forme exacte du JSON.
- Vérifier le schéma Supabase et les migrations concernées.
- Vérifier les règles de cache et la charge induite.
- Ajouter ou mettre à jour un test adapté.
- Contrôler desktop et mobile, erreurs console, routes API et cohérence inter-onglets.
- Documenter le changement dans [CHANGELOG_ENGINEERING.md](CHANGELOG_ENGINEERING.md).

## 7. État de cette documentation

Cette branche est une fondation de reconstruction : documentation, cartographie et premier moteur partagé de notation Root Basket / Conviction. Elle ne constitue pas encore une réécriture fonctionnelle complète du site. Les documents historiques sont conservés. Les informations dépendant de l'état live de Supabase/Vercel doivent être revalidées au moment d'une reconstruction. Les écarts repérés entre modules sont explicitement signalés dans les documents spécialisés.
