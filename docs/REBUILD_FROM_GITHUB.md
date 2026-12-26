# TaoZoom — reconstruction depuis GitHub

Dernière consolidation : 26 décembre 2026. Branche de reconstruction : `rebuild/clean-foundation-2026-12-26`.

Ce document est l'index de reconstruction. Le runbook opérationnel détaillé est [REBUILD_RUNBOOK.md](REBUILD_RUNBOOK.md). Le point d'entrée ingénieur est [ENGINEERING_START_HERE.md](ENGINEERING_START_HERE.md).

## 1. Références

- Dépôt : https://github.com/dzidzi06/Taozoom
- Site officiel : https://taozoom.vercel.app/
- Commit de production de base de cette branche : `407a1170a7f2cebf0bfc2ad22d02e21999fa4995`
- Racine Vercel : `src`
- Projet Supabase actuellement référencé : `pathzbfbsgztwgdhkvxp`, région `eu-west-3`

La branche de documentation ne modifie pas le domaine de production. Elle est partie du commit de production vérifié et consolide les instructions de reconstruction.

## 2. Source de vérité du code

- HTML : `src/index.html`
- CSS : `src/assets/css/taozoom.css`
- JavaScript : `src/assets/js/`
- API Vercel : `src/api/`
- Configuration Vercel : `src/vercel.json`
- Supabase Edge Functions : `supabase/functions/`
- Migrations disponibles : `supabase/migrations/`
- Inventaires : `supabase/schema/`
- Checkpoints : `supabase/backup/`

La racine Vercel est `src`. Ne pas configurer le projet à la racine du dépôt.

## 3. État de portabilité — à lire avant toute restauration

Le dépôt contient les sources de l'application, les handlers API, les fonctions Edge, des migrations, des inventaires de schéma et des exports de données. **Cela ne constitue pas encore une sauvegarde autonome intégrale.**

Les audits antérieurs signalent :
- un historique de migrations appliquées plus complet que les fichiers SQL conservés ;
- des exports JSON partiels, qui ne remplacent pas un dump PostgreSQL ;
- des secrets, valeurs Vault, paramètres Vercel et credentials externes non versionnés ;
- des définitions Cron et états live qui doivent être réexportés avant restauration ;
- aucune restauration intégrale ne doit être considérée comme validée sans un test réel sur un projet séparé.

Ne pas utiliser les nombres de lignes, versions Edge ou fréquences Cron consignés dans d'anciens audits comme état live actuel sans les recontrôler.

## 4. Architecture et dépendances

Lire [ARCHITECTURE.md](ARCHITECTURE.md). En résumé :

- frontend statique servi par Vercel ;
- routes API serverless dans `src/api/` ;
- Supabase PostgreSQL pour snapshots, historiques, indicateurs et curseurs ;
- Edge Functions pour collecteurs, indexeurs et proxys ;
- Cron pour la collecte et la rétention ;
- fournisseurs externes pour marché, identité, activité publique et réalisations.

TaoSwap doit être prioritaire pour chaque donnée équivalente qu'il expose. Bittensor.ai est un secours contrôlé ou une source complémentaire. TAO Daily reste la source des réalisations. Le catalogue des sources et les écarts de migration sont dans [DATA_SOURCES.md](DATA_SOURCES.md).

## 5. Règles métier à préserver

La Notation comporte dix critères de poids égal et ne publie un score global que si les dix sont vérifiés. Les données manquantes, périmées, partielles ou en erreur ne valent pas zéro. Une absence officielle nécessite 30 jours et les vérifications prévues.

Les ratios subnet-wide, King/hotkey et coldkey Owner sont distincts. Le ratio Owner-lock ne doit jamais être déduit d'un lock global subnet. Les événements burn doivent être confirmés et dédupliqués. Voir [SCORING_SPEC.md](SCORING_SPEC.md).

## 6. Secrets et sécurité

Aucune valeur secrète ne doit être commitée. Les valeurs sont recréées ou renouvelées dans les services concernés :
- Vercel Environment Variables ;
- Supabase Edge Function Secrets ;
- Supabase Vault ;
- secrets GitHub Actions pour sauvegarde chiffrée.

Le fichier `.env.example` ne contient que des noms et des placeholders. Ne pas copier des tokens de production dans un projet de test.

## 7. Procédure de reconstruction

Suivre [REBUILD_RUNBOOK.md](REBUILD_RUNBOOK.md) dans l'ordre :
1. créer un projet Supabase de test ;
2. exporter le schéma live complet ;
3. reconstituer les migrations absentes et comparer le schéma ;
4. restaurer les données depuis une sauvegarde complète validée ;
5. déployer et configurer les Edge Functions ;
6. recréer Vault, secrets et Cron ;
7. configurer les sources et quotas ;
8. déployer une Preview Vercel avec Root Directory `src` ;
9. exécuter les tests API, frontend, données, sécurité et performance ;
10. basculer le domaine uniquement après validation et autorisation explicite.

## 8. Branches et historique

Ne pas supprimer les branches historiques avant :
- comparaison avec la branche de production ;
- vérification des commits uniques ;
- examen des PR ouvertes ;
- vérification des références Vercel et des automatisations.

L'historique Git est une archive de récupération. Les anciens audits sont conservés comme traces datées, mais les documents de référence actuels sont ceux liés depuis le README.

## 9. État de validation

| Contrôle | État |
|---|---|
| Code frontend et routes API versionnés | Présents dans l'arbre Git inspecté |
| Sources des fonctions Edge versionnées | Présentes dans l'arbre Git inspecté |
| README, guides ingénieur, catalogue API et cartographie modules | Réalisé sur la branche de reconstruction |
| Moteur partagé Root Basket / Conviction | Réalisé sur la branche ; tests unitaires et syntaxe CI réussis |
| Harmonisation des dix critères dans un moteur unique | Partiellement réalisée ; huit autres critères à intégrer / valider |
| Inventaire de tous les appels fournisseurs | Partiellement réalisé ; Revenue documenté, audit Edge Functions/Cron à terminer |
| Migrations SQL complètes et reproductibles | Non démontré |
| Secrets / Vault / Cron restaurables | À revalider depuis les services live |
| Dump PostgreSQL complet et test de restauration | Non démontré |
| Reconstruction complète testée sur infrastructure neuve | Non réalisée |
| Preview Vercel de la branche | Build READY ; validation visuelle et parcours fonctionnels à terminer |
| Production modifiée par cette branche | Non |

Ne jamais déclarer TaoZoom intégralement reconstructible tant que les contrôles ci-dessus ne sont pas tous validés.
