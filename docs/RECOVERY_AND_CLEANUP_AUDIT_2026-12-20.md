# TaoZoom — audit de portabilité, sauvegarde et nettoyage

Date du contrôle : 20 décembre 2026 (UTC)
Branche de référence : `main`
Dépôt : https://github.com/dzidzi06/Taozoom
Site public : https://taozoom.vercel.app/

## État de production vérifié

Contrôles HTTP effectués depuis le projet Supabase vers le domaine public :
- `/` : HTTP 200, HTML français servi (31 418 octets).
- `/api/root-basket` : HTTP 200, JSON de 1 687 014 octets.
- `/api/data?path=tao/price/latest` : HTTP 200, prix TAO et horodatage retournés.
- `/api/health` : HTTP 200, 1 269 indicateurs retournés, mode `fast-live`.

Ces tests confirment l'accessibilité des routes et des payloads à l'instant du contrôle. Ils ne remplacent pas un test navigateur interactif de chaque onglet.

## Portabilité : éléments présents et manquants

Présents dans le dépôt GitHub :
- Frontend statique : répertoire `src/` (Root Directory Vercel attendu).
- Migrations SQL conservées et configuration Supabase.
- Sources Edge Functions versionnées sous `supabase/functions/`.
- Scripts, workflows et documentation.
- Snapshots de données archivés dans `supabase/backup/`.

Dépendances à récupérer avant de pouvoir reconstruire TaoZoom sans l'ancien hébergement :
1. **Handlers API Vercel** : absents de `main/src/api/`. Les fichiers existent sur certaines branches de travail, mais ne sont pas tous consolidés ni validés pour la production. La documentation précédente confirme qu'une partie du backend API est encore dépendante d'un ancien déploiement. Ne pas supprimer ce backend avant récupération, comparaison et tests des handlers.
2. **Configuration Vercel** : Root Directory `src`, domaines et variables d'environnement à reconstituer. Le fichier `src/vercel.json` de `main` ne contient pas de rewrite API.
3. **Secrets et comptes fournisseurs** : valeurs Supabase Vault, secrets Edge Functions, variables Vercel, clés Bittensor.ai/TaoApp et jetons d'automatisation à recréer depuis un coffre sécurisé. Ne jamais les commiter.
4. **Données** : l'export actuel est un ensemble de snapshots/checkpoints, pas un dump complet ni une sauvegarde continue.
5. **Auth** : le projet contient 27 tables dans le schéma `auth`. Leur sauvegarde/restauration doit utiliser une procédure Supabase compatible, distincte de l'export des tables applicatives.
6. **Storage** : contrôle au 20 décembre : 0 bucket et 0 objet. Aucun binaire Storage n'a donc été recensé à sauvegarder à cette date.

## Supabase — état observé

- Projet `pathzbfbsgztwgdhkvxp`, région `eu-west-3`, état `ACTIVE_HEALTHY`.
- 16 tables dans `public`, 27 dans `auth`, 10 tables internes dans `storage`.
- 13 Edge Functions en état ACTIVE.
- 48 migrations environ recensées dans l'historique du projet (la liste exacte est disponible via l'API Supabase).
- 0 bucket Storage et 0 objet au contrôle.
- Contrôle des avis Supabase au seuil warning : aucun finding retourné par les checks security/performance/health. Cela ne remplace pas une revue manuelle des permissions et de la configuration.

### Tables les plus volumineuses observées
- `taozoom_chain_snapshots` : environ 242 MB.
- `taozoom_health_history` : environ 135 MB.
- `taozoom_market_snapshots` : environ 18 MB.
- `taozoom_root_funds_history` : environ 9 MB.

### Rétentions automatiques actuellement actives
- Historique santé : suppression après 7 jours.
- Détails Cron : suppression après 7 jours.
- Snapshots chaîne : suppression après 35 jours.

Ces règles sont actives dans les jobs Cron. Elles limitent la profondeur de récupération depuis la base en ligne ; les archives indépendantes doivent donc être complètes et régulièrement vérifiées avant de modifier ces durées. Aucune règle de rétention n'a été changée pendant cet audit.

### RLS
Plusieurs tables applicatives ont RLS activé mais aucune policy dédiée. Dans ce cas, l'accès des rôles `anon` et `authenticated` est refusé par défaut ; ne pas ajouter de policy publique sans connaître l'usage attendu. Les tables de cache privé, d'identité owner, de verrouillage et d'état ne doivent pas être exposées.

## GitHub — branches et pull requests

- 13 branches recensées ; aucune n'est protégée au moment du contrôle.
- PR #2 et #3 sont ouvertes en brouillon et ne doivent pas être fusionnées sans leurs validations documentées.
- Plusieurs branches possèdent du travail absent de `main`. Exemples : `cloudflare-neon-migration` (66 commits en avance, 854 en retard), `burn-events-candidate` (30 en avance, 1 956 en retard), `bittensor-economics-candidate` (24 en avance, 1 956 en retard), `feature/all-subnets-news` (11 en avance, 1 956 en retard).
- `backend-recovery` contient 27 commits en avance et 1 956 en retard ; il ne faut ni fusionner ni supprimer cette branche sans examiner chaque commit.
- `health-candidate` est en retard de 854 commits et le domaine Vercel `taozoom.vercel.app` conserve une association de branche `health-candidate`, même si l'alias public a été manuellement assigné à un déploiement de `main`.
- Les branches sont conservées. Aucune suppression n'a été effectuée.

## Vercel — domaines et déploiements

- Projet : `taozoom`, ID `prj_O44FN55dfGS58Hcxh2e0qFE39qM3`.
- Domaine public `taozoom.vercel.app` et ancien domaine `taoflute-replica.vercel.app` sont vérifiés.
- La configuration du domaine public référence encore `health-candidate` comme branche Git. Le routage public a été vérifié séparément et répond correctement, mais cette divergence de configuration doit être corrigée dans le tableau de bord Vercel avant de compter sur l'auto-assignation des déploiements de `main`.
- L'historique des déploiements contient de nombreux déploiements de production et previews. Il ne faut supprimer aucun déploiement sans avoir identifié les alias, le rôle de rollback et les dépendances.
- Aucun outil de suppression de déploiement, alias ou domaine n'est disponible dans l'intégration utilisée pour cet audit ; aucun élément Vercel n'a été supprimé.

## Sauvegarde : état réel et actions requises

Le workflow `.github/workflows/taozoom-daily-recovery.yml` et le script `scripts/backup-checkpoint.mjs` produisent un checkpoint limité. Le workflow dépend du secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY`. Aucun artefact GitHub Actions n'était présent lors du contrôle : aucune sauvegarde quotidienne récente n'est donc prouvée.

Pour une sauvegarde permettant une reconstruction indépendante, il faut distinguer :
1. **Code** : dépôt GitHub complet, y compris les handlers API consolidés et les sources de toutes les fonctions Edge.
2. **Schéma** : migrations, tables, vues, fonctions SQL, triggers, index, policies, extensions, paramètres Cron et versions runtime.
3. **Données** : export complet des tables applicatives et historiques, avec manifestes, comptes de lignes, checksums et test de restauration.
4. **Auth** : procédure d'export/restauration officiellement compatible Supabase, incluant la configuration des fournisseurs et modèles d'identité, sans publier les secrets.
5. **Secrets** : inventaire des noms de secrets et procédure de reconfiguration depuis un coffre, jamais leurs valeurs dans Git.
6. **Fichiers Storage** : aucun objet recensé à la date du contrôle ; réinventorier avant chaque backup.
7. **Hébergement** : configuration Vercel, domaines, rewrites, fonctions API, variables d'environnement et paramètres de build.
8. **Copie indépendante** : conserver les archives hors du seul dépôt GitHub et hors du seul projet Supabase ; tester une restauration sur un projet séparé avant de déclarer le plan de reprise opérationnel.

### Activation nécessaire

- Ajouter le secret GitHub Actions `SUPABASE_SERVICE_ROLE_KEY` dans Settings → Secrets and variables → Actions.
- Pour un dump PostgreSQL complet, fournir séparément un secret de connexion DB sécurisé au workflow (par exemple `SUPABASE_DB_URL`) et utiliser une procédure de sauvegarde/restauration compatible avec Supabase.
- Définir une destination de stockage d'archives indépendante avec chiffrement, rétention et accès contrôlé. Les artefacts GitHub Actions actuels expirent après 30 jours et ne suffisent pas comme copie durable.
- Exécuter un premier export complet, contrôler les fichiers et checksums, puis restaurer sur un projet isolé. Ne jamais tester une restauration sur la production.

## Nettoyage : décisions

- GitHub : ne supprimer aucune branche avant réconciliation des commits propres, PR et workflows. Les branches anciennes ne sont pas toutes inutiles.
- Vercel : conserver les domaines publics et les déploiements de rollback. La suppression en masse n'est ni sûre ni disponible via l'intégration actuelle.
- Supabase : ne supprimer aucune des 13 fonctions, tables, migrations ou tâches Cron sans preuve de non-usage. Les fonctions de test et les jobs inactifs doivent être étudiés avant retrait.
- Aucune suppression destructive n'a été exécutée.

## Critères pour déclarer TaoZoom portable et sauvegardé

- [ ] Les quatre handlers API nécessaires et tous leurs upstreams sont dans Git et indépendants de l'ancien déploiement.
- [ ] La branche de production Vercel est alignée sur `main`.
- [ ] Un export complet du schéma et des données applicatives a été réalisé.
- [ ] La stratégie Supabase Auth et Vault est documentée et restaurable.
- [ ] Le backup est copié dans un stockage indépendant.
- [ ] Une restauration réelle sur un nouveau projet Supabase a réussi.
- [ ] Un nouveau projet Vercel a été reconstruit avec Root Directory `src`.
- [ ] Les onglets Accueil, Explorateur, Panier Root, Metric, Revenue et fiches subnet ont passé des tests navigateur.
- [ ] Les workflows et collecteurs ont été validés après restauration.

Tant que ces critères ne sont pas cochés, TaoZoom est versionné et partiellement sauvegardé, mais il ne faut pas le qualifier de reconstruction intégrale testée.
