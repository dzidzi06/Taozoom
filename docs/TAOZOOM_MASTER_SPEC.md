# TaoZoom — spécification maître du produit

> Document canonique de reconstruction. État de référence : commit `604220e886eec3a2d475de2cf805cd51910b09ad`, 26 décembre 2026. Toute information non confirmée est marquée comme telle.

## 1. Objectif

TaoZoom est un observatoire indépendant, en français, de l'écosystème Bittensor. Il doit aider à comprendre et comparer les subnets à partir de données traçables, fraîches et comparables, sans transformer une absence de données en signal négatif.

Le site doit rester lisible sur mobile et desktop, rapide, sobre en appels API et exploitable avec une infrastructure à coût réduit.

## 2. Périmètre fonctionnel

### Navigation principale
- Accueil : synthèse du réseau, classements et activité.
- Explorateur : tableau comparatif des subnets, indicateurs de santé, notation et tri.
- Panier Root : positions, validateurs, montants TAO et historique/flux.
- Metric : métriques marché et historique.
- Revenue : données économiques, en distinguant clairement on-chain et déclaratif.

### Fiche subnet
- Vue d'ensemble.
- Graphique et prix TAO/Alpha.
- Émissions.
- Burn / Gamma / buyback.
- Mineurs et validateurs.
- Conviction.
- Holder / Owner.
- Root Basket.
- Réalisations TAO Daily.

Les noms et l'ordre exacts des onglets doivent être confirmés dans `src/index.html` et les scripts de navigation avant toute réécriture.

## 3. Principes de vérité des données

Chaque mesure doit, autant que possible, transporter :
- `value` et `unit` ;
- `source` et `endpoint` ;
- `observed_at` et/ou `block_number` ;
- `status` : verified, partial, stale, unavailable, error ;
- `coverage` et `completeness` ;
- `freshness` ou âge du snapshot.

Règles impératives :
1. Une donnée absente, périmée, partielle ou en erreur n'est jamais assimilée à zéro.
2. Les données de deux sources ne sont équivalentes que si définition, unité, périmètre, fenêtre temporelle et fraîcheur sont compatibles.
3. Ne pas mélanger métriques subnet-wide, King/hotkey et coldkey Owner.
4. Dédupliquer les événements on-chain et aligner les ratios au même bloc.
5. Conserver la provenance et la date de chaque indicateur.

## 4. Priorité des sources

- TaoSwap : source principale dès lors que le champ est effectivement disponible et équivalent.
- Bittensor.ai : fallback contrôlé ou source complémentaire pour les champs non couverts de façon équivalente par TaoSwap. Ne pas l'appeler systématiquement en parallèle.
- TAO Daily : réalisations et annonces publiques par subnet.
- GitHub : activité des dépôts officiels.
- Flux : suivi d'activité/flux social en remplacement de l'ancien suivi X.
- RPC et données on-chain : vérification des événements et mesures qui nécessitent une preuve de chaîne.

La migration de chaque champ doit être prouvée endpoint par endpoint. Le dépôt de référence indique encore des appels Bittensor.ai dans Revenue ; ne pas annoncer une migration complète avant audit.

## 5. Notation

Dix critères pondérés à 10 % chacun :
1. GitHub / commits.
2. Owner.
3. Conviction.
4. Root Basket.
5. Santé Site/API.
6. Activité marché / Flux.
7. Réalisations TAO Daily.
8. Burn / Buyback.
9. Mineurs rémunérés.
10. Liquidité.

Le score global n'est publié que si les dix critères sont vérifiés. Les critères non vérifiés restent neutres et sont exclus d'un classement strict.

### Seuils et règles de référence communiqués par le propriétaire
- GitHub : >30 commits vert ; 6–30 jaune ; 0–5 rouge si mesure complète.
- Owner : 0–10 % vert ; 11–20 % jaune ; >20 % rouge. Mesure portant uniquement sur les tokens non verrouillés dans Conviction, selon la définition validée.
- Conviction : 80–100 % vert ; 40–<80 % jaune ; 0–<40 % rouge. Attention : King conviction et Owner-lock sont des métriques différentes et le code actuel présente une divergence à résoudre.
- Root Basket : >800 TAO vert ; 300–799 TAO jaune ; 0–299 TAO rouge si snapshot valide et couverture suffisante.
- Burn : plus de 2 événements confirmés sur 30 jours vert ; 1–2 jaune ; 0 rouge uniquement après vérification complète.
- Flux : net buys moins sells positif, volume >=10 TAO et au moins 5 acheteurs et 5 vendeurs : vert ; net positif mais sous les seuils : jaune ; net <=0 rouge uniquement avec données complètes.
- Mineurs : coldkeys avec incentives mineur positifs : >=50 vert ; 5–49 jaune ; 0–4 rouge si données complètes.
- Site/API : >=80 % des surfaces surveillées répondent : vert ; >=40 % et <80 % jaune ; <40 % rouge uniquement si contrôles complets.
- Liquidité : impact d'un ordre de 100 TAO <=1 % vert ; >1 % et <=3 % jaune ; >3 % rouge. Réserves absentes, stale ou non vérifiées : neutre.
- Âge subnet : moins de 30 jours, une absence reste provisoire et ne pénalise pas ; au-delà de 30 jours, une absence ne peut devenir rouge qu'après les contrôles propres au critère.

**À ne pas masquer :** certains modules actuels ne partagent pas encore la même définition pour Root Basket et Conviction. Ces divergences doivent être résolues par une décision métier et des tests de caractérisation avant de figer un moteur canonique.

## 6. Statuts visuels
- Vert : seuil positif satisfait et donnée vérifiée.
- Jaune : niveau intermédiaire vérifié.
- Rouge : seuil négatif vérifié ou absence confirmée selon les règles.
- Gris : contrôle en attente / pas encore exécuté.
- Bleu : donnée non exploitable, incomplète, périmée ou non confirmée ; neutre et sans pénalité.

Ne jamais convertir une erreur HTTP, un timeout ou un champ absent en zéro.

## 7. Performance et coûts
- Mutualiser les lectures de snapshots entre onglets.
- TaoSwap prioritaire ; fallback déclenché seulement si nécessaire.
- Cache par dataset avec TTL documenté et adapté à la vitesse de changement.
- Éviter les rafales d'appels à l'ouverture et les requêtes redondantes par subnet.
- Limiter concurrence, pagination, retries et timeouts.
- Réduire stockage et egress Supabase ; cible historique du propriétaire : base sous 500 MB.
- Préserver une compatibilité avec les offres gratuites de Vercel/Supabase autant que possible, sans sacrifier la fiabilité.
- Les TTL précis doivent être réconciliés avec le code actif et les contraintes de chaque endpoint avant d'être déclarés canoniques.

## 8. Sécurité
- Aucun secret réel dans Git, frontend, documentation ou conversation.
- Clés privées dans Vercel env, Supabase Edge Function Secrets ou Vault.
- Rotation, cooldown et quotas pour les clés de secours.
- API serverless avec validation des paramètres et allowlist de fournisseurs.
- RLS et permissions minimales.
- Les exports de configuration doivent exclure les valeurs sensibles.

## 9. Conditions de livraison
Une fonctionnalité est considérée terminée seulement après :
- tests unitaires des calculs et seuils ;
- tests d'intégration API ;
- contrôle de provenance, unités et fraîcheur ;
- vérification desktop et mobile ;
- absence d'erreur console bloquante ;
- vérification des quotas/cache ;
- Preview Vercel prête et validée ;
- documentation et changelog mis à jour.

La production et le domaine officiel ne changent qu'après validation explicite du propriétaire.
