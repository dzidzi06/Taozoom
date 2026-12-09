# Audit autonomie et continuité TaoZoom — 9 décembre 2026

Branche contrôlée : `health-candidate`  
Commit de référence : `e548438ccfcc52cdaa8da458a3e830eb9006b846`  
Projet Supabase : `pathzbfbsgztwgdhkvxp`

## Résumé exécutif

TaoZoom dispose déjà d'une infrastructure de collecte persistante. Il ne faut pas la reconstruire : il faut corriger les angles morts et relier les collecteurs aux données affichées.

## Éléments confirmés

- Les Edge Functions `taozoom-collector`, `taozoom-snapshot-collector`, `taozoom-chain-indexer`, `taozoom-chain-events`, `taozoom-chain-decoder`, `taozoom-health` et plusieurs fonctions de support sont actives.
- Le collecteur santé est planifié toutes les 3 minutes environ. Les dernières exécutions consultées le 9 décembre étaient réussies.
- L'indexeur Subtensor utilise cinq points RPC et exige normalement un consensus d'au moins 2 fournisseurs pour les données sensibles.
- Le collecteur d'événements chaîne utilise également plusieurs RPC, avec un mécanisme de repli archive explicitement encadré.
- Supabase conserve les historiques de santé, les exécutions de collecte, les instantanés de marché et les instantanés de chaîne.
- Les instantanés de chaîne étaient récents au moment du contrôle (9 décembre, vers 12:31 UTC).

## Incident identifié : instantanés de marché incomplets

Le cron `taozoom-market-snapshots` appelle le collecteur toutes les 15 minutes aux minutes 12, 27, 42 et 57.

Or, dans `taozoom-snapshot-collector`, les trois jeux de données larges (métriques des subnets, pools et émissions) ne sont collectés que si :
- le corps demande `mode: full`, ou
- l'heure UTC est divisible par quatre **et** la minute UTC est inférieure à 3.

Le cron actuel ne déclenche jamais cette seconde condition. Les trois historiques larges sont donc restés bloqués depuis le 6 décembre, tandis que le prix TAO continuait à être collecté. Les exécutions Cron marquées « succeeded » confirment seulement l'envoi de la requête ; elles ne prouvent pas que les données ont été enregistrées.

**Correction prioritaire :** déclencher les instantanés larges selon l'âge réel du dernier instantané enregistré en base, et non selon une fenêtre horaire qui ne correspond pas au cron.

## Dépendance restante

Le collecteur d'instantanés récupère les données via deux domaines Vercel, puis les routes internes `/api/data`. Ce n'est pas une vraie indépendance : les deux chemins restent liés à la couche Vercel et au même fournisseur de données sous-jacent.

**Amélioration prévue :** conserver les routes Vercel comme premier chemin, puis ajouter un accès direct contrôlé au fournisseur public déjà utilisé par le proxy, avec validation de réponse, délai maximal, reprise limitée et conservation du dernier instantané valide. Un fournisseur différent ne sera ajouté que si son schéma est réellement compatible avec le jeu de données.

## Risques et limites à traiter

1. Un cron peut réussir à mettre une requête en file alors que l'Edge Function échoue ensuite. Il faut surveiller le résultat HTTP réel et l'état des données, pas seulement l'historique Cron.
2. Chaque jeu de données doit avoir son propre horodatage de dernière collecte et son propre état de fraîcheur.
3. Une valeur ancienne ne doit jamais être présentée comme une mesure actuelle. Le dernier instantané valide doit rester consultable avec son âge et son état.
4. Les collecteurs qui dépendent d'un fournisseur unique doivent avoir un repli explicite ou afficher clairement une indisponibilité.
5. Les exports de sauvegarde existants sont datés du 1er décembre et ne constituent pas une sauvegarde continue des données récentes.
6. Aucun test complet de restauration sur un nouveau projet Supabase n'a encore été démontré.

## Plan d'exécution

1. Audit de toutes les routes frontend, API, fonctions, crons et sources externes.
2. Corriger le collecteur de marché pour qu'il se répare lui-même à partir de la fraîcheur en base, puis réduire les dépendances directes du navigateur.
3. Normaliser les sources primaires et secondaires par type de donnée, sans mélanger des mesures non équivalentes.
4. Ajouter une surveillance par jeu de données : dernier succès, âge, fournisseur, erreurs et statut.
5. Mettre à jour l'inventaire de sauvegarde, exporter les tables essentielles et réaliser un test de restauration non destructif.

## Périmètre de vérification

Les contrôles ont porté sur la branche GitHub, les fonctions Edge actives, les migrations, les tables Supabase, les planifications Cron et les derniers enregistrements. Les pages du site n'ont pas été testées visuellement sur Android pendant cet audit. Aucun engagement de disponibilité 100 % n'est possible.
