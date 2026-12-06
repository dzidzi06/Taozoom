# Audit de fiabilité TaoZoom — 6 décembre 2026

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
