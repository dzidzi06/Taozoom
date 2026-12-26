# TaoZoom — état de la reconstruction propre

Date : 26 décembre 2026.

## Référence conservée
- Dépôt historique : https://github.com/dzidzi06/Taozoom
- Commit de référence : `604220e886eec3a2d475de2cf805cd51910b09ad`
- Branche sauvegarde : `backup/official-site-2026-12-26`
- Site officiel inchangé : https://taozoom.vercel.app/

## Branche de reconstruction
- Branche : `rebuild/taozoom-clean-2026-12-26`
- Base : commit de référence ci-dessus.
- Cette branche est isolée ; aucun changement n'est envoyé sur le domaine officiel.

## Ce qui a été fait
- Inventaire récursif GitHub : 222 fichiers versionnés dans l'arbre de référence.
- Confirmation de l'organisation frontend/API/Supabase/docs/workflows.
- Création de cette branche dédiée.
- Ajout d'une spécification maître du produit et de ses règles.
- Les fichiers historiques restent conservés comme preuve et matière d'audit.

## Ce que l'inventaire montre
- Frontend statique : HTML, CSS, JavaScript, sans `package.json` à la racine du commit inspecté.
- Racine Vercel documentée : `src`.
- Routes API Vercel : `src/api/`.
- Fonctions Supabase Edge : `supabase/functions/`.
- Migrations SQL présentes : `supabase/migrations/`.
- Inventaires Supabase exportés : `supabase/schema/`.
- Données d'archives partielles : `supabase/backup/`.
- Workflows GitHub Actions : `.github/workflows/`.

## Bloquants avant reconstruction autonome
1. Le connecteur GitHub disponible dans cette session ne fournit pas d'action de création de dépôt. La branche de reconstruction est donc créée dans le dépôt existant ; un nouveau dépôt séparé nécessitera une action GitHub dédiée ou un transfert autorisé.
2. Le code API et les fonctions Edge doivent être cartographiés endpoint par endpoint avec leurs consommateurs.
3. Les paramètres Vercel et secrets ne sont pas inclus dans Git.
4. Les exports Supabase présents sont partiels ; ils ne constituent pas une sauvegarde intégrale restaurable.
5. L'historique des migrations SQL est signalé comme incomplet dans les audits.
6. Les tâches Cron actives, secrets Vault et versions live des Edge Functions doivent être exportés et comparés.
7. Les divergences Root Basket / Conviction doivent être tranchées avant d'unifier le score.
8. La migration TaoSwap doit être prouvée pour chaque champ ; Revenue contient encore des appels Bittensor.ai selon l'audit du dépôt.

## Étapes restantes
- [ ] Cartographier chaque écran, script, fonction globale et consommateur.
- [ ] Cartographier chaque route API : source, paramètres, cache, réponses, erreurs.
- [ ] Cartographier chaque Edge Function et ses secrets requis (noms seulement).
- [ ] Vérifier Cron live et les migrations manquantes.
- [ ] Définir les contrats JSON canoniques.
- [ ] Résoudre les règles métier contradictoires.
- [ ] Créer une base Supabase de test et prouver la restauration.
- [ ] Construire une version propre sans changer l'interface ni les fonctions validées.
- [ ] Ajouter tests de non-régression et contrôle mobile/desktop.
- [ ] Créer un projet Vercel séparé pour Preview.
- [ ] Obtenir validation explicite avant migration du domaine officiel.

## Règle de sécurité
Ne jamais supprimer l'ancien dépôt, la branche de sauvegarde, les ressources Supabase ou les déploiements historiques pendant cette phase.
