# Cartographie des modules frontend et backend

## Point d'entrée

Le déploiement Vercel utilise `src` comme Root Directory. L'entrée HTML est `src/index.html`. Le site est une application statique JavaScript chargée par scripts, et non une application bundlée identifiée par un manifeste de dépendances à la racine.

## Chargement frontend observé

| Fichier | Rôle observé / attendu | Mode de chargement |
|---|---|---|
| `src/index.html` | Structure, navigation, tableau Explorer, fiches subnet, chargement des scripts | Toujours |
| `src/assets/js/01-app.js` | Contrôleur principal et orchestration historique | Toujours |
| `src/assets/js/tz-home-dashboard.js` | Accueil, KPIs et classements | Toujours |
| `src/assets/js/08-app.js` | Module applicatif complémentaire / Root | Toujours |
| `src/assets/js/13-tz-ui-preferences.js` | Préférences d'affichage | Toujours |
| `src/assets/js/19-explorer-recovery.js` | Récupération indépendante de l'Explorer | Toujours |
| `src/assets/js/tz-device-layout.js` | Adaptation téléphone / ordinateur | Toujours |
| `03-taozoom-investor-health-script.js` | Aide / explications santé | Lazy-load |
| `04-taozoom-owner-flow-chart-script.js`, `05-tz-owner-flow-svg-js.js` | Graphique des mouvements Owner | Lazy-load |
| `06-tz-subnet-tabs-js.js`, `07-tz-tabs-recovery-js.js` | Onglets de fiche subnet et reprise | Lazy-load |
| `09-tz-rootbasket-detail-js.js` | Détail Root Basket dans la fiche | Lazy-load |
| `10-taoswap-metrics.js` | Graphiques Metric | Lazy-load |
| `11-tz-rootbasket-analytics.js` | Analyse globale Root Basket | Lazy-load |
| `12-tz-revenue.js` | Revenue | Lazy-load |
| `14-tz-gamma-info.js` | Informations Gamma | Lazy-load |
| `20-price-attribution.js` | Attribution des variations de prix | Lazy-load |
| `21-tz-realizations-dashboard.js` | Réalisations TAO Daily | Lazy-load |
| `22-tz-rating.js` | Notation des 10 critères | Lazy-load |
 
Les scripts sont chargés depuis `src/index.html` avec des versions de cache dans leurs URL. Le mécanisme lazy-load maintient une Map de scripts chargés et rejoue certains clics après chargement. Toute réorganisation doit préserver l'ordre, les événements globaux et les IDs HTML jusqu'à ce qu'une architecture de modules testée les remplace.

## API serverless

Les 13 routes actuellement inventoriées sont décrites dans [API_CATALOG.md](API_CATALOG.md). La route `/api/data` concentre le plus grand nombre de responsabilités et de fournisseurs ; elle doit être caractérisée avant découpage.

## Supabase Edge Functions

Fonctions présentes dans le dépôt :
- `taozoom-bittensor-diagnostic`
- `taozoom-chain-decoder-test`
- `taozoom-chain-decoder`
- `taozoom-chain-events`
- `taozoom-chain-indexer`
- `taozoom-collector`
- `taozoom-health`
- `taozoom-owner-events`
- `taozoom-root-basket-validator`
- `taozoom-root-cache`
- `taozoom-snapshot-collector`
- `taozoom-surface-health`
- `taozoom-taoswap-proxy`

La présence d'une fonction dans Git ne prouve pas qu'elle est encore déployée ou planifiée dans Supabase. Il faut rapprocher les fonctions du catalogue Cron réel, des journaux, des secrets requis et des tables lues/écrites avant de retirer quoi que ce soit.

## Configuration et persistance

- Configuration Vercel : `src/vercel.json` (en-têtes de sécurité et région cdg1 pour les handlers santé).
- Service worker : `src/sw.js`.
- Migrations SQL : `supabase/migrations/`.
- Inventaires exportés : `supabase/schema/`.
- Sauvegardes : `supabase/backup/`, annoncées comme partielles dans la documentation.

## Tests

- Tests unitaires du moteur de notation : `tests/rating-core.test.cjs`.
- Exécution locale : `node --test tests/rating-core.test.cjs`.
- Ajouter tout nouveau barème et cas limite au moteur partagé et à ses tests ; ne pas recopier les seuils dans les modules d'affichage.

## Règles de refactor

1. Aucun renommage d'ID HTML ou d'endpoint sans recherche de tous les consommateurs.
2. Un seul contrat de données partagé par domaine (market, owner, root, health, rating).
3. Les sources et unités doivent être explicites dans les réponses API.
4. Cache partagé et déduplication des requêtes ; aucun polling indépendant par widget si un snapshot commun suffit.
5. Tests de caractérisation avant suppression ou remplacement.
6. Retrait d'un module uniquement après preuve qu'il n'est plus chargé, appelé par aucun module et qu'il n'alimente aucun job Supabase.
