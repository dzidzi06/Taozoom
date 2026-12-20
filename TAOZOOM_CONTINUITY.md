# TAOZOOM — CONTINUITÉ DU PROJET

Dernière mise à jour : 20 décembre 2026 (correctif décodeur runtime 509)

## Règle de reprise obligatoire
À chaque nouvelle conversation consacrée à TaoZoom :
1. Lire ce fichier depuis la branche `main` du dépôt `dzidzi06/Taozoom`.
2. Vérifier l'état réel de GitHub, du dernier déploiement Vercel Production et des endpoints publics avant toute modification.
3. Ne jamais repartir d'une ancienne branche, d'un ancien ZIP, d'un ancien aperçu ou d'un résumé non vérifié.
4. Partir exclusivement de la version actuelle de `main`. Lire les fichiers concernés avant de les modifier.
5. Préserver les fonctions existantes. Faire des changements ciblés, puis commit sur `main`.
6. Vérifier le build/déploiement Vercel, l'URL officielle et les API concernées. Ne jamais annoncer une réussite sans vérification.
7. Si une vérification ou une action est impossible, le dire clairement. Ne jamais inventer des données ou prétendre avoir supprimé des ressources.

## Référence actuelle connue
- Projet : TaoZoom, tableau de bord Bittensor en français.
- Dépôt GitHub : https://github.com/dzidzi06/Taozoom
- Branche de référence : `main`
- Dernier commit `main` (documentation de continuité) : `06a13b83712746c50534af7c6b13bc017fb3c5ce`
- Dernier commit applicatif déployé : `24ab36ab6ca12746993b939ec2ea66f8922ff072`
- Site officiel : https://taozoom.vercel.app/
- Projet Vercel : `prj_O44FN55dfGS58Hcxh2e0qFE39qM3`
- Équipe Vercel : `team_qHib07ZyM6ddsfMh1lws7DRg`
- Projet Supabase : `pathzbfbsgztwgdhkvxp`

## Dernier état vérifié
- GitHub `main` a été alignée sur la version fonctionnelle auparavant située sur `smart-money-probe`.
- Déploiement Vercel Production issu de `main` : `dpl_5LjrtAXRTaPzaGCcF7ADSQ7DtvtJ`, état `READY` lors de la dernière vérification.
- Alias officiel attribué : https://taozoom.vercel.app/
- La page d'accueil et `/api/health-fast` répondaient HTTP 200.
- `/api/health-fast` renvoyait `mode: fast-live`, 1 269 indicateurs et 141 subnets (résultat daté du 20/12/2026 au matin ; à revérifier, ce n'est pas une garantie actuelle).
- Fonction Supabase `taozoom-health` déployée en version 24.
- Le correctif Explorateur Santé fait lire le endpoint rapide `/api/health-fast` au lieu de l'ancien endpoint lent.
- Correctif bulles Santé (commit `24ab36a`) : les statuts mesurés vert/jaune/rouge récents peuvent utiliser `observed_at` lorsque `verified_at` manque ; l'âge affiché est calculé depuis cette observation. Les statuts réellement inconnus restent bleus. Une indisponibilité temporaire X/Taosis RSS HTTP 503 est affichée en jaune (source temporairement indisponible), pas comme absence confirmée.
- Les indicateurs sans source fiable peuvent rester en état inconnu/bleu : ne pas fabriquer de statut vert ou rouge.
- L'onglet Émission par subnet a été ajouté précédemment ; commit connu `db3f77e7213978d381c8f3801e06649beb56febe`.
- Les données et fonctions Supabase de production ont été conservées.

## Nettoyage et limites connus
- La branche `main` est la seule branche de référence à utiliser pour les développements.
- Plusieurs anciennes branches GitHub existaient encore lors du dernier inventaire. Elles n'ont pas été supprimées : l'intégration disponible ne fournissait pas d'action de suppression de branches.
- Les anciens déploiements Vercel n'ont pas été supprimés : l'intégration disponible ne fournissait pas d'action de suppression.
- Les déploiements Preview Vercel ont été désactivés dans les paramètres du projet lors de la dernière opération ; revérifier ce paramètre si nécessaire.
- Aucun changement ni effacement de tables ou données Supabase n'a été effectué. Aucune branche de développement Supabase n'était listée.
- Les 13 fonctions Edge Supabase actives étaient considérées comme potentiellement nécessaires : ne pas les supprimer sans audit des appels et dépendances.
- Le dépôt GitHub ne contient pas les secrets Vercel ni les données vivantes de Supabase.

## Contraintes permanentes
- Priorité absolue : ne pas casser le site de production.
- Utiliser uniquement des solutions gratuites et ne pas souscrire à des services payants sans demande explicite.
- Conserver les données réelles ; aucun chiffre, indicateur, statut ou revenu inventé.
- Privilégier les performances, le cache maîtrisé et la réduction des appels API/Supabase.
- Interface et explications en français ; éviter d'afficher des messages techniques de cache aux visiteurs.
- Après chaque évolution : sauvegarde GitHub, déploiement si sûr, tests réels et lien officiel.
- L'utilisateur veut des explications simples et des actions concrètes, sans lui demander de répéter le contexte déjà disponible.

## Points de vigilance
- Supabase avait signalé un dépassement de quotas (notamment egress et logs) avec période de grâce annoncée jusqu'au 9 janvier 2027. Vérifier les quotas actuels avant d'ajouter des tâches fréquentes ou des requêtes lourdes.
- Vercel a précédemment rencontré des limites d'utilisation et de déploiement ; vérifier l'état réel du compte avant de lancer de nombreux builds.
- Les noms de branches et SHA indiqués ci-dessus sont des repères historiques. Toujours vérifier l'état actuel avant d'agir.

## Première phrase de reprise recommandée
« Je reprends TaoZoom depuis le fichier de continuité du dépôt GitHub, je vérifie d'abord la version réellement en production, puis je poursuis sans repartir d'une ancienne version. »


## Correctif décodeur blockchain — 20 décembre 2026

- Diagnostic Supabase : le décodeur d'activité était bloqué depuis le 18/12/2026 au bloc 9750432.
- Le bloc 9750433 est le premier bloc en runtime spec_version 509 ; ses données brutes et ses métadonnées (953 168 caractères hex) sont conservées dans `taozoom_chain_snapshots`. Les blocs suivants sont également collectés. Aucun snapshot n'a été supprimé.
- Le code utilisait `@polkadot/types@16.5.6` (publication antérieure de plusieurs mois). Le package 17.0.2 est disponible et plus récent ; l'erreur SCALE apparaissait précisément au changement de runtime.
- Mise à jour ciblée du décodeur vers `npm:@polkadot/types@17.0.2`, sans modification du schéma SQL, du curseur, des collectes, ni des autres fonctions.
- Commit code : `2a1828a91f2535a39bddc09c24aac746082b50c9`.
- Commit workflow : `1d7a08f40dbaa5f5056e358d806c65de211713b6` ; le contrôle Deno s'exécute désormais aussi sur `main`.
- Validation GitHub Actions : run 50610298324, tous les contrôles Deno terminés avec succès, y compris le décodeur mis à jour.
- Déploiement Supabase : fonction `taozoom-chain-decoder` version 19, état ACTIVE, verify_jwt=false conservé. La version 18 a d'abord été déployée avec le runtime 17.0.2 ; la version 19 ajoute des délais de lecture plus tolérants (45 s pour curseur/blocs) et précise le contexte des erreurs.
- Vérification post-déploiement : non validée à cette heure. Une invocation après la v18 a renvoyé un timeout à 12 s ; les logs montrent aussi des lectures PostgREST d'autres fonctions durant 31–34 s, signe de latence Supabase. Une nouvelle invocation après la v19 est en attente/non confirmée. Ne déclarer le rattrapage effectif qu'après constat d'une progression du dataset `chain_activity` au-delà du bloc 9750432.
- Le flux X Taosis RSS HTTP 503 est une panne indépendante du décodeur ; aucune modification de ce collecteur n'a été faite.

- Dernier commit de correction décodeur : `ca62142ab2dd9373fd0d1822aafca4fc2b451276` (tolérance latence + diagnostic de phase). La validation Deno du commit précédent `2a1828a` a réussi sur les quatre fonctions testées ; attendre/vérifier le run déclenché par `ca62142`.


### Reprise du décodage après runtime 509 — 20 décembre 2026 (mise à jour)

- Le contrôle des réponses HTTP confirme que la collecte brute reste active : dataset `chain_events` jusqu'au bloc 9763070 (10:09 UTC), 12646 lignes ; aucun effacement des blocs bruts effectué.
- Le dataset `chain_activity` était toujours bloqué au bloc 9750432 avant correction.
- Analyse du bloc de transition 9750433 : spec_version 509, metadata_hex de 953168 caractères. Les événements du bloc de transition sont encodés avec les métadonnées du runtime précédent (508), alors que les métadonnées stockées sur le bloc reflètent 509.
- Récupération réussie de `state_getMetadata` à l'état parent du bloc 9750433 via l'archive Opentensor : 942082 caractères hex, préfixe metadata v14. Ajout de ces données sous `payload.event_metadata_hex`, avec `event_metadata_spec_version=508`, sans écraser `payload.metadata_hex` du runtime 509 ni les événements bruts.
- Correctif du décodeur : lecture de `event_metadata_hex` en priorité pour les événements du bloc de transition. Commit GitHub main : `92f90fd0325833aa6d46b8c93ae68fd456f275c8`.
- GitHub Actions validation Deno : run `50611784629`, tous les quatre contrôles Deno réussis.
- Déploiement Supabase : `taozoom-chain-decoder` version 20, ACTIVE, verify_jwt=false conservé.
- Invocation contrôlée après déploiement : HTTP 200, status partial, blocs décodés 9750433–9750436 (4 blocs), 217 événements pertinents. Le curseur a donc progressé au-delà du bloc 9750432.
- Nouveau blocage observé au bloc 9750437 : erreur SCALE pendant le décodage du champ topics (H256 attend 32 octets, 16 reçus). Les métadonnées 509 récupérées indépendamment au bloc 9750436 ont la même longueur (953168) et le même préfixe que celles de 9750433. La cause exacte de cette seconde anomalie n'est pas encore établie.
- Ne pas déclarer la chaîne entièrement rétablie : vérifier les prochains blocs, identifier le problème du bloc 9750437, et préserver les données brutes. Aucun changement de l'interface TaoZoom ou du déploiement Vercel public n'a été effectué.
- Le checkpoint de sauvegarde GitHub complet reste non opérationnel tant que le secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY` n'est pas configuré. Le token du collecteur existant est conservé dans Supabase Vault ; il n'a pas été exposé.


### Correctif Panier Root — 20 décembre 2026

- Diagnostic : le module de classement Root principal dépendait uniquement de l'API historique `/api/data?path=subnets/0/validators/latest`. Si cette source échouait, `08-app.js` quittait la fonction de chargement avant de rendre le classement, même si les snapshots Root vérifiés étaient disponibles dans Supabase.
- Les snapshots actuels `root_baskets` et `root_basket_flows` sont présents, récents et confirmés par 5 fournisseurs. Le snapshot Root le plus récent consulté est au bloc 9763106 (10:16 UTC) et contient 191 validateurs.
- Correctif dans `src/assets/js/08-app.js` : en cas d'échec de l'API historique, repli sur `window.tzReadRootBasketSnapshotData()` / `/api/root-basket`, avec validation du payload et d'au moins deux fournisseurs. Les montants du classement sont reconstruits à partir de `nav_tao_rao` (ou `nav_tao`), sans inventer les noms ni le nombre de délégateurs.
- Commit du correctif : `a10bb08a5bfff22027dcb8bcd1f702038ff2e95f`.
- Cache navigateur de `08-app.js` invalidé par mise à jour du paramètre de version dans `src/index.html`. Commit : `b6b1c42743532736e1d3089db6fd477ffb04cd90`.
- Workflow de validation JavaScript élargi à la branche `main` pour contrôler aussi les futures modifications de l'interface. Commit : `c15ed2a6d63b0d004f406a8a470ee4fe78d20328`.
- Le déploiement Vercel public n'est pas encore considéré comme validé tant que le nouveau déploiement issu de ces commits et le test réel du module ne sont pas confirmés. Ne pas changer l'alias public avant les vérifications.


### Vérification en production du Panier Root et reprise du rattrapage chain activity — 20 décembre 2026 (10:21 UTC)

- Correctif Panier Root publié sur la branche `main` : fallback du classement vers le snapshot Root on-chain validé si l'API historique échoue. Commit UI `a10bb08a5bfff22027dcb8bcd1f702038ff2e95f`, invalidation cache HTML/JS `b6b1c42743532736e1d3089db6fd477ffb04cd90`.
- Déploiement Vercel contenant le correctif : `dpl_iRuauXCfR96TGdvrfUKgGrDWFhFn`, READY. Alias officiel `taozoom.vercel.app` réassigné à ce déploiement après tests des routes et assets.
- Vérifications HTTP effectuées sur l'alias officiel : page HTML 200 ; `/api/root-basket` 200 avec bundle de snapshots ; asset `08-app.js?v=20261220-rootbasket-fallback1` 200 et contenant le fallback ; endpoint `/api/root-basket-validator` 200 ; API historique Root validators 200, trades 200 et volume 24 h 200.
- Données Root confirmées dans Supabase : snapshot récent au bloc 9763106, 191 validateurs, 5 fournisseurs concordants. Les snapshots `root_baskets` et `root_basket_flows` sont présents. Les appels HTTP vérifient les endpoints, mais aucune session de navigateur interactive n'a été exécutée ; ne pas prétendre à un test visuel de clic.
- Workflow de validation UI étendu à `main`. Le premier run a révélé une erreur TypeScript préexistante dans le fallback de concentration owner : `netuid` nullable transmis à une fonction qui exige un nombre. Garde explicite ajoutée avant l'appel ; commit `cb2f3c555914346c3ad0708507c601616256ffc8`. Workflow UI validation run `50612555535` terminé avec succès ; uptime monitor run `50612555508` terminé avec succès.
- Décodeur blockchain version 20 : le blocage 9750437 n'est plus reproduit. Plusieurs invocations successives sont complètes, sans erreurs : 9750517–9750556 (40 blocs, 794 événements), 9750557–9750596 (40 blocs, 995 événements), 9750597–9750636 (40 blocs, 1152 événements), 9750637–9750676 (40 blocs, 1181 événements). Le curseur `chain_activity` a progressé au bloc 9750676.
- État au contrôle 10:21 UTC : `chain_activity` 54 365 lignes, dernier bloc 9750676 ; `chain_events` 12 454 lignes, dernier bloc 9763121. Le rattrapage historique reste incomplet (écart d'environ 12 445 blocs). La collecte brute continue ; le Cron du décodeur (5 minutes) reste actif. Ne pas augmenter la fréquence ni la taille des lots sans nouvelle mesure de charge Supabase.
- Aucun effacement de snapshots, aucune modification de schéma et aucune modification du reste de l'interface. Le site officiel est bien servi par le déploiement READY qui contient le fallback Panier Root.
