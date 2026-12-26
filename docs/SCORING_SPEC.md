# TaoZoom — spécification de la Notation

Référence de code inspectée le 26 décembre 2026. Branche `rebuild/clean-foundation-2026-12-26`.

## Principe global

La notation contient dix critères de poids égal, soit 10 % chacun. Un score global n'est publiable que lorsque les dix critères ont une valeur vérifiée et que 100 % du poids est couvert. Une valeur inconnue, périmée, incomplète ou en erreur ne doit jamais être convertie en zéro.

Les critères doivent être partagés entre l'Accueil, la fiche subnet, l'Explorateur et le classement. Les définitions doivent vivre dans un module commun à terme : il ne faut pas maintenir plusieurs calculs divergents dans plusieurs fichiers.

## Les dix critères

| Clé technique | Libellé | Poids | Source / mesure |
|---|---|---:|---|
| `commits` | Activité du code | 10 % | Commits du dépôt officiel sur 30 jours |
| `owner` | Concentration Owner | 10 % | Part de l'offre Alpha détenue par le coldkey Owner |
| `conviction` | Conviction du King | 10 % | Part vérifiée du King dans la conviction totale TaoSwap, ou fallback Owner-lock explicitement identifié |
| `root` | Présence Root Basket | 10 % | Détention par les validateurs Root et dispersion des positions |
| `health` | Site officiel / disponibilité API | 10 % | Sondes des interfaces publiques et vérification des registres |
| `market` | Activité de marché | 10 % | Flux net achats − ventes et nombre d'acheteurs/vendeurs sur 30 jours |
| `delivery` | Réalisations | 10 % | Publications TAO Daily sur 90 jours |
| `economy` | Burn / Buyback | 10 % | Événements AlphaBurned + AddStakeBurn sur 30 jours, dédupliqués |
| `miners` | Mineurs rémunérés | 10 % | Coldkeys distinctes avec incentive mineure positive |
| `liquidity` | Liquidité | 10 % | Impact simulé d'un achat de référence de 100 TAO |

## Barèmes observés dans le code

### GitHub — commits sur 30 jours
- 0 à 5 commits : 0 point.
- 6 à 30 commits : 50 points.
- Plus de 30 commits : 100 points.

L'absence de dépôt n'est confirmée qu'après le délai de 30 jours et les vérifications des registres officiels.

### Owner — part de l'offre
- 0 à 10 % : 100 points.
- Plus de 10 % et jusqu'à 20 % : 50 points.
- Plus de 20 % : 0 point.

La part doit être calculée avec des positions du coldkey Owner, pas avec le hotkey King ou des UID sans attribution économique complète.

### Conviction
La fiche distingue les métriques subnet-wide, King et coldkey Owner. Le critère de notation actuel privilégie `conviction_pct` TaoSwap lorsque `locks_known=true`, pourcentage du King dans la conviction totale, avec bloc valide. Les seuils de cette mesure sont :
- 80 à 100 % : 100 points.
- 40 à moins de 80 % : 50 points.
- Moins de 40 % : 0 point.

**Important :** ce critère ne mesure pas le pourcentage des Alpha du coldkey Owner verrouillés. Le ratio Owner-lock est une mesure différente, affichée séparément dans l'Explorateur / Conviction. Un fallback vers le ratio Owner-lock doit rester clairement étiqueté et ne doit pas être confondu avec la mesure King.

### Root Basket
Le critère commun utilise le capital Root liquidable par subnet, à partir d'un snapshot complet et récent confirmé par au moins deux fournisseurs :
- Plus de 800 TAO : 100 points (vert).
- De 300 à 800 TAO inclus : 50 points (jaune).
- De 0 à moins de 300 TAO : 0 point (rouge).
- Snapshot complet confirmant aucune position : 0 point.
- Snapshot absent, incomplet, trop ancien ou non confirmé : inconnu, jamais zéro.

Le calcul est centralisé dans `src/assets/js/tz-rating-core.js` et utilisé par l'Accueil et la fiche Notation. Le nombre de validateurs reste affiché comme information complémentaire ; il ne remplace pas le montant du capital dans ce critère.

### Santé Site / API
- Interfaces publiques vérifiées toutes accessibles : score proportionnel à la disponibilité.
- Au moins une interface dégradée : statut jaune selon le résultat des sondes.
- Toutes les interfaces mesurées en échec : rouge.
- Aucune interface identifiée : 0 uniquement après 30 jours et trois registres officiels vérifiés.
- Avant ce délai, ou en cas de panne de collecte : inconnu / gris.

### Marché — trading sur 30 jours
Le code combine :
- 60 points potentiels si le flux net achats − ventes est positif.
- Jusqu'à 20 points selon les acheteurs distincts (maximum à 10).
- Jusqu'à 20 points selon les vendeurs distincts (maximum à 10).
- Pour le vert : flux positif, volume brut d'au moins 10 TAO, au moins 5 acheteurs et 5 vendeurs.
- Flux positif mais activité insuffisante : jaune.
- Flux nul ou négatif avec collecte complète : rouge.
- Données incomplètes : non noté.

### Réalisations — TAO Daily
- Recherche et déduplication des publications par subnet.
- Fenêtre de 90 jours pour le score.
- Développements / lancements : 1 point d'évidence.
- Partenariats : 2 points d'évidence.
- Score plafonné à 100 après 6 points d'évidence.
- Une publication ne prouve pas à elle seule qu'un contrat est exécuté ou qu'un revenu est encaissé.
- Une recherche incomplète reste non vérifiée.

### Burn / Buyback
- Compter les événements on-chain confirmés `AlphaBurned` et `AddStakeBurn` sur 30 jours.
- Dédupliquer par extrinsic / opération.
- 0 opération : 0 point (rouge).
- 1 ou 2 opérations : 50 points (jaune).
- 3 opérations ou plus : 100 points (vert).
- Une collecte incomplète ou périmée reste non notée.
- `AlphaRecycled` est un événement distinct et ne doit pas être ajouté au burn.

### Mineurs rémunérés
Nombre de coldkeys distinctes avec incentive mineure positive :
- 0 : 0 point.
- 1 à 4 : 20 points.
- 5 à 19 : 40 points.
- 20 à 49 : 60 points.
- 50 à 99 : 80 points.
- 100 ou plus : 100 points.

La collecte doit être complète.

### Liquidité
Simulation d'un achat de 100 TAO dans le pool Alpha/TAO à partir des réserves TaoSwap :
- Impact inférieur ou égal à 1 % : 100 points.
- Impact supérieur à 1 % et inférieur ou égal à 3 % : 50 points.
- Impact supérieur à 3 % : 0 point.
- Réserves absentes, nulles ou non vérifiables : non noté.

## Délai de 30 jours — absence confirmée

Pour GitHub, Flux / présence sociale et Site/API :
- une donnée temporairement introuvable reste inconnue ;
- ne pas attribuer zéro avant 30 jours ;
- après 30 jours, vérifier les registres officiels disponibles et la source Bittensor officielle ;
- enregistrer la date de première observation, les sources consultées et la preuve de vérification ;
- seulement après les vérifications requises, classer l'absence comme confirmée et lui attribuer zéro / rouge.

Ne pas confondre une API qui échoue, un site temporairement inaccessible et une absence réelle du projet.

## Historique de divergence — corrigée sur la branche de reconstruction

L'audit initial avait révélé une divergence entre les définitions de Conviction dans l'Accueil et la fiche. Elle est corrigée sur cette branche par le helper partagé `tz-rating-core.js` :

- TaoSwap est prioritaire : le critère mesure la part du King dans la conviction totale (`conviction_pct`) avec un bloc valide.
- Bittensor.ai peut servir de fallback Owner-lock uniquement si la donnée TaoSwap n'est pas disponible et si les données coldkey Owner sont vérifiées.
- Le ratio Owner-lock reste une mesure distincte et ne doit jamais être présenté comme la part de conviction King.
- Les règles sont centralisées dans `tz-rating-core.js` et testées ; vérifier la cohérence des valeurs live entre Accueil et fiche sur la Preview avant toute bascule.

## Écarts et tâches de consolidation

1. Unifier le calcul Root Basket entre Accueil et fiche Notation.
2. Unifier les barèmes et le statut des dix critères dans un module partagé.
3. Vérifier que l'Explorateur et la Notation utilisent le même snapshot et les mêmes statuts.
4. Distinguer explicitement King conviction et Owner locked ratio partout.
5. Ajouter des tests unitaires pour chaque seuil et les cas limites.
6. Ajouter des tests de non-régression pour inconnu, stale, absence confirmée, bloc invalide et couverture partielle.
7. Ne jamais afficher une note globale quand la couverture est inférieure à 10/10.
