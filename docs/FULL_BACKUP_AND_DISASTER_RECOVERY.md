# Sauvegarde complète et reprise après sinistre TaoZoom

## Ce qui existe déjà

- Le dépôt GitHub `dzidzi06/Taozoom` conserve le code, les fonctions Edge, les migrations disponibles, les inventaires de schéma/Cron et des snapshots JSON historiques.
- Le workflow `.github/workflows/taozoom-daily-recovery.yml` produit un checkpoint partiel, prévu pour 30 jours. Il n'est pas un dump complet.
- Le projet Supabase mesuré le 20 décembre 2026 contient PostgreSQL 17.12, environ 439 MB, 78 798 snapshots chaîne, 127 748 lignes d'historique santé, 2 636 snapshots marché, 14 933 exécutions du collecteur, 1 269 indicateurs courants et 141 détails subnet.
- Storage contient 0 bucket et 0 objet lors du contrôle.
- Les secrets Supabase Vault, les secrets Edge Functions, les variables Vercel, les clés fournisseurs et les configurations de domaines ne sont pas sauvegardés dans Git.

## Sauvegarde complète chiffrée vers Cloudflare R2

Le workflow `.github/workflows/taozoom-full-db-backup.yml` a été ajouté pour produire chaque semaine un dump PostgreSQL au format custom, chiffré AES-256 avec OpenPGP, puis envoyé dans un bucket R2 indépendant. Il ne modifie pas la base de production.

Il nécessite ces secrets GitHub Actions (Settings → Secrets and variables → Actions) :

- `SUPABASE_DB_URL` : URI de connexion PostgreSQL directe ou pooler en mode session, port 5432. Ne pas utiliser le pooler transaction.
- `BACKUP_ENCRYPTION_PASSPHRASE` : phrase secrète longue, unique, conservée aussi hors de GitHub et hors de R2.
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET`

Créer un bucket R2 privé et une clé API limitée à ce bucket. Ne jamais placer ces valeurs dans le dépôt ou dans un message. La phrase de chiffrement doit être conservée dans un gestionnaire de mots de passe et sur un support hors ligne séparé : sans elle, le dump chiffré ne pourra pas être restauré.

Le workflow est planifié le dimanche à 04:15 UTC et peut aussi être lancé manuellement après configuration des six secrets. Tant que les secrets ne sont pas installés et qu'une exécution réussie n'a pas été vérifiée, la sauvegarde R2 n'est pas considérée comme active.

Contrôles ajoutés au workflow : après chiffrement, il déchiffre temporairement le fichier sur le runner et vérifie que `pg_restore --list` peut relire le catalogue ; après transfert, il vérifie que les deux objets (dump chiffré et somme SHA-256) existent dans R2 via `head-object`. Ces contrôles valident l'intégrité de l'archive et la présence des objets, mais ne remplacent pas une restauration réelle dans un projet Supabase isolé.

## Portée et limites

Le dump PostgreSQL couvre les schémas et données accessibles à `pg_dump` dans la base, y compris les données applicatives et les schémas Auth/Storage présents dans la base. Il ne remplace pas l'export des objets binaires Storage (aucun objet lors du dernier contrôle), ni la sauvegarde des secrets Vault, des clés API, des variables d'environnement Vercel, des paramètres DNS/domaines et des comptes fournisseurs. Les rôles globaux et certains paramètres de plateforme Supabase doivent être recréés séparément.

Les sauvegardes natives Supabase/PITR, si disponibles dans le forfait, doivent rester activées en complément. Le dump R2 doit être restauré périodiquement dans un projet Supabase distinct avant d'être qualifié de sauvegarde vérifiée.

## Test de restauration obligatoire

1. Télécharger le dump depuis R2.
2. Vérifier le fichier avec `gpg --decrypt` et la somme SHA-256.
3. Restaurer dans un projet Supabase isolé, jamais directement dans la production.
4. Vérifier les migrations, les tables, les comptes Auth selon la procédure Supabase, les fonctions, les Cron, les policies et les comptages de lignes.
5. Reconfigurer les secrets depuis le coffre sécurisé.
6. Recréer le projet Vercel avec Root Directory `src`, puis tester les endpoints et les onglets avant tout basculement DNS.

## Nettoyage prudent

Les branches GitHub, les anciens déploiements Vercel, les fonctions Edge et les tables n'ont pas été supprimés. Plusieurs branches contiennent encore du code spécifique, et certaines fonctions Supabase ont des versions actives qui ne sont pas toutes documentées par une migration. La suppression sera faite seulement après comparaison des commits, vérification des références et restauration testée.
