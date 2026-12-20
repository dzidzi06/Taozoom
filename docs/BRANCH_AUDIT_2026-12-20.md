# Audit des branches GitHub — 20 décembre 2026

Référence de production : `main` (contrôle GitHub : `8c9a84d41b140e014b8d43a440f2d2e3afab13b7`).
Déploiement Vercel correspondant : `dpl_AnoENAeYLQhyCDceXhiNVBrgXwdp`, état `READY`.
Le commit précédent `12e9dda1e652a9447dce4acdaff81e209fa0a4ef` est son ancêtre direct ; le seul fichier supplémentaire dans le commit main suivant est `docs/archive/README.md`.

## Résultat

Aucune branche candidate n'a été supprimée pendant cet audit. Plusieurs branches contiennent encore du code, des migrations ou des workflows absents de `main`. Les branches ouvertes et les branches liées au domaine Vercel doivent rester disponibles jusqu'à validation et transfert de leurs changements.

| Branche | Éléments uniques détectés par comparaison | Décision |
|---|---|---|
| `backend-recovery` | anciens handlers API, changements collecteur, documentation de reprise | Conserver comme source de récupération ; ne pas fusionner en bloc |
| `bittensor-economics-candidate` | collecteur Bittensor.ai, gestion quotas, migration Cron et workflow de type-check | Conserver ; PR #3 ouverte, validation live et conflits à résoudre |
| `burn-events-candidate` | changements collecteur et anciens handlers/documents | Conserver temporairement ; comparer avec PR #2 avant archivage |
| `burn-events-main-candidate` | repli événements AddStakeBurn dans le collecteur | Conserver ; PR #2 ouverte et en conflit |
| `cloudflare-neon-migration` | Worker Cloudflare, schéma Neon, tests, workflows preview et guide de migration | Conserver ; migration non validée en production |
| `feature/all-subnets-news` | route news et couverture des réalisations | Conserver jusqu'à vérification que toutes les fonctions utiles sont présentes dans main |
| `feature/taodaily-subnet-search` | route TAO Daily et modifications de recherche RSS | Conserver ; intégrée à health-candidate, pas encore démontrée comme intégrée à main |
| `health-candidate` | aucun commit propre en avance sur main dans la comparaison | Ne pas supprimer : le domaine taozoom.vercel.app est encore configuré avec gitBranch=health-candidate |
| `homepage-rebuild-stable` | scripts de reprise, uptime monitor, page d'accueil, couverture réalisations et migrations de vues | Conserver ; examiner les fichiers uniques avant toute fusion |
| `root-basket-homepage-analytics` | script analytics Root Basket, changements index/CSS et workflow UI | Conserver jusqu'à comparaison de l'interface actuelle |
| `simple-home-working-explorer` | workflows de reprise/uptime, route news, couverture réalisations et migrations de vues | Conserver ; doublons partiels avec homepage-rebuild-stable |
| `smart-money-probe` | aucun fichier propre en avance sur main dans la comparaison | Suppression techniquement envisageable, mais différée jusqu'à la sauvegarde indépendante |

## Pull requests ouvertes

- PR #2 — AddStakeBurn : brouillon, état GitHub `dirty` / non fusionnable automatiquement. Le repli événementiel est utile, mais il doit être revu et testé avant intégration.
- PR #3 — Économie Bittensor.ai : brouillon, état GitHub `dirty` / non fusionnable automatiquement. La logique de quota et les indicateurs économiques doivent être testés avec la source réelle et la clé stockée côté serveur.

Les PR #4, #5 et #6 sont marquées fusionnées. Leur branche source ne doit pas être supprimée avant de vérifier que le code effectivement retenu est présent dans la branche applicative actuelle.

## Contrôles de validation

Le workflow « TaoZoom health UI validation » a échoué sur le commit main contrôlé : les validations JavaScript et Revenue UI passent, mais `deno check` échouait dans le collecteur à cause d'un `netuid` nullable transmis à `readOwnerConcentrationMetagraphed`. Un garde-fou a été ajouté dans main au commit `955068c1f5c9a060ccb2b10b42ff394e22d6d9d2`. Le résultat des workflows déclenchés par ce correctif doit être confirmé avant de déclarer la CI verte.

## Sauvegarde

Le workflow de dump complet chiffré R2 attend six secrets GitHub Actions : `SUPABASE_DB_URL`, `BACKUP_ENCRYPTION_PASSPHRASE`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. Aucun secret n'est affiché ici. Tant qu'une exécution complète n'a pas réussi et qu'un test de restauration isolé n'a pas été réalisé, aucune sauvegarde complète R2 n'est considérée comme validée.

## Règles de nettoyage

1. Ne pas supprimer une branche tant que son code unique n'a pas été intégré ou archivé dans main.
2. Ne pas supprimer `health-candidate` tant que le domaine Vercel y reste lié.
3. Ne pas fusionner les PR #2 et #3 sans résolution des conflits et validation des sources réelles.
4. Ne pas supprimer de tables, fonctions, migrations ou données Supabase pour faire du ménage sans dump complet vérifié et inventaire des dépendances.


## Mise à jour après correction CI et alias — 20 décembre 2026

- Le contrôle GitHub Actions du correctif `955068c1f5c9a060ccb2b10b42ff394e22d6d9d2` est maintenant **réussi** : « TaoZoom health UI validation » et « TaoZoom production uptime monitor » sont tous deux terminés avec succès.
- Vercel a publié ce commit en production : `dpl_AdnJdWpyB8ZsrC9J4gkJy9gj9MMC`, état `READY`.
- L'alias officiel `taozoom.vercel.app` a été réassigné à ce déploiement et relu pour confirmation.
- Attention : dans la configuration des domaines du projet, `taozoom.vercel.app` conserve encore `gitBranch=health-candidate`. L'alias a été réassigné manuellement, mais cette association de branche doit être corrigée dans Vercel avant de supprimer `health-candidate` ou de laisser un futur déploiement de cette branche reprendre le domaine.
- Le HEAD GitHub `main` est maintenant `c7ad387d2b533fd510fee0ff756795130b0b7975`. Les commits postérieurs au correctif CI concernent la documentation ; le déploiement de production utilise le dernier correctif applicatif validé.


## Demande de nettoyage complémentaire de l'utilisateur

L'utilisateur a confirmé que les trois branches suivantes étaient des essais de site de secours abandonnés et a explicitement demandé leur suppression :
- `cloudflare-neon-migration`
- `homepage-rebuild-stable`
- `simple-home-working-explorer`

La suppression n'a pas pu être exécutée depuis l'intégration GitHub disponible dans cette session : aucune opération de suppression de référence Git n'est exposée. Les branches restent donc présentes jusqu'à suppression manuelle depuis GitHub → Branches. Cette décision utilisateur remplace leur statut temporaire « conserver » dans l'audit précédent. Ne pas les utiliser comme source de production. Une fois supprimées, mettre à jour ce document et vérifier qu'aucune PR ni configuration externe ne les référence.

## Sauvegarde R2 — état vérifié de l'automatisation

Le workflow `.github/workflows/taozoom-full-db-backup.yml` existe sur `main`, contient un déclenchement hebdomadaire et un déclenchement manuel, vérifie la présence des six secrets, crée un dump PostgreSQL custom, le chiffre en AES-256/OpenPGP et téléverse le dump chiffré ainsi que son checksum dans R2. Il supprime ensuite les fichiers locaux du runner.

Aucune exécution R2 réussie ni aucun test de restauration n'a été confirmé. L'intégration GitHub disponible ici ne permet ni de lire l'état de présence des secrets, ni de déclencher directement le workflow. L'activation reste donc en attente de configuration des six secrets et d'un lancement manuel dans l'onglet Actions. Ne jamais coller les valeurs de secrets dans le dépôt ou dans le chat.

## Domaine Vercel — état de configuration

L'alias `taozoom.vercel.app` pointe actuellement sur le déploiement `dpl_AdnJdWpyB8ZsrC9J4gkJy9gj9MMC` (commit applicatif `955068c1f5c9a060ccb2b10b42ff394e22d6d9d2`, `READY`). Cependant, l'objet domaine du projet Vercel conserve le champ `gitBranch=health-candidate`. La réassignation de l'alias ne modifie pas ce champ. Corriger la branche liée au domaine dans Vercel avant de supprimer `health-candidate`.


## Addendum de vérification — 20 décembre 2026, 13:35 CET

### État réel des branches relu sur GitHub

La liste GitHub relue contient toujours les trois branches de secours explicitement destinées à être supprimées :
- `cloudflare-neon-migration`
- `homepage-rebuild-stable`
- `simple-home-working-explorer`

Elles ne sont pas protégées, mais l'intégration disponible ne fournit aucune action GitHub de suppression de référence. Elles ne sont donc pas supprimées par ce travail. Suppression manuelle requise dans l'interface GitHub ; ne pas prétendre le contraire.

### État réel de main et du déploiement

- HEAD `main` relu : `68585d3785656770d3528d7b2a82b223804973f7`.
- Les statuts GitHub de ce commit indiquent Vercel `success` et « All required and affected projects deployed ».
- La validation applicative Deno/UI et le moniteur uptime avaient réussi sur le commit applicatif `955068c1f5c9a060ccb2b10b42ff394e22d6d9d2`. Les commits ultérieurs sur main sont des mises à jour de documentation.
- Cela confirme le statut du déploiement Vercel, pas un test manuel complet des pages ni une vérification des réponses des API en production.

### PR #2 et PR #3 — comparaison actuelle

Les deux PR sont toujours ouvertes et en brouillon. Leur divergence avec le HEAD actuel de main est très importante :
- PR #2 `burn-events-main-candidate` : 4 commits en avance, 2 022 commits en retard selon l'API Compare ; un seul fichier applicatif modifié (`supabase/functions/taozoom-collector/index.ts`, +126 / -5).
- PR #3 `bittensor-economics-candidate` : 24 commits en avance, 2 022 commits en retard ; collecteur, fonction Santé, workflow de contrôle et migration SQL de cadence modifiés.

Ces branches partagent une base ancienne (`82781052146c6c05acbaefb64bbbb7436a55df2d`) et ne doivent pas être fusionnées directement. Le nombre élevé de commits « en retard » signale une divergence d'historique, pas 2 022 changements fonctionnels à recopier.

La PR #2 propose notamment un repli sur les événements `SubtensorModule.AddStakeBurn`. Cette logique peut apporter une preuve positive partielle, mais son propre commentaire précise qu'elle ne couvre pas nécessairement toutes les catégories de burn et que l'événement seul n'identifie pas le coldkey signataire. Elle doit être extraite et testée séparément avant intégration.

La PR #3 ajoute une migration qui modifie la cadence Cron à 5 minutes et une collecte économique agrégée. La migration n'a pas été appliquée en production par cet audit. Les mesures économiques et les quotas réels doivent être validés avant toute adoption. Ne pas appliquer la migration uniquement parce que la PR existe.

### Décision opérationnelle

- Ne pas fusionner PR #2 ou PR #3 en bloc.
- Ne pas appliquer de migration SQL de ces branches à la production.
- Préserver les branches candidates jusqu'à extraction/test des changements uniques.
- Garder la sauvegarde R2 en statut « non vérifiée » jusqu'à exécution réussie et restauration isolée.
- Garder `health-candidate` tant que le champ `gitBranch` du domaine Vercel n'a pas été corrigé dans le tableau de bord Vercel.


## Dernière vérification Vercel — 20 décembre 2026, 13:38 CET

- Le dernier commit de documentation `54ff2eeea7883801783f27e27018dbf929ad7ded` a été déployé en production : déploiement `dpl_8QeQNni4QDesiWDz3JauuVdvqAv7`, état `READY`.
- L'alias officiel `taozoom.vercel.app` a été réassigné à ce dernier déploiement puis relu : il pointe maintenant vers `dpl_8QeQNni4QDesiWDz3JauuVdvqAv7`.
- Le champ `gitBranch=health-candidate` du domaine reste un réglage distinct et n'a pas été modifié. Il doit encore être corrigé dans Vercel.


## État vérifié après le nettoyage des branches — 20 décembre 2026

Cette section remplace les états précédents lorsqu'ils sont contradictoires avec les contrôles ci-dessous.

### Branches GitHub

La liste GitHub a été relue après le nettoyage. Les trois branches de secours demandées par l'utilisateur ont bien été supprimées :
- `cloudflare-neon-migration`
- `homepage-rebuild-stable`
- `simple-home-working-explorer`

La liste restante comprend : `main`, `health-candidate`, `backend-recovery`, `bittensor-economics-candidate`, `burn-events-candidate`, `burn-events-main-candidate`, `feature/all-subnets-news`, `feature/taodaily-subnet-search`, `root-basket-homepage-analytics`, `smart-money-probe`.

Ne pas supprimer `health-candidate` tant que le domaine `taozoom.vercel.app` conserve `gitBranch=health-candidate`. Les autres branches candidates restent à auditer avant suppression ; ne pas effacer de code unique.

### Main, CI et Vercel

- HEAD `main` relu : `bbab92fe29b240e57b92d480c678f64fa283c61f`.
- Le déploiement Vercel de ce HEAD est `dpl_6PMs85uLaDUu7FhhvgEQkb1ZSakZ`, cible production, état `READY`.
- Les workflows « TaoZoom health UI validation » et « TaoZoom production uptime monitor » ont tous deux terminé avec succès sur le commit applicatif `955068c1f5c9a060ccb2b10b42ff394e22d6d9d2`. Les commits ultérieurs contrôlés sur `main` sont des mises à jour de documentation.
- Le domaine `taozoom.vercel.app` est toujours vérifié, mais sa configuration conserve `gitBranch=health-candidate`. Le déploiement prêt et l'association de branche du domaine sont deux réglages distincts. Corriger le domaine dans Vercel avant de supprimer `health-candidate`.
- Ce contrôle ne constitue pas un test manuel de toutes les pages ni une validation des données API en direct.

### PR #2 et PR #3

Les deux PR sont encore ouvertes et en brouillon. Une comparaison avec le HEAD actuel `main` donne :
- PR #2 `burn-events-main-candidate` : 4 commits en avance, 2 025 en retard ; un fichier modifié, `supabase/functions/taozoom-collector/index.ts` (+126 / -5).
- PR #3 `bittensor-economics-candidate` : 24 commits en avance, 2 025 en retard ; quatre fichiers touchés : collecteur, API Santé, workflow de type-check et migration SQL de cadence.

Les deux branches partagent une base historique ancienne (`82781052146c6c05acbaefb64bbbb7436a55df2d`). Ne pas fusionner ces PR en bloc. La PR #2 contient un fallback AddStakeBurn partiel ; la PR #3 modifie les métriques économiques et propose une cadence Cron de cinq minutes. Tester et extraire chaque changement séparément. La migration SQL de la PR #3 n'a pas été appliquée en production par cet audit.

### Sauvegarde

La sauvegarde R2 reste **non vérifiée** : l'existence du workflow ne prouve ni la présence des six secrets, ni une exécution réussie, ni la possibilité de restaurer le dump. Ne déclarer la sauvegarde opérationnelle qu'après exécution réussie et test de restauration isolé.


## Audit complémentaire des branches restantes — 20 décembre 2026

Comparaison relancée contre le HEAD `main` `318c8ff5a125482a42cd57ffd9a7868b0806b86b`. Les nombres « en retard » décrivent la divergence d'historique et ne sont pas un volume de changements à fusionner.

| Branche | En avance / en retard | Fichiers uniques ou modifiés dans la comparaison | Décision |
|---|---:|---|---|
| `backend-recovery` | 27 / 2 026 | anciens handlers API, ajustements du collecteur, docs et configuration Vercel | Ne pas fusionner. Les endpoints `data`, `economics` et `health` existent déjà dans main ; les changements restants doivent être comparés au code actuel avant extraction. |
| `burn-events-candidate` | 30 / 2 026 | mêmes changements historiques de handlers/docs que backend-recovery, plus 116 ajouts dans le collecteur | Candidat de récupération du code burn ; ne pas fusionner en bloc. Comparer les lignes uniques avec PR #2. |
| `feature/all-subnets-news` | 11 / 2 026 | `src/api/news.js` et une version enrichie de `16-tz-realizations-coverage.js` | Fonctionnalité potentiellement utile : veille TAO Daily dynamique par subnet. Le endpoint `src/api/news.js` est absent de main ; le script de cette branche remplace toutefois l'intégration actuelle. Porter et tester séparément, ne pas fusionner la branche. |
| `feature/taodaily-subnet-search` | 3 / 1 450 | ancienne variante de `src/api/taodaily.js`, ancien handler racine `api/taodaily.js`, ajustements RSS et workflow | Main possède déjà `src/api/taodaily.js` avec routage TAO Outsider. Ne pas remplacer cette version par l'ancienne branche ; comparer uniquement les améliorations de recherche manquantes. |
| `health-candidate` | 0 / 924 | aucun fichier modifié dans la comparaison | Aucun commit unique en avance sur main. Suppression envisageable uniquement après correction de l'association du domaine Vercel `taozoom.vercel.app`. |
| `root-basket-homepage-analytics` | 6 / 1 892 | ancienne variante du script Root Basket, CSS, HTML et workflow | Main possède déjà `11-tz-rootbasket-analytics.js`, mais avec une implémentation différente. Ne pas remplacer : l'ancienne branche lit des endpoints `/api/data?path=` et une source de trades distincte. |
| `smart-money-probe` | 0 / 107 | aucun fichier modifié dans la comparaison | Branche strictement en retard, sans commit unique à reprendre selon Compare. Suppression possible après confirmation qu'aucune PR, automatisation ou intégration ne la référence. |

### Vérification des fichiers de veille Réalisations

- Main contient actuellement `src/assets/js/16-tz-realizations-coverage.js` et l'intègre dans la page existante via `21-tz-realizations-dashboard.js`.
- Main ne contient pas `src/api/news.js`.
- La branche `feature/all-subnets-news` apporte un collecteur RSS TAO Daily et une interface de veille dynamique, mais sa version du script ajoute elle-même un nouvel onglet et un nouveau panneau. Ne pas copier ce script tel quel : il pourrait entrer en conflit avec les onglets et le panneau Réalisations déjà présents dans main.
- Recommandation : extraire uniquement le endpoint RSS, puis adapter l'affichage à l'onglet Réalisations existant dans une branche de test basée sur main. Aucun code de cette branche n'a été fusionné ni déployé pendant cet audit.

### Nettoyage restant

- `smart-money-probe` : candidat de suppression après vérification des références externes.
- `health-candidate` : candidat de suppression après correction de `gitBranch` du domaine.
- `backend-recovery`, `burn-events-candidate`, `burn-events-main-candidate`, `bittensor-economics-candidate`, `feature/all-subnets-news`, `feature/taodaily-subnet-search` et `root-basket-homepage-analytics` : conserver tant que les changements utiles n'ont pas été extraits ou explicitement abandonnés.
- Aucune branche supplémentaire n'a été supprimée lors de cet audit.


## Mise à jour après intégration TAO Daily — 20 décembre 2026

Contrôle effectué après la fusion de la PR #8.

### Veille TAO Daily
- La PR #8 « feat: integrate dynamic TAO Daily subnet news » a été fusionnée dans `main` par squash.
- Commit de fusion : `eaa2ba9182455e6825eb772ae4e43a55f19c127f`.
- Trois fichiers intégrés : `src/api/news.js`, `src/assets/js/23-tz-realizations-live-news.js` et le chargement du script dans `src/index.html`.
- L'utilisateur a confirmé que la fonctionnalité fonctionne dans la préversion avant la fusion.
- Déploiement Vercel production : `dpl_9AXjajZa7YR7fhAW64V49Hzd73hG`, état `READY`.
- Alias `taozoom.vercel.app` réassigné au déploiement et relu avec succès.
- Workflows post-fusion « TaoZoom health UI validation » et « TaoZoom production uptime monitor » : `success`.
- La branche `feature/live-news-integration` reste sur GitHub après fusion ; elle ne contient plus de travail non fusionné, mais l'outil GitHub disponible ne propose pas de suppression de branche.

### Branches actuellement présentes
Liste relue depuis GitHub :
`main`, `backend-recovery`, `bittensor-economics-candidate`, `burn-events-candidate`, `burn-events-main-candidate`, `feature/all-subnets-news`, `feature/live-news-integration`, `feature/taodaily-subnet-search`, `health-candidate`, `root-basket-homepage-analytics`, `smart-money-probe`.

Comparaisons relancées contre `main` HEAD `eaa2ba9182455e6825eb772ae4e43a55f19c127f` :
- `smart-money-probe` : 0 commit en avance, 109 en retard, aucun fichier distinct dans la comparaison. Candidat de suppression après contrôle des références externes.
- `health-candidate` : 0 en avance, 926 en retard, aucun fichier distinct. Ne pas supprimer avant correction du champ `gitBranch` du domaine Vercel.
- `feature/live-news-integration` : 3 commits en avance et 1 en retard, mais son contenu a été fusionné par squash dans main. La différence de commits est normale après squash ; vérifier le contenu fusionné plutôt que recopier la branche.
- `feature/taodaily-subnet-search` : 3 en avance / 1 452 en retard ; ancienne variante du RSS et du routage TAO Daily. Ne pas fusionner en bloc.
- `root-basket-homepage-analytics` : 6 en avance / 1 894 en retard ; ancienne variante Root Basket, ne pas remplacer le code actuel.
- `backend-recovery` : 27 en avance / 2 028 en retard ; handlers historiques et changements du collecteur. Ne pas fusionner en bloc.
- `burn-events-candidate` : 30 en avance / 2 028 en retard ; code collecteur historique à comparer à la PR #2.
- PR #2 / `burn-events-main-candidate` : 4 en avance / 2 028 en retard, seul `supabase/functions/taozoom-collector/index.ts` est modifié (+126 / -5).
- PR #3 / `bittensor-economics-candidate` : 24 en avance / 2 028 en retard, quatre fichiers touchés (collecteur, API santé, workflow de contrôle, migration de cadence). Ne pas fusionner directement et ne pas appliquer la migration SQL sans validation séparée.

### Nettoyage et sauvegarde
- Aucune branche candidate n'a été supprimée lors de cette passe : l'action de suppression de référence Git n'est pas disponible dans la connexion GitHub active.
- Les branches avec code unique restent conservées. Les trois branches de secours déjà supprimées lors des étapes précédentes ne réapparaissent pas.
- Le workflow `TaoZoom encrypted full database backup` est toujours activé, mais aucune exécution réussie de ce workflow n'a été vérifiée. La liste des artefacts GitHub est vide ; cela ne prouve pas l'absence de fichiers dans R2, mais aucun backup R2 n'est confirmé par cet audit.
- Les six secrets requis et un test de restauration isolé restent à vérifier. Ne pas déclarer la sauvegarde complète opérationnelle.
- Le moniteur uptime et la validation UI post-fusion ont réussi sur le commit `eaa2ba9`. Cela ne remplace pas un test de restauration ni un audit manuel de toutes les pages et données live.
