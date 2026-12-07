# TaoZoom — intégration du cinquième RPC d'archive (7 décembre 2026)

## Résultat des tests préalables

Le candidat `https://archive.kusanagi.ventures` a été testé depuis l'infrastructure Supabase, en HTTP JSON-RPC.

Tests concluants :
- `chain_getFinalizedHead` : réponse valide.
- `chain_getBlockHash` : hash retourné pour le bloc 9 666 653 et pour le bloc 9 669 168.
- `chain_getBlock` sur le bloc 9 666 653 : bloc retourné avec 26 extrinsics.
- `state_getRuntimeVersion` sur le bloc historique : specVersion 498.
- `state_getMetadata` sur ce bloc : métadonnées retournées (824 392 caractères hexadécimaux).
- `state_getStorage(System.Events)` : 22 330 caractères hexadécimaux.
- `state_getStorage(Timestamp.Now)` : valeur retournée.
- Sur la tête récente testée : `swap_currentAlphaPriceAll` a retourné 135 prix Alpha ; `SubnetInfoRuntimeApi_get_all_dynamic_info` a retourné 115 970 caractères hexadécimaux ; `BetaBasketRuntimeApi_get_all_validator_baskets` a retourné 433 194 caractères hexadécimaux.

Ces tests établissent que le fournisseur sait répondre à des lectures de tête, de bloc historique, d'événements et de runtime APIs utiles à l'indexeur. Ils ne constituent pas encore une preuve de disponibilité continue.

## Modifications appliquées

- Ajout de `kusanagi-archive` comme cinquième fournisseur dans Chain Events et Chain Indexer.
- Les libellés de quorum des deux fonctions ont été adaptés de 2-of-4 à 2-of-5.
- Le fallback d'archive Chain Events autorise désormais explicitement Kusanagi, tout en conservant l'étiquette de confiance dégradée `single-archive-fallback` lorsqu'une seule archive peut fournir les données historiques.
- La contrainte SQL `taozoom_chain_snapshots_provider_count_check` autorise désormais 0 à 5 fournisseurs.
- Migration SQL enregistrée dans `supabase/migrations/20261207111808_allow_five_rpc_providers_chain_snapshots.sql`.

## Déploiements Supabase

- `taozoom-chain-events` : version 16 ACTIVE.
- `taozoom-chain-indexer` : version 18 ACTIVE.
- `verify_jwt=false` conservé comme auparavant ; les fonctions valident leur propre jeton interne.
- Aucun déploiement Vercel nécessaire : aucune modification frontend.

## État juste avant le premier cycle planifié des nouvelles versions

Contrôle DB à 11:19:08 UTC :
- Curseur Chain Events : bloc 9 669 228.
- Dernière capture d'événements : 11:18:14 UTC. Cette exécution était antérieure à la mise en service de la version 16 et utilisait encore l'ancien ensemble de quatre fournisseurs ; elle ne valide donc pas encore l'intégration Kusanagi.
- Six indicateurs tournants : 82/134 subnets actualisés dans les 8 heures pour chacun.
- API et burn : 134/134 subnets actualisés dans les 8 heures.
- Root Basket history : dernière capture 08:01 UTC ; capture de 12:01 UTC encore à venir.

## Vérifications restantes

1. Vérifier la première exécution Chain Events v16 et confirmer que Kusanagi est joignable, que le curseur avance et que le quorum reste correct.
2. Vérifier la première exécution Chain Indexer v18, attendue sur le prochain créneau planifié.
3. Surveiller les durées, erreurs et ressources après ajout du cinquième RPC.
4. Confirmer la capture Root Basket history attendue à 12:01 UTC.
5. Achever le cycle de fraîcheur des six indicateurs tournants sur les 134 subnets.

La disponibilité 24 h/24 n'est pas certifiée à ce stade. Le nouveau fournisseur a réussi les tests ponctuels historiques et runtime, mais les cycles planifiés des versions 16 et 18 doivent encore être observés.


## Première exécution réelle de Chain Events v16 — 11:21 UTC

- Exécution planifiée : HTTP 200, statut `complete`, 60/60 blocs enregistrés en 13,673 secondes.
- Curseur : de 9 669 228 à 9 669 288.
- Tête finalisée de quorum : 9 669 852.
- Les cinq fournisseurs ont répondu avec une tête joignable : Opentensor, Blockmachine, OnFinality, Opentensor Archive et Kusanagi Archive.
- Le résultat annonce explicitement `2-of-5`.
- Analyse des 60 blocs écrits : Kusanagi apparaît dans les 60 groupes de fournisseurs gagnants ; 30 blocs ont 4 fournisseurs concordants, 27 blocs en ont 3, et 3 blocs en ont 2. Aucun des 60 blocs n'a utilisé le fallback à source unique.
- Le curseur continue d'avancer ; l'intégration ne s'est donc pas contentée de réussir un test isolé, elle a traité un lot de production planifié.

## Fraîcheur des données après ce cycle — 11:21 UTC

- API : 134/134 subnets frais sur 8 heures.
- Burn : 134/134 frais sur 8 heures.
- Les six indicateurs en rotation : 83/134 frais sur 8 heures et 90/134 sur 14 heures.
- Owner : 4/133 frais sur 8 heures ; ce signal est rafraîchi quotidiennement et reste suivi séparément.
- Root Basket courant : capture 11:16 UTC.
- Root Basket history : dernière capture 08:01 UTC ; capture de 12:01 UTC encore à venir.

## Statut de l'indexeur v18

La version 18 est ACTIVE et son code embarque le cinquième fournisseur. Les tests ponctuels des endpoints Alpha prices, dynamic info et Root Basket ont réussi contre Kusanagi. La première exécution planifiée de l'indexeur après déploiement reste à vérifier ; ne pas la déclarer réussie avant son résultat HTTP.


## Validation supplémentaire — deux exécutions Chain Events v16 et indexeur v18

### Deuxième lot Chain Events v16 — 11:22 UTC
- HTTP 200, statut `complete`, 60/60 blocs, 11,129 secondes.
- Curseur : 9 669 288 → 9 669 348.
- Tête finalisée : 9 669 860 ; cinq fournisseurs joignables.
- Kusanagi présent dans les fournisseurs gagnants sur les 60/60 blocs.
- Aucun bloc du lot en `single-archive-fallback`.
- Nombre de fournisseurs concordants par bloc : de 3 à 4.

Les deux lots v16 successifs totalisent donc 120 blocs complets ; Kusanagi a participé aux 120 blocs et aucun n'a nécessité de fallback à une seule archive.

### Test réel Chain Indexer v18 — 11:22 UTC
Déclenchement manuel à partir de la commande du cron existant, sans modifier la planification :
- HTTP 200, aucune erreur, durée 25,669 secondes.
- Bloc : 9 669 857.
- 13 groupes de données sauvegardés.
- 135 prix Alpha avec les cinq fournisseurs concordants.
- Prix TAO/USD et émission de bloc avec les cinq fournisseurs.
- Root Basket : 191 validateurs, 133 subnets, 7 792 positions Alpha ; quorum de quatre fournisseurs (Opentensor, Blockmachine, Opentensor Archive, Kusanagi).
- Les neuf subnets sélectionnés pour les poids d'émission ont été traités ; les cinq fournisseurs figurent dans les résultats.
- Tableau `errors` vide.

### Fraîcheur à 11:23 UTC
- API : 134/134 frais sur 8 heures.
- Burn : 134/134 frais sur 8 heures.
- Six indicateurs tournants : 84/134 frais sur 8 heures et 90/134 sur 14 heures.
- Owner : 4/133 frais sur 8 heures, fréquence quotidienne prévue.
- Root Basket history : dernière capture toujours 08:01 UTC ; capture de 12:01 UTC pas encore due.

Conclusion intermédiaire : les versions Chain Events v16 et Chain Indexer v18 ont chacune réussi un appel réel avec le cinquième fournisseur. Deux lots consécutifs de 60 blocs ont été traités sans source d'archive unique. Il reste à observer les exécutions planifiées suivantes, la capture Root Basket history et la fin du cycle de santé des subnets avant de conclure sur la stabilité prolongée.


## Suivi complémentaire — 12:05 UTC

### Exécutions planifiées observées
- Chain Events v16 : appel 12:00:09 UTC, HTTP 200, 16 blocs sauvegardés, quorum finalisé 2-of-5, aucun échec ; les cinq RPC étaient joignables.
- Chain Decoder v9 : appel 12:01:04 UTC, HTTP 200.
- Chain Indexer v18 : appel 12:01:29 UTC, HTTP 200, durée 29,337 s ; prix Alpha (135 lignes), prix TAO/USD, émission de bloc, Root Basket (191 validateurs, 133 subnets, 7 778 positions Alpha), informations dynamiques (135 lignes) et poids d'émission traités ; erreurs vides.
- TaoZoom Collector v105 : appel 12:02:05 UTC, HTTP 200, durée 4,891 s ; cycle subnet 55 terminé, 7 enregistrements et 7 lignes d'historique sauvegardés.
- Chain Events / Decoder ont également réussi leurs appels suivants autour de 12:03–12:05 UTC. Les lots décodés ont chacun traité 40 blocs sans échec déclaré.

### Incident santé et reprise
- Un appel du collecteur santé avait renvoyé HTTP 502 autour de 11:54 UTC.
- Le cycle de 11:59 UTC a ensuite renvoyé HTTP 200.
- À 12:05 UTC, les six indicateurs tournants (emission_split, github, lock, miners, owner_economics, x) étaient frais pour 98/134 subnets chacun. Il reste 36 subnets hors fenêtre de fraîcheur de 8 heures ; le cycle de rotation n'est donc pas terminé.
- L'indicateur Owner suit une cadence distincte et n'est pas assimilé à cette rotation.

### Root Basket history — correction de robustesse
- Une capture a bien été enregistrée à 12:02:21 UTC ; le contrôle de base de données confirme trois captures sur les dernières 24 heures.
- Le contrôle horaire précédent dépendait d'une fenêtre UTC de 15 minutes. Il a été remplacé par un contrôle de l'âge réel de la dernière capture : une nouvelle capture est demandée dès que quatre heures se sont écoulées, avec une tolérance d'un cycle de 15 minutes.
- La modification a été sauvegardée sur `health-candidate` dans le commit `54740f41bc8348d1ab1deae018b14d548905256f` et déployée sur Supabase en version **taozoom-chain-indexer v19 ACTIVE**.
- La prochaine exécution doit encore confirmer en production que v19 conserve le comportement attendu et qu'une capture est bien faite après l'intervalle prévu.

### État et limites
Les exécutions observées sont encourageantes, mais elles ne certifient pas une disponibilité 24 h/24. La rotation santé doit atteindre 134/134 pour chaque indicateur, et la stabilité doit être confirmée sur plusieurs cycles planifiés supplémentaires, y compris avec au moins une récupération après panne fournisseur.


### Vérification Vercel — limite d'accès aux journaux
- La lecture des journaux runtime Vercel et des erreurs agrégées a répondu HTTP 403 (accès refusé / projet non accessible via cette connexion).
- L'ouverture publique du site depuis l'outil de contrôle n'a pas abouti non plus ; cela ne prouve pas que le site est hors ligne, mais empêche de certifier son rendu public depuis cette vérification.
- Aucun changement frontend n'a été effectué dans cette séquence : aucun nouveau déploiement Vercel n'a été lancé. Les changements effectués concernent uniquement l'Edge Function Supabase et l'audit GitHub.
