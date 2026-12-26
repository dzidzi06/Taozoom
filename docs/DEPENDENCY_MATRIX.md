# TaoZoom — matrice des dépendances

Cette matrice décrit les dépendances visibles dans l'arbre Git au commit de référence. Elle ne prétend pas confirmer leur état d'exécution live.

| Couche | Chemin / ressource | Rôle | État / vérification nécessaire |
|---|---|---|---|
| Frontend | `src/index.html` | Structure et chargement des assets | Source d'entrée ; cartographier les scripts réellement chargés |
| CSS | `src/assets/css/taozoom.css` | Styles globaux | Fichier volumineux ; vérifier dépendances de classes avant nettoyage |
| App principale | `src/assets/js/01-app.js` | Orchestration principale | Très volumineux ; globals et consommateurs à cartographier |
| Dashboard | `src/assets/js/tz-home-dashboard.js` | Accueil et agrégats | Vérifier sources et calculs partagés |
| Notation | `src/assets/js/22-tz-rating.js` | Notation subnet | Divergence documentée avec Accueil |
| Moteur score | `src/assets/js/tz-rating-core.js` | Règles partagées existantes | Tests dans `tests/rating-core.test.cjs` |
| Explorateur | `src/assets/js/19-explorer-recovery.js` | Récupération Explorer | Vérifier déclencheurs et données |
| Marché | `src/assets/js/10-taoswap-metrics.js` | Métriques TaoSwap | Confirmer endpoints/TTL |
| Revenue | `src/assets/js/12-tz-revenue.js` | Module Revenue | Appels Bittensor.ai encore signalés |
| Réalisations | `src/assets/js/21-tz-realizations-dashboard.js` | TAO Daily | Vérifier schéma et cache |
| Root Basket | `src/assets/js/09-tz-rootbasket-detail-js.js`, `11-tz-rootbasket-analytics.js` | Détail et analytics | Vérifier agrégats, validateurs et snapshots |
| API Vercel | `src/api/*.js` | Handlers serverless | 13 handlers présents ; inventorier routes et consommateurs |
| Supabase Edge | `supabase/functions/*` | Collecte, indexation, proxy | 16 fichiers index.ts dans l'arbre ; comparer aux fonctions live |
| SQL | `supabase/migrations/*.sql` | Évolution schéma | Historique possiblement incomplet |
| Schéma | `supabase/schema/*.json` | Exports de structure | Instantanés, vérifier date et complétude |
| Cron | `supabase/operations/cron-schedules.sql`, `supabase/schema/cron-jobs.json` | Planification | Comparer avec Cron live |
| Backup | `supabase/backup/**` | Checkpoints et données partielles | Ne remplace pas un dump restaurable complet |
| CI | `.github/workflows/**` | Tests, surveillance, backup | Vérifier statut réel des workflows et secrets requis |
| Déploiement | Vercel project existant | Build et domaines | Root Directory `src`; ne pas modifier la production |

## Fournisseurs

| Fournisseur | Usage | Priorité |
|---|---|---|
| TaoSwap | Marché et métriques disponibles, pools, mineurs/validateurs/Root Basket selon endpoints | Primaire |
| Bittensor.ai | Champs non couverts ou secours après échec TaoSwap | Fallback contrôlé |
| TAO Daily | Réalisations publiques par subnet | Source dédiée |
| GitHub | Commits et activité des dépôts officiels | Source dédiée |
| Flux | Indicateurs d'activité/flux sociaux | Source dédiée |
| RPC / chaîne | Validation des événements et données on-chain | Preuve de chaîne |
| Backprop Finance / Taomarketcap | Sources secondaires mentionnées par le propriétaire | À n'utiliser qu'après audit de nécessité |

## Inventaire à compléter
Pour chaque route ou fonction, ajouter :
- appelant(s) frontend ;
- endpoint et méthode ;
- paramètres et validation ;
- fournisseurs interrogés et ordre de fallback ;
- TTL, cache et invalidation ;
- quotas, retries, timeout et concurrence ;
- schéma de réponse ;
- statut et comportement en cas de donnée absente ;
- secrets requis (noms uniquement) ;
- tests et monitoring ;
- dépendances Supabase (tables, RPC, Cron).

Aucun fichier ne doit être supprimé uniquement parce qu'il semble ancien ou non référencé par un simple grep : les scripts peuvent être chargés dynamiquement ou communiquer via `window.*`, événements DOM et IDs HTML.
