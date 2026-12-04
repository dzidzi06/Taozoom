# Module Revenue — TaoZoom

Dernière mise à jour : 4 décembre 2026  
Branche de référence : `health-candidate`

## Objectif

Présenter, subnet par subnet, les éléments économiques observables sans confondre émissions, revenus de l'équipe, achats de tokens, dividendes et flux des pools. Une donnée absente ou insuffisamment couverte reste indisponible : elle n'est jamais remplacée par zéro.

## Périodes proposées dans l'interface

- **1 J** : dernier jour UTC clôturé disponible. Ce n'est pas une fenêtre glissante de 24 heures.
- **7 J**, **30 J**, **90 J** et **1 AN** : agrégation des journées UTC clôturées correspondantes.
- La source historique Bittensor.ai expose au maximum 367 jours. L'interface limite donc l'historique à un an.
- Si le nombre de jours ou les champs nécessaires sont incomplets, la valeur de la période est affichée comme indisponible plutôt que comme somme partielle.

## Données et définitions

| Indicateur | Définition / source | Limite connue |
|---|---|---|
| Owner cut | Composante d'émission attribuée à l'owner, en Alpha et en TAO spot | Ce n'est pas le chiffre d'affaires commercial de l'équipe |
| Dividendes validators | Dividendes attribués aux validators, distincts de l'owner cut | Ne pas additionner à l'owner cut pour présenter un revenu d'entreprise |
| TAO recyclé par inscriptions | TAO recyclé lors des inscriptions de neurons | Recyclage réseau, pas revenu récurrent de l'équipe |
| Owner pool buys | Achats bruts de l'owner via le pool | Disponible uniquement sur la fenêtre 30 jours exposée par le répertoire |
| Owner buyback burn | Buybacks owner identifiés via burn / add-stake-burn | Disponible uniquement sur 30 jours dans la source utilisée |
| Miner incentives | Émissions vers miners issues du répertoire subnet | Couverture limitée aux périodes 1, 7 et 30 jours |
| Flux net des pools | Flux net TAO du pool issus du répertoire | Couverture limitée aux fenêtres 7 et 30 jours |
| CA hors chaîne | Revenus commerciaux externes au protocole | Non publié par les sources intégrées |
| Achats organiques / ventes miners et validators | Ventilation des acteurs | Non ventilée par la source agrégée actuelle |

## Architecture technique

- Interface : `src/index.html`.
- Logique d'agrégation et d'affichage : `src/assets/js/12-tz-revenue.js`.
- Proxy serveur : `src/api/data.js`, route autorisée `/subnets/{netuid}/revenue`.
- Paramètres autorisés : `from_day` et `to_day`, au format date validé.
- Historique quotidien récupéré par subnet, puis agrégé localement selon la période sélectionnée.
- Concurrence des chargements limitée à cinq requêtes simultanées.
- Cache navigateur : clé `tz-revenue-history-v2`, durée de vie de quatre heures.
- Cache CDN de la route revenue : `s-maxage=14400`, avec `stale-while-revalidate=1800`.
- Les clés API restent côté serveur ; aucune clé réelle ne doit être ajoutée au dépôt.

## Contrôles de qualité

- Les fenêtres incomplètes ne sont pas présentées comme des totaux complets.
- Les champs null ne sont pas assimilés à zéro.
- Les catégories économiques restent séparées pour éviter les doubles comptes.
- L'interface indique la couverture disponible par subnet et la provenance des valeurs.
- Le code JavaScript du module a passé un contrôle de syntaxe lors de son intégration.
- Un déploiement Preview confirme la construction de l'application, mais ne remplace pas un test de bout en bout des réponses API sur appareil.

## Sources de données

- Endpoint historique : `GET /subnets/{netuid}/revenue` sur l'API Bittensor.ai.
- Répertoire subnet : `/subnets` sur l'API Bittensor.ai.
- Références de comparaison consultées : Taopill Revenue Index et Bittensor Revenue Index.

## Suite de travail

1. Vérifier en Preview la réponse réelle de chaque période sur plusieurs subnets, dont des subnets avec historique incomplet.
2. Confirmer les compteurs de couverture et les états d'erreur sur mobile.
3. Ajouter une provenance détaillée par champ (source, date du dernier jour disponible, nombre de jours reçus).
4. Étudier une source indépendante pour les revenus hors chaîne, sans inventer ni extrapoler les chiffres.
5. Conserver la séparation entre owner cut, dividendes validators, buybacks, recyclage et revenus commerciaux.

## État de publication

Ces changements sont conservés sur `health-candidate`. La branche `main` et le déploiement Production ne sont pas modifiés dans le cadre de ce travail.
