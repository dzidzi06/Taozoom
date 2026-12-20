# TaoZoom — registre de continuité

Dernière mise à jour : 20 décembre 2026 (UTC)

## Références à ne pas confondre

- Dépôt : https://github.com/dzidzi06/Taozoom
- Branche de référence du code : `main`
- Site public canonique : https://taozoom.vercel.app/
- Projet Vercel : `taozoom` (`prj_O44FN55dfGS58Hcxh2e0qFE39qM3`)
- Projet Supabase : `pathzbfbsgztwgdhkvxp`
- Déploiement de production vérifié côté Vercel : `dpl_iRuauXCfR96TGdvrfUKgGrDWFhFn`
- Commit contenu dans ce déploiement : `0cea17c2f6a661b4304c9ee6052b0e95a4f7c0bc`
- État du déploiement : `READY`. Cela valide le déploiement, pas le fonctionnement visuel de chaque onglet.

## Règles de sécurité

1. Ne jamais supprimer une table, une migration, une fonction Edge, une route API ou un historique sans preuve d'absence de dépendance.
2. Ne jamais supprimer une branche tant que ses commits spécifiques, PR, workflows et usages Vercel n'ont pas été réconciliés.
3. Ne jamais retirer un alias de production avant d'avoir vérifié sa cible, les redirections et les usages externes.
4. Ne jamais pousser un changement applicatif sur `main` sans validation des tests et possibilité de retour arrière.
5. Les valeurs des secrets ne doivent jamais être copiées dans GitHub, les documents ou les messages.

## Corrections opérationnelles réalisées

- Le workflow `.github/workflows/taozoom-daily-recovery.yml` a été corrigé pour exporter la branche `main`, au lieu de `health-candidate`. Le checkpoint doit ainsi correspondre au code de référence.
- Le workflow `.github/workflows/taozoom-uptime-monitor.yml` a été corrigé pour déclencher ses vérifications sur les mises à jour de `main`, au lieu de `health-candidate`.
- Ces modifications portent uniquement sur les workflows GitHub Actions. Aucun fichier applicatif, endpoint public, paramètre Supabase ou domaine Vercel n'a été modifié.
- Aucun alias, déploiement, branche, table ou fonction n'a été supprimé.

## Sauvegarde : activation encore requise

Le dernier échec de checkpoint (run GitHub Actions `50601204223`) indique explicitement que le secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY` est absent.

Action requise dans GitHub :
- Ouvrir Settings → Secrets and variables → Actions → New repository secret.
- Nom exact : `SUPABASE_SERVICE_ROLE_KEY`.
- Valeur : clé service-role du projet Supabase TaoZoom, récupérée dans le coffre/paramètres sécurisés Supabase.
- Ne jamais publier cette valeur dans le dépôt ou une conversation.

Après ajout, lancer manuellement `TaoZoom daily recovery checkpoint`, puis vérifier que l'exécution est verte et qu'un artefact `taozoom-recovery-*.tar.gz` est créé. L'export est un checkpoint de récupération, pas un dump complet : Auth, Storage, Vault et certains historiques complets restent exclus.

L'intégration GitHub disponible ne permet pas de lire ou d'ajouter les secrets du dépôt. Leur valeur ne peut donc pas être récupérée ni configurée automatiquement ici.

## Surveillance de production

- Le workflow vérifie la page d'accueil, le prix TAO et son horodatage, la liste des subnets et les métriques réseau Taoswap.
- Un contrôle du 20 décembre à 06:49 UTC a réussi ; le prix TAO avait 8 minutes.
- Plusieurs contrôles précédents ont échoué. Le script peut échouer si le prix est périmé de plus de 90 minutes, si une route renvoie un contenu vide/invalide ou si une requête échoue. Un échec du probe ne prouve donc pas à lui seul que la page entière est inaccessible.
- Le workflow ne valide pas encore les onglets Explorateur, Panier Root, Metric, Revenue ni les fiches subnet dans un vrai navigateur.

## État Supabase observé

- Projet : `ACTIVE_HEALTHY`.
- 13 fonctions Edge actives au contrôle.
- Les tables principales et snapshots étaient alimentés au contrôle.
- Plusieurs tâches Cron ont retourné `job startup timeout` sur certaines exécutions récentes. Contrôler les réponses HTTP et la progression des horodatages, pas seulement le statut Cron.
- Les fonctions, tables, politiques, migrations et données restent intactes.

## Nettoyage différé

Le dépôt comporte 13 branches recensées. Plusieurs branches ont des commits propres qui ne sont pas dans `main`; deux PR ouvertes et plusieurs workflows les référencent. Ne supprimer aucune branche avant examen des PR, différences, références Vercel et automatisations.

Vercel recense plusieurs alias historiques. Conserver l'alias public `taozoom.vercel.app` et le déploiement de production ci-dessus. Ne supprimer les anciens alias/déploiements qu'après vérification explicite de leur cible et de leurs dépendances.

## Prochaines étapes obligatoires

1. Ajouter le secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY` et vérifier un checkpoint réel.
2. Contrôler les nouvelles exécutions des workflows désormais rattachés à `main`.
3. Réparer/clarifier les contrôles de disponibilité sans considérer un prix ancien comme une panne générale du site.
4. Réconcilier les PR et branches spécifiques avant tout nettoyage.
5. Vérifier les alias et domaines Vercel, puis supprimer seulement les anciennes références démontrées inutilisées.
6. Effectuer un contrôle navigateur des principales pages et onglets avant de déclarer TaoZoom pleinement validé.


## Point de contrôle — 20 décembre 2026, 10:30 UTC

- L'alias `taozoom.vercel.app` résout toujours vers `dpl_iRuauXCfR96TGdvrfUKgGrDWFhFn`, état Vercel `READY`, cible `production`. Le commit déployé inclut le correctif de secours Panier Root.
- Le statut combiné GitHub du commit de continuité `acbcb79c21d3a029bc33804398053b8d480953f0` est vert pour les deux contrôles Vercel.
- Supabase reste `ACTIVE_HEALTHY`.
- Décodeur `taozoom-chain-decoder` : le snapshot `chain_activity` est à 54 445 lignes, bloc 9 750 756, capture 10:30:14 UTC. Le traitement du lot 9 750 717–9 750 756 a répondu HTTP 200, 40 blocs, 1 018 événements pertinents, sans échec, en 13,3 s.
- Une exécution précédente à 10:25 UTC a néanmoins répondu HTTP 502 (timeout). La récupération est donc réelle mais pas encore totalement stable ; continuer à vérifier le code HTTP et le curseur, pas uniquement le statut Cron.
- Le collecteur `chain_events` est à 12 430 lignes, bloc 9 763 177, capture 10:30:07 UTC. La collecte brute reste en avance sur le décodage.
- Les snapshots `root_baskets` et `root_basket_flows` sont tous deux au bloc 9 763 106, capturés à 10:16:03 UTC (191 validateurs / 5 fournisseurs confirmés au contrôle précédent). Surveiller leur prochaine actualisation ; ne pas modifier leur pipeline sans diagnostic.
- Le Cron du décodeur (job 14) a des déclenchements réussis toutes les 5 minutes jusqu'à 10:30 UTC ; ce statut confirme la mise en file HTTP, pas à lui seul la réussite du décodage.
- Le correctif Panier Root a été validé par les réponses HTTP et le chargement du script ; aucun test navigateur interactif n'a été effectué.
- Le checkpoint de sauvegarde reste conditionné à l'ajout manuel du secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY` décrit plus haut.

## Contrôle complémentaire — 20 décembre 2026, vers 10:35 UTC

- Le déploiement Vercel déclenché par le commit de documentation `089b57d74699c74f7c1af1fd41e5d52a55835766` est `READY`. Le commit ne modifie que ce registre.
- L'alias public `taozoom.vercel.app` pointe toujours vers `dpl_iRuauXCfR96TGdvrfUKgGrDWFhFn`, déploiement `READY` contenant le correctif Panier Root ; il n'a pas été déplacé vers un déploiement documentaire.
- Les snapshots `root_baskets` et `root_basket_flows` se sont actualisés au bloc 9 763 181 à 10:31:03 UTC. Les deux datasets sont synchronisés.
- Le décodeur `chain_activity` n'a pas progressé au-delà du bloc 9 750 756 lors de ce contrôle ; le collecteur brut `chain_events` reste au bloc 9 763 177.
- Le collecteur `taozoom-chain-indexer` a renvoyé HTTP 502 à 10:31 UTC, étape `collect subnet emission weights`, après 42,9 secondes. Le même créneau a enregistré une collecte de subnet réussie et le collecteur brut chain-events avait répondu HTTP 200. Cela indique une défaillance partielle, pas un arrêt global des collecteurs.
- Le code actuel traite les 9 subnets sélectionnés séquentiellement par fournisseur (5 fournisseurs RPC), avec un intervalle par fournisseur de 1,1 s. Ne pas augmenter le parallélisme sans respecter la limitation RPC ; prochaine étape : isoler les appels lents par fournisseur et confirmer les limites d'exécution avant tout changement.
- Une requête de diagnostic des logs Supabase a échoué côté backend ; aucune conclusion supplémentaire n'est tirée de ces logs.


## Correction des graphiques TAO de l'accueil — 20 décembre 2026

- Demande : restaurer les graphiques « TAO dans les subnets » et « TAO sur Root » de la page d'accueil.
- Diagnostic confirmé dans `taozoom_market_snapshots` : le dataset `taoswap_network_history_30d` contient 721 points horaires. Le point le plus récent (00:00 UTC) contient des valeurs `null` pour les deux réserves ; les anciennes conversions `Number(null)` les transformaient en zéros artificiels.
- Correction intégrée : les valeurs nulles sont ignorées, les derniers points réellement renseignés sont utilisés pour les KPI, un cache local invalide ne bloque plus le rafraîchissement réseau, et un tracé SVG natif prend le relais si Chart.js ne charge pas ou échoue.
- La requête de l'accueil utilise maintenant la résolution horaire, alignée sur le collecteur central. Aucun schéma, snapshot, historique ou cron Supabase n'a été modifié.
- Validation : syntaxe JavaScript vérifiée ; préversion Vercel `dpl_7J7EbCcbTwarWnp6xj7xeVPmJUz3` READY ; PR #9 fusionnée dans `main`.
- Commit de production : `21fdeabcee33b751e7e5f167db2db299cf3b6f85`.
- Déploiement production : `dpl_9RGVMjxjv1gyJgi7EdDzZznjefXA`, état `READY`.
- Alias officiel `taozoom.vercel.app` réassigné et vérifié sur ce déploiement. La propriété `gitBranch` du domaine reste encore `health-candidate` dans les métadonnées Vercel ; l'alias est toutefois explicitement attaché à la production `main`. Corriger cette association de branche dans les paramètres de domaine Vercel lors d'une opération dédiée, car aucune action de modification de domaine n'est disponible ici.


## Correction du Fear & Greed sur l’accueil — 20 décembre 2026

- Diagnostic : la fonction de rendu général de l’accueil réinitialisait systématiquement `tz-home-sentiment` à `N/D` lors de chaque actualisation des données subnet. Cela pouvait effacer l’indice même après son chargement réussi.
- Correction : suppression de cette réinitialisation concurrente. Le chargement Fear & Greed conserve désormais son propre état.
- Résilience : lecture du cache récent, conservation d’une dernière valeur valide jusqu’à 24 heures pendant une panne, tentative du proxy TaoZoom puis de la source publique Alternative.me, et correction de la correspondance des classes de sentiment.
- Cache navigateur du script d’accueil invalidé avec la version `20261220-home-fng-fix1`.
- Validation : syntaxe JavaScript vérifiée ; préversion Vercel `dpl_9hedwxjLzE51gKu1cLVuT9czvnJX` READY ; PR #10 fusionnée.
- Commit main : `37f8adc3fa1bc7c5f2a404e26d4e197c6f17155c`.
- Production : déploiement `dpl_5FhocmdKSr1mTEUA3KXcsjytAUbc` READY ; alias officiel `taozoom.vercel.app` réassigné à ce déploiement.
- Limite de validation : le build et l’alias sont vérifiés côté Vercel ; l’affichage visuel en navigateur et la réponse réelle du fournisseur n’ont pas pu être inspectés dans cette session.


## Réparation de l’onglet Notation — 20 décembre 2026

- Diagnostic des données : le registre `taozoom_health_current` contient des mesures récentes sur les critères, mais le compteur des mineurs était publié sous les clés `miners` / `distinct_rewarded_coldkeys` alors que les compacteurs API et le calcul attendaient d'autres alias. Ces champs étaient donc perdus avant le calcul.
- Correction du module : l'initialisation de l'onglet est désormais idempotente et récupère un bouton déjà présent au lieu d'abandonner l'initialisation ; le panneau est créé s'il manque. Le chargement est protégé et affiche une erreur explicite plutôt qu'un contenu silencieusement vide.
- Mode de secours Santé : la réponse de sauvegarde historique est maintenant reconnue ; ses mesures sont explicitement marquées périmées et exclues de la note. Les détails, sources et dates restent visibles pour expliquer les critères non notés.
- Compteur mineurs : prise en charge des alias réellement utilisés par le collecteur dans `src/api/health.js`, `supabase/functions/taozoom-health/index.ts` et le calcul du score.
- Validation : syntaxe JavaScript vérifiée ; préversion Vercel `dpl_9bn5Yakzvj8YjrihbKxRVc4Gakpk` READY ; PR #11 fusionnée.
- Edge Function `taozoom-health` redéployée et vérifiée ACTIVE, version 25.
- Commit main : `97663263092bb73bd7ac1f2c559b33f0ef9ae5ac`.
- Production Vercel : `dpl_jhyVN6NFuLR16jfqdx1e2mU6AjT6` READY ; alias officiel `taozoom.vercel.app` réassigné et vérifié sur ce déploiement.
- Aucun schéma ni aucune ligne de données Supabase modifiés. Le rendu visuel interactif dans un navigateur n'a pas été vérifié dans cette session ; contrôler l'onglet sur un subnet après rechargement complet.


## Correction de la couverture de notation — 20 décembre 2026

- Demande : permettre à chaque subnet de disposer de ses neuf critères de notation.
- Audit Supabase : le registre `taozoom_health_current` contient les 9 indicateurs de base pour 141 subnets. Plusieurs critères restent toutefois non vérifiés ; en particulier, les 141 lignes X sont `unknown` sans date de vérification, et ne doivent pas être notées artificiellement.
- Défaut confirmé dans le calcul : le critère Root Basket abandonnait systématiquement son calcul lorsque le helper global `tzReadRootBasketSnapshotData` n'était pas exposé, alors que le module Root Basket dispose d'un endpoint de secours `/api/root-basket`. Le module Notation utilise désormais ce même endpoint.
- Critère API : lorsqu'un relevé récent confirme explicitement qu'aucune interface publique n'est suivie (zéro interface), cette absence est désormais notée comme zéro au lieu d'être écartée à cause du statut `unknown`. Les autres statuts inconnus restent exclus.
- Compteur de couverture : il comptabilise désormais les critères réellement notés parmi les neuf, et non le nombre de lignes d'indicateurs techniques du registre (qui inclut des mesures supplémentaires comme `emission_split` et `owner_economics`).
- Aucun score n'est inventé pour les sources non vérifiées. Le critère X reste non noté tant que le flux Taosis RSS répond HTTP 503 ; les subnets sans dépôt GitHub officiel vérifié restent également non notés.
- Modifications en cours sur la branche `fix/notation-all-subnets` : `src/assets/js/22-tz-rating.js`, invalidation du cache dans `src/index.html`. Les données et le schéma Supabase ne sont pas modifiés.


### Publication production — notation tous subnets

- PR #12 fusionnée : https://github.com/dzidzi06/Taozoom/pull/12.
- Commit main : `b61a4ba2ecb39701db0ea28108c81f0cc221e9e5`.
- Contrôle GitHub Actions : étapes de validation JavaScript, tests Revenue, vérifications TypeScript des collecteurs et de l'API Santé terminées avec succès.
- Preview Vercel : `dpl_74maz7mbp9XRa1UGeUEA1knJkhp4` READY.
- Production Vercel : `dpl_HL2yiJHNby7UzFo9mmGQmZP566H6` READY.
- Alias `taozoom.vercel.app` réassigné et vérifié sur ce déploiement.
- Le build et les validations automatisées sont réussis. L'interface n'a pas été testée visuellement en navigateur ; les routes API de prévisualisation n'étaient pas accessibles via l'outil de consultation.
- Limite de données confirmée : 141/141 lignes X sont actuellement `unknown` sans date de vérification, liées à l'indisponibilité Taosis RSS HTTP 503. Le critère X ne doit donc pas recevoir de score tant que la source n'est pas rétablie ou remplacée par une source officielle vérifiable. Les dépôts GitHub non identifiés restent aussi non notés.


## Vérification des absences officielles pour la notation — 20 décembre 2026

- Deux autres critères étaient bloqués par une date de vérification absente : le collecteur classait certains subnets de plus de 30 jours sans dépôt GitHub officiel comme rouges, mais écrivait `verified_at: null`. Le calcul les rejetait donc comme inconnus.
- Correction du collecteur : une absence GitHub est maintenant vérifiée à la date du cycle uniquement lorsque le subnet a dépassé 30 jours et qu'aucun dépôt officiel n'est identifié, ou que le dépôt référencé répond 404. Les erreurs GitHub temporaires restent inconnues.
- Même correction pour X : si le flux RSS répond correctement et qu'aucun compte officiel n'est attribuable après 30 jours, l'absence est datée et confirmée. Une erreur HTTP 503 du flux Taosis reste inconnue et ne reçoit aucun score.
- Le code de la fonction Edge est synchronisé depuis la version active Supabase, en conservant le correctif existant du fallback de concentration Owner, puis en ajoutant ces corrections. Aucun schéma ni aucune ligne de données n'est modifié manuellement ; le collecteur mettra à jour les lignes au prochain cycle.
- Branche en cours : `fix/verified-absence-github-x`. Déploiement Supabase après validation CI et fusion.


### Déploiement du correctif de couverture GitHub/X

- PR #13 fusionnée : https://github.com/dzidzi06/Taozoom/pull/13.
- Commit main : `e6f2ed303fba1ed6b27a4365ecfbcb37cd444800`.
- GitHub Actions : validation JavaScript/API, tests Revenue, vérification TypeScript du collecteur et tests Owner Lock réussis.
- Supabase Edge Function `taozoom-collector` redéployée, version 121 ACTIVE, avec le code synchronisé sur GitHub.
- Cron `taozoom-health-collector` actif toutes les 3 minutes. Le collecteur mettra à jour les statuts vérifiés lors de ses prochains passages.
- État avant le premier passage après déploiement : GitHub 49 vert vérifiés, 38 jaunes vérifiés, 34 rouges vérifiés et 13 rouges non vérifiés, plus 7 inconnus ; ces 20 lignes pourront être réévaluées par le nouveau code selon l'âge du subnet et le résultat HTTP. X : 141 inconnus non vérifiés, Taosis RSS HTTP 503.
- Le score X ne sera calculé que lorsque le flux redeviendra vérifiable ; aucune activité n'est inventée.


## Correctif définitif du collecteur X — 20 décembre 2026

- Cause racine confirmée : TaoZoom appelait `https://taosis.com/news/feed.xml`, ancienne route RSS, et analysait du XML. La documentation actuelle de Taosis annonce une API JSON sous `https://taosis.com/api/backend`, notamment `GET /news?netuid=&types=twitter&limit=&offset=`, avec provenance `source_category`.
- Remplacement par la route documentée `/api/backend/news?netuid={netuid}&types=twitter&limit=100&offset=0`. Le collecteur lit désormais les tableaux JSON (data/results/items/entries/news/posts), filtre les éléments de provenance officielle et compte les publications datées sur 30 jours.
- Pagination : une seconde page n'est demandée que si les 100 premiers éléments ne couvrent pas encore la fenêtre de 30 jours. Les réponses saturées sans couverture suffisante restent partielles/inconnues, sauf si au moins 4 publications sont déjà observées (seuil vert prouvé).
- Secours indépendant : pour les comptes présents dans `taozoom_social_account_map` avec `x_verified=true`, utilise `https://mdfromx.com/{handle}/posts?since=...&max_posts=100&format=json`, service public x.md documenté comme utilisant FxTwitter puis la syndication X. Le fallback n'est jamais utilisé avec un handle non vérifié.
- Si aucun compte officiel n'est établi, le critère reste inconnu : pas de faux zéro. Si un compte vérifié renvoie un historique complet sans publication sur 30 jours, le zéro est confirmé.
- La fréquence du collecteur reste inchangée (une subnet toutes les 3 minutes) pour limiter les appels. Taosis autorise 1 000 requêtes/jour sans clé ; la pagination ne s'active que pour les subnets qui en ont besoin.
- Branche de travail : `fix/x-json-api-fallback`. Aucun schéma ni aucune ligne de base de données modifiés manuellement.


## X — remplacement par GetXAPI après tests d'accès réels — 20 décembre 2026

- Test réel depuis Supabase : Taosis `/api/backend/news` répond HTTP 500 depuis l'environnement Edge, ses autres routes API sont bloquées par le challenge Cloudflare HTTP 403, et x.md répond HTTP 503. Le correctif Taosis/x.md seul ne peut donc pas assurer la production depuis Supabase.
- Fournisseur retenu : GetXAPI, endpoint documenté `GET https://api.getxapi.com/twitter/user/tweets?userName={handle}`, authentification Bearer. Il renvoie environ 20 publications auteur par appel, avec `createdAt`, `id`, `url`, `author.userName` et `has_more`.
- Le premier lot de 20 posts suffit à noter le seuil 4+ sans pagination : si au moins 4 publications récentes sont visibles, le vert est démontré ; pour 0 à 3, le statut n'est confirmé que si `has_more=false` ou si la page atteint une publication antérieure à la fenêtre de 30 jours. Sinon, le critère reste inconnu.
- Cache X de 24 h par subnet pour éviter les appels répétés à chaque passage du collecteur (chaque subnet repasse environ toutes les 7 h). Sur les 113 comptes actuellement vérifiés dans la table, estimation d'environ 113 appels/jour, soit 0,113 USD/jour ou 3,39 USD/30 jours au tarif de 0,001 USD/appel. La page GetXAPI indique 0,10 USD de crédits gratuits à l'inscription et aucun compte développeur X requis.
- Enrichissement des comptes officiels : le snapshot réseau Bittensor.ai existant est demandé avec `include=buyback,meta`. Les liens X sont enregistrés seulement si `twitter_source` est `admin`, `chain` ou `github`. Le collecteur ne fait pas confiance à une URL X simplement trouvée dans une source non vérifiée.
- Secret Edge Function requis : `GETXAPI_API_KEY`. Aucun secret GetXAPI n'existe actuellement dans le projet Supabase. Le code est prêt à lire cette variable, mais la collecte X ne sera réellement active qu'après ajout de la clé dans Supabase Edge Function Secrets.
- Branche en cours : `fix/x-getxapi-provider`. Pas de migration SQL ; la table existante `taozoom_social_account_map` est enrichie via upsert des seuls liens à provenance vérifiée.


### Publication du fournisseur X GetXAPI — 20 décembre 2026

- PR #15 fusionnée : https://github.com/dzidzi06/Taozoom/pull/15.
- Commit main : `31a4f10262d0c5310737d254884a6744112bfc9b`.
- GitHub Actions : validation JavaScript/API, tests Revenue, TypeScript du collecteur et des fonctions associées réussis.
- Supabase Edge Function `taozoom-collector` redéployée en version 123 ACTIVE.
- Le collecteur est maintenant prêt à utiliser GetXAPI, avec cache X de 24 h et enrichissement des comptes officiels depuis les liens Bittensor.ai de provenance admin/chain/GitHub.
- Configuration encore requise avant la collecte réelle : secret Edge Function `GETXAPI_API_KEY`. Aucun secret GetXAPI n'a été trouvé/configuré dans Supabase. Sans cette clé, le critère reste explicitement `unknown`, jamais noté à zéro.
- Une fois la clé ajoutée, le cron existant (un subnet toutes les 3 minutes) mettra à jour le parc complet en environ 7 h. Le cache 24 h limite ensuite le volume à environ 113 appels/jour pour les comptes vérifiés actuels.
- Aucun schéma SQL ni aucune donnée de notation existante n'ont été modifiés manuellement.


### Production web après publication GetXAPI

- Vercel production READY : `dpl_D28Fj2xkCXs1mG1qNPwwJWzqPb5r` (commit doc `69505ad41300fda0ee2c52f0e089ff80aac1cb9a`).
- Alias `taozoom.vercel.app` réassigné et vérifié sur ce déploiement.
- La partie serveur Supabase est déjà en version 123 ACTIVE. La collecte réelle via GetXAPI attend seulement l'ajout du secret `GETXAPI_API_KEY` par le propriétaire du projet.



## Audit approfondi de la notation 9 critères — 20 décembre 2026

### Définition des 9 critères affichés

Le module `src/assets/js/22-tz-rating.js` calcule exactement neuf critères pondérés :
1. Activité du code (GitHub) — 12 %.
2. Concentration et émissions de l'Owner — 12 %.
3. Verrouillage des Alpha de l'Owner — 12 %.
4. Présence dans le Root Basket — 10 %.
5. Disponibilité des interfaces publiques — 12 %.
6. Activité de la communauté (X) — 10 %.
7. Réalisations documentées — 10 %.
8. Burn et rachats mesurés — 10 %.
9. Mineurs réellement rémunérés — 12 %.

Les indicateurs `emission_split` et `owner_economics` sont des mesures auxiliaires pour expliquer l'économie et les émissions ; ils ne sont pas des critères supplémentaires dans la note sur 9.

### Mesures Supabase constatées lors de l'audit

Le registre `taozoom_health_current` contient 1 269 lignes : 141 subnets × 9 indicateurs de base. Couverture par indicateur de santé :
- API : 106 mesures notables directement ; 35 subnets ont un snapshot vérifié confirmant qu'aucune interface publique n'est suivie. Le calcul UI traite explicitement ce cas comme absence confirmée (score 0), et non comme panne.
- Burn : 141/141 lignes vérifiées.
- Mineurs : 141/141 lignes vérifiées.
- Owner : 137/141 mesures vérifiées ; 4 subnets n'ont pas de snapshot détenteurs Alpha exploitable, donc restent non notés.
- Lock : 137/141 mesures avec ratio calculable ; 4 subnets ont un snapshot complet qui confirme zéro Alpha Owner et zéro lock, mais le ratio était nul mathématiquement (dénominateur zéro). Correctif UI en cours pour attribuer 0 uniquement à ce cas explicitement confirmé.
- GitHub : 122/141 mesures vérifiées au moment du contrôle ; les lignes anciennes non vérifiées seront réévaluées par le cycle séquentiel du collecteur. Une absence de dépôt ne devient rouge que si l'âge dépasse 30 jours et si l'absence est confirmée.
- X : 113 comptes officiels sont présents dans `taozoom_social_account_map` avec `x_verified=true`. Deux collectes GetXAPI ont déjà réussi (SN25 et SN27) avec 16 et 9 publications sur 30 jours respectivement. Le curseur du collecteur était à SN27 ; les autres comptes seront traités progressivement. Les subnets sans compte X officiel vérifiable restent non notés.
- Root Basket et Réalisations sont calculés séparément dans le navigateur à partir des snapshots Root Basket multi-fournisseurs et des sources TAO Daily / Tao Outsider. Ils ne sont pas des lignes de `taozoom_health_current`.

### Correctif en cours

- Branche : `fix/notation-confirmed-zero-lock`.
- Fichier modifié : `src/assets/js/22-tz-rating.js`.
- Le calcul Conviction distingue maintenant le ratio inconnu d'un cas où le fournisseur confirme `locks_known=true`, `owner_locked_alpha=0`, `owner_total_alpha=0`, aucun mode décroissant et auto-lock désactivé. Ce dernier cas reçoit un score 0 vérifié ; aucun zéro n'est inventé en cas de données absentes.
- Commit de branche : `e03e387fc6f7867f46d9868788850a76d31aa85d`.
- Validation CI, fusion et déploiement restent à effectuer avant que ce correctif soit en production.

### Cadence de collecte X

- Le secret `GETXAPI_API_KEY` est maintenant effectivement utilisé : les réponses réelles GetXAPI ont été enregistrées pour SN25 et SN27.
- Le collecteur continue à traiter un subnet par passage, toutes les 3 minutes environ. Un cycle complet de 141 subnets demande environ 7 heures. Le cache X de 24 heures limite les appels répétés.
- Ne pas forcer de notes pour les comptes officiels non identifiés, les sources indisponibles ou les historiques incomplets.



### Mise en production du correctif Conviction — 20 décembre 2026

- PR #16 fusionnée dans `main`, commit `62d85039cdb1a59d8b605d814879b1bb0d1622f3`.
- CI PR #16 : toutes les étapes réussies (validation JavaScript, tests Revenue, vérifications TypeScript des Edge Functions et tests Owner Lock).
- Déploiement Vercel production : `dpl_Dv1DnWJ7Y1BnpBVsTLbpf83cxt4T`, état `READY`.
- Alias officiel `taozoom.vercel.app` réassigné et vérifié sur ce déploiement.
- Le correctif distingue maintenant le cas vérifié « aucun Alpha Owner / aucun lock » du cas réellement inconnu. Le premier reçoit 0 ; le second reste non noté.
- Le contrôle a identifié que le script de notation avait encore l'ancien paramètre de cache dans `src/index.html`. Branche `fix/notation-lock-cache-bust` : mise à jour du paramètre de version pour forcer le chargement du script corrigé après déploiement.
- Root Basket : snapshot on-chain récent au contrôle (20 décembre, 15:31 UTC), bloc 9 764 681, 5 fournisseurs, 191 validateurs, 138 agrégats subnet et 8 050 positions Alpha. Le module de notation exige au moins 2 fournisseurs et un snapshot de moins de 2 heures.
- Burn : 141/141 lignes ont une couverture complète des cinq champs requis, non périmées, données datées du 20 décembre à 14:24 UTC.
- Mineurs : 141/141 lignes marquées `complete=true`.
- Les données X continuent à progresser dans l'ordre du curseur : SN25 et SN27 ont des réponses GetXAPI réelles, avec 16 et 9 publications sur 30 jours. Les autres subnets seront mis à jour au fil du cycle.



### Correction du Top 5 de notation de la page principale — 20 décembre 2026

- Diagnostic : le classement principal ne suivait que 7 critères (80 points de poids total), mais exigeait 50 points. Ce seuil représentait 62,5 % du poids des critères réellement inclus, au lieu de 50 %. Plusieurs subnets valides étaient ainsi éliminés, d'où seulement 3 lignes affichées.
- Le seuil du classement principal est maintenant 40/80, soit 50 % du poids des sept critères qu'il affiche, avec toujours au moins 4 critères vérifiés. Les critères Root Basket et Travaux restent exclus du classement de la page principale et sont indiqués comme tels ; ils continuent d'être évalués dans la fiche individuelle.
- Le calcul de la page principale accepte désormais les deux cas explicitement confirmés dans la fiche individuelle :
  - API : zéro interface publique suivie dans le registre, confirmé, noté 0 au lieu d'être ignoré.
  - Conviction : snapshot complet confirmant zéro Alpha détenu et zéro lock, noté 0 même si le ratio est mathématiquement indéfini.
- Le validateur commun de la fiche individuelle a aussi été corrigé pour laisser passer le cas confirmé « aucun Alpha Owner / aucun lock » lorsque le statut brut du fournisseur est unknown, tout en conservant les contrôles de fraîcheur et de snapshot.
- Les deux scripts ont reçu des paramètres d'asset nouveaux dans `src/index.html` afin d'éviter le cache navigateur.
- Branche : `fix/home-top5-rating-coverage`.
- Validation finale, fusion et déploiement à compléter.

## Mise à jour opérationnelle — 20 décembre 2026, 16:10 UTC

### Surveillance et publication
- PR #19 a corrigé le moniteur de production : la fraîcheur du prix TAO est un avertissement de qualité de données et non une preuve d'indisponibilité générale. Les contrôles bloquants sont la page d'accueil, l'API subnet et l'API TaoSwap.
- Le contrôle post-fusion a réussi : site et routes critiques accessibles, prix TAO âgé de 3 minutes au moment du test.
- Déploiement Vercel production : `dpl_DRWe1qmL6TbbfCUWq21RnSoBp9VK`, état `READY`. Alias `taozoom.vercel.app` vérifié sur ce déploiement.
- PR #20 a ajouté un diagnostic limité et assaini du corps HTTP 429 GetXAPI, en masquant les chaînes qui ressemblent à des Bearer tokens, clés API ou secrets. Aucun retry immédiat sur 429 n'a été ajouté.
- PR #20 fusionnée dans `main`, commit `17b637d4d11ac32ce3bea1c3560d74487834264f`. Les contrôles GitHub Actions #1976 (validation) et #319 (surveillance) sont réussis.
- Supabase Edge Function `taozoom-collector` déployée en version 125, état `ACTIVE`, source synchronisée avec `main`. Le nouveau traitement 429 est présent dans la version active. Aucun changement de schéma SQL ni de cadence Cron.

### X / GetXAPI — progression réelle
- La table `taozoom_social_account_map` contient 115 entrées, dont 113 comptes marqués vérifiés.
- Après redéploiement du collecteur GetXAPI, la rotation a redémarré au début du parc et progressait jusqu'au subnet 34 au contrôle de 16:09 UTC. Les lignes plus élevées peuvent encore contenir les anciens statuts Taosis jusqu'à leur prochain passage ; ne pas les interpréter comme un échec du nouveau fournisseur.
- Cinq collectes GetXAPI étaient confirmées pour SN25, SN27, SN28, SN30 et SN32. SN33 a renvoyé un HTTP 429 isolé ; SN34 a ensuite terminé avec succès.
- Le code ne retente pas immédiatement un 429. Le prochain message d'erreur 429 conservera désormais un extrait de réponse assaini et le header `Retry-After` s'il est fourni. Le corps du premier 429 n'avait pas été conservé ; sa cause exacte reste donc inconnue.
- Ne pas accélérer la cadence ni lancer de collecte massive. Laisser la rotation normale progresser, puis contrôler la couverture après un cycle complet.

### PR anciennes et nettoyage
- PR #2 (fallback événementiel AddStakeBurn) et PR #3 (remplacement des flux économiques et migration de cadence) ont été clôturées comme obsolètes après revue.
- Motif : branches divergentes de 2 051 commits ; PR #2 ajoutait des appels événementiels par subnet pouvant amplifier les appels API ; PR #3 remplaçait des flux et modifiait la cadence sans validation réelle du schéma fournisseur et du quota.
- Le code des deux branches est conservé sur GitHub pour référence. Aucune branche n'a été supprimée.
- Après clôture, aucune PR ni issue ouverte n'était recensée dans le dépôt au contrôle. Ne pas supprimer les branches historiques sans audit séparé de leurs commits et références.

### Sauvegarde automatique — action propriétaire requise
- Le workflow `TaoZoom daily recovery checkpoint` échoue toujours avant l'export car le secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY` est absent. Le journal du run `50601204223` montre explicitement une variable vide.
- Ajouter ce secret dans GitHub → Settings → Secrets and variables → Actions. Utiliser la clé service-role du projet Supabase TaoZoom depuis les paramètres sécurisés Supabase. Ne jamais coller cette clé dans une conversation ou dans Git.
- Après ajout, lancer le workflow manuellement et vérifier la réussite de l'export et la présence de l'artefact `taozoom-recovery-*.tar.gz`.
- Le connecteur GitHub disponible ne permet pas de lire ni de créer des secrets du dépôt ; cette étape ne peut pas être effectuée depuis cette session.


## Mise à jour opérationnelle — 20 décembre 2026, 16:20 UTC

### Identité X on-chain
- PR #22 fusionnée dans `main`, commit `c79a1e75a59e76d37a9ea62a61008864eb24fb03`.
- Le collecteur lit désormais `identity.x_id` dans le snapshot `taozoom_subnet_details`, mais ne le considère fiable que si la source est exactement `api.taoswap.org-direct`, que le snapshot a moins de 24 h et que le handle respecte le format X. Le registre manuel vérifié et les liens officiels restent les chemins de secours.
- Tests ajoutés pour source fiable, fraîcheur, extraction d'URL et formats invalides. CI PR #22 : validation/type-check et tests réussis ; contrôles post-fusion #1979 (validation) et #323 (uptime) réussis.
- Supabase Edge Function `taozoom-collector` déployée en version 126, état `ACTIVE`. Vérification de la source déployée : le fichier `x-account-identity.ts` est présent et le collecteur l'importe.
- Aucun appel GetXAPI supplémentaire, aucun changement de schéma, aucun changement de cadence Cron. La lecture supplémentaire utilise le snapshot subnet déjà stocké.
- Audit à 16:18 UTC : 113 identifiants X on-chain récents, 113 comptes déjà marqués vérifiés dans le registre manuel. Cette correction renforce la découverte et le secours à partir de la chaîne ; elle ne signifie pas que 113 nouveaux comptes ont été ajoutés.
- Les mesures GetXAPI fraîches observées restent partielles : SN25 (16 posts/30j), SN27 (9), SN28 (17), SN30 (7), SN32 (7), SN34 (10), SN35 (18), SN36 (4). Laisser la rotation continuer avant de juger la couverture globale.
- Dernier run observé au moment du contrôle : SN36, succès. SN33 a subi un HTTP 429 isolé lors du cycle précédent ; aucun retry immédiat n'a été ajouté.


## Mise à jour opérationnelle — 20 décembre 2026, 16:40 UTC

### Rotation X / GetXAPI
- Le curseur du collecteur a progressé jusqu'au subnet 43. Les derniers runs SN39, SN40, SN41 et SN43 ont réussi ; SN42 a été partiel en raison d'un HTTP 429 GetXAPI. Le run SN43 a réussi trois minutes plus tard, ce qui confirme que la collecte générale continue.
- 13 subnets ont désormais une observation réelle GetXAPI dans `taozoom_health_current` : SN25, 27, 28, 30, 32, 34, 35, 36, 37, 38, 39, 40 et 41, plus SN43 (soit 14 au total). Correction : la liste comporte 14 subnets. SN38 est jaune (3 publications/30j), SN40 et SN43 rouges (0 publication/30j) ; les autres sont verts selon les seuils actuels.
- SN33 et SN42 ont connu des 429. Pour SN42, le corps de réponse assaini indique `Please try again shortly` avec `retry_after=null`. Pas de retry immédiat et pas d'accélération du Cron : le run suivant SN43 a réussi.
- Les 7 lignes `GetXAPI · configuration requise` datent du passage effectué avant que la clé soit disponible ; les appels suivants prouvent que la clé fonctionne. Elles seront remplacées lors des prochains passages, sans réécriture manuelle.
- Les anciennes lignes Taosis/RSS correspondent à des subnets pas encore repassés depuis le redéploiement. Ne pas supprimer le fallback avant un cycle complet et un audit d'usage.

### Sauvegardes — état confirmé
- Le workflow quotidien `TaoZoom daily recovery checkpoint` a échoué lors des 11 exécutions retrouvées du 10 au 20 décembre 2026. Le dernier run `50601204223` échoue au début de `backup-checkpoint.mjs` parce que `SUPABASE_SERVICE_ROLE_KEY` est vide ; aucun artefact n'est produit.
- Le workflow principal sur `main` utilise désormais explicitement `ref: main` au checkout. Le run du 20 décembre a utilisé l'ancienne définition du workflow qui checkoutait `health-candidate`, mais a échoué avant l'export à cause du secret manquant.
- Aucun run du workflow `TaoZoom encrypted full database backup` n'a été retrouvé dans les 1 000 dernières exécutions Actions examinées. Son exécution et son dépôt Cloudflare R2 ne sont donc pas validés.
- Ce workflow complet exige six secrets GitHub Actions : `SUPABASE_DB_URL`, `BACKUP_ENCRYPTION_PASSPHRASE`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. Ne jamais les exposer dans le dépôt ou une conversation.
- Action propriétaire requise : vérifier/ajouter les secrets dans GitHub Settings → Secrets and variables → Actions, puis lancer manuellement les workflows et confirmer les artefacts GitHub et objets R2. Le connecteur disponible ne permet pas de lire ni d'écrire ces secrets.
- Aucun changement de code, de schéma, de Cron ou de cadence n'a été effectué pendant cet audit.


## Correctif Notation — projection du verrouillage Owner

- Diagnostic du 20 décembre 2026 : quatre lignes `lock` (SN109, SN134, SN138, SN140) ont un snapshot vérifié `locks_known=true`, `owner_locked_alpha=0`, `owner_total_alpha=0` et `owner_cut_auto_lock_enabled=false`, mais leur statut est `unknown` car le ratio est indéfini (dénominateur nul). Le calcul UI sait reconnaître ce cas confirmé comme un score 0.
- Défaut : l'Edge Function `taozoom-health` compactait `value` sans inclure le champ `locks_known` dans `HEALTH_VALUE_FIELDS.lock`. L'API supprimait donc le signal nécessaire au calcul, même si la base le contenait.
- Branche `fix/notation-lock-field-projection`, PR #24 : ajout de `locks_known` à la projection compacte du critère `lock`. Aucun schéma, aucune donnée, aucune cadence ni pondération modifiés.
- PR #24 fusionnée dans `main`, commit `d109ba10b6e523daf836ba865fbe8edbe48e3f94`. Contrôles GitHub Actions `probe` et `javascript-syntax` réussis sur le commit de fusion.
- Edge Function `taozoom-health` redéployée en version 27, état `ACTIVE`. Le code actif conserve maintenant `locks_known` dans la projection compacte du critère `lock`.
- Vercel production `dpl_BVvfmsCkdfdMsXePn4TWUBWf8LER` : `READY`; alias `taozoom.vercel.app` réassigné et vérifié sur ce déploiement.
- Limite de vérification : la source déployée et l'état de production sont confirmés ; l'endpoint JSON et le rendu interactif n'ont pas pu être inspectés directement dans un navigateur pendant cette session. Recharger la fiche subnet pour purger le cache du navigateur/CDN.


## Audit complémentaire Notation — preuves de réalisations datées

- Audit du 20 décembre 2026 : `taozoom_health_current` contient 141 snapshots par indicateur. Couverture X encore partielle : 14 lignes vérifiées vertes, 2 lignes vérifiées rouges, 1 jaune et 124 inconnues sans `verified_at`; le score X reste donc volontairement non noté pour ces dernières. API : 69 vertes, 36 inconnues et 36 jaunes, toutes avec `verified_at`. Burn : 141 snapshots vérifiés (2 verts, 8 rouges, 131 jaunes). Miners : 141 snapshots vérifiés (7 verts, 111 rouges, 23 jaunes). GitHub : 7 inconnus sans vérification; 10 statuts rouges supplémentaires sont sans `verified_at` et doivent rester exclus.
- Défaut supplémentaire dans le critère Travaux/Réalisations : le flux incluait les éléments sans date (`!x.date`) et renvoyait `at: new Date().toISOString()`, transformant artificiellement des publications non datées en preuve récente.
- Branche `fix/notation-realizations-evidence-date` : seules les publications avec date valide, non future et dans les 90 jours sont maintenant comptées. Le timestamp du score est la date réelle de la publication la plus récente; sans preuve datée, le critère est exclu. Ajout d'une validation indépendante dans le calcul Notation et d'un cache-bust du script.
- Aucun changement de schéma, de collecte, de fréquence, de quota ou de pondération.

- PR #25 fusionnée dans `main`, commit `51a1d525c8588f258a290346a3b3bc28cdf728b1`. Contrôles `probe` et `javascript-syntax` réussis. Déploiement Vercel production `dpl_EDnn2fbS14WhEpGatKCXQMWUXCRR` en état `READY`; alias `taozoom.vercel.app` vérifié sur ce déploiement.
- Limite de validation : les contrôles CI confirment la syntaxe et les probes du dépôt, mais le rendu visuel réel dans le navigateur et les comptes de publications après filtrage n'ont pas été vérifiés dans cette session.


## Audit Root Basket / Notation — garde de snapshot complet — 20 décembre 2026

### Source active et fraîcheur
- L'API active `src/api/root-basket.js` lit les datasets `root_baskets` et `root_basket_flows` dans `taozoom_chain_snapshots`, avec `netuid=-1`, en exigeant au moins deux fournisseurs. Elle ne lit pas `taozoom_root_funds_cache`.
- Attention : `taozoom_root_funds_cache` et `taozoom_root_funds_history` sont des tables historiques de l'ancien flux Bittensor.ai. Leur dernière capture observée date du 6 décembre 2026 ; elles ne doivent pas être utilisées pour conclure que la source active Root Basket est périmée.
- Snapshot actif observé le 20 décembre 2026 à 16:46:03 UTC : datasets `root_baskets` et `root_basket_flows`, bloc 9 765 056, 5 fournisseurs. Le dataset principal contient 191 validateurs, 138 agrégats et le dataset flux 8 051 positions Alpha.
- `taozoom_subnet_details` contient 141 subnets (SN1 à SN141). Les quatre subnets sans agrégat Root dans le snapshot sont SN109, SN134, SN138 et SN140 ; aucune des 191 listes `holdings` ne contient de position pour ces quatre subnets.

### Correctif de robustesse
- PR #27 fusionnée dans `main`, commit `9f09cc6f1b506bf06dc92a2a2b66d3bb2808f5ae`.
- Dans `src/assets/js/22-tz-rating.js`, le score Root Basket ne traite désormais l'absence d'agrégat et de position comme un zéro confirmé que si `payload.validator_count` est présent, correspond exactement à `payload.validators.length`, et que chaque validateur possède un tableau `holdings`.
- Si le snapshot est tronqué ou incomplet, le critère reste non noté. Aucun schéma, collecteur, fournisseur, Cron, quota, cache ou poids n'a été modifié.
- CI PR #27 : `probe` et `javascript-syntax` réussis.
- Audit SQL du snapshot : les 138 agrégats concordent avec les positions validateurs pour le nombre de détenteurs et le capital total. Les quatre absences sont sans détenteur ni capital dans le snapshot confirmé.
- Contrôle exploratoire du barème actuel : sur les 138 agrégats positifs, le score théorique Root Basket s'étend d'environ 89,8 à 96,7/100 (moyenne 95,3), car le sous-score de nombre de validateurs atteint déjà son plafond à 30 détenteurs alors que les subnets observés en ont 51 à 103. Cette forte concentration des notes est à garder en tête pour une revue future du barème ; aucun seuil ni poids n'a été changé ici.
- Limite : la logique et les données SQL ont été vérifiées ; l'affichage interactif du score dans un navigateur n'a pas été testé visuellement pendant cet audit.


### Précision sémantique du critère Owner — 20 décembre 2026
- La documentation Metagraphed distingue le cut protocolaire L1 et les émissions L2 arrivant sur des UID détenus par l'Owner. L2 ne signifie pas que l'équipe conserve ces émissions : le stake des tiers derrière ces validateurs (L3), les retenues applicatives (L4) et la délégation Root (L5) restent hors mesure.
- Le critère de notation conserve son barème actuel (70 % concentration du coldkey Owner, 30 % signal binaire d'émission L2), mais son libellé et sa règle affichée précisent explicitement cette limite. Aucun score numérique, statut de collecte ou poids n'est modifié.
- Le texte de détail distingue désormais « émission L2 vers UID détenus par l'Owner » de la part effectivement conservée par l'équipe.


## Calibration du barème Notation — 20 décembre 2026

### Owner
- Le score n'intègre plus le signal binaire d'émission L2 vers les UID détenus par l'Owner. Ce signal reste visible comme information, mais n'affecte pas le score tant que l'attribution L3/L4 (part de stake tiers et retenues applicatives) n'est pas mesurée.
- Le score Owner repose désormais sur la seule concentration du coldkey Owner : `clamp(100 - 2 × owner_pct, 0, 100)`.
- Motif : au dernier audit, 114 subnets avaient un signal L2 détecté contre 12 sans détection et 15 inconnus ; la détection ne prouve pas que l'équipe conserve l'émission.

### Root Basket
- Le score breadth utilisait `count / 30`, alors que les 138 subnets avec positions observées comptaient tous au moins 51 validateurs Root détenteurs. Le sous-score breadth était donc plafonné à 100 pour les 138, ne contribuant plus à les différencier.
- Le seuil de saturation passe à 100 validateurs : `clamp(count / 100 × 100, 0, 100)`, toujours pondéré à 65 %, avec la dispersion HHI à 35 %.
- Audit de distribution du snapshot : 138 subnets, 51 à 103 détenteurs, médiane 58,5 ; HHI médian 0,1282 (fourchette 0,0955–0,2911).
- Aucun changement des poids globaux, des sources, du collecteur, des fréquences ou des quotas.
- Limite : la formule est recalibrée sur la distribution observée ; elle devra être revue si la taille du Root Basket évolue fortement.


## Calibration du critère Burn / rachats — 20 décembre 2026
- Audit de 141 snapshots complets : 133 avaient un burn Alpha strictement positif, mais 35 subnets étaient sous 0,000001 % de leur supply et 39 sous 0,0001 %. Le simple test `> 0` attribuait donc une activité positive à de la poussière de quelques RAO.
- Le score distingue maintenant deux signaux :
  - Burn réseau : au moins 1 α brûlé sur 30 jours.
  - Rachat Owner : au moins 1 α brûlé, ou 1 τ brûlé, ou 1 τ acheté dans le pool sur 30 jours.
- Aucun signal = 50 (neutre), un signal = 75, deux signaux = 100. Les seuils sont explicités dans les règles et le détail de la fiche.
- Simulation sur les données du 20 décembre : 104 subnets avec burn réseau significatif, 15 avec rachat Owner significatif, 13 avec les deux, 91 burn uniquement, 2 rachat uniquement, 35 aucun des deux.
- Les cinq champs de couverture restent obligatoires ; les sources, collecte, poids (10 %), fréquence, schéma et quotas ne changent pas.



## Audit complémentaire GitHub / X / mineurs — 20 décembre 2026

### GitHub
- Lecture directe de `taozoom_health_current` : 141 subnets, 125 lignes avec `verified_at` (49 vertes, 36 jaunes, 40 rouges vérifiées) et 16 sans date de vérification (9 rouges non vérifiées et 7 inconnues).
- Le calcul Notation exige une ligne fraîche/vieillissante avec date vérifiée ; les 16 lignes non datées restent donc exclues. Les commits utilisés pour le score sont ceux des 30 derniers jours ; le statut santé du collecteur garde son indicateur de récence sur 7 jours.
- Aucun changement des seuils GitHub n'est justifié avant d'avoir examiné les 16 cas non vérifiés et la couverture de dépôts officiels.

### X
- Le registre contient 29 mesures GetXAPI vérifiées (23 vertes, 2 jaunes, 4 rouges) et 112 lignes inconnues.
- La table `taozoom_social_account_map` contient 113 handles marqués vérifiés ; le snapshot on-chain direct contient également 113 `x_id` récents et fiables.
- Au contrôle, le curseur du collecteur était à SN72. La rotation n'avait donc pas encore parcouru les 141 subnets depuis l'activation de GetXAPI. Les 7 statuts « configuration requise » sont antérieurs à l'ajout de la clé ; 16 tentatives récentes ont reçu HTTP 429. Les autres inconnues proviennent surtout d'anciens résultats RSS ou de liens non attribuables.
- Le collecteur conserve les résultats GetXAPI réussis pendant 24 h et ne relance pas immédiatement les appels en échec. Ne pas augmenter la cadence ni ajouter de retries agressifs : cela augmenterait les appels et pourrait aggraver les 429.
- Conclusion : la faible couverture X mesurée à cet instant ne prouve pas une absence d'activité. Laisser la rotation atteindre les subnets restants, puis auditer les erreurs 429 et les handles non attribués. Aucune note X n'est calculée sans preuve datée.

### Mineurs rémunérés
- Les 141 lignes sont datées et marquées complètes ; 111 rouges, 23 jaunes et 7 vertes selon le statut de collecte. Les valeurs observées couvrent 1–19 coldkeys rémunérées pour les rouges, 20–97 pour les jaunes et 105–251 pour les vertes.
- Le collecteur déduplique les coldkeys et exige que chaque neurone avec incentive positif possède une coldkey valide ; les données actuelles indiquent `missing_coldkeys=0` et `complete=true` pour les 141 subnets.
- Défaut de classification identifié : le code écartait un neurone avec `validator_permit=true` lorsque le champ `is_miner` était absent ou faux, même si son `incentive` était positif. Bittensor distingue l'`incentive` (récompense mineur) des `dividends` (récompense validateur), et un hotkey hybride peut cumuler les deux rôles. Le critère doit donc compter toute coldkey ayant un incentive strictement positif, sans exclure un hybride sur son seul permis validateur.
- Correctif fusionné dans `main` via PR #33 et déployé dans `taozoom-collector` version 127. La sélection des neurones se fait par incentive positif, puis décompte des coldkeys distinctes. Les seuils de score, le poids (12 %), les sources, le schéma et la cadence restent inchangés. Premier passage post-déploiement observé : SN74, succès, 7 indicateurs sauvegardés ; le recalcul complet des 141 subnets suit la rotation normale.
- Point de cohérence à suivre : les statuts de santé du collecteur (rouge sous 20, jaune 20–100, vert au-dessus de 100) ne sont pas les mêmes paliers que le sous-score Notation (0, 20, 40, 60, 80, 100). Ils répondent actuellement à deux affichages différents ; ne pas les confondre.

### Cohérence de l'interface Notation
- Le texte de méthode mentionnait encore le signal L2 Owner comme s'il faisait partie des neuf critères calculés, alors que la PR #30 l'a retiré du calcul. Le texte a été corrigé pour préciser que L2 est uniquement informatif et hors score.
- Le cache navigateur du module Notation est invalidé dans `src/index.html`.
- PR #33 fusionnée, contrôles CI réussis, `taozoom-collector` version 127 ACTIVE. Le code déployé a été relu dans Supabase et contient bien le correctif hybride.


### Vérification post-déploiement et disponibilité de l'API Santé
- Après déploiement de la version 127, le passage du collecteur SN74 (18:14 UTC) a réussi et a enregistré 7 indicateurs ; la ligne Mineurs de SN74 est complète et vérifiée.
- La rotation actuelle du collecteur est `2-59/3 * * * *` : un subnet toutes les 3 minutes, soit environ 7 h pour parcourir 141 subnets. Ne pas accélérer sans arbitrer le volume d'appels X et les 429.
- Analyse des journaux PostgREST sur les 24 dernières heures : les lectures globales `taozoom_health_current` (offset 0 / 1 000 lignes) ont subi 453 réponses 500, 106 réponses 504, 20 réponses 521, 5 réponses 525 et 4 réponses 520. Les 750 lectures de la seconde page ont réussi en 200.
- Les lectures ciblées d'un seul subnet ont donné 1 085 réponses 200, avec une durée moyenne observée d'environ 306 ms. L'onglet Notation qui charge un subnet précis n'est donc pas affecté de la même façon que la lecture globale utilisée par les vues multi-subnets.
- L'EXPLAIN SQL de la première page indique un index scan sur la clé primaire et environ 8 ms d'exécution dans la base ; les délais viennent donc surtout du chemin PostgREST / concurrence / sérialisation des gros lots, pas d'un scan séquentiel manquant.
- Chantier distinct à traiter ensuite : réduire les appels globaux concurrents et le volume de réponse de `taozoom-health`, sans augmenter les lectures DB ni masquer les données périmées. Aucun changement de cette fonction n'a été déployé dans la PR #33.
- GetXAPI indique que les 429 peuvent provenir d'une limitation de capacité générale sous concurrence soutenue ; `retry_after` est parfois absent. La cadence X n'a donc pas été accélérée et les échecs restent inconnus, jamais transformés en score négatif.



## Optimisation de l'API Santé multi-subnets — 20 décembre 2026

- Les journaux PostgREST sur 24 h montrent que les lectures globales de 1 000 lignes étaient instables : 821 réponses 200 (latence moyenne origin 19,5 s), 461 réponses 500 (39,8 s en moyenne), 106 réponses 504 (130,2 s en moyenne), ainsi que des 521/525. Les lectures ciblées d'un subnet restent nettement plus rapides.
- La table contient 1 269 lignes (141 subnets × 9 indicateurs). La taille cumulée du JSONB source est d'environ 1,9 Mo.
- Ajout de la vue `public.taozoom_health_public` via `supabase/migrations/20261220190000_taozoom_health_public_view.sql`. Elle conserve les colonnes de l'API mais ne projette que les champs utilisés par les écrans multi-subnets.
- La vue retourne les 1 269 lignes et réduit le JSONB cumulé à 424 078 octets (réduction d'environ 78 %). Les champs de statut, source, dates et valeurs nécessaires à la notation sont conservés ; contrôle de comparaison : 0 ligne divergente pour les colonnes non-JSON.
- `taozoom-health` utilise désormais la vue compacte pour les lectures publiques/globales et conserve la table complète pour les lectures détaillées d'un subnet (`detail=1`). Les historiques et diagnostics détaillés ne sont donc pas supprimés.
- PR #35 fusionnée dans `main`. Edge Function `taozoom-health` déployée en version 28 ACTIVE.
- Test direct de la vue après déploiement : 1 269 lignes, 141 subnets, 141 lignes Mineurs complètes ; aucune différence de métadonnées avec la table source.
- À vérifier après exposition réelle via le CDN : la baisse des latences/erreurs globales doit être confirmée dans les journaux. Le test DB confirme la projection, mais ne constitue pas encore une mesure de bout en bout HTTP.

### Suivi collecte après correctif hybride
- La rotation est actuellement au SN74 ; les passages SN73 et SN74 ont réussi et enregistré 7 indicateurs chacun. Les SN70–72 ont enregistré des erreurs GetXAPI HTTP 429, tandis que les autres indicateurs du subnet ont été enregistrés.
- Ne pas accélérer la rotation ni traiter les erreurs 429 comme une absence d'activité. La couverture X doit être évaluée après un tour complet et selon les mesures vérifiées, pas selon les seules lignes historiques.

- Validation HTTP après activation version 28 : les premiers appels PostgREST à `taozoom_health_public` (offset 0 et 1000) ont tous répondu HTTP 200 avec un temps origin observé de 386 à 458 ms. La lecture globale est ainsi passée d'environ 19,5 s en moyenne (et de nombreux 500/504) à moins de 0,5 s sur les premiers appels post-déploiement. Continuer à surveiller les journaux sous charge réelle.


### Couverture des indicateurs vérifiés après les derniers passages — 20 décembre 2026
- Contrôle direct de `taozoom_health_current` : API 141/141 vérifiés ; Burn 141/141 ; Lock 141/141 ; Mineurs 141/141 ; Owner 137/141 ; GitHub 126/141 ; X 30/141.
- Les 111 lignes X restantes sans `verified_at` restent inconnues et exclues de la note ; ne pas les convertir en rouges. La rotation GetXAPI est toujours le principal facteur limitant.
- Les 15 lignes GitHub sans vérification et les 4 lignes Owner non vérifiées restent également exclues. Le critère Mineurs est désormais complet sur les 141 subnets dans le registre ; le correctif hybride se propage à chaque passage normal de la rotation.
