# TaoZoom — catalogue des sources de données

Dernière inspection du code : 26 décembre 2026. Branche `rebuild/clean-foundation-2026-12-26`.

## Principe de priorité

**TaoSwap est la source principale pour toute donnée qu'il expose avec une définition équivalente et une couverture suffisante.** Une source n'est équivalente que si le champ, l'unité, le périmètre, la période, le bloc de référence et la fraîcheur sont comparables.

Bittensor.ai est conservé comme secours contrôlé ou pour des données que TaoSwap ne fournit pas. Il ne faut pas faire deux appels fournisseurs pour la même donnée à chaque chargement. Utiliser un snapshot commun et ne déclencher le fallback qu'en cas de donnée absente, invalide ou trop ancienne.

## Matrice des sources

| Domaine | Source principale attendue | Secours / complément | Notes d'implémentation |
|---|---|---|---|
| Prix Alpha, pools, liquidité, trades et historique de marché | TaoSwap | Snapshots Supabase ; Bittensor.ai uniquement si aucun champ équivalent exploitable | Les routes sont proxifiées via `src/api/data.js`; vérifier allowlist, pagination et cache |
| Métriques réseau TaoSwap | TaoSwap | Cache Supabase / proxy Edge | Le frontend Metric appelle le proxy de données TaoSwap |
| Burn subnet | Événements on-chain indexés via TaoSwap / Subtensor | RPC et snapshots chain contrôlés | Compter les événements confirmés et dédupliqués, pas déduire un burn d'une variation de supply |
| Conviction subnet / King | TaoSwap conviction | Donnée vérifiée de secours si TaoSwap est absent ou incohérent | Les champs King et subnet-wide ont des unités et significations distinctes |
| Verrouillage du coldkey Owner | Positions Owner alignées au même bloc + données de lock Owner vérifiées | Bittensor.ai positions / locks si TaoSwap ne fournit pas la donnée Owner spécifique | Ne jamais utiliser un lock global subnet pour calculer le ratio du coldkey Owner |
| Root Basket | Données holders/validators Root et agrégats TaoSwap lorsque disponibles | Snapshots chain multi-RPC et cache Supabase | Exiger une capture complète, récente et un nombre de fournisseurs suffisant |
| Mineurs et validateurs | Neurons / rewards on-chain et données TaoSwap lorsqu'équivalentes | Snapshots Subtensor / RPC | Distinguer rôle du neuron, stake, incentive, dividends et récompenses effectivement versées |
| Réalisations et annonces | TAO Daily, recherche par subnet | Aucun remplacement automatique sans source publique comparable | Déduplication des URLs, fenêtre 90 jours pour le score, conserver les liens de preuve |
| Activité GitHub | API GitHub sur le dépôt officiel identifié | Vérification des registres officiels Bittensor | Les commits sont mesurés sur 30 jours |
| Présence sociale | Flux (remplacement de X dans le produit) | Registres officiels et cache | Ne pas réintroduire l'ancien suivi X sans décision explicite |
| Site officiel / API | URL officielle identifiée et sondes publiques | Répertoires officiels Bittensor | Absence confirmée seulement après 30 jours et vérifications multiples |
| Revenue | Source commerciale déclarée documentée séparément ; flux on-chain TaoSwap quand les événements le permettent | Bittensor.ai pour les champs complémentaires non disponibles ailleurs | Ne jamais assimiler émissions ou flux de tokens au chiffre d'affaires commercial |

## État de migration à ne pas masquer

L'objectif de priorité TaoSwap ne signifie pas que tous les appels Bittensor.ai ont déjà été retirés. L'inspection du code de la branche de référence a notamment retrouvé dans `src/assets/js/12-tz-revenue.js` des appels vers les routes `bittensor-ai/gamma` et `bittensor-ai/subnets?include=buyback,meta`. Ces appels doivent faire l'objet d'un audit champ par champ avant d'être remplacés : identifier le champ TaoSwap équivalent, confirmer unités et couverture, tester le fallback, puis supprimer l'appel redondant.

Ne pas annoncer « 100 % TaoSwap » tant que l'inventaire des appels front-end, API Vercel, Edge Functions et Cron n'a pas été vérifié.

## Règles de données

1. **Unité explicite** : TAO, rao, Alpha, Alpha rao, USD, pourcentage, nombre d'événements.
2. **Bloc cohérent** : les positions Owner et le total supply utilisés dans un ratio doivent être alignés sur le même bloc.
3. **Périmètre cohérent** : subnet entier ≠ King/hotkey ≠ coldkey Owner.
4. **Pagination complète** : un résultat partiel ne doit pas être publié comme total.
5. **Horodatage** : conserver `observed_at`, `verified_at`, `as_of_block` et le fournisseur lorsque disponibles.
6. **Statuts distincts** : `fresh`, `aging`, `stale`, `unknown`, erreur, absence confirmée.
7. **Zéro explicite** : un zéro n'est valable que si la collecte est complète et prouve l'absence.
8. **Dégradation** : afficher une donnée ancienne comme ancienne, jamais comme temps réel.
9. **Fallback** : enregistrer le fournisseur réel et la raison du fallback.
10. **Cache** : mutualiser les réponses et éviter qu'une ouverture de fiche déclenche une nouvelle collecte globale.

## Cache et charge

- La rotation du collecteur santé est conçue autour d'un subnet par cycle d'environ trois minutes ; le cycle complet peut prendre plusieurs heures.
- Un cache d'environ huit heures a été retenu pour les données dont la collecte complète prend environ 7 h 30.
- Les fenêtres et TTL doivent rester propres à chaque dataset : historique, événements, données marché, actualités et identité n'ont pas la même cadence.
- Le cache navigateur ne remplace pas le cache serveur ou Supabase.
- Les erreurs ne doivent pas être conservées comme valeurs valides.
- Toute modification du TTL doit être évaluée en coût fournisseur, egress Supabase, Disk IO et temps de fraîcheur.

## Revenue : endpoints TaoSwap à utiliser

- Répertoire, coldkey Owner et parts Gamma : `GET /v2/subnets/` (liste complète non paginée).
- Parts Gamma par cible : `results[].gamma_emission_shares`.
- Gamma mint/spend : `GET /v1/gamma/?netuid=...`, pages de 100 lignes ; il n'existe pas d'agrégat réseau global sur cette route.
- Achats Owner : `GET /trades/` filtré par coldkey, netuid, dates, buy, plain et succès.
- Buyback Owner : candidat `GET /v2/extrinsics/` filtré par signer, module/call, netuid, plage de blocs et succès ; route encore absente de l'allowlist Vercel et sémantique à valider.
- Voir [REVENUE_MIGRATION_MATRIX.md](REVENUE_MIGRATION_MATRIX.md) avant toute bascule.

## TaoSwap : sémantique de conviction

- `total_locked`, `total_locked_perpetual`, `total_locked_decaying` : montants Alpha à l'échelle du subnet.
- `king_locked`, `king_locked_perpetual`, `king_locked_decaying` : montants Alpha du King/hotkey.
- `total_locked_pct_supply` : part de l'offre subnet verrouillée.
- `owner_conviction_pct` : part du King dans la conviction totale, malgré le nom du champ.
- `owner_conviction_pct_supply` : conviction du King rapportée à l'offre totale.
- `king_is_owner` : indique si le coldkey du King correspond au coldkey Owner.
- `king_conviction` et `total_conviction` sont exprimés en Rao de conviction ; `total_conviction_alpha` est déjà en Alpha.

Ne jamais présenter `owner_conviction_pct` comme le pourcentage d'offre détenu par l'Owner, ni comme le pourcentage de ses propres Alpha verrouillés.

## Fichiers d'implémentation à auditer

- `src/api/data.js` : proxy et allowlist des fournisseurs.
- `src/api/health.js`, `src/api/health-fast.js` : registre santé.
- `src/api/root-basket.js`, `src/api/root-basket-history.js` : Root Basket.
- `src/api/taodaily.js` : actualités et réalisations.
- `src/assets/js/10-taoswap-metrics.js` : métriques TaoSwap.
- `src/assets/js/12-tz-revenue.js` : Revenue et appels multi-sources.
- `src/assets/js/21-tz-realizations-dashboard.js` : fiche Réalisations.
- `supabase/functions/taozoom-collector/` : collecte santé et sources externes.
- `supabase/functions/taozoom-taoswap-proxy/` : proxy TaoSwap limité aux routes autorisées.
