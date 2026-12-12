# TaoZoom — audit de parité du schéma pour Neon

Date : 12 décembre 2026  
Branche : `cloudflare-neon-migration`

## Décision

**Ne pas générer ni appliquer un schéma Neon complet à partir de `supabase/schema/current-catalog.json`.** Ce catalogue n'est pas une représentation complète du schéma actuellement utilisé.

## Écart constaté

Le catalogue versionné contient 10 tables :
- `arbos_collector_runs`
- `arbos_collector_state`
- `arbos_snapshots`
- `taozoom_collector_runs`
- `taozoom_collector_state`
- `taozoom_health_current`
- `taozoom_health_history`
- `taozoom_owner_capture_cache`
- `taozoom_owner_identity_history`
- `taozoom_social_account_map`

Or les migrations versionnées créent également, au minimum :
- `taozoom_root_funds_cache`
- `taozoom_root_funds_history`
- `taozoom_market_snapshots`
- `taozoom_chain_snapshots`
- `taozoom_subnet_details`

Les migrations modifient aussi des contraintes, index et fonctions sur ces objets. Le catalogue ne reflète donc pas toutes les tables et évolutions récentes. L'historique de migrations indique en outre que plusieurs migrations Discord historiques n'ont plus leur fichier source ; elles ne doivent pas être rejouées aveuglément.

## Points de compatibilité à traiter

1. **Rôles Supabase** : les migrations utilisent `anon`, `authenticated` et `service_role`. Définir explicitement les rôles équivalents sur Neon ou remplacer les permissions par des rôles dédiés Worker/API. Aucun accès public direct à la base ne doit être ajouté.
2. **RLS** : vérifier chaque table et politique. Les tables de curseurs, runs, caches internes et historiques privés doivent rester inaccessibles au navigateur.
3. **Vault** : les fonctions `taozoom_get_bittensor_api_key` et `taozoom_validate_collector_token` dépendent de `vault.decrypted_secrets`. Ne pas porter ces fonctions telles quelles. Les secrets iront dans les variables secrètes Cloudflare.
4. **pg_cron / net.http** : les planifications Supabase et leurs appels HTTP ne sont pas des migrations SQL portables. Les remplacer par un ordonnanceur Cloudflare unique et un dispatcher avec verrou/idempotence.
5. **Séquences/identités** : après import des IDs historiques, réaligner les séquences ; vérifier les colonnes `generated always as identity`.
6. **Fonctions SQL** : porter et tester explicitement les fonctions appelées par les API, notamment la lecture des événements propriétaires et les agrégats Root Basket.
7. **Contraintes de chaîne** : la contrainte `dataset` de `taozoom_chain_snapshots` a été élargie après sa création initiale pour ajouter `block_emission`, `root_basket_flows`, `root_basket_history`, `tao_usd_price`, `chain_events` et `chain_activity`. Reconstituer uniquement la définition finale.
8. **Historique des fournisseurs RPC** : la contrainte `provider_count` initiale autorisait 0–3. Les migrations suivantes l'ont élargie à 4 puis 5 fournisseurs. Conserver la définition finale à 0–5.
9. **Données** : l'export du 1er décembre est un instantané historique, pas un export complet et à jour de la base vivante. Les deltas documentés doivent être ajoutés et comparés à un export récent sécurisé.

## Ordre de travail

- [ ] Obtenir un export récent et cohérent du schéma vivant (tables, colonnes, contraintes, index, vues, fonctions, politiques, triggers, extensions).
- [ ] Comparer cet export à toutes les migrations SQL disponibles.
- [ ] Résoudre les objets dont la migration historique source est absente.
- [ ] Écrire une migration Neon initiale idempotente et testable.
- [ ] Appliquer uniquement dans le projet Neon de test.
- [ ] Exécuter les contrôles de parité : colonnes, contraintes, index, vues, fonctions, permissions.
- [ ] Importer les données après validation du schéma, jamais avant.

## Socle Cloudflare préparé

Le Worker de prévisualisation est configuré pour servir les fichiers statiques de `src/`. `/api/healthz` confirme uniquement le fonctionnement du Worker. Les autres routes `/api/*` renvoient volontairement 503 tant qu'elles ne sont pas migrées.

Ce comportement est intentionnel : il empêche la prévisualisation de lire ou d'écrire accidentellement dans Supabase/Vercel. Aucun secret, aucune URL de base Neon et aucun endpoint de production ne sont configurés.

## Critères avant toute publication

- Tests locaux Wrangler réussis.
- Contrat API vérifié route par route.
- Aucun accès public direct à Neon.
- Aucune tâche de collecte activée dans la prévisualisation.
- Aucun changement sur le domaine officiel ou les services de production.
