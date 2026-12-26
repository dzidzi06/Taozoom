# Audit de reconstruction Supabase — points de blocage

Date de consolidation Git : 26 décembre 2026. Les fichiers ci-dessous sont des exports présents dans le dépôt, pas une preuve de l'état live actuel.

## Constats vérifiés dans les artefacts versionnés

### Historique des migrations
- `supabase/schema/migration-history.json` indique 50 migrations appliquées lors de son export (20 décembre 2026).
- Plusieurs migrations appliquées n'ont plus leur fichier source dans `supabase/migrations/`.
- Des migrations historiques concernent Discord, fonctionnalité retirée. Elles doivent rester dans l'historique de preuve et ne doivent pas être rejouées automatiquement.
- Des migrations non-Discord manquantes concernent notamment des indicateurs santé, des caches Root, des index, des watchdogs et des réglages de collecte.
- Le dépôt ne contient donc pas encore un historique SQL complet et rejouable depuis zéro.

### Cron
- `supabase/schema/cron-jobs.json` est un relevé du 20 décembre 2026, pas un état live au 26 décembre.
- Il liste 11 tâches, dont 10 actives à la date d'export et un ancien warmup marché désactivé.
- Les migrations et fonctions ajoutées après le 20 décembre peuvent avoir modifié la planification.
- Ne pas recréer ni désactiver les tâches sur la seule base de ce fichier. Réexporter `cron.job` et les commandes associées depuis le projet live.

### Sauvegardes de données
- `supabase/backup/manifest.json` indique une sauvegarde JSON exportée le 1 décembre 2026.
- Le dépôt contient aussi `.github/workflows/taozoom-full-db-backup.yml` : sauvegarde PostgreSQL custom hebdomadaire (dimanche 04:15 UTC) et déclenchement manuel, chiffrement AES-256 OpenPGP, upload Cloudflare R2, contrôle SHA-256 et vérification de la liste de restauration après déchiffrement.
- Le workflow supprime le dump local en fin d'exécution. Il ne prouve toutefois pas qu'une sauvegarde a réellement réussi récemment tant que les exécutions Actions et objets R2 n'ont pas été vérifiés.
- La vérification actuelle fait `pg_restore --list` sur le dump déchiffré ; elle ne réalise pas encore une restauration complète dans une base PostgreSQL/Supabase isolée. C'est le principal test de restauration manquant.
- Les exports décrits comprennent l'historique santé, l'état santé courant, des caches Owner, des historiques Owner, la table de correspondance sociale et des journaux/cursors limités.
- Les snapshots ne couvrent pas toutes les tables ni tous les états runtime. Secrets, Vault, Auth, Storage et certains états ont été explicitement exclus.
- Cette archive n'est pas un dump PostgreSQL complet et restaurable.

### Schéma
- `supabase/schema/current-catalog.json` contient un inventaire de tables, colonnes, index, contraintes et RLS. Il doit être comparé au schéma live actuel avant toute migration.
- La date de génération du catalogue doit être vérifiée dans ses métadonnées et le relevé doit être régénéré au début de la reconstruction.

## Décision de reconstruction

**Ne pas supprimer le projet Supabase existant et ne pas vider ses tables.** La base peut contenir des données historiques, des curseurs de collecteurs et des relations non sauvegardées dans Git.

La reconstruction propre doit se faire dans un projet Supabase séparé, puis être comparée et validée avant toute bascule :

1. Exporter le schéma live complet (tables, vues, fonctions SQL, triggers, index, contraintes, RLS et policies).
2. Exporter la liste complète des migrations appliquées et retrouver le SQL manquant depuis les migrations disponibles, les journaux ou les définitions de fonctions ; distinguer historique non rejouable et schéma cible.
3. Exporter toutes les tâches Cron avec leur commande SQL, leur état, leur fréquence et leurs dépendances, sans exposer de secrets.
4. Inventorier les Edge Functions réellement déployées, leurs versions, variables requises (noms uniquement), tables lues/écrites et appels externes.
5. Vérifier les exécutions du workflow chiffré et les objets R2 ; produire un dump PostgreSQL complet et vérifier son intégrité ; sauvegarder séparément Storage si nécessaire.
6. Ajouter une restauration automatisée dans une base PostgreSQL jetable, avec contrôle du schéma, des extensions, des fonctions, des contraintes et des policies ; le simple `pg_restore --list` ne suffit pas.
7. Recréer les secrets dans le projet de test à partir du gestionnaire sécurisé, jamais depuis Git.
8. Restaurer dans le projet séparé, rétablir les rôles, RLS, Cron et Edge Functions, puis exécuter des tests de cohérence et de charge.
9. Comparer les lignes, derniers timestamps, curseurs, scores, fraîcheur et appels fournisseurs avec la production.
10. Garder la production et son alias inchangés jusqu'à validation complète et accord explicite.

## Conditions préalables à toute suppression

Aucune suppression de table, fonction, cron, secret ou projet ne doit être faite tant que :
- un export récent et restaurable n'a pas été testé ;
- les dépendances frontend/API/Edge/Cron n'ont pas été recherchées ;
- la donnée n'a pas été classée comme historique, recalculable ou irremplaçable ;
- la restauration dans un environnement isolé n'a pas été validée.

Une fonction ou table non appelée récemment n'est pas nécessairement obsolète : elle peut être requise par une tâche planifiée, un fallback ou une route secondaire.
