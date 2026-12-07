# TaoZoom — contrôle de continuité du 7 décembre 2026 (11:12 UTC)

Branche contrôlée : `health-candidate`  
Commit de départ : `3f03b6ebea69796f408710d22e5fee5dd4d6631c`  
Projet Supabase : `pathzbfbsgztwgdhkvxp`

## Résultats vérifiés

### Collecte et indexation de la chaîne
- Chain Events v15 : dernière exécution observée à 11:12 UTC, HTTP 200, 60/60 blocs enregistrés, curseur jusqu'au bloc 9 669 108, aucune erreur déclarée.
- Les quatre têtes RPC étaient joignables lors des six dernières exécutions contrôlées (10:57 à 11:12 UTC).
- Chain Decoder v9 : exécution à 11:13 UTC, HTTP 200, 40 blocs décodés, 871 événements pertinents, aucune erreur déclarée.
- Chain Indexer v17 : dernière exécution observée à 11:01 UTC, HTTP 200. Les instantanés comprennent 135 prix Alpha, le prix TAO/USD, l'émission de blocs, les poids d'émission et les données Root Basket.
- Sur les deux dernières heures, 2 460 blocs chain_events ont été enregistrés : 1 475 avec quorum d'au moins deux sources et 985 avec la confiance dégradée `single-archive-fallback`. Cette dernière catégorie représente environ 40 % des blocs de la fenêtre et ne doit pas être présentée comme une validation multi-source.
- Au dernier point contrôlé, la tête finalisée de quorum était 9 669 806 contre un curseur à 9 669 108, soit environ 698 blocs de retard. Le retard diminuait, mais le rattrapage complet n'est pas encore confirmé.

### Santé des subnets
- Indicateur API : 134/134 subnets actualisés dans les 8 heures.
- Burn : 134/134 actualisés dans les 8 heures.
- Indicateurs en rotation (emission_split, GitHub, lock, miners, owner_economics, X) : 80/134 actualisés dans les 8 heures et 88/134 dans les 14 heures. Il reste 46 subnets au-delà de 14 heures : rotation incomplète à ce contrôle.
- Owner : 4/133 actualisés dans les 8 heures. Ce signal suit une fréquence quotidienne prévue et doit être évalué séparément des indicateurs en rotation.
- Surface Health : exécution à 11:09 UTC, HTTP 200, 134 subnets actualisés, zéro erreur.
- Collector : exécution à 11:11 UTC, HTTP 200, subnet 38, sept enregistrements sauvegardés.

### Root Basket et instantanés de marché
- Données Root Basket courantes : dernière capture à 11:01 UTC.
- Historique Root Basket : dernière capture à 08:01 UTC. La prochaine capture planifiée est attendue à 12:01 UTC ; elle n'était pas encore due au moment de ce contrôle (11:12 UTC).
- Les captures marché et le réchauffement du cache observés dans la fenêtre contrôlée ont répondu HTTP 200.

### Erreurs et ressources
- Les réponses HTTP récentes consultées pour Chain Events, Chain Decoder, Collector et Surface Health étaient en succès.
- Les logs applicatifs contrôlés ne montrent pas de nouvelle erreur fatale sur les versions actives. Les avertissements du décodeur concernant des extensions signées inconnues restent présents ; ils sont consignés comme avertissements, pas comme échecs de décodage.
- Les statuts « succeeded » de pg_cron indiquent que les requêtes ont été mises en file ; la réussite réelle a été vérifiée séparément via les réponses HTTP de pg_net.

## Points restant ouverts
1. Achever et vérifier un cycle complet de fraîcheur pour les six indicateurs en rotation sur les 134 subnets.
2. Confirmer la capture Root Basket de 12:01 UTC.
3. Réduire la part de données historiques reposant sur une source d'archive unique. Taoswap publie un endpoint « Kusanagi Archive » comme candidat, mais il n'a pas été testé par TaoZoom ; il n'est donc pas ajouté aux fournisseurs actifs.
4. Confirmer plusieurs heures supplémentaires de stabilité et la résorption du retard avant toute affirmation de disponibilité 24 h/24.

## Conclusion
La collecte en direct et le décodage progressent correctement sur les dernières exécutions vérifiées. La fraîcheur des indicateurs en rotation reste incomplète et une part importante de l'historique repose encore sur une source unique. La disponibilité 24 h/24 n'est donc pas certifiée à ce stade.

Aucun déploiement Vercel n'est requis pour ce contrôle : les changements suivis ici concernent les fonctions et la base Supabase. Aucun achat ni changement de forfait n'a été effectué.
