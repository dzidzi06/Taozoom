# Audit de fiabilité TaoZoom — 6 décembre 2026

## État courant — contrôle du 7 décembre 2026 à 07:47 UTC

**Statut actuel : amélioration vérifiée, disponibilité 24 h/24 pas encore certifiée.**

Les dernières versions actives et les cycles observés :
- Chain Events v14 : trois cycles consécutifs de 60 blocs en HTTP 200, consensus 2-of-4.
- Chain Decoder v9 : deux cycles de 40 blocs en HTTP 200, sans erreur après réduction du lot et passage à une cadence de 2 minutes.
- Chain Indexer v17 : dernier appel HTTP 200; prix Alpha (135 subnets), TAO/USD, émissions, Root Basket (133 subnets) et 9 subnets de poids d'émission enregistrés.
- Collector v105 : rotation en cours; les subnets 97 à 104 ont été collectés avec succès sur les derniers passages.
- Surface Health v2 : 134 subnets actualisés sans erreur au dernier cycle.
- Snapshot Collector v5 : dernier appel HTTP 200.
- Health API v9 et Owner Events v22 : fonctions toujours ACTIVE.

Le quatrième RPC archive public est maintenant intégré à Chain Events et Chain Indexer. La contrainte SQL autorise quatre fournisseurs. Les événements historiques recommencent à être collectés et le décodeur suit à nouveau le flux.

**À confirmer encore :**
- Le prochain rafraîchissement global de `dynamic_info` est attendu à 08:01 UTC.
- La rotation complète des 134 subnets Santé prend environ 6 h 42 à la cadence actuelle; elle n'est pas encore terminée depuis la reprise.
- Les données owner concentration sont conçues pour un rafraîchissement quotidien par subnet.
- Les cycles doivent rester stables plusieurs heures; un premier lot de réussites ne suffit pas à prouver une disponibilité permanente.

Les limites de capacité PostgreSQL/Supabase et les erreurs historiques de worker restent documentées ci-dessous. Aucun changement payant, redémarrage du projet ou hausse de capacité n'a été effectué.


## Conclusion

**Statut : dégradé — fiabilité 24 h/24 non démontrée.** Le site Vercel et le projet Supabase sont déclarés actifs, mais des erreurs de base de données, des délais d'attente et des échecs de tâches planifiées affectent plusieurs fonctions. L'audit ne permet pas de garantir une disponibilité continue.

Audit réalisé sur le code de la branche `health-candidate`, les déploiements Vercel, les fonctions Edge Supabase, les tâches `pg_cron`, les journaux des deux dernières heures et les contrôles de sécurité/performance disponibles.

## 1. État de l'infrastructure

| Élément | Observation | Évaluation |
|---|---|---|
| Site Vercel | Déploiement READY et domaine public résolu dans les métadonnées Vercel | Actif, mais cible de production à clarifier |
| Supabase | Projet `ACTIVE_HEALTHY` | Actif, avec erreurs réelles dans les journaux |
| Fonctions Edge | Fonctions contrôlées marquées ACTIVE | Statut actif, fonctionnement non garanti |
| API principale | Reprises temporaires et cache CDN configurés | Secours partiel |
| Collecteurs | Plusieurs tâches planifiées échouent par timeout | Dégradé |
| Base de données | 84 annulations pour statement timeout, 83 réponses PostgREST 500 et 45 réponses 504 sur deux heures | Critique |
| Connexions | 6 événements de pool saturé / acquisition expirée observés | Critique |

Le contrôle Supabase a également signalé un taux d'échec de 100 % sur les 11 requêtes Data API de ses deux fenêtres de contrôle récentes et un taux d'échec de 100 % sur les 15 requêtes de `taozoom-owner-events` de ses fenêtres de contrôle.

Les journaux Vercel consultés sur les 50 dernières minutes ne montraient pas d'erreur ni d'avertissement runtime. Cela ne contredit pas les erreurs Supabase : elles se produisent en amont des réponses affichées par le site.

## 2. Cause technique la plus probable

### Pression sur la base et les tâches planifiées

Les journaux PostgreSQL montrent :
- 84 requêtes annulées pour dépassement du délai SQL ;
- des erreurs d'acquisition de connexion dans le pool PostgREST ;
- des erreurs de connexion interrompue ;
- des échecs de démarrage de tâches planifiées.

Les tâches configurées sont notamment :
- `taozoom-collector` : toutes les 2 minutes ;
- préchauffage du cache marché : toutes les 2 minutes ;
- `taozoom-surface-health` : toutes les 15 minutes ;
- collecteur de snapshots marché : toutes les 15 minutes ;
- indexeur on-chain : toutes les 15 minutes ;
- `taozoom-chain-events` : chaque minute ;
- `taozoom-chain-decoder` : chaque minute.

Entre 18:57 et 19:00 UTC, plusieurs tâches ont échoué simultanément avec `job startup timeout`. Sur les deux heures analysées, les tâches chain-events et chain-decoder ont chacune enregistré 28 échecs ; les tâches collector et market-cache-warmup en ont chacune enregistré 15.

### Volume des tables

| Table | Lignes estimées | Taille totale |
|---|---:|---:|
| `taozoom_health_history` | 148 810 | 115 MB |
| `taozoom_chain_snapshots` | 5 842 | 93 MB |
| `taozoom_health_current` | 1 205 | 2,7 MB |
| `taozoom_market_snapshots` | 98 | 1,6 MB |

Aucune tâche de purge/archivage n'apparaît dans la liste des tâches `pg_cron` examinées. La politique de rétention des historiques doit donc être clarifiée avant que ces tables continuent de croître.

Un point d'optimisation à vérifier : le lecteur principal interroge `taozoom_chain_snapshots` en filtrant par dataset/netuid et en triant par `block_number`, alors que l'index composite « latest » observé utilise `captured_at`. Un plan `EXPLAIN (ANALYZE, BUFFERS)` doit être réalisé lorsque la base sera stabilisée, avant de créer un nouvel index.

## 3. Contrôle des secours A / B / C

| Zone | Plan A | Plan B | Plan C | Verdict |
|---|---|---|---|---|
| Overview / données réseau | Snapshots on-chain Supabase | API publique via `/api/data` | Cache CDN jusqu'à 7 jours pour les routes compatibles | Partiel : les lectures directes on-chain n'ont qu'un cache mémoire de 2 minutes |
| Root Basket | API publique et snapshots on-chain | Cache navigateur `localStorage` | Dernier cache local de positions selon l'écran | Partiel : dépendance Supabase pour les snapshots on-chain détaillés |
| Metrics | API Taoswap via proxy | Cache CDN et réessais | Cache navigateur selon la série | Plutôt bon, mais dépend encore du proxy et du cache disponible |
| Revenue / Gamma | API Taoswap et données publiques | Cache CDN | Cache navigateur avec sauvegardes progressives | Présent, mais chaque endpoint n'a pas trois fournisseurs indépendants |
| Mouvements owner | Historique TAO Data API | Ledger Taoswap | Pas de troisième historique indépendant complet | Insuffisant : l'identité owner et son cache de référence dépendent de Supabase |
| Santé | Fonction Supabase | Cache navigateur pouvant conserver jusqu'à 7 jours | Pas de registre serveur indépendant vérifié | Insuffisant pendant une panne prolongée de Supabase |
| Réalisations | Flux TAO Daily | Recherche WordPress/RSS complémentaire | Cache CDN ; dossier éditorial statique SN91 | Partiel : pas de dossier statique équivalent pour chaque subnet |
| RPC Bittensor | Nœud RPC principal | Deux autres nœuds RPC | Consensus 2 sur 3 | Bon au niveau RPC, mais les écritures restent dépendantes de Supabase |

### Défauts de cache repérés dans le code

1. `readChainSnapshotData()` lance sept lectures Supabase en parallèle, conserve le résultat uniquement en mémoire pendant deux minutes et ne possède pas de copie persistante de secours.
2. `ownerEventsCache` est alimenté après une lecture, mais le code examiné ne relit pas ce cache avant de refaire une requête. Il manque également une déduplication des requêtes simultanées.
3. Le proxy `/api/health` ne définit qu'une fenêtre courte de cache partagé. Le navigateur garde une copie locale, mais aucun cache serveur indépendant de longue durée n'a été vérifié.
4. Le secours Taoswap de l'historique owner est utile pour les transactions, mais ne remplace pas une source indépendante de l'identité protocolaire de l'owner.

## 4. Déploiement et version publique

- Branche de travail : `health-candidate`.
- Dernier commit de traduction des titres retrouvé : `02847fc575c389f629c8653cb7372cb025c73cba`.
- Le domaine `taozoom.vercel.app` est actuellement associé, dans les métadonnées Vercel, au déploiement READY basé sur le commit `92e3ba6bfd6b9851ca6caabee3a7cdc23880769c`.
- Le déploiement explicitement marqué `production` est basé sur le commit plus ancien `8210e06821b966c8d52a9c5f7c98e39164bba47a`.

Le domaine public et la cible Vercel marquée production ne pointent donc pas vers le même commit. Le dernier commit GitHub n'a pas de déploiement correspondant dans l'historique consulté. Il faut clarifier la branche de production et promouvoir uniquement un build testé.

## 5. Sécurité et sauvegardes

- Le contrôle de sécurité Supabase a remonté huit constats informatifs « RLS activé sans policy ». Ces tables refusent par défaut l'accès via les policies absentes ; ce constat n'est pas, à lui seul, une faille.
- Aucun constat critique de sécurité n'a été renvoyé par les advisors disponibles lors de ce contrôle. La vérification complète des secrets et des droits de chaque fonction reste à faire.
- Le code source est conservé sur GitHub.
- Une sauvegarde indépendante et automatisée des données opérationnelles Supabase n'a pas été vérifiée. GitHub ne sauvegarde pas à lui seul les données vivantes de la base.
- La rétention des sauvegardes gérées par Supabase et la possibilité de restauration doivent être confirmées dans les paramètres du projet.

## 6. Remédiations recommandées — ordre de priorité

### Priorité 1 — réduire les requêtes inutiles
- Réutiliser réellement le cache owner et dédupliquer les requêtes en cours.
- Éviter les sept lectures directes simultanées à chaque rafraîchissement du lecteur on-chain.
- Ajouter un cache persistant de snapshots avec date de fraîcheur et stratégie stale-if-error.
- Réduire les rafraîchissements lorsque l'onglet n'est pas visible.

### Priorité 2 — rétablir la collecte
- Espacer les tâches planifiées pour éviter leurs démarrages simultanés.
- Contrôler les durées, erreurs et chevauchements avant de modifier leurs fréquences.
- Ajouter une alerte lorsque plusieurs cycles échouent ou que les données dépassent leur âge maximal.

### Priorité 3 — vrais plans B et C
- Santé : copie serveur indépendante et copie navigateur, avec date de dernière vérification clairement affichée.
- Owner : cache local/serveur des événements et source tierce indépendante pour les transactions ; ne jamais déduire une identité owner depuis un simple détenteur Alpha.
- On-chain : conserver les trois RPC et ajouter un cache de dernier snapshot validé hors de la base principale.
- Revenue : conserver les caches et afficher explicitement « données anciennes » plutôt que des zéros en cas de panne.

### Priorité 4 — maîtrise de la croissance et reprise
- Définir une rétention par table et archiver les historiques nécessaires avant purge.
- Vérifier les sauvegardes Supabase et réaliser un test de restauration.
- Tester les scénarios : fournisseur principal indisponible, deux RPC indisponibles, Supabase indisponible, API externe limitée et cache expiré.

### Priorité 5 — publication stable
- Aligner le domaine public, la branche de production et le commit effectivement testé.
- Ne publier qu'après vérification des endpoints et des principaux écrans.
- Conserver le dernier déploiement READY comme possibilité de retour arrière.

## Verdict final

TaoZoom dispose déjà de plusieurs mécanismes de secours utiles : rotation de clés, plusieurs RPC avec consensus, cache CDN, cache navigateur et ledger Taoswap de repli. **Ils ne couvrent toutefois pas la panne de la base Supabase**, qui reste un point de dépendance commun.

Le site n'est donc pas encore qualifiable de « 24 h/24 avec plans B et C complets ». Les corrections prioritaires sont la réduction des lectures répétées, le cache on-chain persistant, la stabilisation des tâches planifiées, la rétention des données et la clarification du déploiement public.

Aucune modification de base, de fréquence cron ou de déploiement de production n'a été appliquée pendant cet audit.


---

# Correctifs appliqués après l'audit — 6 décembre 2026

## Code enregistré et déployé

### Frontend et API Vercel
- `src/assets/js/01-app.js` : snapshots on-chain sauvegardés localement jusqu'à 7 jours, rechargement du dernier snapshot validé si Supabase échoue, lectures de snapshots limitées à deux vagues de requêtes au lieu de sept simultanées, délai maximal de 10 secondes par lecture.
- `src/assets/js/01-app.js` : cache des mouvements owner en mémoire et dans le navigateur pendant 45 secondes, pour éviter de redemander les mêmes événements à chaque rafraîchissement du graphique.
- `src/api/health.js` : cache partagé de 60 secondes, revalidation jusqu'à 5 minutes et conservation d'une réponse précédente en cas d'erreur pendant 24 heures.
- Déploiement Vercel READY : `dpl_5uTACJSrK42FQMUoZzDDt4VQNxU2`, cible `production`, commit frontend `8a597c1539465233c5e88a08f932ad085a36f282`.
- L'alias public `taozoom.vercel.app` a été réaffecté à ce déploiement de production.
- Aucun log runtime Vercel de niveau error/fatal n'a été retourné sur la fenêtre de 20 minutes contrôlée.

### Fonctions Supabase actives
- `taozoom-health` v9 : cache de réponse en mémoire pendant 60 secondes, cache partagé avec stale-if-error 24 h, seuil de fraîcheur des métriques subnet ajusté à 8 h fraîches / 14 h vieillissantes pour correspondre à la rotation réelle du collecteur.
- `taozoom-owner-events` v22 : cache de réponse 30 secondes, cache runtime metadata 10 minutes, lecture des seuls champs owner/metadata nécessaires, écriture de l'identité owner uniquement lors d'une première détection ou d'un changement.
- `taozoom-chain-events` v8 : cache du curseur 3 minutes, cache des versions metadata 1 heure, lecture de la seule version metadata au lieu de 500 payloads complets, traitement jusqu'à 12 blocs par exécution.
- `taozoom-chain-decoder` v6 : cache du curseur 3 minutes, sélection limitée aux champs metadata utiles, traitement jusqu'à 12 blocs par exécution.
- `taozoom-collector` v102 : validation du jeton conservée 3 min 30 s par instance et clés API Bittensor.ai conservées 10 minutes pour limiter les appels de base de données.
- `taozoom-snapshot-collector` v4 : domaine public `taozoom.vercel.app` utilisé en premier, ancien domaine preview en repli.
- Les sources de ces fonctions sont synchronisées dans `supabase/functions/` sur GitHub.

## Réorganisation des tâches planifiées

Les tâches ont été espacées pour réduire les démarrages simultanés :
- collecteur santé : toutes les 3 minutes ;
- chain-events : minutes paires ;
- chain-decoder : minutes impaires ;
- préchauffage marché : toutes les 10 minutes ;
- surface health : toutes les 15 minutes, décalé ;
- snapshots marché : toutes les 15 minutes, décalé ;
- chain-indexer : toutes les 15 minutes, décalé.

Le script de configuration est enregistré dans `supabase/operations/cron-schedules.sql`.

## Limites encore ouvertes — ne pas considérer l'incident clos

1. **Supabase reste instable sous charge.** Les derniers retours pg_net contrôlés avant les derniers correctifs montraient encore des timeouts de 7 secondes sur chain-events/decoder et un timeout du collecteur. Une lecture SQL ultérieure a aussi échoué par timeout de connexion. Les changements de cache et de cadence sont déployés, mais il faut confirmer plusieurs cycles réussis consécutifs avant de déclarer la collecte rétablie.
2. **La capacité PostgreSQL est limitée.** `max_worker_processes=6`, `max_connections=60`, `cron.max_running_jobs=32`. Les échecs `job startup timeout` ont été observés. La configuration `max_worker_processes` est un paramètre postmaster et ne peut pas être modifiée par une simple requête SQL ; aucune modification de capacité ni redémarrage n'a été effectué.
3. **Rétention de `cron.job_run_details`.** La création d'un index et d'un nettoyage quotidien a été tentée via migration, mais Supabase a refusé car le rôle n'est pas propriétaire de cette table système. Aucun changement n'a été appliqué à cette table.
4. **Test navigateur complet.** Le déploiement et l'alias sont vérifiés dans Vercel, mais le navigateur de contrôle ne pouvait pas ouvrir directement le site/API pour simuler chaque interaction de chaque onglet. Les vérifications fonctionnelles des vues doivent encore être confirmées sur le site.
5. **Quota Vercel gratuit.** La limite de 100 déploiements/jour a été atteinte pendant cette intervention. Le build frontend READY actuellement publié contient les corrections frontend/API ; les commits ultérieurs ne concernent que les sources Edge Functions déjà déployées. Aucun nouveau build Vercel n'est possible avant le rétablissement du quota.

## Conclusion mise à jour

Les corrections de cache, la réduction des lectures répétées, la mise en cache des événements owner, le rééquilibrage des cron jobs et la synchronisation GitHub sont effectués. **TaoZoom n'est pas encore certifié disponible 24 h/24** : le point bloquant restant est la stabilité réelle de Supabase et la confirmation de cycles de collecte réussis après les correctifs. En cas de persistance des timeouts avec la cadence réduite, il faudra faire intervenir Supabase (ou augmenter la capacité du projet) plutôt que masquer les erreurs ou afficher de fausses données fraîches.


## Dernière passe de réduction de charge — après déploiement des correctifs

- `taozoom-chain-events` v8 et `taozoom-chain-decoder` v6 : validation du jeton mise en cache 3 minutes, curseur et metadata mis en cache, requêtes metadata limitées aux colonnes nécessaires.
- `taozoom-collector` v102 : validation du jeton mise en cache 3 min 30 s et clés Bittensor.ai 10 minutes.
- `taozoom-owner-events` v22 : les lectures Supabase ne récupèrent plus les payloads complets lorsque seuls l'identité owner ou le metadata hex sont nécessaires.
- Ces sources sont enregistrées dans GitHub sur `health-candidate` et les versions Supabase sont déclarées ACTIVE.

### Dernière vérification disponible

- À 20:19 UTC, les exécutions du collecteur de surface et du décodeur ont été enregistrées comme réussies par pg_cron.
- À 20:20 UTC, `taozoom-chain-events` a de nouveau rencontré `job startup timeout`.
- Les derniers journaux Edge disponibles à 20:19 montraient encore des requêtes issues des anciennes versions de chain-events/decoder, antérieures aux derniers déploiements.
- La tentative de contrôle suivante a échoué avec `Connection terminated due to connection timeout` sur la connexion SQL Supabase.

**Conséquence :** les correctifs sont déployés et enregistrés, mais la stabilité après leur activation n'a pas encore pu être démontrée. Le point bloquant reste la capacité/ disponibilité de la base et du planificateur Supabase. Il ne faut pas présenter l'incident comme résolu tant que plusieurs exécutions successives des versions courantes retournent HTTP 200 et que les collecteurs écrivent de nouvelles lignes.


## Vérification complémentaire — 7 décembre 2026

Contrôle effectué après les déploiements précédents.

### Résultats confirmés
- Les fonctions `taozoom-health` v9, `taozoom-collector` v102, `taozoom-chain-events` v8, `taozoom-chain-decoder` v6, `taozoom-owner-events` v22 et `taozoom-snapshot-collector` v4 sont toujours en statut ACTIVE.
- Entre 05:15 et 05:49 UTC, les journaux montrent encore 10 réponses HTTP 502 pour Chain Events, 10 pour Chain Decoder, 4 réponses HTTP 500 pour le collecteur, 2 pour les snapshots et 1 pour Surface Health.
- Les temps d'exécution des fonctions de chaîne montent jusqu'à 32 secondes.
- Les requêtes PostgREST côté site ont également dépassé le délai : lecture `taozoom_health_current` et lecture des snapshots `dynamic_info` interrompues avec l'erreur PostgreSQL `57014` (statement timeout). D'autres lectures de snapshots ont toutefois répondu HTTP 200.
- L'état PostgreSQL observé montrait une attente sur `LWLock / WALInsert`, indice de contention sur les écritures WAL, cohérent avec les ralentissements et timeouts.
- Le collecteur présentait des runs en échec avec des timeouts sur Burn/Buyback et la concentration owner. Deux runs étaient encore indiqués `running` sans date de fin au moment de la lecture.

### Optimisations appliquées
- Migration Supabase `taozoom_query_indexes_dec_2026` appliquée : index partiels de dernière capture pour `dynamic_info` et `emission_weights`, index de tri sur `taozoom_collector_runs.started_at`.
- Frontend `src/assets/js/01-app.js` : lecture de `dynamic_info` limitée à 200 lignes et ordonnée par `netuid`; lecture de `emission_weights` limitée à 500 lignes. Les volumes observés lors du contrôle étaient respectivement 135 et 441 lignes, donc ces limites conservent une marge au-dessus des données mesurées.

### Statut et limites
- Ces index et réductions de lecture diminuent le travail demandé à PostgreSQL, mais ne suppriment pas la contention WAL observée.
- Les cycles automatiques ne sont pas encore fiables : plusieurs fonctions continuent de renvoyer 500/502 et des requêtes sont annulées pour dépassement de délai.
- Aucune augmentation de capacité payante, aucun redémarrage du projet et aucun changement de paramètres réservés à l'administrateur n'ont été effectués.
- Le dernier changement frontend est enregistré sur `health-candidate`, mais il doit encore être déployé sur Vercel et testé en production. Le déploiement précédent ne prouve pas l'intégration de ce nouveau commit.
- TaoZoom ne doit pas être annoncé comme garanti 24 h/24 tant que plusieurs cycles consécutifs de collecte, de lecture et de reprise après erreur ne sont pas validés.


### Mise en production et surveillance — 7 décembre 2026, 05:54 UTC
- Commit frontend audité et déployé : `f3094ee06975ad94d87be5738144a34fd7e75b71`.
- Déploiement Vercel production : `dpl_3rcze4BeoLLE1gce5JBXEz6fMshV`, état `READY`; alias `taozoom.vercel.app` réaffecté à ce déploiement.
- Scan des journaux runtime Vercel sur les 10 minutes suivant la mise en ligne : aucune erreur `error/fatal` retournée.
- Les trois index de la migration `taozoom_query_indexes_dec_2026` ont été confirmés présents.
- Les anciens runs du collecteur restés bloqués en `running` plus de 20 minutes ont été clos en `failed` avec une trace explicite, sans modifier les données collectées.
- Un watchdog SQL `taozoom-collector-run-watchdog` est désormais planifié toutes les 10 minutes : il clôt les exécutions abandonnées depuis plus de 20 minutes. Il ne relance pas les collectes et ne transforme pas un échec en succès.
- Le runbook `supabase/operations/cron-schedules.sql` contient ce watchdog.

**Blocage restant :** les derniers runs observés avant la mise en ligne étaient encore en échec (timeouts Burn/Buyback et owner concentration) et les logs Supabase montraient des HTTP 500/502 et des requêtes annulées pour dépassement de délai. L'absence d'erreurs runtime Vercel ne valide pas les collectes Supabase. Il faut encore observer plusieurs cycles automatiques post-correction avant de certifier la reprise et la disponibilité continue.


### Contrôle après déploiement — 7 décembre 2026, 05:54 UTC
Les journaux Supabase consultés entre 05:49 et 05:54 UTC contiennent encore :
- 2 réponses HTTP 502 de `taozoom-chain-decoder`;
- 1 réponse HTTP 502 de `taozoom-chain-events`;
- 1 réponse HTTP 500 de `taozoom-collector`;
- 1 réponse HTTP 500 de `taozoom-snapshot-collector`.

Le watchdog est bien actif dans `cron.job` avec une fréquence de 10 minutes. Il a clôturé les exécutions anciennes bloquées, mais n'a pas réparé les timeouts des nouveaux runs.

**Conclusion opérationnelle mise à jour :** le code corrigé est en production et les garde-fous supplémentaires sont actifs, mais le service de collecte Supabase reste dégradé même après le déploiement et les index. La cause dépasse les seules requêtes frontend : les fonctions de collecte et de chaîne échouent encore. Sans accès aux réglages de capacité/maintenance du projet Supabase, aucune correction logicielle ne permet de garantir la disponibilité 24 h/24. Ne pas clôturer l'incident.


## Diagnostic et correctif complémentaire — 7 décembre 2026

### Cause affinée
- Les journaux détaillés Edge montrent des exceptions `TimeoutError: Signal timed out` dans Chain Events et Chain Decoder. Les appels Supabase REST internes utilisent des délais d'attente de 12 secondes; ce sont des requêtes vers PostgreSQL, et non le délai d'attente pg_net configuré par cron (les appels cron concernés ont un budget de 120 secondes).
- Les journaux PostgreSQL confirment des requêtes PostgREST annulées avec SQLSTATE `57014`, notamment la validation du jeton collecteur et la mise à jour des lignes d'exécution. Des démarrages de workers pg_cron échouent également.
- `pg_stat_statements` montre notamment des lectures chain-events/metadata et des opérations d'écriture du suivi collecteur avec des temps moyens élevés. La contention et les dépassements de délai PostgreSQL restent donc la cause principale observée; l'hypothèse d'un timeout pg_net à 12 secondes est écartée.
- Les recommandations Supabase consultées rappellent de limiter la concurrence cron (pas plus de 8 tâches simultanées recommandées). Le projet ne dispose que de 6 processus workers maximum, avec des démarrages de tâches qui échouent sous charge.

### Correctif code déployé
- `supabase/functions/taozoom-collector/index.ts` : les erreurs de délai d'attente réseau (`TimeoutError`, `AbortError`) ne sont plus rejouées trois fois dans `fetchJson`. Les erreurs HTTP transitoires conservent leur politique de retry. Cela évite de consommer tout le temps d'exécution sur une requête déjà expirée et permet au collecteur de passer au reste du traitement et d'enregistrer son état de reprise.
- Version Supabase `taozoom-collector` v103 active. Le fichier helper `owner-lock-health.ts` a été inclus dans le déploiement.
- Analyse statistique relancée sur `taozoom_collector_runs` et `taozoom_health_current`.

### Limites du correctif
- Les tentatives d'ajout d'un index partiel pour les métadonnées de chain-events et d'un index partiel watchdog ont été annulées par le délai SQL; aucun de ces deux index n'a été créé.
- Une vérification ultérieure a encore relevé des HTTP 502 de Chain Events autour de 07:02 UTC sur la version v8. Ces erreurs concernent le worker chain-events et doivent faire l'objet d'un correctif séparé; elles ne sont pas corrigées par le changement du collecteur v103.
- Une requête de diagnostic SQL a de nouveau expiré, ce qui confirme que l'accès PostgreSQL demeure intermittent.
- Ne pas déclarer l'incident résolu avant validation de plusieurs cycles post-v103 et reprise stable des tâches chain-events/decoder.


### Réorganisation des planifications — 7 décembre 2026
Les huit tâches automatiques ont été réorganisées pour éviter les démarrages simultanés :
- Chain Events : minutes 0,3,6… (toutes les 3 minutes).
- Chain Decoder : minutes 1,4,7… (toutes les 3 minutes).
- Santé : minutes 2,5,8… (toutes les 3 minutes).
- Surface Health : 9,24,39,54.
- Snapshots marché : 10,25,40,55.
- Chain Indexer : 11,26,41,56.
- Cache marché : 12,27,42,57.
- Watchdog : 13,28,43,58.

La rotation Santé conserve donc sa cadence de trois minutes (environ 6h42 pour 134 subnets), mais ses lancements sont séparés de ceux des deux fonctions de chaîne. Les autres tâches ont chacune leur créneau distinct. Les huit jobs sont actifs et les nouvelles expressions ont été confirmées dans `cron.job`.

### Résultat de contrôle après déploiement v103
- Le collecteur v103 a été appelé par cron, mais a encore renvoyé HTTP 500 après environ 12,8 secondes.
- Le snapshot collector a encore renvoyé HTTP 500 après environ 8,1 secondes.
- Chain Events et Chain Decoder ont encore renvoyé HTTP 502 après environ 12 secondes, sur leurs versions v8 et v6.
- Les corps de réponse confirment des `TimeoutError: Signal timed out`; les logs PostgreSQL confirment des requêtes annulées SQLSTATE `57014` et des difficultés de démarrage de workers cron.
- La correction v103 réduit les retries réseau superflus, mais ne résout pas les délais des requêtes PostgreSQL. La nouvelle planification doit maintenant être observée sur plusieurs cycles.
- L'indexation supplémentaire a échoué sur statement timeout et n'a pas été appliquée. Les index précédemment créés restent présents.

**Statut :** amélioration du code et du calendrier effectuée; service toujours dégradé. La base PostgreSQL continue d'interrompre des requêtes. L'incident reste ouvert.


### Nettoyage du run abandonné — 7 décembre 2026
Le run collecteur `7385`, resté `running` depuis 06:42 UTC sans mise à jour, a été clôturé manuellement à 07:11:39 UTC avec le statut `failed` et une note watchdog. Aucun indicateur de santé n'a été forcé en succès. Le watchdog automatique est désormais placé à un créneau distinct; il reste à vérifier qu'il s'exécute lui-même sur les prochains cycles.


### Suppression du round-trip d'authentification PostgreSQL — 7 décembre 2026
Les réponses `net._http_response` ont confirmé que plusieurs fonctions échouaient précisément pendant l'étape `authenticate` : Chain Indexer (8 s), Snapshot Collector (8 s), Collector (12 s), Chain Events et Decoder (12 s). Elles appelaient toutes le RPC PostgreSQL `taozoom_validate_collector_token`, qui subissait les timeouts de la base.

Correctif appliqué :
- Le jeton de 64 caractères reste conservé dans Supabase Vault et continue d'être transmis par les tâches planifiées.
- Son empreinte SHA-256 est calculée côté serveur et comparée localement dans les Edge Functions. Le jeton en clair n'est ni ajouté au dépôt ni écrit dans les logs.
- Suppression du round-trip REST vers PostgreSQL uniquement pour valider ce jeton; les accès DB nécessaires aux données et écritures restent inchangés.

Versions déployées et actives :
- `taozoom-collector` v104
- `taozoom-chain-events` v9
- `taozoom-chain-decoder` v7
- `taozoom-chain-indexer` v16
- `taozoom-snapshot-collector` v5
- `taozoom-surface-health` v2

Ce changement cible directement les timeouts d'authentification observés. Il ne garantit pas encore que les lectures/écritures de données suivantes aboutiront : les premiers cycles planifiés après ces versions doivent encore être contrôlés.


### Résultat du correctif d'index — 7 décembre 2026
- L'index partiel `taozoom_chain_events_metadata_idx` a finalement été créé avec un délai SQL de construction adapté, après l'échec de la tentative précédente.
- Vérification par `EXPLAIN` : la requête de recherche des versions metadata utilise maintenant `Index Scan using taozoom_chain_events_metadata_idx`, au lieu de parcourir les snapshots `chain_events`.
- Le premier cycle Decoder v7 après validation locale du jeton a répondu HTTP 200 : 12 blocs décodés, 305 événements pertinents, durée environ 5,0 secondes.
- Le premier appel Chain Events après validation locale a échoué avant la création de cet index; son prochain cycle doit confirmer l'amélioration de la lecture metadata.


### Premier cycle Santé réussi après v104 — 7 décembre 2026, 07:17 UTC
- Le cron `taozoom-health-collector` a démarré sans erreur de worker.
- Le collecteur v104 a répondu HTTP 200, subnet 94 (Cathedral), 7 indicateurs enregistrés, 7 lignes d'historique, statut `success`.
- Cela confirme que la validation locale du jeton a supprimé le blocage d'authentification pour le collecteur sur ce cycle.
- Le Decoder v7 a également répondu HTTP 200 au cycle précédent : 12 blocs traités et 305 événements pertinents.
- Il faut encore confirmer plusieurs cycles Santé consécutifs, le prochain Chain Events après l'index metadata, puis les snapshots et le Chain Indexer.


### Décodage accéléré — 7 décembre 2026, 07:22 UTC
- Decoder v8 a traité 60 blocs en un seul cycle, de 9663909 à 9663968.
- 1 367 événements pertinents ont été décodés, sans échec, en 5,8 secondes.
- Cette mesure valide le lot de 60 pour le décodage et accélère le rattrapage de l'historique brut.
- Chain Events v10 avait encore échoué car les nœuds publics refusaient le lot de 60 hashes. La version v11 découpe maintenant les requêtes de hashes en lots de 12, tout en gardant un lot de traitement de 60 blocs; son prochain cycle doit valider ce correctif.


### Second cycle Santé réussi — 7 décembre 2026, 07:23 UTC
- Le collecteur v104 a répondu HTTP 200 pour le subnet 96 (Verathos) : 7 indicateurs et 7 lignes d'historique, statut `success`.
- Le cycle Santé précédent (subnet 94) avait également réussi; le subnet 95 avait été partiel uniquement à cause d'un HTTP 404 sur le dépôt GitHub associé, sans erreur PostgreSQL.
- L'index `taozoom_chain_events_metadata_idx` est utilisé par le planificateur PostgreSQL : 6 scans, 35 lignes lues, 34 récupérées au dernier relevé.


### Optimisations supplémentaires — 7 décembre 2026, 07:25 UTC
- `taozoom-chain-events` v12 déployée : lot maximum réduit de 60 à 12 blocs par exécution, afin de raccourcir les appels RPC et limiter les délais d'exécution.
- `taozoom-collector` v105 déployée : le backfill global des verrous owner, lorsqu'il échoue, n'est plus retenté à chaque passage du collecteur. Un délai de reprise de 6 heures est enregistré dans `taozoom_collector_state`; les derniers états owner vérifiés sont conservés. Une réussite ultérieure marque le backfill terminé.
- Déploiements Supabase confirmés ACTIVE pour ces deux nouvelles versions.
- Les sources correspondantes sont sauvegardées dans la branche `health-candidate`.

### Planification constatée à 07:25 UTC
- Health collector : toutes les 3 minutes.
- Chain Events : toutes les 3 minutes, décalé par rapport au collecteur.
- Chain Decoder : toutes les 3 minutes, décalé par rapport aux deux autres.
- Watchdog : quatre exécutions par heure, espacées de 15 minutes.
Les journaux examinés jusqu'à 07:05 UTC contiennent encore des HTTP 500/502, mais ils précèdent le déploiement v105/v12. Il est donc nécessaire de contrôler les exécutions qui suivent 07:25 UTC avant de conclure sur l'efficacité des changements.


### Premier contrôle après déploiement — 7 décembre 2026, 07:28 UTC
Les journaux confirment l'utilisation des nouvelles versions et trois réponses positives consécutives :
- Chain Events v12 : HTTP 200 en 3,94 s; le snapshot `chain_events` a été actualisé à 07:27 UTC, bloc 9 664 714.
- Chain Decoder v8 : HTTP 200 en 7,97 s.
- Collector v105 : HTTP 200 en 5,85 s.
- Le backfill global owner-lock est maintenant marqué terminé dans `taozoom_collector_state`.
- Aucun run collector n'est resté bloqué plus de 20 minutes au contrôle.

### Limites toujours constatées
- Sur les 1 205 lignes de santé couvrant 134 subnets, 310 seulement avaient été actualisées dans les 8 dernières heures au moment du contrôle.
- Les indicateurs API et burn étaient à jour pour les 134 subnets; les autres indicateurs n'avaient que 7 lignes récentes chacun. La rotation complète des subnets n'est donc pas encore démontrée.
- Les 133 lignes owner concentration sont anciennes (aucune actualisée dans les 8 dernières heures).
- Le dataset `dynamic_info` reste ancien (dernière capture le 6 décembre à 18:00 UTC), tandis que `emission_weights` a une capture récente à 07:26 UTC.
- Les dernières statistiques sur une heure comptaient encore des exécutions collector en échec/partielles, malgré les premiers HTTP 200 des nouvelles versions.

### Répartition des tâches planifiées
Les tâches auxiliaires ont été davantage espacées dans `cron.job` pour éviter leur regroupement autour des mêmes minutes. Les fréquences de base (collecteur Santé, Chain Events et Chain Decoder) restent inchangées. Le fichier `supabase/operations/cron-schedules.sql` reflète les horaires appliqués.

**Conclusion à 07:28 UTC :** les nouvelles versions ont réussi un premier cycle observé et Chain Events recommence à écrire des snapshots. C'est un progrès vérifié, pas encore une validation de disponibilité 24/7 : il faut encore vérifier la continuité sur plusieurs cycles et le rafraîchissement complet des 134 subnets, en particulier owner, dynamic_info et les indicateurs de santé.


### Archive RPC public et consensus renforcé — 7 décembre 2026, 07:30 UTC
- Ajout du point d'accès archive public officiel de Bittensor aux collecteurs Chain Events et Chain Indexer, en complément des trois RPC existants.
- Chain Events v13 et Chain Indexer v17 déployés et ACTIVE.
- Chain Events v13 a validé 12 blocs consécutifs (9 664 715 à 9 664 726) avec consensus 2-of-4; les snapshots indiquent deux sources concordantes, dont l'archive, et ont été enregistrés à 07:30 UTC.
- Le mécanisme historique accepte également un résultat d'archive unique explicitement identifié lorsque les autres nœuds sont prunés ou limités; ce cas est conservé comme confiance dégradée, pas comme consensus normal.
- Premier essai de Chain Indexer v17 : échec HTTP 502 causé par une contrainte SQL `provider_count <= 3`, devenue incompatible avec le quatrième RPC. Ce problème de schéma a été corrigé immédiatement par migration : `provider_count <= 4`.
- Migration SQL sauvegardée dans `supabase/migrations/20261207073000_allow_four_rpc_providers_chain_snapshots.sql`.
- Le prochain déclenchement du Chain Indexer a été avancé à 07:31 UTC pour tester le correctif, puis la fréquence de 15 minutes est conservée.

Références techniques : la documentation Bittensor décrit un endpoint archive public pour les lectures historiques; le SDK communautaire consulté confirme l'accès HTTP `https://archive.chain.opentensor.ai`. Les sources de contexte sont la documentation officielle Bittensor et la référence publique du client RPC.


### Vérification après migration SQL — 7 décembre 2026, 07:32 UTC
Le correctif de contrainte est confirmé : `provider_count <= 4`. Le nouveau déclenchement du Chain Indexer v17 a réussi :
- HTTP 200, durée 54,1 s, aucune erreur déclarée.
- Capture `alpha_prices` : 135 lignes.
- Capture TAO/USD : valeur fraîche, quatre sources concordantes.
- `block_emission` actualisé.
- Root Basket : 191 validateurs, 133 subnets, 7 792 positions Alpha.
- Émissions : 9 subnets traités (netuids 64 à 72), avec quatre sources concordantes sur la plupart des lignes.
Le collecteur Santé v105 a également répondu HTTP 200 à 07:32:05 UTC pour le subnet 99, avec 7 indicateurs enregistrés.

Chain Events v13 a répondu HTTP 200 et enregistré 12 blocs consécutifs à 07:30 UTC. Chain Decoder v8 a décodé 60 blocs à 07:31 UTC sans erreur.

**Point restant :** ces réussites valident le redémarrage du pipeline après correction, mais pas encore la rotation complète des 134 subnets ni le rafraîchissement du dataset `dynamic_info` (prévu sur le passage horaire du début d'heure). La durée du Chain Indexer (54 s) reste à surveiller. L'incident reste ouvert jusqu'à plusieurs cycles stables.


### Validation du lot complet Chain Events — 7 décembre 2026, 07:36 UTC
- Chain Events v14, lot de 60 blocs : HTTP 200, 60 blocs sauvegardés sans erreur, durée 9,94 s.
- Plage enregistrée : blocs 9 664 739 à 9 664 798; consensus 2-of-4, quatre nœuds joignables.
- Chain Decoder v8 : 60 blocs décodés, 1 170 événements pertinents, aucune erreur, durée 9,80 s.
- Collecteur Santé v105 : succès consécutifs sur les subnets 97, 98, 99 et 100, sept indicateurs enregistrés à chaque passage.
- Le nombre de lignes `chain_events` est monté à 3 270 et `chain_activity` à 2 802. La reprise de l'historique est effective.
- Le retard d'historique est encore d'environ 3 930 blocs; avec 60 blocs par cycle de 3 minutes et environ 15 nouveaux blocs produits par cycle, le retard devrait diminuer progressivement si les cycles restent réussis.
- `dynamic_info` n'a pas encore été rafraîchi : son passage global est conditionné au créneau de début d'heure; prochain test attendu à 08:01 UTC.

Ce contrôle confirme un premier cycle complet du lot de 60 blocs, après le cycle partiel de 12 blocs observé avant l'activation de v14. Il faut encore confirmer plusieurs cycles v14 consécutifs et le rafraîchissement global de `dynamic_info`.


### Deuxième cycle Chain Events v14 — 7 décembre 2026, 07:39 UTC
- Deuxième cycle v14 consécutif : HTTP 200, 60 blocs sauvegardés (9 664 799 à 9 664 858), consensus 2-of-4, durée 11,83 s, aucune erreur.
- La collecte de santé continue : subnet 101 enregistré avec 7 indicateurs; le contrôle de surface a actualisé les 134 subnets sans erreur (HTTP 200, 4,41 s).
- Un appel Chain Decoder v8 a toutefois retourné HTTP 546 `WORKER_RESOURCE_LIMIT` à 07:37. Le cycle précédent avait décodé 60 blocs avec succès. Ce nouvel échec est isolé à ce stade; il doit être surveillé sur le déclenchement suivant.


### Correction Chain Decoder — 7 décembre 2026, 07:40 UTC
- Deux appels successifs Chain Decoder v8 ont renvoyé HTTP 546 `WORKER_RESOURCE_LIMIT`.
- Réduction du lot de 60 à 40 blocs par exécution, afin de diminuer la charge mémoire/CPU de chaque invocation.
- Fréquence passée de toutes les 3 minutes à toutes les 2 minutes. Débit nominal conservé à 20 blocs/minute, équivalent à la cadence d'arrivée des événements.
- Nouvelle version Chain Decoder v9 déployée et ACTIVE.
- Le runbook `supabase/operations/cron-schedules.sql` reflète le nouvel horaire.
- Validation attendue sur les prochains appels; ne pas considérer la correction confirmée tant que plusieurs exécutions v9 n'ont pas réussi sans HTTP 546.


### Premier cycle Chain Decoder v9 — 7 décembre 2026, 07:43 UTC
- Nouvelle version v9, lot de 40 blocs : HTTP 200, 40 blocs décodés, 1 627 événements pertinents, aucune erreur, durée 5,36 s.
- Chain Events v14 : nouveau lot de 60 blocs complet (9 664 859 à 9 664 918), HTTP 200, consensus 2-of-4, durée 23,73 s.
- Snapshot Collector v5 : HTTP 200.
- Les deux pipelines bruts et décodés avancent de nouveau; la cadence du décodeur est maintenant de 40 blocs toutes les 2 minutes, soit 20 blocs/minute.
- Le premier succès v9 est encourageant, mais il faut confirmer plusieurs exécutions consécutives sans HTTP 546.


### Deuxième cycle Chain Decoder v9 — 7 décembre 2026, 07:46 UTC
- Deuxième exécution v9 confirmée : HTTP 200, 40 blocs décodés (9 664 358 à 9 664 397), 1 335 événements pertinents, aucune erreur, durée 4,21 s.
- Chain Events v14 a également réussi un troisième lot de 60 blocs (9 664 919 à 9 664 978), HTTP 200, consensus 2-of-4, durée 44,96 s.
- Le retard historique diminue; les deux flux ont maintenant des cycles récents consécutifs sans 500/502/546.
- Les données `owner` sont volontairement rafraîchies une fois par jour par subnet; leur ancienneté actuelle n'est pas assimilée à une panne de collecte en continu. Le cycle complet des indicateurs de santé (rotation de 134 subnets) doit encore se terminer.
- Le snapshot global `dynamic_info` est prévu au passage de l'indexeur à 08:01 UTC; sa mise à jour n'est pas encore confirmée.


### Vérification suivante — 7 décembre 2026, 07:47 UTC
- Chain Decoder v9 : deuxième exécution réussie après réduction du lot, HTTP 200, 40 blocs décodés, 962 événements pertinents, aucune erreur, durée 3,26 s.
- Chain Indexer v17 : HTTP 200; capture de 135 prix Alpha, prix TAO/USD frais, émission de bloc, Root Basket (191 validateurs, 133 subnets, 7 793 positions Alpha) et 9 nouveaux subnets pour les poids d'émission.
- Collecteur Santé v105 : subnet 104 enregistré avec 7 indicateurs, HTTP 200.
- Aucun nouveau HTTP 546 observé sur les deux premières exécutions v9.


### Synthèse des journaux — 7 décembre 2026, 07:48 UTC
Fenêtre contrôlée : 07:30–07:48 UTC.
- Chain Events : 5 appels HTTP 200, durée moyenne 19,6 s, maximum 45,2 s.
- Chain Decoder : 5 appels HTTP 200 et 2 HTTP 546. Les deux 546 appartiennent à v8 avant le passage à v9; les deux premières exécutions v9 observées ont réussi.
- Chain Indexer : 2 appels HTTP 200 et 1 HTTP 502. Le 502 correspond à la première exécution v17 avant correction de la contrainte SQL; les deux exécutions suivantes ont réussi après migration.
- Collector : 5 appels HTTP 200, durée moyenne 4,36 s.
- Snapshot Collector : 1 appel HTTP 200.
- Surface Health : 1 appel HTTP 200, 134 subnets actualisés.

Cette fenêtre montre une reprise opérationnelle nette, mais la disponibilité 24/7 reste non certifiée tant que la rotation Santé complète et le snapshot global `dynamic_info` n'ont pas été validés, et que les cycles continuent sans nouvelles erreurs de ressources.
