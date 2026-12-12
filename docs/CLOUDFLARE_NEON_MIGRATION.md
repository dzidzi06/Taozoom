# TaoZoom — migration parallèle Cloudflare + Neon

Date de cadrage : 12 décembre 2026  
Branche isolée : `cloudflare-neon-migration`  
Base de travail : commit `98d8b8ef72ea3468697017fc39c1b1e4a45ba853` de `health-candidate`

## Règle de sécurité

- Ne pas modifier le projet Vercel de production, le domaine `taozoom.vercel.app`, ni le projet Supabase existant.
- Ne pas désactiver, déplacer ou dupliquer les cron de production.
- Ne jamais committer de clé API, de chaîne de connexion PostgreSQL, de jeton collector ou de secret.
- Toute écriture de test doit viser exclusivement Neon.
- La bascule DNS et toute modification des collecteurs de production attendent une validation explicite.

## Audit initial du dépôt

- Dépôt : `dzidzi06/Taozoom`.
- Frontend actif documenté : `src/` (index.html, assets, api, sw.js, vercel.json).
- Les routes Node/Vercel versionnées se trouvent dans `src/api/` : data, economics, health, owner-events, root-basket, chain-snapshot, subnet-detail et autres routes.
- Les fonctions de collecte et d'indexation sont dans `supabase/functions/`.
- Schéma exporté : `supabase/schema/current-catalog.json`; migrations SQL : `supabase/migrations/`.
- Une copie historique existe sous `src/src/`. Ne pas la prendre comme source de déploiement.
- Attention : `docs/ARCHITECTURE.md` décrit encore la copie imbriquée comme source canonique, tandis que `README.md` et `docs/DEPLOYMENT.md` désignent `src/`. Le code réellement présent sous `src/api/` et `src/assets/` confirme que `src/` est la base de migration à auditer. Corriger la documentation uniquement après validation complète de l'inventaire.

## Architecture cible de test

- Cloudflare Workers Static Assets : servir le frontend existant depuis `src/`.
- Cloudflare Worker : remplacer progressivement les routes `/api/*`, avec validation des paramètres, délais réseau, cache partagé et réponses de secours explicites.
- Neon PostgreSQL : nouvelle base isolée ; schéma et données importés depuis des exports contrôlés, jamais depuis une écriture vers Supabase.
- Cloudflare R2 : archives froides et snapshots compressés si cela permet de conserver la base PostgreSQL sous le quota gratuit.
- Un seul ordonnanceur/dispatcher de test : répartir les tâches en petits lots, éviter de recopier mécaniquement les multiples crons Supabase.
- Les sources Bittensor externes restent séparées par dataset ; ne pas fusionner des métriques qui n'ont pas la même définition.

## Contraintes gratuites à mesurer

### Cloudflare Workers Free
- 100 000 requêtes par jour.
- 10 ms de CPU par invocation.
- 5 Cron Triggers par compte.
- Les appels réseau en attente ne consomment pas le temps CPU, mais parsing, calculs et sérialisation en consomment.

### Neon Free
- 1 Go de stockage PostgreSQL par projet.
- 100 CU-heures de calcul par projet et par mois.
- 5 Go de transfert public par projet et par mois.
- Mise en veille après 5 minutes d'inactivité.

### R2 Free
- 10 Go-mois de stockage standard.
- 1 million d'opérations Class A et 10 millions Class B par mois.
- Egress Internet gratuit.

Les quotas sont des plafonds, pas une garantie de capacité. L'audit TaoZoom antérieur estimait la base complète à environ 717 Mo, dont environ 512 Mo d'historique chaîne. Le plan Neon Free laisse donc peu de marge pour importer toute la base ; mesurer le volume réel et externaliser les historiques froids vers R2 avant toute importation complète.

## Phases et critères de validation

1. **Inventaire reproductible** : routes frontend/API, fonctions Supabase, tables, vues, index, politiques RLS, tâches planifiées, secrets requis et dépendances externes.
2. **Schéma Neon** : traduire/rejouer les migrations sur le projet Neon de test ; vérifier types, contraintes, index, vues, séquences et droits.
3. **Import contrôlé** : export cohérent depuis la source actuelle ; comparer les comptes de lignes, les plages temporelles et les clés uniques. Les sauvegardes Git historiques ne sont pas réputées complètes ni à jour.
4. **API Worker** : migrer les routes une par une ; tests de contrat sur les mêmes paramètres et réponses que l'API actuelle.
5. **Collecte parallèle** : démarrer uniquement des collecteurs de test qui écrivent dans Neon ; aucune écriture vers Supabase.
6. **Validation fonctionnelle** : Explorer, Holder/transactions, Root Basket, Indicateurs, Revenue, Chart, détails subnet, wallets et historique ; vérifier en particulier SN51 et SN92, pagination, fraîcheur et données manquantes.
7. **Charge et quotas** : tester cache froid/chaud, egress Neon, CU-heures, CPU Worker, requêtes quotidiennes, Cron et récupération après indisponibilité.
8. **Preview Cloudflare** : URL distincte du domaine officiel ; tests desktop et Android.
9. **Décision de bascule** : seulement si toutes les étapes sont validées, si le coût reste à 0 € et après accord explicite. Conserver Vercel/Supabase en secours pendant la période de retour arrière.

## Blocages nécessitant une action dans les consoles

- Créer un compte Cloudflare gratuit et un projet Neon gratuit.
- Créer le projet Neon et conserver sa chaîne de connexion uniquement dans les secrets Cloudflare, jamais dans le dépôt ni dans le chat.
- Ajouter les secrets nécessaires depuis les consoles/CLI officielles.
- Fournir un export de base récent par une méthode sécurisée ; ne pas utiliser les snapshots du 1er décembre comme seule source de restauration.
