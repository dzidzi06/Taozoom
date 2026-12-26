# Catalogue des API et contrats

> Inventaire statique réalisé depuis la branche `rebuild/clean-foundation-2026-12-26`. Les routes sont classées par fichier ; les paramètres et schémas détaillés doivent être confirmés en lisant les handlers avant toute modification. Aucune clé ni valeur secrète n'est documentée ici.

## Routes Vercel présentes dans `src/api/`

| Route | Responsabilité déduite du handler | Dépendances / remarques |
|---|---|---|
| `/api/data` | Route d'agrégation des données subnet, marché, Gamma, holders, émissions et revenus | Mélange TaoSwap, Bittensor.ai et cache Supabase ; route prioritaire à découper et à auditer endpoint par endpoint |
| `/api/health` | Santé détaillée / critères / couverture | Lit la fonction Edge `taozoom-health`, cache CDN variable |
| `/api/health-fast` | Réponse santé rapide | Lit `taozoom-health`, cache court |
| `/api/chain-metadata` | Métadonnées de snapshots de chaîne | Supabase `taozoom_chain_snapshots` |
| `/api/chain-snapshot` | Snapshot de chaîne | Supabase `taozoom_chain_snapshots` |
| `/api/economics` | Données économiques on-chain | Snapshots Supabase et fonction `taozoom-health` |
| `/api/fear-greed` | Indicateur Fear & Greed | Cache CDN 30 min ; fournisseur à documenter précisément |
| `/api/owner-events` | Activité et événements Owner | Fonction Edge `taozoom-owner-events` |
| `/api/root-basket-history` | Historique du Root Basket | Snapshots Supabase |
| `/api/root-basket-validator` | Positions d'un validateur Root | Fonction Edge `taozoom-root-basket-validator` |
| `/api/root-basket` | Bundle / données Root Basket | Snapshots Supabase et cache mémoire 15 min |
| `/api/subnet-detail` | Détails publics d'un subnet | Table Supabase `taozoom_subnet_details` |
| `/api/taodaily` | Réalisations et publications par subnet | TAO Daily / Flux selon le mode demandé ; cache variable selon complétude |

## Routes TaoSwap disponibles dans le proxy Vercel

La route `src/api/data.js` autorise actuellement notamment :
- `/v2/subnets/` et `/v2/subnets/{netuid}/` ;
- `/v1/gamma/` et `/v1/gamma/services/` ;
- `/trades/` ;
- `/events/`.

**Non autorisé à ce jour :** `/v2/extrinsics/`. Cet endpoint est un candidat pour valider les buybacks Owner, mais il faut ajouter une allowlist stricte et valider les paramètres avant tout appel depuis Revenue. Ne pas contourner l'allowlist via une URL libre.

## Cache observé

Les handlers n'ont pas une politique homogène : on trouve des TTL CDN de 5 secondes à 4 heures, des fenêtres stale-while-revalidate et des réponses no-store pour erreurs ou données sensibles. Le TTL exact dépend parfois des paramètres de requête. Ne pas augmenter ou réduire globalement les TTL sans distinguer :
- données de marché volatiles ;
- données historiques et snapshots ;
- données de santé / fraîcheur ;
- données de réalisations ;
- données d'identité / événements Owner.

Les valeurs relevées dans le code ne prouvent pas à elles seules la fréquence réelle des appels amont : vérifier également le cache Supabase, les collecteurs et les appels déclenchés côté navigateur.

## Priorité de migration des fournisseurs

1. TaoSwap devient la source principale lorsque champ, unité, périmètre, période et fraîcheur sont équivalents.
2. Bittensor.ai reste un fallback explicite uniquement pour les champs non disponibles ou non vérifiables sur TaoSwap.
3. Ne pas appeler les deux fournisseurs en parallèle pour une donnée déjà validée depuis TaoSwap.
4. TAO Daily reste la source de Réalisations ; GitHub pour commits ; Flux pour présence sociale ; événements on-chain/RPC pour Burn et données de chaîne.
5. Conserver pour chaque champ : source, horodatage, statut de vérification, âge, fallback utilisé et erreur éventuelle.

## Risques à traiter

- `data.js` est une route monolithique d'environ 279 lignes qui combine plusieurs fournisseurs et plusieurs domaines de données.
- Revenue est encore susceptible d'utiliser Bittensor.ai pour certains champs Gamma / buyback : ne migrer qu'après comparaison des contrats TaoSwap.
- Les handlers utilisent plusieurs politiques de cache et plusieurs chemins de fallback ; une modification transversale peut provoquer des appels excessifs ou des données périmées.
- Toute erreur, réponse partielle ou donnée périmée doit rester `unknown/stale`, jamais être transformée en zéro.

## Tests obligatoires avant refactor

Pour chaque route : contrat d'entrée, schéma de sortie, code HTTP, cache hit/miss, fallback, comportement fournisseur indisponible, données partielles, et vérification qu'une valeur inconnue n'est jamais sérialisée comme zéro.
