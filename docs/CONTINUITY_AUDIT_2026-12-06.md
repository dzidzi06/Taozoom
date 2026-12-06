# TaoZoom — audit de continuité et indépendance des données

Date : 6 décembre 2026 · contrôles finaux entre 06:30 et 06:55 UTC  
Branche : `health-candidate`  
Dernier commit documenté : `79b60fe236c4ce66dc4e0d37850b97d0519c40e8`  
Production : non promue ; la branche `main` reste inchangée.

## 1. Sauvegarde GitHub et CI

- Dépôt : `dzidzi06/Taozoom`.
- `health-candidate` est à plus de 500 commits devant `main`, sans retard.
- Le workflow `.github/workflows/taozoom-health-ui-check.yml` contrôle tous les scripts JS du frontend et des routes API, le service worker, les types du collecteur santé et du nouvel indexeur Subtensor, ainsi que les tests Owner Lock.
- Le run GitHub Actions #766 (commit `ef4a3a2a1dcc0fe72d61810d4d93525e3716cd61`) a réussi : syntaxe de tous les scripts, type-check du collecteur Subtensor et tests Owner Lock.
- Ne pas promouvoir `main` sans validation visuelle et autorisation explicite.

## 2. Indexeur Subtensor autonome côté données

Nouvelle fonction Supabase : `taozoom-chain-indexer`, exécutée par Cron toutes les 15 minutes. Elle interroge trois RPC publics indépendants, choisit un bloc finalisé commun et exige une majorité 2/3 pour enregistrer les valeurs.

### Données déjà lues directement sur la blockchain

- **Prix Alpha :** toutes les subnets, à chaque cycle de 15 minutes.
- **TAO/USD :** lecture directe de `SubtensorModule.TaoUsdPrice`, avec prix accepté, prix du dernier feed et âge en blocs. Le dernier test a donné 146.257042755 USD/TAO, confirmé par 3 RPC, feed vieux de 11 blocs au bloc lu.
- **Pools et identité :** `SubnetInfoRuntimeApi_get_all_dynamic_info`, lecture groupée des 135 entrées, une fois par heure, confirmée par 3 RPC.
- **Parts d'émission :** `get_subnet_emission_weights`, 9 subnets par cycle de 15 minutes ; couverture complète prévue sur environ 3 h 45, puis rotation continue. Les valeurs sont conservées telles quelles, avec la part non attribuée séparée.
- **Émission réseau par bloc :** lecture runtime directe, confirmée par 3 RPC.
- **Root Basket :** `BetaBasketRuntimeApi_get_all_validator_baskets` et NAV total, lus toutes les 15 minutes et confirmés par au moins 2 RPC.

### Test Root Basket mesuré

Au bloc 9 661 293 :
- 191 portefeuilles de validateurs ;
- 133 subnets avec positions ;
- 7 790 positions Alpha ;
- NAV réalisable agrégée : 45 403.456044299 TAO ;
- NAV renvoyée par le runtime : 45 403.456044299 TAO ;
- écart de calcul : environ 0.000000000015 TAO.

Le tableau Root Basket et le détail d'un subnet lisent maintenant ces snapshots, sans appeler l'ancien endpoint Root Basket de Bittensor.ai. Le préchauffage Cron de cet ancien endpoint a été désactivé.

### Historique et stockage

- La dernière vue complète Root Basket est conservée dans une seule ligne mise à jour toutes les 15 minutes.
- Les positions Alpha compressées et les agrégats historiques sont enregistrés toutes les 4 heures, avec rétention configurée à 90 jours.
- Les snapshots larges des pools/identités sont horaires ; les prix TAO/Alpha sont plus fréquents.
- L'historique 24 h et 7 j est encore en constitution : il faut attendre que les fenêtres correspondantes soient remplies. Aucun delta historique ne doit être inventé avant cela.

## 3. Intégration dans le site

- Le tableau principal utilise les prix Alpha, les réserves, les identités et liens officiels on-chain lorsque ces snapshots sont disponibles.
- Le détail d'un subnet utilise la répartition Owner/Validators/Miners issue du runtime Subtensor. La part non attribuée est affichée séparément.
- Le prix TAO/USD privilégie l'oracle on-chain ; l'âge du snapshot est contrôlé et une valeur ancienne est marquée comme telle.
- Root Basket utilise les positions directes et indique le bloc, le nombre de RPC concordants et l'âge du snapshot.
- `/api/economics` ne relaie plus un ancien déploiement Vercel : il lit maintenant les snapshots Supabase directs. Il renvoie explicitement indisponibles les champs que l'indexeur ne sait pas reconstruire.
- Les montants quotidiens par acteur, burn/buyback, revenus commerciaux et crédits de service Gamma ne sont pas déduits artificiellement des seules parts d'émission.

## 4. Plans de continuité

### Plan A — fonctionnement normal
- Indexeur Subtensor toutes les 15 minutes.
- Majorité 2/3 sur les lectures importantes.
- Pools et identité complets horaires ; Root Basket actualisé toutes les 15 minutes ; historique Root Basket toutes les 4 heures.
- Données chain-level prioritaires dans le tableau et les vues Root Basket.

### Plan B — panne d'une API de données ou d'un RPC
- Les vues principales ne dépendent plus de Bittensor.ai/TaoSwap pour prix Alpha, pools, identité, parts d'émission disponibles et Root Basket.
- Trois RPC sont interrogés ; deux réponses concordantes suffisent. Une panne isolée ne bloque donc pas la collecte.
- Les snapshots restent dans Supabase même si les fournisseurs d'API tombent.
- Les caches Vercel conservent les dernières réponses valides jusqu'à 7 jours pour les routes compatibles ; le service worker garde jusqu'à 7 jours de réponses JSON déjà vues, après installation.
- Le Root Basket n'appelle plus le préchauffage Bittensor.ai.
- Les âges de snapshots sont contrôlés ; les valeurs anciennes sont signalées au lieu d'être présentées comme fraîches.

Limite : si deux RPC sur trois tombent, l'indexeur ne peut plus confirmer une majorité ; il arrête d'enregistrer de nouvelles valeurs et le site conserve les dernières données sauvegardées.

### Plan C — indépendance totale de l'infrastructure RPC
Pas encore terminé :
- Les trois RPC utilisés sont des nœuds publics appartenant à des opérateurs tiers.
- Ils rendent TaoZoom indépendant des API de données Bittensor.ai/TaoSwap pour les domaines ci-dessus, mais pas indépendant de toute infrastructure RPC externe.
- Pour supprimer aussi cette dépendance, il faut héberger et maintenir notre propre nœud Subtensor (stockage, CPU, mémoire, bande passante, mises à jour et supervision).
- Cette infrastructure n'est pas déployée et aucun coût n'a été engagé. L'offre Vercel Hobby et Supabase Edge ne peuvent pas héberger un nœud Subtensor complet.

## 5. Données qui restent dépendantes ou non reconstruites

- **Revenue/Gamma :** revenus commerciaux déclarés, contrats, crédits de service et certains historiques restent issus de fournisseurs externes. Le site doit afficher « indisponible » si ces API ne répondent pas.
- **Burn/buyback owner :** l'indexeur autonome ne reconstitue pas encore les événements et les flux de destruction/achats owner. Les champs non publiés restent inconnus.
- **Volume achat/vente 24 h / 7 j et historique détaillé des actions owner :** il faut encore indexer et décoder les événements de blocs pour remplacer entièrement les API spécialisées.
- **Route economics :** le proxy vers un ancien déploiement a été supprimé ; la route actuelle sert les snapshots on-chain et laisse les champs hors chaîne explicitement indisponibles.

## 6. Disponibilité 24 h/24

- Vercel héberge les pages sans dépendre du téléphone ou de l'ordinateur de l'utilisateur.
- Supabase exécute les collecteurs et les snapshots indépendamment du navigateur.
- Les services gratuits n'offrent pas de garantie contractuelle 24/7 ni de SLA.
- Le site peut rester accessible si une API tombe, mais les données ne peuvent plus se rafraîchir si deux RPC sur trois ou Supabase deviennent indisponibles.
- Le déploiement Vercel le plus récent est `dpl_AgEYZcaopFEdEW93d1FUWBYXgvrq`, prêt mais construit sur le commit plus ancien `a94b3fa37b8f3fe33bf586b97f5860f5f9b92b99`. Le déploiement du commit courant `ef4a3a2a1dcc0fe72d61810d4d93525e3716cd61` a été refusé par Vercel avec HTTP 402 (`api-deployments-free-per-day`), quota gratuit de 100 déploiements/jour, nouvelle tentative possible après 86 400 secondes. Aucun CLI Vercel n'est installé dans l'environnement de travail. Le domaine `taozoom.vercel.app` pointe donc encore vers l'ancien déploiement ; les dernières modifications frontend et `/api/economics` ne sont pas encore visibles publiquement. Aucun changement de plan ou paiement n'a été effectué. Le contrôle visuel mobile et la configuration des variables Production restent à faire avant toute promotion.

## 7. Prochaines étapes techniques

1. Vérifier visuellement Overview, Subnet, Root Basket, Metrics, Revenue et Chart sur mobile après le nouveau déploiement Preview.
2. Tester les pannes simulées d'un RPC, de deux RPC, de Supabase, des API Revenue et de TaoSwap.
3. Compléter l'indexeur d'événements pour volumes 24 h/7 j, burn/buyback et actions owner.
4. Étudier l'hébergement d'un nœud Subtensor propre si l'indépendance vis-à-vis des RPC publics est requise et si un budget serveur est autorisé.
5. N'effectuer aucune promotion Production sans validation explicite.

Aucun jeton collector, secret Supabase ou clé de service n'est inclus dans ce rapport.


## Addendum — direct chain activity indexing (2026-12-06)

The follow-on raw event collector and metadata-aware decoder are now deployed in Supabase and committed on `health-candidate`. See [CHAIN_ACTIVITY_INDEXER_2026-12-06.md](./CHAIN_ACTIVITY_INDEXER_2026-12-06.md) for the architecture, validation results, retention, and remaining dependencies.

Update after the first validation pass: `taozoom-owner-events` now reads the owner from on-chain `dynamic_info` and activity from the decoded `chain_activity` feed; it no longer calls metagraph.sh or the TAO Data API. SN51 returned its current on-chain owner and a clear `collecting` state because the new event history is not yet 24 hours old. The frontend source on `health-candidate` now handles partial history and no longer labels the source as Metagraph, but the frontend has not been deployed to Vercel. Public Vercel has not been redeployed; production `main` remains untouched. Public RPC operators remain an infrastructure dependency until a self-hosted Subtensor node is authorized and provisioned.
