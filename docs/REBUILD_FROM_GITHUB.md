# TaoZoom — reconstruction complète depuis GitHub

Dernière vérification directe : 20 décembre 2026, 11:10 UTC.
Ce document est le point d'entrée de reconstruction. En cas de contradiction, privilégier les inventaires live datés et le code de la branche `main`, puis mettre à jour les documents historiques.

## 1. Références canoniques

- Dépôt : https://github.com/dzidzi06/Taozoom
- Branche applicative de référence : `main`
- Site : https://taozoom.vercel.app/
- Vercel project : `taozoom` — `prj_O44FN55dfGS58Hcxh2e0qFE39qM3`
- Vercel team : `team_qHib07ZyM6ddsfMh1lws7DRg`
- Root Directory Vercel : `src`
- Projet Supabase : `pathzbfbsgztwgdhkvxp` — région `eu-west-3`
- PostgreSQL : 17.12

Ne pas utiliser les anciennes branches candidates comme source de production. Les changements validés doivent d'abord être intégrés à `main`.

## 2. Application web et routage

La racine Vercel est `src/`. Elle contient directement :
- `src/index.html`
- `src/assets/css/taozoom.css`
- `src/assets/js/`
- `src/api/`
- `src/vercel.json`

Le frontend est statique. Les handlers API actifs sont versionnés dans `src/api/`; les routes ne doivent pas être redirigées en bloc vers un ancien déploiement backend. `src/vercel.json` contient actuellement les en-têtes de sécurité et aucune règle rewrite. L'ancien dossier repository-root `api/` a aussi été retiré : il contenait des versions plus anciennes des handlers, hors de la racine Vercel. Voir `docs/archive/LEGACY_ROOT_API_ARCHIVE.md`.

La copie historique `src/src/` a été retirée de `main` après vérification : l'index actif charge uniquement `/assets/...`, les handlers actifs sont dans `src/api/`, et l'ancien `src/src/vercel.json` redirigeait les API vers un déploiement historique. Les fichiers restent récupérables dans l'historique Git ; voir `docs/archive/LEGACY_NESTED_SRC_ARCHIVE.md`.

## 3. Supabase : état réel et composants

Inventaire live vérifié :
- 49 migrations enregistrées dans la base.
- 13 Edge Functions actives.
- 0 bucket Storage et 0 objet au contrôle du 20 décembre.
- Taille DB approximative : 439 MB.
- Principales tables : `taozoom_chain_snapshots` (78 798 lignes, ~245 MB), `taozoom_health_history` (127 748 lignes, ~135 MB), `taozoom_market_snapshots` (2 636 lignes, ~18 MB), `taozoom_collector_runs` (14 933 lignes).

### Edge Functions actives recensées

- `taozoom-chain-decoder` v20
- `taozoom-root-basket-validator` v2
- `taozoom-root-cache` v5
- `taozoom-taoswap-proxy` v1
- `taozoom-chain-events` v22
- `taozoom-chain-indexer` v20
- `taozoom-bittensor-diagnostic` v2
- `taozoom-owner-events` v22
- `taozoom-health` v24
- `taozoom-surface-health` v2
- `taozoom-collector` v120
- `taozoom-snapshot-collector` v12
- `taozoom-chain-decoder-test` v5

Les 13 fonctions actives ont désormais chacune un fichier `index.ts` versionné dans `supabase/functions/`. Les sources des deux endpoints retirés (`taozoom-bittensor-diagnostic` et `taozoom-chain-decoder-test`) ont été exportées ; elles répondent HTTP 410 et sont conservées uniquement pour reproduire l'état déployé. Les 11 autres fonctions ont été comparées à la source live ; le collecteur v120 a été resynchronisé depuis Supabase.

### Migrations

`supabase/schema/migration-history.json` contient maintenant la liste complète des 49 migrations appliquées et signale les fichiers SQL absents. Plusieurs migrations historiques ne sont pas présentes dans `supabase/migrations/`. Il ne faut donc pas prétendre que le dossier de migrations suffit, à lui seul, à recréer le schéma.

Procédure sûre pour un nouveau projet :
1. Créer une base Supabase séparée, jamais remplacer la production pour les tests.
2. Reconstituer le schéma complet à partir de `supabase/schema/current-catalog.json`, `supabase/schema/routines-views-triggers-storage.json`, des migrations présentes et des fonctions SQL manquantes.
3. Vérifier tables, colonnes, contraintes, index, RLS, policies, vues, fonctions, triggers, extensions et séquences.
4. Appliquer les migrations reconstruites dans un ordre vérifié.
5. Comparer le schéma obtenu au catalogue live avant import des données.
6. Importer les checkpoints JSON uniquement après validation des colonnes et des dépendances.
7. Déployer les 13 fonctions depuis des sources exportées et vérifiées.
8. Recréer Vault et les tâches Cron avec de nouveaux secrets, puis tester chaque fonction.
9. Exécuter un test fonctionnel de l'application sur une Preview Vercel.
10. Basculer le domaine uniquement après validation complète.

Ne jamais exécuter `supabase db push` ou rejouer les migrations historiques sur la production sans plan de migration explicite et sauvegarde vérifiée.

## 4. Cron et fréquence observée

Le contrôle live du 20 décembre montre :
- collecteur santé : toutes les 3 minutes ;
- surface health : toutes les 15 minutes ;
- snapshots marché : toutes les 15 minutes ;
- indexeur chaîne : toutes les 15 minutes ;
- événements chaîne : toutes les 3 minutes ;
- décodeur chaîne : toutes les 5 minutes ;
- watchdog : toutes les 15 minutes ;
- rétention santé et logs Cron : chaque jour ;
- rétention snapshots chaîne : chaque jour, conservation 35 jours.

Le job de préchauffage de cache identifié dans l'inventaire est actuellement inactif. Les fréquences de `supabase/schema/cron-jobs.json` sont un instantané antérieur et doivent être actualisées depuis `cron.job` avant reconstruction. Les définitions SQL exactes live ne doivent pas contenir de valeurs de secrets dans Git.

## 5. Secrets : noms à recréer, jamais leurs valeurs

Les valeurs secrètes ne sont pas dans GitHub et ne doivent jamais être ajoutées aux fichiers du dépôt.

### Vercel
Les trois variables de production Bittensor.ai sont configurées dans Vercel. Leur nommage et rotation doivent être inventoriés dans les paramètres Vercel sans révéler les valeurs. Les variables historiques Backprop / Smart Money observées sur des environnements Preview sont à examiner manuellement avant suppression.

### Supabase / Vault / Edge Functions
Noms observés dans les sources et les tâches :
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEYS`
- `SUPABASE_SECRET_KEYS`
- `SUPABASE_SERVICE_ROLE_KEY` (compatibilité historique utilisée par certaines fonctions)
- `TAO_APP_API_KEY`
- `BITTENSOR_AI_API_KEY` (Supabase Vault / RPC)
- `taozoom_collector_token` (Vault)
- `tao_app_api_key` (Vault)

Avant restauration, contrôler chaque fonction et RPC pour déterminer les secrets réellement nécessaires. Ne pas créer de secret inutilisé ni envoyer de valeur secrète dans une conversation.

### GitHub Actions — sauvegarde chiffrée R2
Le workflow `.github/workflows/taozoom-full-db-backup.yml` attend :
- `SUPABASE_DB_URL`
- `BACKUP_ENCRYPTION_PASSPHRASE`
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET`

Il n'est pas actif tant que ces six secrets ne sont pas configurés. Le bucket doit être privé, la clé limitée à ce bucket, et la phrase de chiffrement conservée hors de GitHub et de R2. Un backup n'est confirmé qu'après exécution réussie, présence du fichier chiffré, validation SHA256 et test de restauration dans un projet séparé.

## 6. Sauvegardes déjà présentes et limites

- `supabase/backup/data/` : exports historiques partiels, dont une partie de l'historique santé et des tables applicatives.
- `supabase/backup/checkpoints/2026-12-09/` : checkpoint partiel du 9 décembre.
- `scripts/backup-checkpoint.mjs` et `.github/workflows/taozoom-daily-recovery.yml` : checkpoint automatisé prévu, dépendant de `SUPABASE_SERVICE_ROLE_KEY`.
- `.github/workflows/taozoom-full-db-backup.yml` : dump complet chiffré vers R2, non activé au dernier contrôle.
- `docs/BACKUP_STATUS.md` : état détaillé et historique des limites.

Les checkpoints GitHub ne sont pas un dump intégral et ne remplacent pas une sauvegarde native PostgreSQL. Auth, Vault, secrets des fonctions, variables Vercel, DNS et Storage doivent être sauvegardés séparément selon des procédures sécurisées. Aucun test de restauration complète n'est confirmé.

## 7. Branches et travaux non fusionnés

La branche `main` est la seule base de référence pour la production. Les branches candidates divergent fortement et certaines contiennent des fonctionnalités ou corrections non intégrées :
- `bittensor-economics-candidate` : PR #3 ouverte, améliorations du collecteur Bittensor.ai et du quota ; validation live encore requise.
- `burn-events-candidate` et `burn-events-main-candidate` : travaux AddStakeBurn / burn events ; PR #2 en conflit, à examiner avant intégration.
- `feature/all-subnets-news` : API/news et couverture réalisations.
- `feature/taodaily-subnet-search` : API TaoDaily et recherche.
- `root-basket-homepage-analytics` : analytique Root Basket et accueil.
- `backend-recovery` : handlers API et correctifs backend candidats.
- `health-candidate` : branche encore référencée dans le champ `gitBranch` du domaine Vercel `taozoom.vercel.app`; ne pas supprimer avant correction de cette association.
- `smart-money-probe` : aucun commit unique détecté dans la comparaison effectuée ; suppression à envisager après vérification de ses références.

L'utilisateur a demandé le 20 décembre 2026 la suppression de trois branches qui servaient à construire un site de secours et qui ne sont finalement plus nécessaires : `cloudflare-neon-migration`, `homepage-rebuild-stable` et `simple-home-working-explorer`. Leur suppression reste à effectuer depuis l'interface GitHub, car l'intégration disponible ne fournit pas d'action de suppression de branche. Elles ne doivent plus être utilisées comme base de travail.

Les autres branches ne doivent pas être supprimées avant résolution des dépendances, PR ouvertes et association Vercel. Consulter `docs/BRANCH_AUDIT_2026-12-20.md` pour l'état détaillé et les contrôles de sauvegarde.

## 8. Nettoyage du dépôt — règles

À conserver :
- `src/` actif, toutes les routes API et assets chargés ;
- `supabase/functions/`, migrations et inventaires ;
- workflows de contrôle, uptime et sauvegarde ;
- checkpoints tant qu'aucune restauration complète n'est validée ;
- audits qui contiennent des décisions techniques non reprises ailleurs.

À nettoyer après vérification :
- les copies historiques `src/src/` et `api/` ont été retirées de `main` et sont récupérables dans l'historique Git ;
- anciens documents d'audit redondants, après consolidation de leurs faits dans les documents canoniques ;
- branches sans commits uniques ;
- variables Preview Smart Money / Backprop non utilisées, depuis les paramètres Vercel.

Ne pas supprimer les tables Arbos simplement parce qu'elles sont vides ; vérifier les dépendances SQL, Edge Functions, vues et historiques de migration. Ne pas supprimer les snapshots chaîne, historiques santé ou tables Root Basket pour gagner de la place : les règles de rétention sont le mécanisme de nettoyage normal.

## 9. Validation minimale avant de déclarer le site reconstructible

- [x] Sources `index.ts` des 13 Edge Functions versionnées ; les deux endpoints retirés répondent HTTP 410. Le collecteur v120 a été comparé et resynchronisé.
- [ ] Les 49 migrations appliquées ont un équivalent SQL reproductible ou une procédure de reconstruction du schéma vérifiée.
- [ ] Catalogue live comparé au schéma restauré : tables, index, contraintes, RLS, policies, vues, fonctions, triggers, séquences, extensions.
- [ ] Cron live exporté sans secrets et recréé.
- [ ] Vault et secrets reconstitués depuis un coffre sécurisé.
- [ ] Dump complet chiffré stocké dans R2 avec checksum valide.
- [ ] Restauration réelle testée dans un projet Supabase séparé.
- [ ] Vercel Preview reconstruite depuis `main` avec Root Directory `src`.
- [ ] Tests HTTP pour toutes les routes API et test navigateur des onglets Accueil, Explorateur, Panier Root, Metric, Revenue et fiche subnet.
- [ ] Domaine de production basculé seulement après réussite de tous les contrôles.

**État au 20 décembre 2026 :** le code frontend/API principal et les sources `index.ts` des 13 fonctions Edge sont versionnés ; le collecteur v120 est synchronisé avec la production. Le dépôt n'est pas encore une sauvegarde autonome intégrale : plusieurs migrations SQL manquent, certaines définitions SQL doivent être exportées intégralement, les secrets et le dump complet restent à récupérer ou valider.


## 10. Vérification après synchronisation — 20 décembre 2026, 11:15 UTC

- Les sources `index.ts` des 13 fonctions Edge sont présentes dans GitHub.
- Les sources live et GitHub ont été comparées pour les fonctions actives. Les fichiers sont identiques pour les fonctions contrôlées ; le collecteur `taozoom-collector` v120 a révélé une petite divergence de garde `netuid`, puis son fichier a été remplacé par le code exact déployé. Une comparaison finale confirme l'identité de son `index.ts` et le fichier auxiliaire `owner-lock-health.ts` est identique.
- Le collecteur de snapshots v12 et les autres fonctions principales comparées sont identiques à leur source déployée. Les deux endpoints 410 sont également versionnés.
- Dernier commit de documentation : `7bfbff82f1c8be0941efd233146a12c20510a2e6`.
- Déploiement Vercel associé : `dpl_CJPfHpSs2AvkPwwQSd1uER4USiMi`, état `READY`, branche `main`.
- L'alias officiel `taozoom.vercel.app` a été réassigné à ce déploiement et sa résolution Vercel confirme le commit ci-dessus.

Ce déploiement contient des modifications de documentation et des sources Supabase versionnées ; il ne redéploie pas les Edge Functions dans Supabase. Aucune migration, table, policy, fonction de production ni fréquence Cron n'a été modifiée par ce travail.

Le dépôt est plus complet, mais la reconstruction intégrale n'est toujours pas certifiée : les migrations SQL manquantes, l'export complet de certaines définitions SQL, les secrets et la sauvegarde chiffrée R2 restent à traiter.


## 11. Nettoyage du dépôt — 20 décembre 2026, 12:20 UTC

Actions réalisées sur `main` :
- Retrait de 16 fichiers de l'ancienne copie imbriquée `src/src/`, qui contenait un ancien frontend et un rewrite API vers un ancien déploiement.
- Retrait des trois handlers obsolètes du dossier repository-root `api/`. La racine Vercel est `src`, et les handlers actifs sont `src/api/`.
- Déplacement des anciens audits datés du répertoire racine vers `docs/archive/legacy-audits/` pour réduire l'encombrement sans perdre les comptes rendus.
- Mise à jour du `README.md` afin qu'il ne décrive plus le dossier imbriqué ni un proxy API inexistant.
- Création des notes d'archive qui expliquent les raisons des suppressions et comment retrouver les anciens fichiers dans Git.

Contrôles :
- L'arbre Git ne contient plus de fichier sous `src/src/`.
- Le site utilise toujours `src/index.html`, `src/assets/` et `src/api/`.
- Aucun fichier de l'application active, aucune donnée Supabase, aucune migration, aucune fonction Edge, aucune tâche Cron, aucun secret ni aucune branche n'a été supprimé.
- Le déploiement Vercel de la dernière révision de nettoyage est `READY` et l'alias `taozoom.vercel.app` lui a été réassigné.
- Le dépôt racine ne contient plus les anciens audits datés ; ils sont rangés sous `docs/archive/legacy-audits/`.

Limites :
- Les branches candidates ne peuvent pas être supprimées avec les actions GitHub disponibles dans cette session. Certaines contiennent encore du code unique ; elles restent préservées.
- Les anciens déploiements Vercel sont conservés comme points de retour. Aucun outil de suppression fiable n'est disponible ici.
- Le workflow de dump complet R2 attend toujours ses six secrets et un premier test réussi. Il ne faut pas annoncer de sauvegarde intégrale tant qu'une restauration n'a pas été vérifiée.


## Addendum de contrôle — 20 décembre 2026

Le HEAD actuel de `main` est `24f5a2d094389ddf021a057514560913e363404b` (mise à jour de l'audit uniquement après le dernier déploiement applicatif validé). Le commit applicatif validé reste `955068c1f5c9a060ccb2b10b42ff394e22d6d9d2`; la validation Deno/UI et le moniteur uptime y ont réussi, puis Vercel a publié ce code en production.

Les PR #2 (AddStakeBurn) et #3 (économie Bittensor.ai) sont encore des brouillons fortement divergents de main. Ne pas les fusionner directement : extraire les modifications utiles dans une branche neuve basée sur main, les tester, puis seulement envisager leur intégration. La migration SQL de cadence contenue dans PR #3 n'a pas été appliquée à la production.

Les branches `cloudflare-neon-migration`, `homepage-rebuild-stable` et `simple-home-working-explorer` restent visibles sur GitHub malgré la demande explicite de suppression ; l'intégration disponible ne permet pas de supprimer les références. Les supprimer depuis l'interface GitHub après vérification des éventuelles références externes.

La sauvegarde R2 n'est toujours pas certifiée : secrets non vérifiés, aucun run réussi confirmé et aucune restauration isolée réalisée. Le domaine `taozoom.vercel.app` pointe sur le déploiement validé, mais son association de branche Vercel conserve encore `health-candidate`. Ne pas supprimer cette branche avant correction de ce paramètre.


## 12. Intégration de la veille TAO Daily — 20 décembre 2026

La veille TAO Daily par subnet est désormais intégrée à `main` :
- Endpoint RSS : `src/api/news.js`, filtrage Netuid, validation des URL TAO Daily et cache CDN.
- Interface : `src/assets/js/23-tz-realizations-live-news.js`, panneau injecté dans l'onglet Réalisations existant.
- Chargement depuis `src/index.html`.
- Fusion PR #8, commit `eaa2ba9182455e6825eb772ae4e43a55f19c127f`.
- Préversion vérifiée par l'utilisateur avant fusion.
- Déploiement production Vercel `dpl_9AXjajZa7YR7fhAW64V49Hzd73hG`, état `READY`, alias `taozoom.vercel.app) confirmé.
- Validation UI et moniteur uptime post-fusion : succès.

Aucun changement de schéma Supabase, aucune migration, aucune modification de Cron et aucune donnée de production n'ont été supprimés par cette intégration.

## 13. État de la sauvegarde complète après intégration

Le workflow `.github/workflows/taozoom-full-db-backup.yml` existe et est activé, mais il n'y a toujours pas de preuve vérifiée d'une exécution réussie du dump vers R2 ni de restauration isolée. Les artefacts GitHub consultés sont vides ; ils ne sont pas un inventaire R2. Les six secrets doivent être vérifiés dans les paramètres GitHub Actions sans afficher leurs valeurs, puis lancer manuellement le workflow et effectuer un test de restauration dans un projet Supabase distinct.

**Statut : dépôt de code mis à jour ; sauvegarde complète de la base non certifiée.** Ne pas présenter le projet comme reconstructible intégralement tant que les migrations manquantes, l'export SQL complet, les secrets et la restauration n'ont pas été vérifiés.
