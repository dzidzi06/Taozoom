# TaoZoom — runbook de reconstruction complète

Ce document est destiné à un ingénieur qui doit reconstruire le produit sur une infrastructure neuve. Il complète [REBUILD_FROM_GITHUB.md](REBUILD_FROM_GITHUB.md) et [ENGINEERING_START_HERE.md](ENGINEERING_START_HERE.md).

## A. État de référence

- Dépôt : `dzidzi06/Taozoom`
- Branche de travail documentaire : `rebuild/clean-foundation-2026-12-26`
- Commit de base : `407a1170a7f2cebf0bfc2ad22d02e21999fa4995`
- Commit de production de référence au démarrage : `407a1170a7f2cebf0bfc2ad22d02e21999fa4995`
- Site public : https://taozoom.vercel.app/
- Racine Vercel : `src`
- Projet Supabase actuellement référencé : `pathzbfbsgztwgdhkvxp`, région `eu-west-3`

Ces identifiants désignent l'environnement existant ; ils ne doivent pas être réutilisés pour un test de restauration.

## B. Reconstruction du frontend

1. Cloner le dépôt et checkout le commit validé.
2. Définir la racine de déploiement Vercel à `src`.
3. Servir `src/index.html` et vérifier que les chemins `/assets/...` sont corrects.
4. Vérifier les scripts réellement chargés dans l'HTML et les chargements dynamiques.
5. Recréer les variables publiques attendues à partir de `.env.example` et du code actif ; ne jamais copier de secret dans Git.
6. Construire une Preview Vercel.
7. Vérifier les onglets principaux, la recherche subnet, la fiche détail et l'affichage mobile.
8. Tester chaque route API active listée dans `src/api/`.

## C. Reconstruction de Supabase

**Ne pas supposer que les migrations présentes suffisent.** Les inventaires du dépôt signalent des migrations historiques absentes et des checkpoints partiels.

1. Créer un projet Supabase de test séparé, même région si possible.
2. Exporter le schéma live de référence : tables, colonnes, types, defaults, contraintes, index, RLS, policies, vues, fonctions, triggers, extensions, séquences et Cron.
3. Comparer cet export à `supabase/schema/current-catalog.json`, `supabase/schema/routines-views-triggers-storage.json` et `supabase/schema/migration-history.json`.
4. Reconstituer les migrations SQL manquantes à partir des sources fiables, sans inventer leur contenu.
5. Appliquer les migrations dans l'ordre sur le projet neuf.
6. Comparer automatiquement le schéma obtenu à l'export live.
7. Importer les checkpoints uniquement après validation des colonnes et contraintes. Les fichiers JSON du dépôt ne sont pas un dump complet.
8. Recréer les Edge Functions à partir de `supabase/functions/`, après comparaison de chaque fonction avec sa version live.
9. Recréer Vault / secrets via un coffre sécurisé. Les valeurs doivent être renouvelées, jamais copiées dans Git ou dans le chat.
10. Recréer Cron à partir d'un export live sans secret. Vérifier la réponse HTTP réelle des fonctions et l'avancement des timestamps.
11. Faire un test de restauration réel et documenter la date, le résultat, les écarts et le temps de reprise.

## D. Configuration des fournisseurs

1. Configurer TaoSwap comme source principale des données qu'il expose.
2. Inventorier chaque champ par endpoint, unité, pagination, couverture, TTL et fraîcheur.
3. Configurer Bittensor.ai comme fallback seulement pour les données absentes ou non équivalentes, avec rotation et cooldown contrôlés.
4. Garder TAO Daily pour les réalisations.
5. Configurer les sources GitHub, Flux et sondes publiques avec des limites de requêtes.
6. Ne pas démarrer tous les collecteurs avant d'avoir validé quotas, coûts, cache et rétention.

## E. Tests de validation obligatoires

- Frontend : pas d'erreur console bloquante ; navigation desktop et mobile.
- API : statut HTTP, schéma JSON, timeouts, cache, erreurs upstream, paramètres invalides.
- Données : unités, bloc, timestamp, fraîcheur, pagination et provenance.
- Sécurité : aucune clé côté navigateur si elle doit rester privée ; CORS et allowlists contrôlés.
- Supabase : RLS, policies, Cron, Edge Functions et permissions.
- Notation : dix critères, barèmes, absence confirmée, données inconnues et couverture 10/10.
- Tests Node : `node --test tests/rating-core.test.cjs`.
- Syntaxe des scripts de notation : `node --check` sur `tz-rating-core.js`, `tz-home-dashboard.js` et `22-tz-rating.js` (exécuté automatiquement par GitHub Actions).
- Cohérence : mêmes données et mêmes statuts entre Accueil, Explorateur, Notation et fiche subnet.
- Performance : pas de rafales d'appels à l'ouverture, mutualisation des snapshots, contrôle egress/IO.
- Sauvegarde : restauration testée depuis un backup chiffré, pas seulement présence d'un fichier.

## F. Bascule vers production

La production ne peut être modifiée qu'après :
- Preview validée ;
- tests fonctionnels réussis ;
- schéma Supabase comparé ;
- secrets et Cron recréés ;
- sauvegarde et restauration testées ;
- accord explicite du propriétaire du projet.

La bascule du domaine officiel est une opération distincte du déploiement Preview. Ne jamais la faire automatiquement pendant une reconstruction.

## G. Limites de portabilité connues

- Les secrets et les valeurs Vault ne sont pas versionnés.
- Les exports Supabase présents dans Git sont partiels.
- L'historique des migrations SQL est incomplet dans le dépôt selon les audits antérieurs.
- Les fournisseurs externes et leurs API ne sont pas répliqués.
- Le workflow de backup R2 n'est pas considéré opérationnel tant qu'une exécution réussie et une restauration ne sont pas prouvées.

Tant que ces points ne sont pas résolus, TaoZoom ne doit pas être qualifié de « reconstruction intégrale testée ».
