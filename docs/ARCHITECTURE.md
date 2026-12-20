# TaoZoom — architecture (référence actuelle)

La référence complète pour reconstruction est [REBUILD_FROM_GITHUB.md](REBUILD_FROM_GITHUB.md). Ce fichier remplace les anciennes descriptions contradictoires.

## Frontend / Vercel
- Branche canonique : `main`.
- Root Directory Vercel : `src`.
- Entrée : `src/index.html`.
- CSS : `src/assets/css/taozoom.css`.
- JavaScript : `src/assets/js/`.
- API : `src/api/`.
- Configuration : `src/vercel.json` (headers sécurité, rewrites vides).
- `src/src/` est une ancienne copie imbriquée, non utilisée comme racine de déploiement. À conserver jusqu'à archivage et comparaison complète.

## Backend / Supabase
- Projet : `pathzbfbsgztwgdhkvxp`, région `eu-west-3`.
- Sources Edge Functions : `supabase/functions/`.
- Migrations disponibles : `supabase/migrations/`.
- Catalogue du schéma : `supabase/schema/current-catalog.json`.
- Historique live des migrations : `supabase/schema/migration-history.json` (49 migrations appliquées au 20 décembre 2026).
- Cron live : `supabase/operations/cron-schedules.sql` et inventaire `supabase/schema/cron-jobs.json` ; l'inventaire JSON doit être actualisé après tout changement de fréquence.
- 13 fonctions Edge actives recensées au 20 décembre. Les endpoints `taozoom-bittensor-diagnostic` et `taozoom-chain-decoder-test` sont des endpoints retirés répondant HTTP 410, mais restent déployés et sont versionnés pour permettre la reconstruction de l'état actuel.

## Portabilité
Le dépôt n'est pas encore une sauvegarde autonome intégrale : certaines migrations SQL historiques ne sont pas présentes, et les secrets, Vault, Auth et données complètes doivent être sauvegardés séparément. Ne pas rejouer le journal des migrations directement sur la production. Suivre le runbook canonique avant une restauration.
