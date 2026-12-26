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
