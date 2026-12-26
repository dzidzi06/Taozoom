# TaoZoom — architecture technique de référence

Dernière consolidation documentaire : 26 décembre 2026. Branche `rebuild/clean-foundation-2026-12-26`.

## 1. Vue d'ensemble

TaoZoom est une application web statique JavaScript, servie par Vercel, associée à des routes API serverless, un backend Supabase (PostgreSQL + Edge Functions + Cron) et plusieurs fournisseurs de données.

Pour l'ordre de lecture et les règles de travail, voir [ENGINEERING_START_HERE.md](ENGINEERING_START_HERE.md). Pour les fournisseurs, voir [DATA_SOURCES.md](DATA_SOURCES.md).

## 2. Déploiement frontend

- Dépôt : `dzidzi06/Taozoom`
- Racine Vercel : `src`
- Entrée : `src/index.html`
- CSS principal : `src/assets/css/taozoom.css`
- JavaScript navigateur : `src/assets/js/`
- API serverless : `src/api/`
- Configuration Vercel : `src/vercel.json`

Le HTML actif inspecté charge les fichiers suivants directement : `01-app.js`, `tz-home-dashboard.js`, `19-explorer-recovery.js`, `08-app.js`, `13-tz-ui-preferences.js` et `tz-device-layout.js`, en plus du CSS. Les scripts de détail peuvent être chargés ou exécutés depuis d'autres scripts ; toujours vérifier les dépendances avant de retirer un fichier.

## 3. Responsabilités frontend

| Fichier | Responsabilité connue |
|---|---|
| `01-app.js` | Orchestration principale, fiche subnet, rendus et données partagées |
| `tz-home-dashboard.js` | Accueil, agrégats réseau, classements et calcul de couverture |
| `22-tz-rating.js` | Notation détaillée des dix critères |
| `19-explorer-recovery.js` | Récupération / secours de l'Explorateur |
| `10-taoswap-metrics.js` | Chargement des métriques TaoSwap |
| `12-tz-revenue.js` | Module Revenue |
| `21-tz-realizations-dashboard.js` | Réalisations TAO Daily par subnet |
| `09-tz-rootbasket-detail-js.js` | Détail et historique Root Basket |
| `06-tz-subnet-tabs-js.js` | Navigation des onglets de fiche subnet |
| `13-tz-ui-preferences.js`, `tz-device-layout.js` | Préférences et adaptation d'affichage |

Cette table est un index de départ, pas une preuve que chaque fichier est indépendant. Les appels globaux `window.*`, événements DOM et IDs HTML constituent des contrats implicites. Les cartographier avant une refactorisation.

## 4. Routes API Vercel

Les fichiers présents sous `src/api/` sont les handlers déployés sous `/api/*` lorsque la racine Vercel est `src`.

| Handler | Rôle général |
|---|---|
| `data.js` | Proxy allowlist vers fournisseurs externes et données de marché |
| `health.js`, `health-fast.js` | Lecture du registre santé |
| `economics.js` | Agrégats économiques et données chain |
| `root-basket.js`, `root-basket-history.js`, `root-basket-validator.js` | Données et historique Root Basket |
| `chain-snapshot.js`, `chain-metadata.js` | Snapshots et métadonnées chaîne |
| `owner-events.js` | Activité Owner |
| `subnet-detail.js` | Détails subnet |
| `taodaily.js` | Recherche TAO Daily et synthèses |
| `fear-greed.js` | Indicateur externe Fear & Greed |

Confirmer le contenu réel de chaque handler et ses consommateurs avant de modifier cette table. Les routes autorisées dans `data.js` sont une frontière de sécurité ; ne pas élargir l'allowlist sans validation des paramètres.

## 5. Supabase

- Projet référencé dans la configuration : `pathzbfbsgztwgdhkvxp`.
- Configuration CLI : `supabase/config.toml`.
- Fonctions Edge versionnées : `supabase/functions/`.
- Migrations disponibles : `supabase/migrations/`.
- Inventaires exportés : `supabase/schema/`.
- Checkpoints partiels : `supabase/backup/`.

Les tables centrales documentées dans les opérations comprennent notamment :
- `taozoom_collector_state` : curseurs et état technique ;
- `taozoom_collector_runs` : exécutions ;
- `taozoom_health_current` et `taozoom_health_history` : indicateurs courants et historique ;
- `taozoom_market_snapshots` : instantanés de marché ;
- `taozoom_chain_snapshots` : instantanés chaîne.

Le schéma live doit être réexporté avant toute restauration. Les inventaires Git peuvent être datés et incomplets.

## 6. Fonctions Edge et planification

Les sources Edge sont sous `supabase/functions/<nom>/index.ts`. Certaines fonctions ont des modules auxiliaires et tests colocés. Le collecteur santé est notamment sous `supabase/functions/taozoom-collector/`; le proxy TaoSwap est sous `supabase/functions/taozoom-taoswap-proxy/`.

Les horaires Cron documentés dans le dépôt sont des instantanés historiques. Avant reconstruction, lire les tâches actives depuis la base live, vérifier les URL appelées et les secrets utilisés, puis exporter les définitions sans leurs valeurs sensibles.

## 7. Flux des données

1. Les collecteurs planifiés interrogent les sources.
2. Les données validées sont enregistrées dans Supabase avec statut, horodatage et provenance.
3. Les routes API lisent les snapshots ou interrogent les fournisseurs via des allowlists.
4. Le navigateur mutualise les données et rend les modules.
5. Les contrôles de fraîcheur empêchent de traiter un snapshot stale ou inconnu comme une mesure actuelle.

TaoSwap doit être prioritaire pour les champs équivalents. Bittensor.ai reste un fallback ou une source complémentaire. L'état réel de migration doit être vérifié dans [DATA_SOURCES.md](DATA_SOURCES.md).

## 8. Contrats métier transversaux

- Unité explicite : TAO / rao / Alpha / Alpha rao / USD / %.
- Ratio Owner : numerator et denominator doivent être attribués au même coldkey et alignés au même bloc.
- King conviction : ne pas confondre avec Owner supply share ou Owner locked ratio.
- Burn : compter les événements on-chain confirmés et dédupliqués.
- Root Basket : snapshot récent et couverture fournisseur suffisante.
- Réalisations : TAO Daily, preuves datées et URLs dédupliquées.
- Score global : 10 critères sur 10 vérifiés.
- Inconnu / stale / erreur ≠ zéro.
- Absence officielle : délai de 30 jours et vérifications requises.

## 10. Écarts connus à corriger

1. Le score Root Basket de l'Accueil et celui de la fiche Notation n'utilisent pas la même définition dans le code inspecté. Harmoniser le calcul métier.
2. Revenue contient encore des appels Bittensor.ai pour des données Gamma / buyback ; examiner les équivalences TaoSwap et basculer seulement après validation.
3. Les règles de notation sont réparties entre `tz-home-dashboard.js` et `22-tz-rating.js`. Les extraire dans un module commun avec tests.
4. Les scripts reposent sur des globals, des IDs HTML et des événements DOM. Documenter les contrats et découper progressivement sans réécriture brutale.
5. Les audits Supabase signalent un historique de migrations incomplet et des sauvegardes partielles. Voir [REBUILD_RUNBOOK.md](REBUILD_RUNBOOK.md).

## 10. Stratégie de refactorisation

Ne pas réécrire tous les modules en une seule opération. Procéder par lots :
1. tests de caractérisation sur les données et rendus actuels ;
2. contrats JSON et fonctions communes (unités, fraîcheur, provenance) ;
3. source unique de notation ;
4. source unique de santé / statut ;
5. découpage des grands scripts en modules isolés ;
6. réduction des appels fournisseurs et mutualisation des caches ;
7. validation Preview après chaque lot.

La production reste indépendante de cette branche tant que le domaine officiel n'est pas explicitement basculé.
