# Revenue TaoZoom — note de statut documentaire

> **Statut : documentation historique à revalider.** Le texte initial de ce fichier décrit une implémentation et des sources observées sur la branche `smart-money-probe` en décembre 2026. Il ne doit pas être utilisé seul comme spécification de l'état courant.

La logique réellement exécutée se trouve dans `src/assets/js/12-tz-revenue.js` et dans les handlers API / fonctions Edge appelés par ce module. Pour reconstruire ou modifier Revenue :

1. Lire [DATA_SOURCES.md](DATA_SOURCES.md) pour la priorité TaoSwap et les fallbacks.
2. Inspecter le code courant de `src/assets/js/12-tz-revenue.js`, `src/api/data.js` et les fonctions Edge concernées.
3. Vérifier endpoint, paramètres, unités, fenêtre, pagination, couverture et cache pour chaque métrique.
4. Distinguer strictement chiffre d'affaires commercial déclaré, achats de pool, buybacks, burn, Gamma et émissions.
5. Ne jamais additionner des mesures qui se recoupent économiquement.
6. Préserver `null` lorsqu'une source est indisponible ou incomplète ; « non publié » n'est pas zéro.

## Règle de présentation

Les revenus commerciaux déclarés hors chaîne et les flux on-chain sont deux catégories différentes. Les émissions protocolaires, dividendes, variations du prix Alpha et transferts ordinaires ne sont pas automatiquement des revenus commerciaux.

## État de migration

Le code inspecté contient encore des appels Bittensor.ai pour certaines métriques Gamma / buyback et pour le répertoire. La matrice de migration est maintenant détaillée dans [REVENUE_MIGRATION_MATRIX.md](REVENUE_MIGRATION_MATRIX.md). Elle confirme que TaoSwap fournit déjà le répertoire complet `/v2/subnets/`, les parts Gamma, les événements Gamma par subnet, les trades filtrables par coldkey et les extrinsics filtrables par signer/call. L'agrégat Gamma réseau Bittensor.ai n'a pas d'équivalent direct en un seul appel TaoSwap ; il faut un collecteur paginé et partagé. Les achats Owner sont une équivalence forte via `/trades/`. Le buyback `add_stake_burn` reste à valider sur des exemples et nécessite d'autoriser `/v2/extrinsics/` dans la route proxy. Ne supprimer aucun fallback avant test de couverture et d'erreur.

---

## Archive de la spécification antérieure

Le texte détaillé ci-dessous est conservé comme trace des définitions utilisées lors du développement initial. Il doit être comparé au code courant avant réutilisation.

# Revenue TaoZoom

Dernière mise à jour : 13 décembre 2026  
Branche : smart-money-probe

## Objectif

Présenter, pour chaque subnet, deux mesures économiques séparées :
1. le chiffre d'affaires commercial hors blockchain publié par l'entreprise ;
2. les dépenses / achats observés sur la blockchain qui ramènent de la valeur vers le subnet.

Ces deux colonnes ne sont jamais additionnées. Elles peuvent se recouper économiquement : les achats Gamma peuvent déjà correspondre à des ventes commerciales déclarées, et les buybacks peuvent être financés par ce chiffre d'affaires.

## Hors blockchain — chiffre d'affaires commercial

Source : TaoPill, données visibles au 12 décembre 2026.

- Les montants sont le chiffre d'affaires de l'entreprise exploitant le subnet, déclaré via les dashboards publics des équipes.
- TaoPill présente le chiffre des 30 derniers jours sous forme annualisée : montant de la période × 365 / jours couverts.
- Les valeurs intégrées dans le snapshot courant sont : SN51 42,5 M$, SN4 9,8 M$, SN53 2,6 M$, SN41 843 k$, SN93 134 k$, SN33 89 k$.
- Les autres subnets restent visibles et affichent « Non publié » tant qu'une source publique datée n'est pas disponible.
- Ces chiffres sont déclaratifs et non audités. Le statut et la date de la source doivent rester visibles.
- Le total réseau n'est pas présenté comme complet puisque TaoPill ne couvre qu'une partie des subnets.

## Sur la blockchain — flux observés sur 30 jours

Sources :
- Bittensor.ai GET /subnets?include=buyback,meta.
- TaoSwap GET /v1/gamma/?netuid={netuid}&page_size=100&page={page}.

Trois composantes distinctes :
- Achats owner dans le pool : owner_pool_buys_30d_tao_rao, TAO brut dépensé par la clé froide owner pour acheter l'Alpha.
- Buybacks owner via burn : owner_buyback_burn_30d_tao_rao, TAO engagé dans les appels add_stake_burn signés par la clé froide owner.
- Gamma payé en TAO : somme des événements Gamma mint de la fenêtre dont tao_rao est connu et positif. Les émissions Gamma et les mints issus d'une mise en jeu ne sont pas ajoutés au montant payé en TAO.

Les trois postes sont distincts et détaillés. Le total on-chain n'est calculé que lorsque les deux mesures owner et la fenêtre Gamma sont entièrement disponibles. Un champ null, une fenêtre incomplète ou une erreur API ne deviennent jamais zéro. Chaque subnet est interrogé dans l'API Gamma, même si Gamma est désactivé au relevé. Un montant nul n'est retenu que si l'API confirme une page vide et une pagination terminée ; une erreur ou une pagination incomplète reste partielle.

Le total 30 jours est annualisé par × 365 / 30 pour faciliter la comparaison avec le rythme annualisé de TaoPill. La conversion USD utilise meta.tao_usd du snapshot Bittensor.ai. La valeur annualisée est un rythme calculé, pas un revenu annuel réalisé.

La couverture owner ne comprend que la clé owner identifiée par Bittensor.ai ; les autres wallets d'équipe ne sont pas présumés couverts.

## Périodes, cache et affichage

- Fenêtre comparable : 30 derniers jours.
- Affichage : montant observé sur 30 jours et rythme annualisé × 365 / 30.
- Deux graphiques séparés : chiffre d'affaires commercial déclaré et flux on-chain observés, classés par subnet.
- Tableau de tous les subnets courants, avec recherche et tri.
- Cache navigateur Gamma : 4 heures pour les réponses complètes ; 15 minutes pour les réponses incomplètes.
- Le proxy Vercel conserve le cache on-chain selon ses règles existantes.
- Les périodes 1 J, 7 J, 90 J et 1 AN ne sont pas proposées tant que les sources ne publient pas une couverture comparable pour ces fenêtres.

## Exclusions

Ne sont pas du chiffre d'affaires commercial et ne doivent pas apparaître dans les deux colonnes :
- émissions TAO ou Alpha ;
- part owner distribuée par le protocole ;
- dividendes validators ;
- variations du prix Alpha ;
- frais d'inscription ;
- achats automatiques du protocole ;
- mouvements ordinaires de trésorerie ;
- burns sans achat correspondant identifié.

## Tests attendus

- Répertoire complet, y compris les netuids supérieurs à 131.
- Source TaoPill clairement datée et non auditée.
- Tous les subnets visibles ; absence commerciale = « Non publié ».
- Achats pool owner, buybacks add_stake_burn et Gamma payé séparés.
- Null et couverture partielle préservés.
- Aucune addition entre le CA hors chaîne et les flux on-chain.
- Aucune période ou annualisation présentée comme une donnée réellement observée si elle ne l'est pas.
