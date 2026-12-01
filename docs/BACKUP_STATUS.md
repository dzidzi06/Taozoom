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
- `taozoom_health_history` : 54 249 lignes, en 28 fichiers ordonnés par ID.
- `taozoom_health_current` : 1 179 lignes, en 9 fichiers répartis par plage de netuid.
- `taozoom_owner_capture_cache` : 127 lignes.
- `taozoom_owner_identity_history` : 128 lignes.
- `taozoom_social_account_map` : 115 lignes.
- `taozoom_collector_runs` : 2 907 lignes au moment de l'export.
- Total archivé : 58 705 lignes.

Le détail des fichiers, des exclusions et des règles de restauration est dans `supabase/backup/manifest.json`.

## Éléments volontairement exclus
- `taozoom_collector_state` : état d'exécution/cursors non exporté tant que chaque champ n'a pas été vérifié pour exclure les secrets.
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
- Les données sont des snapshots du 1er décembre, pas une réplication continue. Les collecteurs continuent à ajouter des lignes.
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
