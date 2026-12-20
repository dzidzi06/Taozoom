# TaoZoom — procédure de restauration

Ce runbook historique est remplacé par le guide canonique [REBUILD_FROM_GITHUB.md](REBUILD_FROM_GITHUB.md), vérifié le 20 décembre 2026. Utiliser exclusivement ce guide pour les références courantes.

## Références fixes
- Dépôt : https://github.com/dzidzi06/Taozoom
- Branche : `main`
- Site : https://taozoom.vercel.app/
- Vercel Root Directory : `src`
- Supabase : `pathzbfbsgztwgdhkvxp`, région `eu-west-3`

## Règles impératives
1. Restaurer dans un nouveau projet Supabase et un déploiement Vercel Preview.
2. Ne pas rejouer les migrations historiques sur la production.
3. Vérifier les 49 migrations appliquées contre les fichiers SQL réellement présents.
4. Exporter les sources de toutes les fonctions Edge, y compris les endpoints retirés encore déployés.
5. Restaurer Vault et les secrets uniquement depuis un coffre sécurisé.
6. Recréer Cron après validation des fonctions et des secrets.
7. Importer les checkpoints uniquement après comparaison du schéma.
8. Ne basculer le domaine de production qu'après validation HTTP et navigateur des routes et onglets.

## Sauvegarde
Les exports JSON du dépôt sont partiels. Le workflow de dump complet chiffré vers R2 attend six secrets GitHub Actions et n'a pas encore de sauvegarde vérifiée. Aucune restauration intégrale n'est confirmée.
