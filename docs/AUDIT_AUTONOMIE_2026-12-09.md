# Audit autonomie et continuité TaoZoom — 9 décembre 2026

Branche contrôlée : `health-candidate`  
Commit de référence : `e548438ccfcc52cdaa8da458a3e830eb9006b846`  
Projet Supabase : `pathzbfbsgztwgdhkvxp`

## Résumé exécutif

TaoZoom dispose déjà d'une infrastructure de collecte persistante. Il ne faut pas la reconstruire : il faut corriger les angles morts et relier les collecteurs aux données affichées.

## Éléments confirmés

- Les Edge Functions `taozoom-collector`, `taozoom-snapshot-collector`, `taozoom-chain-indexer`, `taozoom-chain-events`, `taozoom-chain-decoder`, `taozoom-health` et plusieurs fonctions de support sont actives.
- Le collecteur santé est planifié toutes les 3 minutes environ. Les dernières exécutions consultées le 9 décembre étaient réussies.
- L'indexeur Subtensor utilise cinq points RPC et exige normalement un consensus d'au moins 2 fournisseurs pour les données sensibles.
- Le collecteur d'événements chaîne utilise également plusieurs RPC, avec un mécanisme de repli archive explicitement encadré.
- Supabase conserve les historiques de santé, les exécutions de collecte, les instantanés de marché et les instantanés de chaîne.
- Les instantanés de chaîne étaient récents au moment du contrôle (9 décembre, vers 12:31 UTC).

## Incident identifié : instantanés de marché incomplets

Le cron `taozoom-market-snapshots` appelle le collecteur toutes les 15 minutes aux minutes 12, 27, 42 et 57.

Or, dans `taozoom-snapshot-collector`, les trois jeux de données larges (métriques des subnets, pools et émissions) ne sont collectés que si :
- le corps demande `mode: full`, ou
- l'heure UTC est divisible par quatre **et** la minute UTC est inférieure à 3.

Le cron actuel ne déclenche jamais cette seconde condition. Les trois historiques larges sont donc restés bloqués depuis le 6 décembre, tandis que le prix TAO continuait à être collecté. Les exécutions Cron marquées « succeeded » confirment seulement l'envoi de la requête ; elles ne prouvent pas que les données ont été enregistrées.

**Correction prioritaire :** déclencher les instantanés larges selon l'âge réel du dernier instantané enregistré en base, et non selon une fenêtre horaire qui ne correspond pas au cron.

## Dépendance restante

Le collecteur d'instantanés récupère les données via deux domaines Vercel, puis les routes internes `/api/data`. Ce n'est pas une vraie indépendance : les deux chemins restent liés à la couche Vercel et au même fournisseur de données sous-jacent.

**Amélioration prévue :** conserver les routes Vercel comme premier chemin, puis ajouter un accès direct contrôlé au fournisseur public déjà utilisé par le proxy, avec validation de réponse, délai maximal, reprise limitée et conservation du dernier instantané valide. Un fournisseur différent ne sera ajouté que si son schéma est réellement compatible avec le jeu de données.

## Risques et limites à traiter

1. Un cron peut réussir à mettre une requête en file alors que l'Edge Function échoue ensuite. Il faut surveiller le résultat HTTP réel et l'état des données, pas seulement l'historique Cron.
2. Chaque jeu de données doit avoir son propre horodatage de dernière collecte et son propre état de fraîcheur.
3. Une valeur ancienne ne doit jamais être présentée comme une mesure actuelle. Le dernier instantané valide doit rester consultable avec son âge et son état.
4. Les collecteurs qui dépendent d'un fournisseur unique doivent avoir un repli explicite ou afficher clairement une indisponibilité.
5. Les exports de sauvegarde existants sont datés du 1er décembre et ne constituent pas une sauvegarde continue des données récentes.
6. Aucun test complet de restauration sur un nouveau projet Supabase n'a encore été démontré.

## Plan d'exécution

1. Audit de toutes les routes frontend, API, fonctions, crons et sources externes.
2. Corriger le collecteur de marché pour qu'il se répare lui-même à partir de la fraîcheur en base, puis réduire les dépendances directes du navigateur.
3. Normaliser les sources primaires et secondaires par type de donnée, sans mélanger des mesures non équivalentes.
4. Ajouter une surveillance par jeu de données : dernier succès, âge, fournisseur, erreurs et statut.
5. Mettre à jour l'inventaire de sauvegarde, exporter les tables essentielles et réaliser un test de restauration non destructif.

## Périmètre de vérification

Les contrôles ont porté sur la branche GitHub, les fonctions Edge actives, les migrations, les tables Supabase, les planifications Cron et les derniers enregistrements. Les pages du site n'ont pas été testées visuellement sur Android pendant cet audit. Aucun engagement de disponibilité 100 % n'est possible.


## Avancement après corrections — 9 décembre 2026

### Collecte marché
- Correction du déclenchement des snapshots larges : la décision se base maintenant sur le dernier `snapshot_slot` réellement enregistré.
- L'API directe `api.tao.com` est tentée en premier. Les relais Vercel ne sont utilisés qu'en secours si leur cache n'est pas marqué `STALE` et si son âge reste dans la limite du dataset.
- L'horodatage enregistré tient compte de l'âge de la réponse ; une réponse cache ancienne n'est pas re-étiquetée comme fraîche.
- Test réel de l'Edge Function version 8 : HTTP 200, collecte réussie, source directe, aucune erreur. Les trois jeux de données larges ont été régénérés lors du premier passage de correction (136 lignes chacun) ; les passages suivants ne rafraîchissent que le prix tant que leur fenêtre de 4 heures n'est pas échue.

### Frontend et surveillance
- Les quatre datasets marché lisent désormais d'abord les instantanés persistants récents ; les API externes restent le chemin de rafraîchissement si l'instantané est absent ou trop ancien.
- L'API santé expose l'âge et l'état de fraîcheur de chaque dataset marché.
- Le collecteur persiste ses tentatives, derniers succès, source utilisée et erreurs dans `taozoom_collector_state`.
- L'en-tête du site affiche un statut synthétique de l'historique central.
- Test réel de l'API santé : HTTP 200, 1 214 indicateurs santé retournés et statut marché `fresh` pour les quatre datasets au moment du test.

### CI et déploiement
- Le workflow GitHub valide maintenant le JavaScript frontend/API et le typage Deno du collecteur santé, de l'indexeur chaîne, du collecteur marché et de l'API santé.
- Dernier contrôle CI disponible : succès pour toutes les étapes.
- Les Edge Functions `taozoom-snapshot-collector` v8 et `taozoom-health` v10 sont actives.
- Le déploiement Vercel du commit runtime `d1a1816c37f88a1012c5544a6207072689b10f42` est `READY` et porte l'alias `taozoom.vercel.app`.

### Dépendances frontend restantes
Le site utilise encore directement ou via ses routes :
- GitHub REST API pour l'activité des dépôts ;
- Taoswap pour les métriques réseau et certains détails de marché ;
- TaoMarketCap pour certaines données de subnet et recherches de propriétaires ;
- Bittensor.ai via le proxy pour certaines données ;
- Supabase REST / Edge Functions pour les snapshots et événements chaîne ;
- Chart.js depuis plusieurs CDN de secours.

Ces sources ne sont pas interchangeables. Le plan de secours doit être défini dataset par dataset. À ce stade, le marché centralisé et la chaîne ont des replis persistants ; les métriques Taoswap, certains historiques de prix et les données de développement GitHub n'ont pas encore un fournisseur secondaire équivalent validé.


### Extension de la collecte Taoswap — 9 décembre 2026
- Migration `20261209130744_extend_market_snapshots_taoswap_metrics` : la table persistante accepte désormais deux jeux de données Taoswap.
- Le collecteur version 9 enregistre les métriques réseau courantes toutes les 15 minutes et 734 points horaires couvrant 30 jours, avec une mise à jour quotidienne.
- L'historique 30 jours conserve trois versions quotidiennes afin de limiter le volume stocké.
- L'onglet Indicateurs lit les snapshots Supabase récents avant d'appeler l'API. Si l'API est indisponible, il utilise le dernier snapshot et affiche son âge ; l'âge d'origine est conservé dans le cache local.
- Test réel : HTTP 200, 734 points sauvegardés, source directe Taoswap, aucune erreur. Lecture REST avec la clé publique également vérifiée (HTTP 200).
- L'API santé surveille maintenant six datasets marché ; statut retourné au contrôle : `fresh` pour les six.


### Sauvegarde indépendante — avancement du 9 décembre 2026

- Ajout d'une vue privée pour exporter le dernier snapshot chaîne de chaque dataset/netuid. Vérification SQL : 280/280 lignes uniques, aucun payload nul, accès refusé aux rôles publics et accordé à service_role.
- Ajout d'un exporteur Node sans dépendance et d'un workflow GitHub Actions quotidien avec artefact compressé conservé 30 jours.
- Le workflow est installé sur la branche par défaut `main` pour permettre la planification GitHub, ainsi que sur `health-candidate`. Le script d'export et la migration de la vue sont également présents sur `main` ; le workflow utilise cette branche par défaut.
- **Activation encore en attente :** le secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY` doit être ajouté manuellement. Aucun secret n'a été récupéré ni exposé. Le premier run manuel doit être vérifié avant de considérer la sauvegarde automatique active.
- Ce checkpoint ne remplace pas un dump complet : l'historique chaîne complet représente environ 512 MB et l'ensemble de la base environ 717 MB. Les historiques complets, Auth, Storage et Vault sont exclus du checkpoint quotidien. Aucun test de restauration intégrale dans un autre projet n'a été réalisé.

### État opérationnel observé pendant la reprise

- Six datasets marché présents et suivis par l'API santé ; les trois datasets de métriques/pools/émissions ont une collecte réussie depuis la correction précédente.
- Dernière lecture de l'état collecteur : source directe TAO/TAOSWAP, aucune erreur persistée.
- Dernière vérification des crons : collecteur santé, indexeur chaîne, collecteur d'événements, décodeur et snapshots marché étaient actifs et leurs derniers appels Cron réussis. Les retours Cron seuls ne prouvent pas la réussite fonctionnelle ; l'état persistant par dataset reste la référence.
- Le projet Supabase est `ACTIVE_HEALTHY`. Les contrôles Supabase sécurité/performance/santé ont retourné aucun problème de sévérité warning ou supérieure lors de cette lecture.
- Le dernier déploiement Vercel de production encore listé est associé au commit `e548438...`; les changements de collecte et de documentation Supabase ne sont pas inclus dans ce déploiement frontend. Le dernier déploiement Vercel est `READY`, mais il faut distinguer cela de l'activation du workflow de sauvegarde.


### Surveillance blockchain et affichage — 9 décembre 2026

- L'API santé surveille maintenant les onze jeux de données blockchain persistés, en plus des six datasets marché.
- Les seuils de fraîcheur sont différenciés selon la cadence réelle : événements/activité blockchain plus rapides ; métadonnées et historique Root Basket avec une fenêtre plus large.
- L'en-tête du site combine désormais l'état des snapshots marché et blockchain. Son infobulle détaille l'âge et le statut de chaque dataset.
- Edge Function `taozoom-health` version 12 : active.
- Test réel de l'API santé après déploiement : HTTP 200, 1 214 indicateurs santé, six datasets marché à jour, onze datasets blockchain à jour, état global `fresh`.
- Le workflow CI du commit `33038a2267a42e8803b4fd4cac9ff6e644849aa7` a terminé avec succès : syntaxe JavaScript, syntaxe de l'exporteur de sauvegarde, vérifications Deno des collecteurs et tests de classification.
- Déploiement Vercel du commit `cebdbede307dfb7133e522b7dd05df0ed533768e` : `READY`, alias `taozoom.vercel.app` affecté et domaine vérifié.

### Limites de validation

- La réponse de l'API santé et les statuts de collecte ont été testés directement. La navigation visuelle complète et le test tactile sur Samsung Android n'ont pas été réalisés depuis cet environnement.
- Le workflow de sauvegarde quotidien est enregistré, mais ne produira pas d'artefact tant que le secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY` n'aura pas été configuré et qu'un premier lancement manuel n'aura pas été vérifié.


### Vérification HTTP de la version publiée — 9 décembre 2026

- `https://taozoom.vercel.app/api/health` : HTTP 200, `data_pipeline=fresh`, `market_snapshots=fresh`, `chain_snapshots=fresh`.
- `/assets/js/01-app.js?v=20261209-centralmonitor3` : HTTP 200 ; le fichier servi contient le nouveau statut global et le suivi blockchain.
- Cela confirme que le déploiement publié sert bien l'API et le script attendus. Cela ne remplace pas un test tactile/visuel complet sur téléphone.


### Collecte des fiches subnet — nouvelle étape

- Nouvelle table `public.taozoom_subnet_details` : une ligne par netuid, dernier payload valide conservé, dernière tentative et erreur séparées.
- Collecteur Supabase version 11 : 34 fiches par passage de 15 minutes, soit une rotation cible d'environ une heure sur 135 subnets.
- L'API santé version 14 surveille le taux de couverture de ces fiches et distingue une couverture partielle (`degraded`) d'une indisponibilité totale.
- Premier remplissage contrôlé : 133 payloads valides sur 135 subnets attendus ; SN24 renvoie encore une erreur fournisseur et SN120 reste à traiter. Ces données ne sont pas déclarées complètes.
- Le script de sauvegarde exporte aussi la table des fiches et le curseur de rotation.

### Blocage de déploiement Vercel

Le code du proxy Taoswap et la lecture des snapshots persistants sont enregistrés dans GitHub et passent les contrôles de syntaxe/type-check. Toutefois, Vercel a refusé le nouveau déploiement avec HTTP 402 : limite gratuite quotidienne de plus de 100 déploiements atteinte, délai annoncé de 24 heures. Aucun changement de plan ni achat n'a été effectué.

En conséquence, la version de production reste sur le dernier déploiement `cebdbede...` ; le nouveau code frontend/proxy n'est pas encore actif sur le site public. Les fonctions Supabase, elles, sont déjà déployées. Il faudra relancer le déploiement après la remise à zéro de la limite, puis vérifier les routes et l'affichage en direct.


### Ajustement de la surveillance marché

Un défaut de la première requête de surveillance a été trouvé : elle ne lisait que les 12 snapshots les plus récents, ce qui pouvait masquer un dataset moins fréquent derrière les nombreux snapshots du prix TAO. Une vue SQL privée `taozoom_market_latest` renvoie maintenant exactement le dernier snapshot de chacun des six datasets. Contrôle : 6 datasets distincts, lecture réservée à `service_role`. L'API santé version 15 a été déployée et renvoie le marché `fresh`.

La couverture Taoswap détaillée reste partielle : 133 payloads valides sur 135 attendus ; SN24 et SN120 n'ont pas encore fourni de fiche exploitable après tentative primaire et repli. Le statut global est donc volontairement `degraded`, pas `fresh`. Le collecteur conservera les données existantes et retentera lors des prochains passages.


### Vérification finale du statut des fiches

- API santé version 16 : HTTP 200.
- Marché : `fresh`. Blockchain : `fresh`.
- Fiches Taoswap : `degraded`, 135 lignes suivies pour 135 subnets attendus, 133 payloads valides et 2 erreurs persistantes (SN24, SN120).
- Le statut global reste `degraded` tant que ces deux fiches ne sont pas récupérées. Le système ne les présente pas comme des données fraîches.
- Lecture publique du snapshot SN51 testée par l'API REST Supabase : HTTP 200 avec payload et horodatage.


### Centralisation TaoMarketCap — code enregistré, déploiement en attente

- Les appels navigateur à TaoMarketCap pour le tableau des subnets, les neurones et les détenteurs passent maintenant par le proxy TaoZoom avec routes strictement autorisées.
- Cache CDN : 15 minutes pour le tableau global, 5 minutes pour les données par subnet, avec stale-if-error limité à 7 jours.
- La fiche subnet utilise désormais le fallback TAO API champ par champ : metagraph, validators ou holders peuvent être récupérés indépendamment si une réponse TaoMarketCap manque.
- Les trades sont demandés séparément ; l'âge du cache ou l'utilisation d'une réponse de secours est signalé dans l'horodatage de la fiche.
- Le cache mémoire de la fiche est limité à 5 minutes avant relecture des sources.
- Ces changements sont enregistrés sur `health-candidate`. Ils ne sont pas encore visibles en production à cause de la limite Vercel quotidienne déjà rencontrée ; ils seront inclus au prochain déploiement autorisé.

### Résultat après compactage des fiches Taoswap

- Le contrôle a confirmé que les réponses SN24 et SN120 sont valides ; leur taille dépassait simplement l'ancienne limite locale de 500 kB.
- Le collecteur version 12 accepte désormais jusqu'à 2 MB, calcule les montants quotidiens par rôle, puis retire les listes lourdes `neurons`, `metagraph`, `validators` et `holders` du snapshot persistant.
- Rotation complète rejouée : 135/135 subnets enregistrés, 0 erreur, 0 payload manquant.
- Taille moyenne d'un payload compact : environ 2,7 kB ; maximum observé : 3,2 kB. La table complète occupe environ 6,5 MB.
- Les montants quotidiens Miners / Validators / Owner sont conservés dans `role_amounts_tao`, sans conserver la liste complète des neurones.
- API santé version 17 : HTTP 200 ; marché `fresh`, blockchain `fresh`, fiches Taoswap `fresh`, état global `fresh`.

### Cadences de surveillance corrigées

Les seuils suivent maintenant les vrais calendriers du collecteur : `dynamic_info` est rafraîchi environ toutes les heures et `root_basket_history` toutes les quatre heures. Le seuil précédent les classait à tort en vieillissement après une heure. Le statut global ne passe à `fresh` que lorsque tous les jeux de données attendus sont dans leur fenêtre réelle.
