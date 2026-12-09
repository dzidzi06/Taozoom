# TaoZoom — état de sauvegarde et reconstruction

Dernière vérification : 2026-12-01.

## Dépôt GitHub
- Dépôt : https://github.com/dzidzi06/Taozoom
- Branche : main
- Le dépôt contient le front-end, les routes API, les scripts, les configurations, les migrations conservées, les cinq sources Edge Functions actives, les instantanés de données et les documents de reconstruction.
- Les 10 fichiers frontend publiés (HTML, CSS et 8 scripts JavaScript) ont été comparés au dernier aperçu Vercel vérifié : contenus identiques.
- Les cinq sources Edge Functions ont été comparées au code déployé : identiques aux versions actives vérifiées (collector v51, health v5, owner-events v9, surface-health v1, taoswap-proxy v1).
- Aucun chemin Discord ne subsiste dans l'arborescence GitHub vérifiée.
- Le répertoire source Vercel complet est `src/` (index.html, assets, api et vercel.json). Ne pas sélectionner le sous-dossier redondant `src/src/`.

## Données Supabase archivées
Les données applicatives suivantes ont été exportées en JSON dans `supabase/backup/data/` au 1er décembre 2026 :
- `taozoom_health_history` : 54 824 lignes, en 28 fichiers de base + 3 fichiers delta ordonnés par ID.
- `taozoom_health_current` : 1 179 lignes, en 9 fichiers répartis par plage de netuid.
- `taozoom_owner_capture_cache` : 127 lignes.
- `taozoom_owner_identity_history` : 128 lignes.
- `taozoom_social_account_map` : 115 lignes.
- `taozoom_collector_runs` : 2 938 lignes, dont 31 lignes delta (IDs 2908–2938).
- Total archivé : 59 311 lignes (dont 575 lignes delta et 31 exécutions delta).

Le détail des fichiers, des exclusions et des règles de restauration est dans `supabase/backup/manifest.json`.

## Éléments volontairement exclus
- `taozoom_collector_state` : seul le curseur public `subnet_cursor` a été exporté après contrôle des champs (cursor, last_netuid, timestamps et liste publique des subnets). Aucun autre état ni secret n'est exporté.
- Les trois tables Arbos étaient vides lors du contrôle.
- Secrets Supabase Vault, clés API, clés service-role, secrets Edge Functions et valeurs des variables d'environnement Vercel.
- Données privées d'authentification et contenus binaires Storage. La configuration des buckets est documentée séparément.

## Vercel — paramètres observés
- Projet : taozoom
- Project ID : prj_O44FN55dfGS58Hcxh2e0qFE39qM3
- Framework détecté : aucun (site statique)
- Node : 26.x
- Domaines observés : taozoom-belgasmiramzi-1400.vercel.app et taoflute-replica.vercel.app
- Déploiement le plus récent vérifié : dpl_GG8ksP2nyZhFW6a6vXgjDtJUR4SM
- Répertoire source complet sauvegardé : `src/`. Vérifier dans Vercel > Settings > Build and Deployment que Root Directory pointe sur `src` avant une reconstruction.

## Supabase — configuration
- Projet : pathzbfbsgztwgdhkvxp
- Schéma, fonctions SQL, vues, triggers, policies et buckets : `supabase/schema/`.
- Tâches Cron : `supabase/schema/cron-jobs.json`.
- Historique des migrations appliquées : `supabase/schema/migration-history.json`.
- Sources des cinq Edge Functions actives : `supabase/functions/`.

## Limites restantes
- Les données sont des snapshots du 1er décembre, complétés par les deltas jusqu'à l'ID 56840 pour l'historique et 2938 pour les exécutions, pas une réplication continue. Les collecteurs continuent à ajouter des lignes.
- `taozoom_collector_state` n'est pas archivé.
- Les secrets et variables d'environnement devront être recréés depuis un coffre sécurisé.
- Les contenus de Supabase Storage ne sont pas exportés.
- Les sources de migrations Discord historiques retirées ne sont pas présentes ; leur historique est documenté pour ne pas les rejouer par erreur.
- Aucun test de reconstruction complet sur un nouveau projet Supabase/Vercel n'a encore été exécuté.

## Procédure de reconstruction
1. Cloner le dépôt GitHub.
2. Créer le nouveau projet Supabase et vérifier les migrations déjà appliquées.
3. Recréer les secrets Vault et variables d'environnement depuis un coffre sécurisé.
4. Appliquer le schéma et les migrations nécessaires sans rejouer les migrations historiques retirées.
5. Importer les fichiers JSON de `supabase/backup/data/` dans les tables correspondantes, en conservant les IDs et en réinitialisant les séquences.
6. Recréer les tâches Cron à partir de `supabase/schema/cron-jobs.json`, après adaptation de l'URL et de la clé publique.
7. Recréer le projet Vercel, définir Root Directory sur `src`, puis connecter le dépôt.
8. Déployer d'abord en Preview et tester API, fonctions, graphiques et collecte avant tout basculement de domaine.

**Aucun changement n'a été apporté au site en production pendant cette sauvegarde.**


## API backend — réserve identifiée pendant le test de reconstruction
Le frontend reconstruit doit utiliser `src/vercel.json` pour relayer `/api/*` vers le déploiement backend existant `taozoom-71ifpw5hs-belgasmiramzi-1400.vercel.app`. Les anciens fichiers exportés sous `src/api/` étaient des contenus encodés/tronqués, pas des sources Node valides ; ils ont été retirés de la racine active pour éviter de masquer les rewrites. Le code source complet de ces quatre handlers backend reste à récupérer pour rendre la reconstruction totalement autonome. Le backend actuellement en production répond correctement aux tests de données, santé et économie.


## Vérification finale GitHub → Vercel
- Branche `main` testée : `330a4af0dbbdb39c67d8320afe848c59b0ee417f`.
- Preview reconstruite avec succès (READY) : https://taozoom-8orugzwcw-belgasmiramzi-1400.vercel.app/.
- Frontend vérifié : HTML, CSS et JavaScript servis en texte normal.
- API vérifiées en Preview : `/api/data`, `/api/health`, `/api/economics`, `/api/taoswap-summary` ; proxy Taoswap `/taoswap-api/network-metrics/`.
- Le dépôt compte 100 fichiers et aucun chemin Discord.
- Root Directory de reconstruction : `src`.
- Aucun déploiement de production ni changement de domaine effectué.


## Point de contrôle du 9 décembre 2026

La sauvegarde historique précédente date toujours du 1er décembre. Un **checkpoint de récupération** a été créé dans `supabase/backup/checkpoints/2026-12-09/` et enregistré dans GitHub.

Contenu du checkpoint :
- `taozoom_health_current` : 1 214 lignes, réparties en trois fichiers ;
- historique santé récent : 1 000 lignes ;
- exécutions du collecteur récentes : 100 lignes ;
- cache owner : 128 lignes ;
- historique d'identité owner : 166 lignes ;
- correspondances sociales : 115 lignes ;
- dernier instantané de chacun des six datasets marché : 6 lignes (dont les métriques Taoswap et l'historique 30 jours) ;
- dernier instantané par dataset/netuid pour sept jeux de données chaîne : 276 lignes ;
- état du collecteur assaini, sans secret.

Tous les fichiers JSON du checkpoint ont été relus depuis GitHub et leur nombre d'enregistrements a été vérifié. Un essai d'import non destructif a également été exécuté dans une table temporaire à partir du fichier owner cache : 128 lignes restaurées puis transaction annulée.

### Limites à ne pas masquer

Ce checkpoint n'est **pas** un dump complet :
- l'historique santé complet (188 170 lignes au contrôle) n'est pas réexporté ; seuls les 1 000 derniers enregistrements sont inclus ;
- l'historique complet des collectes (8 641 lignes) n'est pas réexporté ; seuls les 100 derniers runs sont inclus ;
- l'historique chaîne complet (34 170 lignes) n'est pas réexporté ; seuls les derniers snapshots par dataset/netuid sont inclus ;
- aucun test de restauration intégrale dans un projet Supabase séparé n'a encore été réalisé ;
- aucune sauvegarde automatique quotidienne indépendante n'est encore activée.

Le checkpoint permet de récupérer l'état courant de plusieurs tables essentielles, mais il ne remplace pas une sauvegarde complète, récurrente et testée. La prochaine étape est d'automatiser un export quotidien vers GitHub Actions ou un stockage indépendant, avec un secret de service Supabase ajouté de façon sécurisée dans les paramètres du dépôt.


## Automatisation du checkpoint — 9 décembre 2026

- Une vue SQL privée `public.taozoom_backup_chain_latest` expose le dernier snapshot par couple dataset/netuid à l'export, sans autoriser la lecture par `anon` ou `authenticated`.
- Contrôle SQL après migration : 280 lignes, 280 couples dataset/netuid distincts, aucun payload nul ; droits SELECT refusés à `anon` et `authenticated`, autorisés à `service_role`.
- Le script `scripts/backup-checkpoint.mjs` exporte les tables courantes essentielles, les 1 000 dernières lignes d'historique santé, les 100 derniers runs, les derniers snapshots marché et chaîne, et un état collecteur filtré.
- Le workflow `.github/workflows/taozoom-daily-recovery.yml` produit un artefact compressé conservé 30 jours. Il est présent sur `main` (branche par défaut, nécessaire au déclenchement planifié) et sur `health-candidate`. Le script et la migration de la vue sont également présents sur `main` ; le workflow utilise désormais cette branche par défaut, sans dépendre de la branche applicative.
- Planification prévue : chaque jour à 02:23 UTC ; déclenchement manuel également possible.

### Activation nécessaire avant la première exécution

Le secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY` doit être ajouté dans GitHub > Settings > Secrets and variables > Actions. Utiliser la clé service-role du projet Supabase ; ne jamais la placer dans un fichier du dépôt ni dans un message. L'accès au secret n'est pas disponible depuis cette intégration, donc sa présence n'a pas pu être vérifiée.

Le workflow n'a pas encore été exécuté : il ne faut donc pas considérer les checkpoints quotidiens comme actifs à ce stade. Une fois le secret ajouté, lancer une première exécution manuelle depuis Actions, vérifier l'artefact, puis laisser le déclenchement quotidien prendre le relais.

Cette sauvegarde est un checkpoint de récupération et non un dump complet. Les historiques volumineux complets, Auth, Storage et Vault restent exclus. Le projet fait environ 717 MB, dont environ 512 MB pour l'historique chaîne : il serait imprudent de pousser un dump complet quotidien dans l'historique Git. Pour une restauration intégrale après perte du projet, il faut conserver en plus les sauvegardes natives Supabase compatibles avec le forfait ou un stockage externe indépendant.

- Le checkpoint quotidien inclut désormais `taozoom_subnet_details` (dernier payload par netuid) et le curseur `taoswap_detail_cursor`.

- Le checkpoint du 9 décembre contient maintenant `taoswap-subnet-details.json` : 135 lignes, dernier payload compact par subnet, et le manifeste a été actualisé.
- Test de restauration non destructif exécuté dans une table temporaire à partir du fichier GitHub : 135/135 lignes insérées, 135 payloads présents, 0 erreur ; transaction annulée ensuite, aucune table de test conservée.
