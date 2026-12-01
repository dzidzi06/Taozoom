# TaoZoom — état de sauvegarde et reconstruction

Dernière vérification : 2026-12-01.

## Dépôt GitHub
- Dépôt : https://github.com/dzidzi06/Taozoom
- Branche : main
- Les fichiers du front-end, les quatre routes API, les scripts, les configurations et la documentation sont versionnés.
- Les sources des cinq Edge Functions actives ont été comparées au code déployé Supabase : elles sont identiques aux versions actives vérifiées (collector v51, health v5, owner-events v9, surface-health v1, taoswap-proxy v1).
- Les clés et secrets ne doivent jamais être ajoutés au dépôt.

## Vercel — paramètres observés
- Projet : taozoom
- Project ID : prj_O44FN55dfGS58Hcxh2e0qFE39qM3
- Version Node configurée : 26.x
- Framework détecté : aucun (site statique)
- Domaines : taozoom-belgasmiramzi-1400.vercel.app et taoflute-replica.vercel.app
- Déploiement le plus récent vérifié : dpl_GG8ksP2nyZhFW6a6vXgjDtJUR4SM
- Le paramètre Root Directory / commandes de build n'a pas été confirmé par l'API consultée. Vérifier dans Vercel > Settings > Build and Deployment avant une reconstruction.

## Supabase — état observé
- Projet : pathzbfbsgztwgdhkvxp
- Cinq Edge Functions actives, leurs sources sont dans supabase/functions/.
- Le schéma, fonctions SQL, vues, triggers, policies et buckets sont archivés dans supabase/schema/.
- Les deux tâches Cron actives sont documentées dans supabase/schema/cron-jobs.json.
- Historique des migrations appliquées documenté dans supabase/schema/migration-history.json.

## Ce qui n'est pas encore une sauvegarde complète
- Les lignes de données de production Supabase ne sont pas exportées dans GitHub. Les tables contiennent environ 53,899 lignes d'historique santé, 1,179 lignes santé courante, 127 identités owner en cache, 128 événements d'identité owner, 115 correspondances de comptes sociaux et d'autres états de collecte. Les nombres sont des estimations PostgreSQL au moment de la vérification.
- Les secrets Supabase Vault et variables d'environnement Vercel ne sont volontairement pas exportés. Il faudra les recréer manuellement à partir d'un coffre de mots de passe sécurisé.
- Les fichiers binaires éventuels de Supabase Storage ne sont pas exportés ; seule la configuration des buckets est documentée.
- Les sources de sept anciennes migrations Discord retirées ne sont pas présentes dans le dépôt. Leur présence dans l'historique Supabase est documentée pour éviter de les rejouer par erreur.
- Aucun test de reconstruction complet sur un nouveau projet Supabase/Vercel n'a encore été exécuté.

## Procédure de sécurité
1. Cloner le dépôt GitHub.
2. Recréer un projet Supabase et vérifier les migrations déjà appliquées avant toute migration.
3. Recréer les secrets Vault et variables d'environnement depuis un coffre sécurisé.
4. Recréer les tâches Cron à partir de cron-jobs.json après avoir adapté l'URL et la clé publique.
5. Recréer le projet Vercel avec les paramètres confirmés dans le tableau de bord, connecter le dépôt et vérifier le Root Directory.
6. Tester sur Preview et vérifier les fonctions, API et graphiques avant tout basculement de domaine.

**Important :** cette sauvegarde couvre le code et une grande partie de la configuration, mais ne permet pas encore de restaurer les données de production à l'identique. Aucun changement n'a été apporté au site en production pendant cette vérification.
