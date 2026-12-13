# Module Revenue — TaoZoom

Dernière mise à jour : 13 décembre 2026  
Branche de travail : `smart-money-probe`

## Objectif

Présenter, subnet par subnet, les éléments économiques observables sans confondre émissions, revenus de l'équipe, achats de tokens, dividendes et flux des pools. Une donnée absente ou insuffisamment couverte reste indisponible : elle n'est jamais remplacée par zéro.

## Périodes et graphiques en place

- **1 J**, **7 J**, **30 J**, **90 J**, **1 AN** : séries quotidiennes sur les journées UTC clôturées. 1 J désigne le dernier jour clôturé, pas une fenêtre glissante.
- Le dashboard charge l'historique sur 365 jours pour le subnet sélectionné, puis filtre localement la période. Changer de période ne déclenche pas un nouvel appel API.
- Un seul appel historique est effectué lors du choix d'un subnet, puis le résultat est conservé 4 heures dans le cache navigateur. Le cache est invalidé après le changement de journée UTC.
- Les graphiques distinguent : quantité Alpha attribuée à l’owner, valorisation spot de cette part en TAO, dividendes validators en TAO spot, TAO recyclé par inscriptions, émissions participants en Alpha et prix Alpha de clôture en TAO.
- Le total d'une série n'est consolidé que si chaque journée attendue et chaque valeur requise sont disponibles. Les jours ou champs nuls restent des lacunes, jamais des zéros.
- La couverture est comparée à la durée de vie du subnet (life_first_day) afin de ne pas pénaliser les subnets plus récents.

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
- Logique de sélection, de cache, de contrôle de couverture et de graphiques : `src/assets/js/12-tz-revenue.js`.
- Proxy serveur : `src/api/data.js`, route autorisée `/subnets/{netuid}/revenue`.
- Paramètres : `from_day` et `to_day`, au format date validé.
- Le navigateur récupère 365 journées pour un seul subnet sélectionné ; les périodes sont calculées localement.
- Cache navigateur par netuid : `tz-revenue-daily-v1:{netuid}`, durée de 4 heures et invalidation au changement de journée UTC.
- Le proxy conserve le cache CDN de 4 heures sur l'historique Revenue.
- Aucun scan Gamma global n'est lancé par le nouveau module Revenue ; aucune clé API n'est exposée au navigateur.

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


## Extension demandée : revenus économiques hors chaîne

Références fonctionnelles :
- Taopill : https://taopill.ai/
- Bittensor Revenue Index : https://bittensorrevenueindex.com/
- Méthodologie Bittensor Revenue Index : https://bittensorrevenueindex.com/methodology

L'objectif est de compléter les données protocolaires par les revenus des entreprises qui exploitent les subnets. Ces valeurs doivent être visibles pour chaque subnet lorsqu'une source publique existe, avec une date de mise à jour et un niveau de confiance.

### Nouvelle classification à afficher

| Bloc | Mesure | Nature | Confiance / traitement |
|---|---|---|---|
| Activité commerciale | Chiffre d'affaires entreprise sur 30 jours | Déclaratif ou estimé hors chaîne | Afficher la source, la date et le statut : auto-déclaré, estimé, vérifié par tiers |
| Activité commerciale | Chiffre d'affaires annualisé | Calcul : CA 30 jours × 365 / jours couverts | Toujours étiqueter « annualisé », jamais « réalisé sur un an » |
| Activité commerciale | Historique mensuel / hebdomadaire | Série déclarée ou publiée par le dashboard de l'équipe | Conserver les périodes et révisions de la source |
| Capture de valeur | Alpha acheté et brûlé | Achat suivi d'un burn | Vérifier l'achat correspondant ; distinguer les burns sans achat retrouvé |
| Capture de valeur | Alpha acheté et verrouillé | Achat suivi d'un lock | Catégorie distincte du burn |
| Capture de valeur | Alpha acheté et conservé | Achat identifié dans les wallets owner / équipe | Provisoire ; neutraliser les ventes propres de l'équipe selon la méthode retenue |
| Capture de valeur | Gamma acheté / dépensé / annulé | Paiement de service via Gamma | Valoriser au moment du mint et éviter le double comptage avec le CA entreprise |
| Demande protocolaire | Inscriptions miners et validators | TAO payé pour s'inscrire | Séparer des frais d'enregistrement d'un nouveau subnet |
| Demande protocolaire | Achats du protocole | Achats provenant de l'excédent TAO réseau | Afficher séparément ; ce n'est pas une vente client |
| Flux sortants | Ventes miners, validators et owner | Ventes observées sur la chaîne | Séparer les trois catégories ; préciser les wallets et la période de couverture |
| Pression d'émission | Émissions miners / validators / owner | Distribution de tokens par le protocole | Ce n'est pas un revenu commercial ni un encaissement |

### Vues et indicateurs à ajouter à Revenue

1. **Entreprise** : CA déclaré 30 J, CA annualisé, variation vs période précédente, historique et source.
2. **Buybacks** : brûlé, verrouillé, acheté/conservé, gamma acheté, avec détails transactionnels lorsque disponibles.
3. **Flux** : achats entrants, inscriptions miners/validators, achats protocole, ventes miners, ventes validators, ventes owner et solde net.
4. **Rentabilité économique indicative** : CA déclaré face aux émissions, buybacks et valorisation du subnet. Ne jamais présenter ce rapprochement comme un bénéfice comptable.
5. **Couverture** : nombre de jours, date de dernière observation, source, niveau de confiance et éventuel statut provisoire.

### Règles anti-double comptage

- Ne jamais additionner CA d'entreprise, Gamma et buybacks dans un total unique : Gamma peut être un moyen de paiement déjà inclus dans le CA, et les buybacks peuvent être financés par ce CA.
- Ne pas appeler « revenu de l'entreprise » les émissions owner, les dividendes validators, les achats protocole ou le recyclage TAO.
- Ne pas assimiler un burn sans achat correspondant à un buyback financé par le chiffre d'affaires.
- Les achats détenus par l'équipe ne comptent pas comme demande nette si l'équipe vend simultanément ses propres tokens.
- Les frais de création/enregistrement d'un nouveau subnet restent séparés des inscriptions miners et validators.
- Les périodes annualisées sont des rythmes calculés à partir d'une période partielle, pas des revenus annuels réalisés.

### Collecte et provenance

Les chiffres de CA hors chaîne ne sont pas fournis par l'endpoint historique Bittensor.ai. Ils doivent provenir des dashboards publics des équipes, de rapports publiés ou d'un index tiers documentant sa méthode. Chaque observation doit être enregistrée avec au minimum :
- netuid et nom du subnet ;
- métrique et devise ;
- montant, période de début et de fin ;
- URL source et date de consultation ;
- statut de confiance : `third_party_verified`, `third_party_estimate`, `team_reported`, `onchain_observed` ;
- notes de périmètre, estimation et révision.

Aucune donnée absente ne doit être extrapolée. Si une équipe ne publie pas ses ventes, afficher « Non communiqué » et maintenir les autres mesures disponibles.

### Limites d'intégration identifiées

Les deux sites de référence publient une méthodologie et des tableaux consultables, mais aucune API publique documentée n'a été confirmée pendant cette analyse. Ne pas supposer l'existence d'une API, ni automatiser un scraping fragile comme source de vérité. Priorité :
1. identifier une API/export public officiellement exposé par les sources ;
2. sinon intégrer les dashboards publics des équipes avec collecte documentée et cache ;
3. à défaut, permettre une saisie d'observations sourcées et historisées ;
4. conserver une vue distincte « données non publiées » pour les autres subnets.

### Références méthodologiques consultées le 4 décembre 2026

- Taopill distingue le chiffre d'affaires des entreprises, rapporté par les équipes ou estimé, des buybacks on-chain vérifiés ; les deux mesures sont annualisées sur 30 jours et ne couvrent qu'un sous-ensemble des subnets.
- Le Bittensor Revenue Index classe les buybacks par preuve : acheté et brûlé, acheté et verrouillé, acheté et conservé, burn sans achat retrouvé. Il sépare aussi Gamma, achats protocole, inscriptions miners/validators, ventes par rôle et émissions.
- Les chiffres d'entreprise restent déclaratifs ou estimés, et ne sont pas nécessairement audités. Le statut de confiance doit donc être visible à côté du montant.


## Gamma — crédits de service (intégration TaoSwap)

- Source principale retenue : API publique TaoSwap, sans compte ni clé.
- Route utilisée : `GET https://api.taoswap.org/v1/gamma/?netuid={netuid}&page_size=100&page={page}`.
- Les événements sont paginés jusqu'à couvrir 365 jours, jusqu'à épuisement de l'historique, ou jusqu'à la limite de sécurité de 25 pages. Une période dont la couverture n'est pas complète reste indisponible.
- Cache navigateur : quatre heures ; quatre workers Gamma avec espacement global de 320 ms.
- `mint`, `mint_with_stake` et `emission_mint` alimentent Gamma créé, avec ventilation du staking et des émissions. `spend` alimente Gamma dépensé.
- Seuls les événements `mint` ajoutent des TAO payés. Les événements `mint` et `mint_with_stake` comptent l'Alpha brûlé.
- Un Gamma vaut un dollar à sa création, mais Gamma créé n'est pas assimilé à un paiement en TAO ni à un revenu encaissé par l'équipe. Gamma dépensé mesure l'utilisation des crédits.
- Les périodes affichées utilisent les jours UTC clôturés : 1, 7, 30, 90 et 365 jours.
- Les totaux globaux sont accompagnés du nombre de subnets dont la couverture est complète ; les subnets incomplets ne sont pas additionnés.
- Les valeurs manquantes ne sont jamais transformées en zéro.


### TaoSwap Gamma API proxy and caching

- TaoZoom calls the public `GET /v1/gamma/` endpoint through its own `/api/data` proxy, not directly from the browser.
- The proxy accepts only `netuid`, `page` and `page_size` (maximum 100), validates the subnet and pagination inputs, and rejects other query parameters.
- Successful Gamma pages receive a shared CDN cache policy of `s-maxage=14400, stale-while-revalidate=1800` (four hours), in addition to the four-hour browser cache.
- TaoSwap documents a 300 requests/minute/IP limit for this endpoint. The client uses four workers with a global 320 ms request spacing and stops pagination once the requested 365-day window is covered, the API has no next page, or the safety cap of 25 pages is reached.
- When the safety cap is reached before the full window is covered, the value remains unavailable rather than displaying a partial total.


## Continuité de service — caches de secours

### Cache navigateur (Service Worker)

- Le Service Worker `/sw.js` intercepte uniquement les requêtes GET same-origin vers `/api/data`.
- Chaque réponse JSON réussie est conservée dans Cache Storage sur l'appareil.
- En cas d'échec réseau, timeout, HTTP 429 ou erreur serveur (5xx), la dernière réponse sauvegardée est renvoyée si elle existe.
- La réponse de secours ajoute les en-têtes `X-TaoZoom-Cache: stale-fallback` et `X-TaoZoom-Cache-Age` pour identifier son ancienneté.
- Les snapshots locaux sont utilisables jusqu'à 7 jours ; les entrées anciennes sont purgées, le cache est plafonné à 100 URL et chaque réponse est limitée à 512 Ko. Si le stockage local est saturé, la réponse fraîche reste affichée sans être mise en cache.
- Le cache local est propre à chaque navigateur/appareil : il ne remplace pas un snapshot central Supabase et ne restaure pas les données après effacement du stockage du navigateur.
- Les requêtes directes vers d'autres domaines ou fonctions Supabase ne sont pas couvertes par ce Service Worker.

### Cache CDN / Vercel

- Les réponses réussies conservent leurs durées `s-maxage` et `stale-while-revalidate` existantes.
- Le proxy ajoute `stale-if-error=604800` afin d'autoriser la restitution d'une réponse périmée pendant une panne d'origine, lorsque le cache CDN dispose déjà d'une copie.
- Les réponses d'erreur ne sont jamais enregistrées comme nouvelles données.

### Limites et comportement des données

- Un cache de secours garantit la continuité d'affichage, pas la fraîcheur des données.
- Une réponse périmée ne doit jamais être interprétée comme du temps réel.
- Si aucun snapshot n'existe, l'application doit conserver l'état indisponible plutôt que fabriquer un zéro.
- Le snapshot Root Basket central Supabase reste séparé du cache navigateur et du cache CDN.


## Résilience des réponses API — secours étendu

- Les réponses API réussies gardent leurs durées de fraîcheur habituelles (de 20 secondes à 4 heures selon la route).
- Le rafraîchissement en arrière-plan conserve ses fenêtres actuelles ; elles ne sont pas allongées pour ne pas afficher inutilement des données anciennes comme fraîches.
- Si l'origine répond par une erreur serveur, une panne réseau ou DNS, le CDN peut réutiliser la dernière réponse réussie pendant **7 jours supplémentaires** (`stale-if-error=604800`).
- Les réponses d'erreur ne sont jamais mises en cache par le proxy (`no-store`). Le secours ne remplace donc pas une donnée valide par un message d'erreur.
- Le service worker du navigateur conserve séparément les réponses JSON de `/api/data` pendant 7 jours maximum, avec une limite de 100 entrées et 512 Kio par réponse. Cette copie est propre à chaque appareil.
- Les fenêtres de secours ne garantissent pas qu'une donnée sera disponible si elle n'a jamais été chargée avec succès, si le cache CDN a été évincé, ou si les 7 jours sont dépassés.
- L'en-tête `X-TaoZoom-Cache` permet d'identifier le secours navigateur ; une valeur de secours ne doit pas être interprétée comme une observation récente.
