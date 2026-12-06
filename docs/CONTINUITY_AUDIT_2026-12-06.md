# TaoZoom — audit de continuité et disponibilité

Date : 6 décembre 2026 (contrôles entre 06:00 et 06:12 UTC)  
Branche : `health-candidate`  
Dernier déploiement Preview testé : `dpl_E5kWnpD6vAK5MGjvBS4Ad1nWHey3`  
URL publique assignée à la Preview : https://taozoom.vercel.app  
Production : non promue, branche `main` laissée inchangée.

## 1. Sauvegarde GitHub

- Les développements sont conservés dans le dépôt `dzidzi06/Taozoom`, branche `health-candidate`.
- Au contrôle, la branche contenait 441 commits d'avance sur `main` et aucun retard par rapport à `main`.
- Le dernier correctif de continuité hors ligne est enregistré dans le commit `8f3d501714cd9a73e376d5f365e47f00447e17e2`.
- La révision de l'enregistrement du service worker est enregistrée dans `54d6dfd30463d69d9d1e44c23f7351b98624e6ca`.
- Le workflow CI a été élargi dans `b9758fe6d6bd4963fd68cdccaa4c76008ad26fa4`.
- Ne pas promouvoir `main` sans validation visuelle et autorisation explicite.

## 2. Contrôles effectués

### Frontend et proxy
- 12 scripts frontend, le service worker et 3 handlers API contrôlés : syntaxe JavaScript valide.
- Le défaut d'expression régulière du service worker a été corrigé. Le script servi publiquement répond HTTP 200 et contient désormais le motif JSON correctement échappé.
- Le cache du service worker ne concerne que les requêtes GET de `/api/data`, jusqu'à 100 entrées, 512 KiB par réponse, durée maximale de secours de 7 jours.
- Le proxy serveur applique des caches CDN et `stale-if-error=604800` (7 jours) aux routes de données. Bittensor.ai utilise une rotation de trois clés avec cooldown pour 401/403, 429, 5xx et erreurs réseau.
- Le navigateur conserve également des données principales dans localStorage et le module Revenue possède ses propres caches de quatre heures.
- Le fallback Supabase central est disponible pour quatre jeux de données : prix TAO, métriques subnet, pools et émissions.

### Tests HTTP publics
Les ressources suivantes ont répondu HTTP 200 pendant le contrôle :
- page publique ;
- `/sw.js` ;
- scripts principaux et Revenue ;
- `/api/data?path=/subnets/latest` ;
- `/api/data?path=/subnet-pools/latest` ;
- `/api/data?path=/tao/price/latest` ;
- `/api/data?path=/subnet-emissions/latest` ;
- `/api/data?path=taoswap/network-metrics` ;
- répertoire `bittensor-ai/subnets`.

Ces tests confirment les réponses HTTP et la présence des ressources, pas le rendu visuel complet dans tous les navigateurs.

### CI GitHub
- Le workflow `.github/workflows/taozoom-health-ui-check.yml` vérifiait auparavant seulement quelques scripts.
- Il a été modifié pour contrôler tous les fichiers JavaScript de `src/assets/js`, `src/api` et `src/sw.js`.
- Le workflow élargi a réussi sur le commit de cet audit : tous les contrôles JavaScript, le type-check du collecteur Supabase et les tests owner-lock ont terminé avec succès (run GitHub Actions #760).

## 3. Supabase et collecte continue

- Projet Supabase : `pathzbfbsgztwgdhkvxp`, état `ACTIVE_HEALTHY`.
- Les fonctions Edge de collecte et de cache sont actives.
- Sur les dernières 24 heures contrôlées :
  - collecteur santé : 720 exécutions Cron réussies ;
  - préchauffage marché : 720 exécutions Cron réussies ;
  - préchauffage Root Basket : 720 exécutions Cron réussies ;
  - sondes de disponibilité : 96 exécutions Cron réussies ;
  - snapshots : 55 exécutions Cron réussies.
- Historique du collecteur : 779 exécutions `success`, 37 `partial`, aucune `failed`.
- Les exécutions partielles sont liées principalement à des liens GitHub 404, à des champs de concentration owner absents ou nuls, et à quelques réponses 502/503. Les champs manquants doivent rester inconnus, pas être transformés en zéro.
- Sur les requêtes HTTP de collecte enregistrées : 1 118 réponses HTTP 200 et 10 erreurs de framing HTTP/2 en trois épisodes ; aucune de ces dix erreurs n'était un timeout.
- Snapshots présents : 56 points de prix TAO et 4 points pour chacun des jeux de données larges (métriques, pools, émissions). La rétention configurée est de 90 jours, mais l'historique large est encore récent et ne contient pas encore 90 jours de données.

## 4. Plans de continuité

### Plan A — fonctionnement normal
- API publiques et fournisseurs actuels.
- Cache CDN, cache navigateur et collecte Supabase planifiée.
- Affichage des états et valeurs inconnus sans fabriquer de zéro.

### Plan B — panne ou quota temporaire
Déjà en place :
1. rotation des trois clés Bittensor.ai ;
2. retries et cooldown sur les erreurs temporaires ;
3. cache CDN avec stale-while-revalidate et stale-if-error jusqu'à 7 jours ;
4. cache service worker de secours jusqu'à 7 jours après qu'une réponse JSON valide a été visitée ;
5. localStorage pour les principaux jeux de données et cache de quatre heures pour Revenue ;
6. snapshots Supabase persistants pour prix TAO, métriques, pools et émissions ;
7. cache central Root Basket et historique de santé persisté dans Supabase.

Limite : les snapshots centraux ne couvrent pas encore chaque endpoint secondaire, notamment toutes les données Revenue/Gamma, tous les événements owner et chaque endpoint TaoSwap. Le service worker doit d'abord avoir été installé par le navigateur et avoir déjà vu une réponse valide pour pouvoir la réutiliser.

Point de fragilité supplémentaire : la route `/api/economics` répond actuellement HTTP 200 pour SN51, mais son handler relaie encore les réponses d'un ancien déploiement TaoZoom. Elle dépend donc de cet ancien service et n'est pas encore autonome ; cette dépendance doit être supprimée avant de considérer le Plan C comme complet.

### Plan C — indépendance des fournisseurs
Partiellement engagé, mais pas terminé :
- les snapshots centraux et historiques Root/Health sont persistants ;
- il n'existe pas encore de deuxième fournisseur indépendant validé pour toutes les routes Bittensor.ai et TaoSwap ;
- aucun indexeur on-chain TaoZoom complet, alimenté par plusieurs RPC indépendants, ne remplace encore les API externes ;
- un RPC Subtensor secondaire, une validation au même bloc et une reconstruction autonome de l'historique restent à développer ;
- toute infrastructure ou API payante devra être autorisée avant activation.

Le Plan C est donc une feuille de route, pas une redondance complète déjà opérationnelle.

## 5. Disponibilité 24 h/24 : portée réelle

- Les pages statiques sont hébergées par le CDN Vercel et ne dépendent pas du téléphone ou de l'ordinateur de l'utilisateur.
- Les tâches de collecte tournent côté Supabase, indépendamment du navigateur.
- Le projet Vercel est actuellement sur l'offre Hobby et le domaine public `taozoom.vercel.app` est attaché au dernier déploiement Preview (cible Vercel `null`), pas à un déploiement Production promu.
- Les variables `BITTENSOR_AI_API_KEY`, `BITTENSOR_AI_API_KEY_2` et `BITTENSOR_AI_API_KEY_3` sont configurées pour Preview uniquement. Aucune variable de production n'a été exposée dans l'inventaire consulté.
- Les journaux d'exécution Vercel sur Hobby ont une rétention courte (environ une heure). Les groupes d'erreurs visibles sur sept jours étaient anciens, le dernier datant du 1er décembre ; aucun groupe plus récent n'a été retourné par ce contrôle.
- Une disponibilité 24/7 sans interruption ni SLA ne peut pas être garantie sur les offres gratuites et avec des fournisseurs externes. Le site peut rester accessible même si les données deviennent temporairement périmées ; la fraîcheur doit rester visible.

## 6. Actions avant une vraie mise en Production

1. Confirmer l'exécution réussie du workflow CI élargi.
2. Effectuer un test visuel navigateur/mobile sur les onglets Overview, Subnet, Root Basket, Metrics, Revenue et Chart.
3. Vérifier la fraîcheur et les erreurs sur plusieurs subnets, y compris les subnets ayant des champs manquants.
4. Si une promotion Production est décidée, configurer d'abord les variables API de Production et vérifier les routes avec cet environnement.
5. Simuler des réponses 429, 403, timeout et panne totale pour les fournisseurs principaux.
6. Tester la restauration depuis snapshots et le comportement offline sur un navigateur réel.

Aucun secret, jeton collector ou clé service_role n'est enregistré dans ce document.
