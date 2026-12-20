# Audit des branches GitHub — 20 décembre 2026

Référence de production : `main` (contrôle GitHub : `8c9a84d41b140e014b8d43a440f2d2e3afab13b7`).
Déploiement Vercel correspondant : `dpl_AnoENAeYLQhyCDceXhiNVBrgXwdp`, état `READY`.
Le commit précédent `12e9dda1e652a9447dce4acdaff81e209fa0a4ef` est son ancêtre direct ; le seul fichier supplémentaire dans le commit main suivant est `docs/archive/README.md`.

## Résultat

Aucune branche candidate n'a été supprimée pendant cet audit. Plusieurs branches contiennent encore du code, des migrations ou des workflows absents de `main`. Les branches ouvertes et les branches liées au domaine Vercel doivent rester disponibles jusqu'à validation et transfert de leurs changements.

| Branche | Éléments uniques détectés par comparaison | Décision |
|---|---|---|
| `backend-recovery` | anciens handlers API, changements collecteur, documentation de reprise | Conserver comme source de récupération ; ne pas fusionner en bloc |
| `bittensor-economics-candidate` | collecteur Bittensor.ai, gestion quotas, migration Cron et workflow de type-check | Conserver ; PR #3 ouverte, validation live et conflits à résoudre |
| `burn-events-candidate` | changements collecteur et anciens handlers/documents | Conserver temporairement ; comparer avec PR #2 avant archivage |
| `burn-events-main-candidate` | repli événements AddStakeBurn dans le collecteur | Conserver ; PR #2 ouverte et en conflit |
| `cloudflare-neon-migration` | Worker Cloudflare, schéma Neon, tests, workflows preview et guide de migration | Conserver ; migration non validée en production |
| `feature/all-subnets-news` | route news et couverture des réalisations | Conserver jusqu'à vérification que toutes les fonctions utiles sont présentes dans main |
| `feature/taodaily-subnet-search` | route TAO Daily et modifications de recherche RSS | Conserver ; intégrée à health-candidate, pas encore démontrée comme intégrée à main |
| `health-candidate` | aucun commit propre en avance sur main dans la comparaison | Ne pas supprimer : le domaine taozoom.vercel.app est encore configuré avec gitBranch=health-candidate |
| `homepage-rebuild-stable` | scripts de reprise, uptime monitor, page d'accueil, couverture réalisations et migrations de vues | Conserver ; examiner les fichiers uniques avant toute fusion |
| `root-basket-homepage-analytics` | script analytics Root Basket, changements index/CSS et workflow UI | Conserver jusqu'à comparaison de l'interface actuelle |
| `simple-home-working-explorer` | workflows de reprise/uptime, route news, couverture réalisations et migrations de vues | Conserver ; doublons partiels avec homepage-rebuild-stable |
| `smart-money-probe` | aucun fichier propre en avance sur main dans la comparaison | Suppression techniquement envisageable, mais différée jusqu'à la sauvegarde indépendante |

## Pull requests ouvertes

- PR #2 — AddStakeBurn : brouillon, état GitHub `dirty` / non fusionnable automatiquement. Le repli événementiel est utile, mais il doit être revu et testé avant intégration.
- PR #3 — Économie Bittensor.ai : brouillon, état GitHub `dirty` / non fusionnable automatiquement. La logique de quota et les indicateurs économiques doivent être testés avec la source réelle et la clé stockée côté serveur.

Les PR #4, #5 et #6 sont marquées fusionnées. Leur branche source ne doit pas être supprimée avant de vérifier que le code effectivement retenu est présent dans la branche applicative actuelle.

## Contrôles de validation

Le workflow « TaoZoom health UI validation » a échoué sur le commit main contrôlé : les validations JavaScript et Revenue UI passent, mais `deno check` échouait dans le collecteur à cause d'un `netuid` nullable transmis à `readOwnerConcentrationMetagraphed`. Un garde-fou a été ajouté dans main au commit `955068c1f5c9a060ccb2b10b42ff394e22d6d9d2`. Le résultat des workflows déclenchés par ce correctif doit être confirmé avant de déclarer la CI verte.

## Sauvegarde

Le workflow de dump complet chiffré R2 attend six secrets GitHub Actions : `SUPABASE_DB_URL`, `BACKUP_ENCRYPTION_PASSPHRASE`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. Aucun secret n'est affiché ici. Tant qu'une exécution complète n'a pas réussi et qu'un test de restauration isolé n'a pas été réalisé, aucune sauvegarde complète R2 n'est considérée comme validée.

## Règles de nettoyage

1. Ne pas supprimer une branche tant que son code unique n'a pas été intégré ou archivé dans main.
2. Ne pas supprimer `health-candidate` tant que le domaine Vercel y reste lié.
3. Ne pas fusionner les PR #2 et #3 sans résolution des conflits et validation des sources réelles.
4. Ne pas supprimer de tables, fonctions, migrations ou données Supabase pour faire du ménage sans dump complet vérifié et inventaire des dépendances.


## Mise à jour après correction CI et alias — 20 décembre 2026

- Le contrôle GitHub Actions du correctif `955068c1f5c9a060ccb2b10b42ff394e22d6d9d2` est maintenant **réussi** : « TaoZoom health UI validation » et « TaoZoom production uptime monitor » sont tous deux terminés avec succès.
- Vercel a publié ce commit en production : `dpl_AdnJdWpyB8ZsrC9J4gkJy9gj9MMC`, état `READY`.
- L'alias officiel `taozoom.vercel.app` a été réassigné à ce déploiement et relu pour confirmation.
- Attention : dans la configuration des domaines du projet, `taozoom.vercel.app` conserve encore `gitBranch=health-candidate`. L'alias a été réassigné manuellement, mais cette association de branche doit être corrigée dans Vercel avant de supprimer `health-candidate` ou de laisser un futur déploiement de cette branche reprendre le domaine.
- Le HEAD GitHub `main` est maintenant `c7ad387d2b533fd510fee0ff756795130b0b7975`. Les commits postérieurs au correctif CI concernent la documentation ; le déploiement de production utilise le dernier correctif applicatif validé.


## Demande de nettoyage complémentaire de l'utilisateur

L'utilisateur a confirmé que les trois branches suivantes étaient des essais de site de secours abandonnés et a explicitement demandé leur suppression :
- `cloudflare-neon-migration`
- `homepage-rebuild-stable`
- `simple-home-working-explorer`

La suppression n'a pas pu être exécutée depuis l'intégration GitHub disponible dans cette session : aucune opération de suppression de référence Git n'est exposée. Les branches restent donc présentes jusqu'à suppression manuelle depuis GitHub → Branches. Cette décision utilisateur remplace leur statut temporaire « conserver » dans l'audit précédent. Ne pas les utiliser comme source de production. Une fois supprimées, mettre à jour ce document et vérifier qu'aucune PR ni configuration externe ne les référence.

## Sauvegarde R2 — état vérifié de l'automatisation

Le workflow `.github/workflows/taozoom-full-db-backup.yml` existe sur `main`, contient un déclenchement hebdomadaire et un déclenchement manuel, vérifie la présence des six secrets, crée un dump PostgreSQL custom, le chiffre en AES-256/OpenPGP et téléverse le dump chiffré ainsi que son checksum dans R2. Il supprime ensuite les fichiers locaux du runner.

Aucune exécution R2 réussie ni aucun test de restauration n'a été confirmé. L'intégration GitHub disponible ici ne permet ni de lire l'état de présence des secrets, ni de déclencher directement le workflow. L'activation reste donc en attente de configuration des six secrets et d'un lancement manuel dans l'onglet Actions. Ne jamais coller les valeurs de secrets dans le dépôt ou dans le chat.

## Domaine Vercel — état de configuration

L'alias `taozoom.vercel.app` pointe actuellement sur le déploiement `dpl_AdnJdWpyB8ZsrC9J4gkJy9gj9MMC` (commit applicatif `955068c1f5c9a060ccb2b10b42ff394e22d6d9d2`, `READY`). Cependant, l'objet domaine du projet Vercel conserve le champ `gitBranch=health-candidate`. La réassignation de l'alias ne modifie pas ce champ. Corriger la branche liée au domaine dans Vercel avant de supprimer `health-candidate`.
