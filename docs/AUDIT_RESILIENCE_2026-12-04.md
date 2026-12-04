# TaoZoom — audit technique et plans de continuité

Date de l'audit : 4 décembre 2026  
Branche auditée : `health-candidate`  
Dernier déploiement Preview contrôlé : `dpl_74n4pzpvCsk6NGKZqN3DmgxX857N`  
Production : laissée inchangée.

## 1. Résumé de l'état constaté

### Services et collecte
- Supabase `pathzbfbsgztwgdhkvxp` : `ACTIVE_HEALTHY`.
- 6 Edge Functions listées comme actives : `taozoom-collector` v100, `taozoom-surface-health` v1, `taozoom-taoswap-proxy` v1, `taozoom-bittensor-diagnostic` v2, `taozoom-health` v7 et `taozoom-owner-events` v9.
- Cron actif : collecteur toutes les 2 minutes ; contrôle des interfaces toutes les 15 minutes.
- Table Santé : 1 188 mesures, 132 subnets × 9 indicateurs. Dernières vérifications observées autour de 08:44 UTC.
- Sur les 24 dernières heures interrogées : 502 exécutions réussies, 331 partielles et 5 échouées. Les exécutions récentes contrôlées étaient réussies.
- Les erreurs partielles observées comprennent des HTTP 429 sur le RPC Finney, des réponses GitHub 404, des données de verrouillage SCALE incohérentes et des snapshots qui ne correspondent pas au même bloc. Les valeurs non vérifiables doivent rester inconnues, jamais devenir zéro.

### Tests HTTP sur la Preview
Les routes suivantes ont répondu HTTP 200 pendant le contrôle :
- `/api/health` et `/api/health?netuid=1`
- `/api/data?path=/subnets/latest`
- `/api/data?path=/subnet-pools/latest`
- `/api/data?path=/subnet-emissions/latest`
- `/api/data?path=bittensor-ai/subnets`
- `/api/data?path=bittensor-ai/subnets/1/funds`
- `/api/data?path=taoswap/network-metrics`

### Écarts à corriger avant promotion
1. Sur la Preview auditée, `/api/economics?netuid=1` répond HTTP 404 alors que le détail subnet appelle cette route. La fiche économique n'est donc pas validée sur cette branche.
2. La production actuelle est une version antérieure : ses routes proxy Bittensor.ai et TaoSwap répondent 404. Les trois variables Vercel `BITTENSOR_AI_API_KEY*` consultées sont configurées pour Preview uniquement ; aucune variable de production n'était visible dans ce projet. Ne pas promouvoir la branche avant de remettre ces routes et secrets en place.
3. L'endpoint économique de production répond, mais son payload annonçait une mise à jour au 25 octobre 2026 : réponse HTTP 200 ne signifie donc pas données fraîches.
4. Le proxy Bittensor.ai ne passe à la clé suivante que sur HTTP 429. Les réponses 401/403, 5xx et les timeouts ne déclenchent pas actuellement la même rotation.
5. Le cache Root Basket côté navigateur est conservé 4 heures et le proxy funds utilise un cache CDN de 4 heures avec 30 minutes de stale-while-revalidate. Il manque un snapshot central persistant dans Supabase pour restaurer les positions sur un nouvel appareil ou après perte du cache navigateur.
6. Les sauvegardes JSON documentées sont des instantanés au 1er décembre, pas une réplication continue. Les secrets, le contenu Storage et l'état complet du collecteur ne sont pas inclus.
7. Le workflow GitHub a échoué sur un test de classification : un dénominateur owner nul était classé rouge au lieu d'inconnu. La correction source a passé le contrôle CI (commit `9886ba679e6c9de22b05fee77d55bdb349f1aa36`). La fonction Supabase active v100 contient encore l'ancienne logique ; la correction n'a pas été déployée sur Supabase dans le cadre de cet audit. Le comportement en production du collecteur reste donc à corriger.

## 2. Plan A — fonctionnement normal

- Conserver les fournisseurs actuels derrière des adaptateurs serveur distincts : TAO Public Data API, Bittensor.ai, TaoSwap, Metagraph.sh, GitHub et RPC Subtensor.
- Chaque donnée doit porter sa source, son bloc ou horodatage et son état de fraîcheur.
- Un échec fournisseur ne doit jamais être converti en zéro ni en statut vert.
- Garder les quotas et appels côté serveur ; le navigateur ne doit pas multiplier les appels directs aux fournisseurs.
- Surveiller les codes HTTP, les délais, les taux de réponses partielles, la fraîcheur des tables et le dernier succès des Cron.

## 3. Plan B — continuité sans changement de fournisseur majeur

Objectif : maintenir les pages utiles pendant une panne ou une restriction temporaire.

1. **Rotation des clés Bittensor.ai** : essayer les trois clés disponibles en cas de 401, 403 ou 429, puis sur erreurs transitoires 5xx/timeouts avec limites strictes. Ne pas boucler sur une clé rejetée ; mémoriser temporairement les clés en cooldown.
2. **Circuit breaker par fournisseur** : après plusieurs échecs, suspendre les appels pendant une fenêtre définie, respecter `Retry-After`, puis faire une seule requête de test avant réouverture.
3. **Snapshot serveur durable** : stocker dans Supabase les derniers payloads normalisés (notamment les 131 positions Root Basket, pools, prix, émissions et métriques horaires) avec `source`, `block`, `observed_at`, `saved_at` et `freshness`. Mettre à jour uniquement après validation.
4. **Mode dégradé explicite** : servir le dernier snapshot validé ; afficher son âge et « données périmées » après seuil. Ne jamais présenter le cache comme du live.
5. **Reprise contrôlée** : file de rattrapage progressive après retour du fournisseur, sans lancer 131 requêtes simultanées.
6. **RPC de secours** : préparer au moins un second endpoint Subtensor indépendant du RPC Finney actuel. Avant d'accepter sa réponse, vérifier le réseau, le numéro de bloc et la cohérence des valeurs avec le dernier bloc commun.
7. **TaoSwap / TAO Public Data API** : si indisponibles, garder les derniers snapshots et les historiques déjà collectés ; ne pas substituer des valeurs estimées sans les marquer comme telles.

Le Plan B ne rend pas les données nouvelles si tous les fournisseurs sont en panne : il protège la disponibilité de l'interface et conserve la dernière mesure fiable.

## 4. Plan C — indépendance progressive des fournisseurs

Objectif : ne plus dépendre d'une seule API commerciale ou publique pour les mesures essentielles.

1. Développer un collecteur indépendant Subtensor, alimenté par plusieurs RPC publics/tiers interchangeables, avec validation du bloc et reprise depuis un curseur.
2. Indexer et stocker dans Supabase les événements et snapshots nécessaires : réserves des pools, prix Alpha, émissions, mouvements, positions Root, soldes owner, auto-lock/decaying lock et burns vérifiables.
3. Calculer les indicateurs à partir des données on-chain au même bloc ; conserver les formules et versions de calcul pour auditabilité.
4. Construire notre propre historique horaire/journalier pour les graphiques. Un RPC courant seul ne remplace pas l'historique déjà perdu ou non indexé.
5. Garder les fournisseurs externes uniquement pour les métadonnées et signaux difficiles à reconstruire (logos, liens officiels, disponibilité des interfaces), avec cache et date de vérification.
6. Prévoir un nœud archive ou un fournisseur RPC avec historique si les besoins de lecture historique dépassent les limites des RPC publics. Toute dépense d'hébergement ou de fournisseur payant doit être approuvée avant mise en place.

## 5. Ordre de mise en œuvre recommandé

- **Priorité 0 — avant promotion** : corriger la route Economics de la Preview, revalider toutes les routes réellement appelées par le frontend, corriger la configuration des variables de production, faire repasser le workflow CI.
- **Priorité 1 — Plan B** : rotation multi-erreurs, cooldown/circuit breaker, snapshots persistants Supabase, indicateurs de fraîcheur et procédure de reprise.
- **Priorité 2 — Plan C** : second RPC, collecteur chain-level indépendant, historique autonome et procédure de restauration testée.
- **Test de bascule** : simuler 429, 403, timeout et panne totale pour chaque fournisseur ; vérifier que le site reste lisible, que les chiffres périmés sont signalés et qu'aucune donnée inconnue ne devient zéro.

## 6. Règle de sécurité

Aucun déploiement en production, remplacement de fournisseur ou abonnement payant ne doit être effectué avant validation en Preview et autorisation explicite. Les secrets restent dans Vercel/Supabase Vault et ne doivent jamais être copiés dans GitHub.
