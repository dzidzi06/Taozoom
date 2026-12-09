# Exploitation TaoZoom

## Planifications Supabase actives

Inventaire contrôlé directement dans `cron.job` le 9 décembre 2026. La source détaillée sans secrets est conservée dans `supabase/schema/cron-jobs.json`.

| Tâche | Fréquence réelle | Fonction |
|---|---|---|
| `taozoom-health-collector` | Toutes les 3 min (décalage minute 2) | Rotation des indicateurs de santé |
| `taozoom-chain-events` | Toutes les 3 min | Collecte des événements Subtensor |
| `taozoom-chain-decoder` | Toutes les 2 min | Décodage des événements persistés |
| `taozoom-chain-indexer` | Toutes les 15 min | Snapshots Subtensor multi-RPC |
| `taozoom-market-snapshots` | Toutes les 15 min | Historique de marché persistant |
| `taozoom-market-cache-warmup` | Toutes les 15 min | Préchauffage du proxy Vercel |
| `taozoom-surface-health` | Toutes les 15 min | Contrôle des routes publiques |
| `taozoom-collector-run-watchdog` | Toutes les 15 min | Échec des collectes santé bloquées après 20 min |

## Architecture de collecte

- `taozoom_collector_state` : curseurs et états techniques.
- `taozoom_collector_runs` : exécutions du collecteur santé.
- `taozoom_health_current` et `taozoom_health_history` : derniers indicateurs et historique.
- `taozoom_market_snapshots` : prix TAO, métriques subnet, pools, émissions, métriques réseau Taoswap et historique horaire Taoswap sur 30 jours.
- `taozoom_chain_snapshots` : prix Alpha, informations dynamiques, émissions, Root Basket, événements et activité.
- `taozoom-chain-indexer` : cinq RPC Subtensor, consensus 2 sur 5 pour les snapshots concernés.
- `taozoom-chain-events` : plusieurs RPC et repli archive explicitement contrôlé.

## Règles de fraîcheur et de secours

- Les instantanés de marché sont relancés en fonction de l'âge réel des dernières lignes enregistrées : prix TAO et métriques Taoswap toutes les 15 min, métriques/pools/émissions subnet toutes les 4 h, historique réseau Taoswap 30 jours une fois par jour.
- Le collecteur de marché tente d'abord l'API directe appropriée (Tao.com ou Taoswap), puis les relais Vercel. Un cache Vercel marqué périmé ou trop ancien est refusé. L'historique Taoswap 30 jours conserve trois versions quotidiennes.
- Le navigateur privilégie les instantanés Supabase récents pour les quatre jeux de données de marché ; les routes API restent un chemin de rafraîchissement et de secours.
- Les snapshots chaîne et les caches locaux constituent un secours distinct, avec leur âge contrôlé.
- Une donnée absente ne doit jamais être convertie en zéro.
- Un succès Cron signifie que la requête a été envoyée ; il faut contrôler le code HTTP réel de l'Edge Function et la progression des horodatages en base.

## Contrôles opérationnels à effectuer

1. Vérifier les derniers retours HTTP dans `net._http_response`, pas uniquement `cron.job_run_details`.
2. Vérifier la dernière date de collecte de chaque dataset.
3. Vérifier le nombre de fournisseurs RPC et les erreurs de consensus.
4. Vérifier que les instantanés anciens ne sont pas présentés comme des mesures actuelles.
5. Contrôler périodiquement les sauvegardes et exécuter un test de restauration.

## Limites connues

- Les sources de marché hors chaîne restent dépendantes de leurs fournisseurs. L'API directe et son relais Vercel ne sont pas deux fournisseurs indépendants.
- Le collecteur santé utilise Bittensor.ai pour certaines mesures ; la rotation de clés réduit le risque de quota, mais ne remplace pas un fournisseur alternatif compatible.
- Les collectes planifiées et les services cloud ne constituent pas une garantie contractuelle de disponibilité 100 %.
- La dernière sauvegarde JSON complète connue date du 1er décembre 2026. Elle doit être renouvelée et testée ; voir `docs/BACKUP_STATUS.md`.
