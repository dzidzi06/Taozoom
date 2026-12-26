# Revenue — matrice de migration vers TaoSwap

État du code inspecté sur `rebuild/clean-foundation-2026-12-26`, consolidé avec la référence API TaoSwap consultée le 26 décembre 2026.

## Décision générale

TaoSwap doit être la source principale pour les mesures on-chain qu'il expose. Bittensor.ai reste temporairement actif pour les champs dont l'équivalence n'est pas encore implémentée et vérifiée. Le chiffre d'affaires commercial hors chaîne reste une source déclarative séparée : TaoSwap ne remplace pas TaoPill / les publications des équipes.

## Matrice par composante

| Composante affichée | Implémentation actuelle | Source TaoSwap candidate | Décision |
|---|---|---|---|
| Répertoire subnet / noms | `bittensor-ai/subnets?include=buyback,meta` | `GET /v2/subnets/` — liste complète non paginée, `id`, `name`, `owner`, `registered_at`, identité et Gamma | Migrer les métadonnées et le mapping owner après validation du filtre de cycle de vie / réenregistrement. Le module appelle déjà cette route TaoSwap pour les parts Gamma. |
| Prix TAO USD | `tao/price/latest` | Champ de contexte réseau TaoSwap si équivalent ; sinon source actuelle | Ne pas changer sans comparer timestamp, unité et couverture. |
| Parts d'émission Gamma par subnet cible | `taoswap/v2/subnets` | `results[].gamma_emission_shares[]` | Déjà TaoSwap. Conserver cette source. Ce champ décrit la part d'émission Alpha affectée aux Gamma d'autres subnets, pas un revenu commercial encaissé. |
| Gamma mint/spend sur 30 jours | `bittensor-ai/gamma?days=30` (agrégat réseau `totals` + `daily`) | `GET /v1/gamma/?netuid={id}&page_size=100&page={n}` | TaoSwap n'a pas d'endpoint global « tous les subnets » pour cette route. Il faut agréger les événements par subnet, paginer, filtrer les timestamps sur 30 jours et vérifier `pagination`. Migration possible en collecteur partagé, pas en 140 requêtes déclenchées par le navigateur. |
| Gamma réellement payé en TAO | L'ancienne spécification attend les mints payés en TAO | Dans `/v1/gamma/`, `kind=mint` porte `tao_rao`; `mint_with_stake` et `emission_mint` ne sont pas des paiements TAO | Somme uniquement des `kind=mint` réussis/confirmés avec `tao_rao` connu. Ne pas additionner les mints issus du staking, les émissions Gamma ou les dépenses de crédits. |
| Achats Alpha du coldkey Owner | `owner_pool_buys_30d_tao_rao` via Bittensor.ai | `GET /trades/` avec `coldkey`, `netuid`, `date_from`, `date_to`, `side=buy`, `operation=plain`, `success=true` | Équivalence forte : `tao_rao` est le TAO entré dans le pool, frais inclus. Obtenir le coldkey depuis `/v2/subnets/`. Clarifier l'attribution si le subnet a changé d'Owner pendant la fenêtre. |
| Buyback Owner via `add_stake_burn` | `owner_buyback_burn_30d_tao_rao` via Bittensor.ai | `GET /v2/extrinsics/` permet de filtrer `signer`, `call`, `module`, `netuid`, `from_block`, `to_block`, `success` | Candidat probable, mais la route n'est pas encore autorisée dans `src/api/data.js`. Valider le nom exact du call, les paramètres normalisés, l'unité de `amount_rao` et les appels batch/proxy sur des exemples vérifiés avant de migrer. |
| CA commercial hors chaîne | Données déclaratives TaoPill / équipes | Pas d'équivalent on-chain TaoSwap | Conserver séparément, avec date et source. Ne pas déduire le chiffre d'affaires depuis Gamma, burn, émission ou volume de pool. |

## Sémantique Gamma à respecter

Référence : [TaoSwap — GET /v1/gamma/](https://docs.taoswap.org/developers/endpoints/operations/v1_gamma_list/).

- La route retourne les événements Gamma d'un subnet, d'un coldkey, d'un hotkey ou d'un service ; sans filtre, elle ne sert pas tout le réseau.
- Les lignes sont triées par bloc et événement, les plus récentes d'abord.
- `kind=mint` : Alpha achetée avec le solde TAO du coldkey et brûlée ; `tao_rao` est le TAO réellement dépensé.
- `kind=mint_with_stake` : Alpha issue du staking ; ne pas compter comme TAO payé pour Gamma.
- `kind=emission_mint` : Gamma crédité par une part d'émission ; ne pas compter comme vente payée par le client.
- `kind=spend` : Gamma dépensé dans un service ; ce n'est pas un paiement TAO de création.
- `gamma` est exprimé en unités de 10⁻⁹ Gamma ; `tao_rao` et `value_rao` sont en rao.
- Pagination : `page_size` maximal 100 ; lire `total_count`, `reachable_count`, `total_pages` et `has_next`. Une couverture tronquée ou incomplète doit rester partielle.
- Limite documentée : 300 requêtes/minute/IP. Le collecteur doit être mutualisé, cadencé et respecter `Retry-After`.

Référence : [TaoSwap — GET /trades/](https://docs.taoswap.org/developers/endpoints/operations/trades_list/).

- `date_from` est inclusif et `date_to` exclusif.
- `side=buy` correspond au TAO entrant dans le pool.
- `operation=plain` exclut les legs enveloppés de swap/move/transfer.
- `success=true` exclut les extrinsics échoués.
- `tao_rao` est le TAO payé dans le pool, frais inclus.
- Pagination par `next_before` si la profondeur de page est dépassée.

Référence : [TaoSwap — GET /v2/extrinsics/](https://docs.taoswap.org/developers/endpoints/operations/v2_extrinsics_list/).

- `signer` permet d'isoler le coldkey signataire.
- `module` et `call` permettent de filtrer le call.
- `success=true` filtre les extrinsics réussis.
- Pour un `netuid`, les calls fréquents exigent un bloc ou une fenêtre de blocs ; la fenêtre sans compte ne doit pas dépasser 30 jours.
- `amount_rao` est exprimé en TAO pour les calls génériques, mais la sémantique exacte du call burn doit être validée sur des exemples réels avant de remplacer la donnée existante.

## Architecture de migration recommandée

1. Collecteur unique planifié ; aucun chargement de page ne déclenche des scans Gamma complets.
2. Réutiliser le snapshot unique `/v2/subnets/` pour `id`, `name`, `owner`, cycle de vie et parts Gamma.
3. Traiter les subnets par lots avec concurrence faible, cache partagé et reprise par curseur.
4. Persister pour chaque fenêtre : résultat, nombre de pages, lignes attendues/lues, première et dernière date, statut complet/partiel, source, bloc et heure de collecte.
5. Pour les événements Gamma, arrêter la pagination uniquement lorsque la fenêtre de 30 jours est dépassée ; si l'API est tronquée avant cette limite, marquer la fenêtre incomplète.
6. Pour les achats Owner, grouper les trades par coldkey et subnet et tenir compte des changements d'Owner pendant la fenêtre.
7. Pour les buybacks, comparer les extrinsics TaoSwap aux événements déjà indexés et vérifier les montants avant de supprimer le fallback Bittensor.ai.
8. Ne publier un total que si toutes les composantes annoncées sont complètes. Ne pas transformer une erreur, une page manquante ou un champ null en zéro.
9. Garder les montants hors chaîne, Gamma payé, achats pool Owner et buybacks dans des colonnes distinctes ; ne pas les additionner sans règle comptable explicite.

## Blocage actuel

Le module Revenue actuel fait encore les appels Bittensor.ai listés ci-dessus. Il lit déjà `taoswap/v2/subnets` pour le classement des parts Gamma, mais continue d'utiliser le répertoire Bittensor.ai pour l'identité et le snapshot de Gamma réseau. Aucun appel de migration ni suppression de fallback n'a été effectué dans cette étape.
