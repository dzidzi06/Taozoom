# TaoZoom — écarts techniques et plan de stabilisation

État établi à partir de l'inspection GitHub du 26 décembre 2026. Cette liste est volontairement explicite : un futur ingénieur doit savoir ce qui est terminé et ce qui ne l'est pas.

## Priorité 0 — ne pas casser la production

- Le site officiel reste sur le commit de production vérifié au démarrage de cette branche.
- Cette branche ne contient que des changements documentaires.
- Toute refactorisation fonctionnelle doit être testée sur Preview et validée avant toute bascule.
- Ne pas supprimer des branches, tables, fonctions, workflows ou exports avant d'avoir vérifié leurs dépendances.

## Priorité 1 — cohérence des données et de la notation

### 1. Calcul Root Basket divergent
- `src/assets/js/tz-home-dashboard.js` utilise une logique de score Root liée aux montants agrégés.
- `src/assets/js/22-tz-rating.js` décrit une logique 65 % nombre de validateurs Root détenteurs + 35 % dispersion HHI.
- Les seuils de capital demandés historiquement (>800 TAO vert, 300–799 jaune, 0–299 rouge) ne correspondent pas au score 65/35.
- Décision métier requise : choisir une seule définition, l'appliquer à l'Accueil, la Notation et l'Explorateur, et tester les cas zéro / données partielles.

### 2. Notation Conviction divergente entre Accueil et fiche subnet
- Dans `tz-home-dashboard.js`, le score Accueil du critère `conviction` est calculé à partir de `owner_locked_ratio_pct` (Alpha Owner verrouillés / Alpha Owner détenus), avec seuils 80/40.
- Dans `22-tz-rating.js`, la source TaoSwap utilise `conviction_pct`, soit la part du King dans la conviction totale. Le fallback Bittensor.ai utilise encore une formule basée sur le ratio Owner-lock et l'auto-lock.
- Ces mesures ne sont pas équivalentes. Le même subnet peut donc avoir deux scores Conviction différents entre Accueil et fiche Notation.
- Définir une seule mesure canonique, séparer explicitement King conviction et Owner-lock, puis partager le même helper et le même snapshot entre Accueil, Explorer et fiche.

### 3. Source TaoSwap pas encore exclusive
- Le module Revenue contient encore des appels Bittensor.ai pour certaines données Gamma / buyback.
- Faire un inventaire exhaustif des appels Bittensor.ai dans le frontend, les routes API, les Edge Functions et les Cron.
- Pour chaque champ, comparer endpoint TaoSwap, unité, fenêtre, pagination, couverture et bloc.
- Basculer vers TaoSwap uniquement si l'équivalence est démontrée ; conserver Bittensor.ai en fallback pour le reste.
- Ne jamais supprimer une source de secours avant un test d'erreur et de récupération.

### 4. Contrats de données dispersés
- Plusieurs modules lisent les mêmes datasets par des chemins différents.
- Définir un contrat JSON canonique par dataset avec source, unité, bloc, timestamp, statut, fraîcheur et complétude.
- Mutualiser les snapshots et les caches pour que les onglets affichent la même mesure.

### 5. Conviction et Owner-lock
- TaoSwap expose des métriques subnet-wide et King ; le ratio coldkey Owner est une mesure distincte.
- `owner_conviction_pct` correspond à la part du King dans la conviction totale, pas à l'Owner supply share.
- Le ratio Owner-lock doit utiliser les Alpha verrouillés par le coldkey Owner / Alpha total détenu par ce même coldkey.
- Les six cas de solde Owner nul identifiés lors du contrôle de décembre doivent rester inconnus pour le ratio mathématiquement indéfini, pas être convertis en 0 %.

## Priorité 2 — qualité et maintenabilité du code

- `src/assets/js/01-app.js` est volumineux et contient de nombreuses responsabilités. Cartographier ses fonctions, globals, événements et consommateurs avant découpage.
- Les scripts communiquent via `window.*`, événements DOM et IDs HTML. Formaliser ces contrats avant de déplacer le code.
- Extraire progressivement les règles communes de fraîcheur, provenance, conversion d'unités et notation.
- Ajouter des tests unitaires aux calculs de score, aux ratios Owner, aux conversions Rao/Alpha et à la déduplication des événements.
- Ajouter des tests d'intégration pour les routes API et les onglets. Ne pas introduire une refonte du framework avant d'avoir établi des tests de caractérisation.

## Priorité 3 — reconstruction Supabase et sauvegardes

- Le dépôt signale que l'historique des migrations SQL est incomplet par rapport à l'historique live.
- Les checkpoints JSON versionnés sont partiels et ne constituent pas un dump PostgreSQL intégral.
- Réexporter le schéma live complet : tables, contraintes, index, RLS, policies, vues, fonctions, triggers, extensions, séquences et Cron.
- Reconstituer les migrations manquantes à partir de sources vérifiables.
- Confirmer la configuration du backup chiffré R2, son exécution, son checksum et une restauration réelle sur un projet séparé.
- Recréer les secrets depuis un coffre sécurisé ; ne jamais les exporter dans Git.

## Priorité 4 — branches et historique

- Les branches candidates doivent être comparées à la base de production.
- Vérifier les commits uniques, PR ouvertes, références Vercel et workflows avant toute suppression.
- Conserver les audits historiques comme archive, mais éviter de les présenter comme l'état actuel.
- Les documents canoniques sont ceux liés depuis `README.md`.

## Définition de « prêt à reconstruire »

TaoZoom ne sera considéré comme entièrement reconstructible que lorsque :
- le frontend et toutes les routes API sont testés depuis un clone propre ;
- le schéma Supabase peut être recréé sans dépendre de migrations inconnues ;
- toutes les Edge Functions et tâches Cron sont recréées et testées ;
- les secrets sont recréés depuis un coffre sécurisé ;
- une sauvegarde complète a été restaurée avec succès sur une infrastructure indépendante ;
- les fournisseurs et fallbacks sont testés avec quotas et cache ;
- les dix critères sont identiques entre tous les modules ;
- la Preview passe les tests desktop, mobile, API, données et performance.
