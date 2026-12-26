# Journal des changements d'ingénierie

Ce journal décrit les changements de structure, de données, de règles métier et d'exploitation qui affectent la reconstruction. Ajouter une entrée pour chaque changement non trivial.

## 2026-12-26 — Fondation documentaire

- Création de la branche `rebuild/clean-foundation-2026-12-26` depuis le commit de production `407a1170a7f2cebf0bfc2ad22d02e21999fa4995`.
- Ajout d'un guide de prise en main ingénieur.
- Ajout d'un catalogue des sources de données et de leurs règles de priorité.
- Ajout d'une spécification des dix critères de Notation.
- Ajout d'un runbook de reconstruction depuis GitHub.
- Écarts identifiés à traiter : logique Root Basket différente entre Accueil et fiche Notation ; appels Bittensor.ai encore présents dans le module Revenue ; distinction King conviction / Owner-lock à maintenir partout.
- Aucun changement fonctionnel de l'application, de Supabase ou du domaine de production dans cette étape.

## 2026-12-26 — Cartographie API, modules et reconstruction Supabase

- Inventaire des 13 routes Vercel et de leurs grandes dépendances dans `docs/API_CATALOG.md`.
- Cartographie des modules frontend et des 13 fonctions Edge dans `docs/MODULE_MAP.md`.
- Audit des artefacts Supabase : historique de 50 migrations au relevé, plusieurs fichiers SQL manquants, cron exporté le 20 décembre et sauvegarde JSON du 1 décembre incomplète.
- Découverte d'une divergence de score Conviction : Accueil utilise le ratio Owner-lock, fiche Notation utilise la conviction King TaoSwap et un fallback Owner-lock différent.
- Aucune suppression, migration SQL, modification de fonction, de clé ou de configuration live effectuée.

## 2026-12-26 — Moteur de notation commun

- Ajout de `src/assets/js/tz-rating-core.js` pour centraliser les règles Root Basket et Conviction.
- Accueil et fiche Notation utilisent désormais les mêmes fonctions de calcul.
- Root Basket harmonisé sur le capital liquidable : >800 TAO = 100, 300–800 = 50, moins de 300 = 0 ; données inconnues restent non notées.
- Conviction harmonisée : part du King dans la conviction totale TaoSwap en priorité ; fallback Owner-lock Bittensor.ai vérifié, conservé comme mesure distincte.
- Ajout de tests Node couvrant seuils, fallback et états inconnus.
- Tests unitaires exécutés localement : 3 suites réussies, 0 échec. La validation navigateur / Preview reste à faire.
- Aucun déploiement en production ni changement Supabase.

- Ajout d'une CI GitHub Actions dédiée à `tests/rating-core.test.cjs` sur la branche de reconstruction.

## 2026-12-26 — Audit des endpoints Revenue TaoSwap

- Lecture des contrats officiels TaoSwap pour `/v2/subnets/`, `/v1/gamma/`, `/trades/` et `/v2/extrinsics/`.
- Ajout de `docs/REVENUE_MIGRATION_MATRIX.md` : mapping champ par champ, unités, filtres, pagination, limites et ordre de migration.
- Confirmation que Gamma n'a pas d'agrégat réseau global sur `/v1/gamma/` ; il faut agréger les événements par subnet et contrôler la pagination.
- Confirmation que les achats Owner peuvent être recalculés par coldkey via `/trades/` ; le buyback `add_stake_burn` reste à valider via extrinsics.
- Aucune migration fonctionnelle Revenue ni modification de l'allowlist API effectuée dans cette étape.

- Preview Vercel créée pour le commit `9764f997f933894d091b3223ef089b61f0322d7c` : build READY ; alias de preview dédié, aucun domaine de production modifié. Les logs runtime ne signalent aucune erreur, mais l'absence de trafic ne vaut pas test fonctionnel navigateur.
- CI étendue à `node --check` sur les trois scripts de notation modifiés et aux tests unitaires ; exécution GitHub Actions du commit `5cc8ad8af630ceb5db90074b769e824370a0f870` réussie.

- Mise à jour du runbook et du guide ingénieur : exécution des tests unitaires et contrôles syntaxiques documentés.
