# TaoZoom — audit autonomie et continuité
Date : 9 décembre 2026
Branche de travail : `health-candidate`
Projet Supabase : `pathzbfbsgztwgdhkvxp`

## Périmètre réalisé (étapes 1 à 5)
La PWA / application installable est volontairement hors périmètre.

### 1. État de l'architecture existante
- Frontend statique servi par Vercel (racine du projet : `src`).
- Base Supabase utilisée pour les états de collecte, l'historique santé, les snapshots de marché, les snapshots de chaîne, les détails subnet et les caches Root.
- Dix Edge Functions Supabase sont actives au moment de l'audit : collecteur principal, collecteur de snapshots, indexeur chaîne, événements chaîne, décodeur, santé, santé des interfaces, mouvements owner, cache Root et proxy Taoswap.
- Les tâches planifiées Supabase actives comprennent le collecteur santé (toutes les 3 min), les snapshots marché (15 min), l'indexeur chaîne (15 min), les événements chaîne (3 min), le décodeur (2 min), le contrôle des interfaces (15 min), le réchauffement du cache marché et le watchdog des collectes.

### 2. Contrôles de fonctionnement observés
- Le collecteur santé a enregistré 135 subnets lors de son dernier passage consulté, sans erreur.
- Les 135 lignes de détails subnet avaient une dernière réussite et aucun champ `last_error` au moment du contrôle.
- Les snapshots marché contenaient les six jeux de données attendus : prix TAO, métriques réseau Taoswap, historique réseau 30 jours, métriques subnet, pools et émissions.
- Les snapshots chaîne contenaient onze jeux de données, dont prix Alpha, émissions, activité et événements de chaîne, informations dynamiques, pondérations d'émission, Root Basket et santé RPC.
- L'indexeur chaîne utilisait cinq fournisseurs RPC et un quorum de deux réponses. Les dernières exécutions consultées avaient répondu HTTP 200.
- Le watchdog est actif et clôture les collectes restées en état `running` plus de vingt minutes.
- Sur les 24 dernières heures consultées : 544 exécutions `success` et 32 `partial`. Les cas partiels inspectés correspondent notamment à des profils publics HTTP 502, des liens GitHub 404 ou des mesures owner non applicables/absentes. Ils ne signifient pas que les sept autres indicateurs du subnet n'ont pas été enregistrés.

### 3. Lecture des données : base TaoZoom prioritaire
Le point d'entrée `src/api/data.js` a été modifié pour les six flux de marché couverts par les snapshots :
1. lire d'abord le dernier snapshot public stocké dans Supabase ;
2. le servir directement s'il est dans sa fenêtre de fraîcheur ;
3. sinon interroger le fournisseur en direct ;
4. si le fournisseur échoue, servir le dernier snapshot stocké jusqu'à sept jours, en exposant les en-têtes `X-TaoZoom-Data-Source`, `X-TaoZoom-Snapshot-At` et `X-TaoZoom-Snapshot-Age-Seconds`.

Fenêtres de fraîcheur : prix TAO et métriques réseau 30 minutes ; métriques, pools et émissions subnet 5 heures ; historique réseau Taoswap 26 heures.

Cette lecture utilise uniquement la clé publique Supabase et une table ayant un droit SELECT public avec RLS. Si les variables publiques Supabase ne sont pas présentes sur Vercel, le code revient sans blocage au fournisseur habituel. La présence effective de ces variables dans Vercel reste à confirmer : l'accès Vercel renvoie actuellement 403.

Les autres routes (données détaillées par subnet, revenus, détenteurs, transactions, etc.) n'ont pas toutes été migrées vers une lecture DB-first. Elles conservent leurs mécanismes actuels de cache et de secours. Ne pas considérer l'autonomie de toutes les routes comme terminée.

### 4. Sources de secours
- Collecteur marché : fournisseur direct, puis proxy de production, puis proxy preview ; vérification de fraîcheur avant d'accepter un proxy.
- Important : les deux proxys Vercel ne sont pas des fournisseurs de données indépendants ; ils dépendent du même fournisseur amont. Le snapshot Supabase est le secours durable pour les six flux ci-dessus.
- Chaîne : cinq endpoints RPC distincts, contrôle de cohérence par quorum, snapshots conservés en base.
- Root Basket : cache central Supabase, rotation des clés Bittensor.ai, verrou anti-concurrence et retour de la dernière valeur persistée si le rafraîchissement échoue.
- Pour les données sans snapshot local, le fallback peut encore dépendre de l'API externe et/ou du cache CDN.

### 5. Sauvegardes et récupération
Le script `scripts/backup-checkpoint.mjs` exporte désormais :
- les données santé courantes et un historique santé récent ;
- les dernières exécutions de collecte ;
- les caches et historiques d'identité owner ;
- les détails subnet ;
- le dernier snapshot de chaque couple dataset/netuid de chaîne ;
- tous les snapshots marché des 30 derniers jours ;
- tous les snapshots chaîne des 7 derniers jours ;
- l'état de collecte après suppression des champs sensibles.

Le workflow GitHub Actions archive le checkpoint et le conserve 30 jours. Il est planifié quotidiennement à 02:23 UTC. Le workflow présent sur la branche par défaut `main` a été corrigé pour extraire le code de `health-candidate`, branche qui contient le projet actif. Le test d'exécution du 9 décembre a échoué avant l'export, car le secret GitHub `SUPABASE_SERVICE_ROLE_KEY` est absent. Aucun fichier de sauvegarde n'a donc été produit par ce test.

Limites : ce checkpoint n'est pas un dump intégral de Supabase. Il ne contient pas les utilisateurs Auth, les fichiers Storage, les secrets Vault, les secrets Edge Functions, ni tout l'historique plus ancien que les fenêtres annoncées. Il ne remplace pas une sauvegarde native/PITR Supabase.

### 6. Surveillance et limites connues
- Les collecteurs, le watchdog et l'endpoint de santé existent déjà ; leurs tâches planifiées ont été observées actives et leurs appels récents ont réussi.
- Un workflow GitHub Actions de surveillance de production est maintenant planifié toutes les 15 minutes sur la branche par défaut. Il vérifie la page d'accueil, la fraîcheur du prix TAO, la liste des subnets et les métriques réseau Taoswap. Son premier test réel sur le site de production a réussi. En cas d'échec, il ouvre un incident GitHub ou ajoute un commentaire à l'incident déjà ouvert, afin de fournir une alerte persistante.
- Les journaux d'exécution Supabase récents montrent des réponses HTTP 200 pour les collecteurs consultés.
- L'accès à l'API de gestion Vercel renvoie 403 ; les variables d'environnement, les logs de runtime et le statut du déploiement ne peuvent donc pas être confirmés depuis cette session.
- Aucun engagement de disponibilité 100 % ne peut être déduit de ces contrôles.
- Les alertes proactives hors GitHub Actions ne sont pas encore prouvées. Le contrôle automatique existe, mais il faut encore vérifier la notification en cas de panne prolongée.
- La collecte de certains indicateurs owner et profils sociaux peut rester partielle selon la disponibilité des sources et la nature du subnet.

## Commits de cette séquence
- `b95c27f` — export marché 30 jours et chaîne 7 jours dans le checkpoint.
- `c876665` — workflow de sauvegarde sur la branche active.
- `bbdcba2` — lecture prioritaire des snapshots Supabase pour les six flux marché.
- `4cab9fa` — correction de normalisation URL du client Supabase.
- `c6f7862` — correction du workflow quotidien sur la branche par défaut `main`.
- `155a777` — surveillance de production toutes les 15 minutes, workflow actif sur `main`.
- `d8581db` — incident GitHub automatique en cas d'échec du contrôle de production.
- `361de27` — même alerte intégrée à la branche de travail pour validation.
- `3864702` — déclenchement de validation du moniteur sur `health-candidate`.
- `af2e1de` — clé publique Supabase de repli pour les lectures DB-first ; elle est publishable et reste soumise à RLS.
- `cc93df9` — essai du checkpoint : arrêt explicite faute de secret privé GitHub.

## Vérifications à terminer
- Confirmer que `SUPABASE_URL` et `SUPABASE_PUBLISHABLE_KEYS` sont définies dans l'environnement Production Vercel.
- Validation GitHub Actions après le correctif de syntaxe : réussie (JavaScript, script de sauvegarde, contrôles Deno et tests owner lock).
- Validation réelle du moniteur de production : réussie (page, prix TAO, subnets, Taoswap).
- Exécuter un checkpoint manuel depuis GitHub Actions et vérifier l'archive produite avant de considérer la sauvegarde étendue validée.
- Tester la panne simulée d'un fournisseur pour les six routes DB-first et vérifier le retour du snapshot périmé.
- Étendre progressivement la lecture DB-first aux routes critiques restantes, sans changer leurs formats JSON avant tests.


## Mise à jour de vérification — 10 décembre 2026, 09:08 UTC

Contrôles en lecture seule effectués sur le projet Supabase actif :

- Projet Supabase : état `ACTIVE_HEALTHY`.
- Les huit tâches planifiées TaoZoom sont actives.
- Sur les dernières 24 heures, les huit tâches présentent uniquement des exécutions `succeeded` dans `cron.job_run_details` : 2 158 exécutions réussies au total, aucune exécution échouée retournée par cette requête.
- Dernières exécutions observées : santé 09:08 UTC ; décodeur 09:07 ; événements chaîne 09:06 ; watchdog 09:06 ; indexeur 09:01 ; warmup 09:03 ; snapshots marché 08:57 ; santé de surface 08:54.
- Les snapshots marché sont bien alimentés : prix TAO et métriques Taoswap capturés à 08:57 UTC ; métriques, pools et émissions subnet capturés à 08:11 UTC sur le créneau 08:00, avec 137 lignes par payload.
- Les trois familles de contrôles Supabase (sécurité, performance, santé) ont répondu `complete` sans issue remontée au seuil warning.

Point de vigilance : deux événements de niveau `error` sont présents dans les logs de la fonction `taozoom-chain-events` sur la période, alors que les exécutions cron correspondantes sont déclarées réussies. Les journaux disponibles ne donnent pas le message d'erreur associé ; il faut corréler ces événements aux identifiants d'exécution avant de conclure qu'ils sont bénins. Des avertissements périodiques existent aussi sur `taozoom-chain-decoder`.

Le dernier correctif de chronologie owner est disponible sur `health-candidate` au commit `122e04f`, avec aperçu Vercel `READY`. Il n'est pas encore dans la production `main`.

Le checkpoint quotidien reste non validé tant que le secret privé GitHub `SUPABASE_SERVICE_ROLE_KEY` n'a pas été ajouté par le propriétaire du dépôt et que l'archive n'a pas été produite puis vérifiée. Ne jamais placer cette clé dans le code ou dans une conversation.


Complément de corrélation des logs : les deux événements `error` de `taozoom-chain-events` correspondent à deux requêtes HTTP 502 d'environ 20–22 secondes. Les autres requêtes de cette fonction relevées dans l'échantillon sont HTTP 200 et les tâches cron restent `succeeded`. Il s'agit donc de deux échecs ponctuels de requête masqués par la continuité des exécutions, pas d'une preuve d'interruption générale. La cause amont reste à identifier ; conserver ce point dans les anomalies à traiter.


Contrôle GitHub complémentaire du 10 décembre : le moniteur planifié sur `main` a une exécution `schedule` réussie à 06:32 UTC. La liste des artefacts du dépôt ne contient actuellement aucun checkpoint `taozoom-recovery` ; la sauvegarde automatique n'est donc pas encore démontrée en production.


## Vérification de continuité chaîne — 10 décembre 2026, 09:16 UTC

Contrôle complémentaire des snapshots chaîne dans Supabase :

- `chain_events` : bloc le plus récent 9 690 821, capturé à 09:15:07 UTC ; 7 200 lignes conservées, cohérentes avec la rétention de 24 h ; confiance du dernier lot `2-of-5`.
- `alpha_prices`, `block_emission`, `emission_weights`, `root_basket_flows`, `root_baskets`, `rpc_health` et `tao_usd_price` : dernier bloc observé 9 690 826 à 09:16:04 UTC.
- `chain_activity` : bloc 9 690 806 à 09:13:02 UTC.
- `dynamic_info` : bloc 9 690 751 à 09:01:02 UTC.
- `root_basket_history` : dernière capture 07:46:02 UTC.

Conclusion : malgré les deux réponses HTTP 502 ponctuelles observées sur le collecteur d'événements à 00:12 et 03:30 UTC, l'indexation a repris et les événements sont à moins de quelques blocs du dernier bloc chaîne capturé par les autres datasets à 09:16 UTC. Aucun rattrapage massif n'est actuellement nécessaire. Les deux erreurs restent à diagnostiquer ; le dernier état des données est toutefois frais.


## Optimisations quotas Supabase — 10 décembre 2026

- Nettoyage de `taozoom_health_history` : conservation glissante de 7 jours ; suppression des entrées antérieures. Le nettoyage quotidien est planifié à 03:17 UTC via pg_cron (job 16).
- `VACUUM FULL ANALYZE` exécuté sur `taozoom_health_history` : taille de table ramenée de 158 MB à 95 MB.
- `chain_activity` : suppression du champ `events` volumineux sur les anciennes lignes ; conservation des numéros de blocs, dates, compteurs, catégories, hashes et autres champs de résumé. Les nouvelles écritures sont compactes.
- `chain_events` : les blocs déjà décodés jusqu'au curseur 9 691 226 ont été supprimés ; 16 blocs en attente ont été conservés à ce moment. Le décodeur v11 conserve désormais une fenêtre de sécurité de cinq blocs derrière le curseur et ne supprime pas les blocs en attente.
- `VACUUM FULL ANALYZE` exécuté sur `taozoom_chain_snapshots`.
- Taille réelle PostgreSQL mesurée après compactage : 194 MB (avant intervention : 882 MB sur le tableau de bord utilisateur). Les tables principales mesurées : snapshots 174 MB, historique santé 95 MB.
- Déploiement Supabase `taozoom-chain-decoder` version 11, SHA `24df17d50f17e28eba97ec7f523e69639fd951d9b057fa028187747482e7fb3e`.
- Code associé sauvegardé sur `health-candidate`, commit `f639ba636122a0db0e80264fcf805aac8f8d191a`.
- À recontrôler : le curseur d'activité était au bloc 9 691 226 à 10:42 UTC tandis que les événements bruts montaient au bloc 9 691 256 ; le décodeur doit rattraper ce retard après ses prochaines exécutions. La consommation Egress est cumulative sur le cycle et ne diminue pas rétroactivement après le nettoyage ; mesurer son rythme futur dans le tableau Usage.


## Contrôle complémentaire des quotas — 10 décembre 2026, 12:20 CET

- PostgreSQL database size mesurée : 183 MB (192,100,019 bytes).
- Tables principales : `taozoom_health_history` 95 MB ; `taozoom_chain_snapshots` 39 MB ; `cron.job_run_details` 10 MB après rétention.
- `chain_activity` : 30,030 lignes, 11.1 MB de payload, zéro ligne avec le champ brut `events`; les nouveaux blocs continuent d'arriver jusqu'au bloc 9,691,436.
- `chain_events` : 20 blocs en attente au dernier relevé, blocs 9,691,417 à 9,691,436. Le job decoder (job 14) est actif toutes les 2 minutes et ses dernières exécutions SQL sont réussies.
- Rétention Cron : 5,179 lignes antérieures à 7 jours supprimées ; table ramenée de 23 MB à 10 MB. Job pg_cron 17 actif chaque jour à 03:27 UTC.
- Rétention santé : job 16 actif chaque jour à 03:17 UTC ; 116,005 entrées environ sur 7 jours.
- Analyse des logs REST sur 24h : 3,358 GET de snapshots par les fonctions Edge, 282 GET de snapshots depuis navigateurs, 577 écritures de santé. Les journaux n'exposent pas de taille fiable des corps de réponse (content-length absent ou nul) ; ils ne permettent donc pas d'attribuer précisément les 6 GB d'Egress au niveau des octets.
- Les métriques Egress du tableau de bord Supabase restent la source de vérité pour mesurer le débit. Ne pas réduire davantage la rétention santé sans audit des consommateurs UI et des besoins d'historique.

## Optimisation PostgREST Egress — 2026-12-10

Analyse des journaux PostgREST sur 24 h :
- `taozoom_chain_snapshots` : 3 754 lectures GET observées, dont 3 351 depuis des fonctions Edge et 257 depuis des navigateurs.
- `taozoom_health_current` : 1 390 lectures GET internes, avec pagination sur 1 000 lignes puis le reliquat.
- `taozoom_collector_state` : 799 lectures GET internes.
- Les journaux n'exposent pas systématiquement les octets de réponse ; ces compteurs mesurent les requêtes, pas l'Egress exact en Go.

Corrections appliquées :
- `taozoom-chain-events` : fusion de la lecture du curseur et de l'état de métadonnées dans une seule requête PostgREST étroite. Suppression du scan séparé de 50 versions de métadonnées à chaque exécution. Le collecteur conserve son quorum RPC 2-sur-5 et recharge les métadonnées lors d'un changement de version.
- Fonction Supabase déployée en version 18. Exécution observée après déploiement : HTTP 200. La requête combinée a retourné 89 octets dans le journal ; elle remplace les deux anciennes lectures du curseur et des métadonnées.
- `taozoom-health` : les deux lectures distinctes de `taozoom_collector_state` sont regroupées en une seule requête filtrée sur les deux clés.
- La fonction de santé a été déployée en version 18. Les journaux n'affichent pas encore d'appel post-déploiement permettant de valider son résultat en production.

Commits GitHub sur `health-candidate` :
- `698dfd626c4218c94441870ce08d12a5d18cb291` — fusion des lectures chain-events.
- `8e3a29b206d61a918f70afab20f5dbb3ec3b3f90` — correction du garde de type TypeScript ; CI chain activity validée.
- `8e4bd5cbdd5c475024dae2cda5cc5081c97f5e87` — fusion des lectures collector state santé ; validation GitHub réussie.

Aucune donnée historique n'a été supprimée dans cette optimisation. Aucune modification du frontend n'a été faite.

### Vue de dernière chaîne — optimisation SQL mesurée

L'analyse `EXPLAIN ANALYZE` de la vue `taozoom_backup_chain_latest` a confirmé un coût de tri incrémental sur 35 152 lignes : 3 532 ms avant correction.
- Ajout de l'index couvrant `(dataset, netuid, captured_at DESC, id DESC) INCLUDE (provider_count)`.
- Nouveau plan : Index Only Scan, sans tri incrémental ; exécution mesurée à 271 ms pour 282 lignes.
- Gain mesuré sur ce test : environ 13 fois plus rapide. Cela réduit le risque de timeout, mais ne constitue pas encore une mesure directe d'Egress en Go.
- Migration appliquée à Supabase et enregistrée dans `supabase/migrations/20261210120500_optimize_chain_latest_view_order.sql`.
- Commit migration : `33b4ccb41c21a31060aa67dac7672942234ff30b`.

### Conservation des métadonnées blockchain

Un contrôle SQL a montré qu'aucune ligne récente de `chain_events` ne contenait de `metadata_hex`, alors que le décodeur en a besoin pour interpréter les blocs. Les deux nettoyages pouvaient supprimer la dernière copie des métadonnées d'une version runtime.
- Le collecteur `taozoom-chain-events` conserve désormais les lignes portant `payload.metadata_hex` lors de la rétention 24 h.
- Le décodeur `taozoom-chain-decoder` conserve ces mêmes lignes lors du nettoyage des blocs déjà décodés (la fenêtre de blocs non décodés reste inchangée).
- Déploiements Supabase : chain-events v19 ; chain-decoder v12.
- Commits GitHub : `d10dc39c62ef59690674a68f89dd0112978191d7` et `d2a19460bca2dd34f70cbcfb94fa306d85da0a07`.
- CI chain activity : succès. La prochaine exécution planifiée doit confirmer qu'une ligne metadata est recréée pour la version runtime active ; ce point reste à vérifier dans les journaux après le prochain cycle.

### Récupération et optimisation du décodeur — validation du 10/12

Le décodeur a effectivement échoué parce que la métadonnée runtime v499 avait disparu de l'historique brut. Après correction de la rétention, le collecteur a recréé une ligne de métadonnées v499 au bloc 9 691 692 (826 166 caractères). Cette ligne est maintenant protégée des deux nettoyages.
- `taozoom-chain-events` v20 : vérification de la présence persistée de la métadonnée en base à chaque cycle ; ne se fie plus à un cache mémoire susceptible d'être obsolète.
- `taozoom-chain-decoder` v14 : lit les blocs en attente d'abord, évite toute lecture de métadonnées lorsqu'il n'y a rien à décoder, ne demande que les versions réellement nécessaires et réutilise la métadonnée intégrée aux blocs en attente.
- Test manuel contrôlé : HTTP 200, 35 blocs décodés (9 691 687 à 9 691 721), 686 événements pertinents, aucune erreur, durée 3,144 s.
- Le curseur décodé rejoint le dernier bloc brut : 9 691 721. Une seule ligne de métadonnées runtime est conservée.
- Fréquence du décodeur réduite de 2 à 5 minutes ; 40 blocs par exécution restent supérieurs au flux entrant observé (~25 blocs par 5 minutes). Cela réduit la fréquence des lectures lourdes tout en gardant un délai de mise à jour court.
- Migration de planification : `20261210121500_reduce_chain_decoder_poll_frequency.sql`. Fonction déployée en v14 ; validation GitHub chain activity réussie pour le code précédent, nouveau test de type à confirmer après le dernier commit.

Complément de validation après le premier essai :
- Le premier déploiement v13 avait une erreur de fusion de la métadonnée intégrée aux blocs en attente ; le décodeur retournait encore `Missing runtime metadata`. Correction appliquée dans `1e5687ebf9c11c207f77e4f73c95483a9695166d` et déployée en v14.
- Test contrôlé après correction : réponse HTTP 200, 35 blocs traités et curseur décodé aligné sur le bloc brut 9 691 721.
- CI GitHub chain activity, health UI et surveillance : succès sur le commit v14.

### Vérification du endpoint santé après déploiement

- Appel contrôlé de `taozoom-health` v18 : HTTP 200, 1 223 indicateurs renvoyés.
- Le journal PostgREST confirme une seule requête `taozoom_collector_state` avec les deux clés `subnet_cursor` et `market_snapshot_collector`, au lieu de deux lectures séparées.
- La vue de dernière chaîne et son nouvel index ont été mesurés à 271 ms contre 3 532 ms avant indexation.

### Réduction de la réponse PostgREST « emission_weights » — 10/12

Un contrôle des journaux de production a isolé un GET mobile en erreur HTTP 500 sur `taozoom_chain_snapshots`, dataset `emission_weights`, avec `limit=500`. PostgREST l'a annulé après environ 7,4 s (SQLSTATE 57014). Le plan SQL seul était rapide ; le volume de données renvoyé est donc un point à réduire.

- Vérification de couverture : les 200 lignes les plus récentes couvrent déjà les 136 netuids présents dans ce dataset ; 500 lignes n'apportaient pas de subnet supplémentaire.
- Taille JSON calculée sur les données actuelles : 108 kB pour 200 lignes contre 271 kB pour 500 lignes, soit environ 60 % de données en moins pour cette lecture, sans perte de couverture des 136 subnets au moment du contrôle.
- Frontend ajusté dans `src/assets/js/01-app.js` : limite réduite de 500 à 200.
- Version du script actualisée dans `src/index.html` pour invalider le cache.
- Modifications limitées à ces deux fichiers sur `health-candidate`. Le site de production n'est pas encore modifié.
- Cette réduction est mesurée sur le JSON stocké, pas sur les octets réellement facturés par Supabase ; la baisse réelle d'Egress reste à confirmer dans Usage.

Validation des traitements après optimisation blockchain :
- Le décodeur v14 a répondu HTTP 200 lors des cycles planifiés de 12:20 et 12:25 UTC.
- Le dernier bloc brut et le dernier bloc décodé sont tous deux au bloc 9 691 766 ; les curseurs sont alignés.
- 36 lignes de métadonnées sont conservées dans les snapshots `chain_events`, aucune ligne brute `events` n'est stockée dans `chain_activity`.
- Les collectes visibles dans les deux dernières heures sont en statut success, sans erreurs déclarées sur les 20 dernières exécutions.
- Les contrôles Supabase de sécurité, performance et santé renvoient zéro anomalie de sévérité warning ou supérieure à cet instant.

Limite : les anciens HTTP 502 du décodeur correspondent aux versions 11 à 13 avant la version 14 ; les appels récents v14 sont HTTP 200. Un HTTP 500 isolé sur le GET `emission_weights` a été traité par la réduction de limite ; le succès du prochain chargement navigateur reste à confirmer.


## Correction Root Basket — 2026-12-10

- Diagnostic Supabase : snapshot Root Basket présent au bloc 9,691,801, quorum RPC 4, 191 validateurs, 135 agrégats subnet, capital réalisable agrégé 47,704.07 TAO ; snapshot des flux avec 7,888 positions Alpha.
- Historique : première observation conservée le 2026-12-06 06:49 UTC. Une référence antérieure à 24 h est disponible (2026-12-09 09:16 UTC) et permet les comparaisons 24 h. Aucune référence antérieure à 7 jours n'existe encore ; première fenêtre complète attendue à partir du 2026-12-13. Ne pas remplacer ces valeurs manquantes par zéro.
- Réparation UI : ajout du panneau de composition Root Basket dans le détail subnet ; déclenchement du chargement à chaque ouverture de subnet ; mise à jour des versions d'assets pour éviter l'ancien cache.
- Tableau Root Basket : libellés explicites pour distinguer l'historique 7 jours en constitution des comparaisons 24 h. Les positions actuelles restent basées sur les snapshots on-chain.
- Fichiers modifiés pour cette correction : `src/assets/js/01-app.js`, `src/index.html`, `src/assets/js/09-tz-rootbasket-detail-js.js`, `src/assets/js/11-tz-rootbasket-analytics.js`.
- Validation GitHub/Vercel : commit `2e4c5f2b74d63b195f8c8cc1e4882c49ae83b4de`, contrôle Vercel réussi, aperçu READY : https://taozoom-grd709ooo-belgasmiramzi-1400.vercel.app/ . Production `main` non fusionnée.
