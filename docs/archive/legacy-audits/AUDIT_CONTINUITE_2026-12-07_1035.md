# TaoZoom — contrôle de continuité du 7 décembre 2026 à 10:35 CET

## Résultat du contrôle

**Statut : amélioration confirmée, disponibilité 24/7 toujours non certifiée.**

Fenêtre de journaux examinée : 07:45–09:35 UTC. Les fonctions suivies n'ont retourné que des réponses HTTP 200 dans cette fenêtre :

| Fonction | Version | Appels HTTP 200 | Durée moyenne | Maximum |
|---|---:|---:|---:|---:|
| Chain Decoder | v9 | 55 | 5,43 s | 10,12 s |
| Chain Events | v14 | 34 | 25,94 s | 111,48 s |
| Chain Indexer | v17 | 8 | 44,73 s | 73,09 s |
| Collector | v105 | 36 | 4,98 s | 6,67 s |
| Snapshot Collector | v5 | 7 | 0,95 s | 1,35 s |
| Surface Health | v2 | 7 | 3,62 s | 7,53 s |

Aucun HTTP 500/502/546 n'apparaît pour ces fonctions dans la fenêtre agrégée contrôlée. Le temps maximal de Chain Events (111,48 s) reste néanmoins élevé et doit être surveillé.

## Données confirmées

- Le dataset global `dynamic_info` contient 135 lignes et a été rafraîchi le 7 décembre à 09:01:02 UTC, bloc 9 669 151. Le rafraîchissement attendu après le précédent audit a donc bien eu lieu.
- Les snapshots Alpha, émissions, TAO/USD, Root Basket et poids d'émission ont de nouvelles captures jusqu'à 09:31 UTC, bloc 9 669 301.
- La table Santé couvre 134 subnets et 1 205 lignes.
- Les indicateurs `api` et `burn` ont 134/134 lignes observées dans les 8 dernières heures.
- Les indicateurs tournants `emission_split`, `github`, `lock`, `miners`, `owner_economics` et `x` ont chacun 47/134 lignes observées dans les 8 dernières heures (56/134 dans les 14 heures). La rotation complète n'est donc pas encore démontrée.
- L'indicateur `owner` compte 133 lignes, dont 3 rafraîchies dans les 8 dernières heures. Le rafraîchissement quotidien par subnet reste la règle prévue; il faut contrôler son achèvement sur un cycle complet.

## Point de vigilance : retard des événements historiques

À 09:33:11 UTC, le dernier snapshot `chain_events` atteint le bloc 9 667 068, alors que les snapshots de l'indexeur atteignent le bloc 9 669 301. Le retard constaté est d'environ 2 233 blocs. Le flux continue de répondre HTTP 200, mais le rattrapage historique n'est pas terminé.

Les derniers événements montrent un mélange de confiance `2-of-4` et `single-archive-fallback`. Les événements issus d'une seule archive sont explicitement étiquetés comme confiance dégradée; ils ne doivent pas être présentés comme un consensus normal. Continuer à surveiller le retard et la proportion de blocs en fallback.

## Décision

1. Conserver les versions actives Chain Events v14, Chain Decoder v9, Chain Indexer v17 et Collector v105 : les cycles observés sont stables en HTTP.
2. Ne pas augmenter la cadence ni la taille des lots tant que les durées élevées de Chain Events et le retard historique ne sont pas résolus.
3. Ne pas certifier la rotation Santé complète avant d'avoir observé les 134 subnets sur chacun des indicateurs tournants.
4. Ne pas annoncer une disponibilité 24/7 garantie : ce contrôle couvre une fenêtre d'environ 1 h 50 et ne remplace ni un test de restauration ni un test de panne Supabase.
5. Aucun déploiement Vercel n'est requis pour ces vérifications backend; aucune modification de l'interface publique n'a été effectuée.

## Référence

Contrôle exécuté sur le projet Supabase de TaoZoom et la branche GitHub `health-candidate`, après le commit `a2eb97705a9de8e9ac1cc4b3eaac943f3d341f2e`.
