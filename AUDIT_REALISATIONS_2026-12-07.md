# Audit de l’onglet Réalisations — 7 décembre 2026

## Objectif
Présenter les avancées concrètes de chaque subnet dans une fiche lisible en français, sur le modèle éditorial de REAX (SN92), sans confondre annonces, résultats techniques, déploiements et revenus vérifiés.

## Modifications
- Le flux de publications automatiques conserve la traduction des titres uniquement, conformément au choix éditorial. Les extraits originaux ne sont plus affichés dans l’interface afin d’éviter des fiches partiellement en anglais.
- Ajout d’un second service de traduction de secours pour les titres lorsque le premier service est indisponible. Si les deux échouent, le titre original reste visible avec un avertissement en français.
- Les fiches automatiques précisent en français qu’une publication repérée doit être vérifiée dans son contexte et ne prouve pas, à elle seule, un contrat exécuté ou un revenu.
- La fiche Cascade (SN91) possède désormais une introduction éditoriale dédiée, puis ses quatre avancées documentées.
- Le dossier REAX (SN92) inclut aussi le modèle REAX 1.3 : 98 contributions de miners, deux contributions sélectionnées et combinées, poids ouverts Apache 2.0 et classement publié sur le Jev Decision Index (74,0 parmi 274 modèles au moment de la publication).
- Correction d’un doublon de section de recherche pour REAX dans le script de couverture.
- Mise à jour des versions de scripts dans `src/index.html` pour invalider le cache navigateur.

## Sources éditoriales intégrées
- REAX 1.3 : https://taodaily.io/how-bittensor-miners-helped-build-one-of-ais-best-decision-models/
- REAX 1.4 : https://taodaily.io/sn92s-reax-1-4-tops-hugging-face-decision-index-beating-reference-model/
- REAX / Trishool : https://www.taosis.com/news/27757243
- Cascade (SN91) : liens documentaires conservés dans `src/assets/js/16-tz-realizations-coverage.js`.

## Couverture
Les fiches éditoriales statiques existantes couvrent notamment REAX, Score/Manako, OpenRoboto, Bitsec, Trishool, Vidaio, Zeus, Lium, Chutes, Hippius, Conjectures, Bitcast, Almanac, IOTA, SayGM, Targon, Engy et Cascade. Les autres subnets conservent la recherche automatique par numéro et nom du projet ; l’absence de résultat n’est pas présentée comme une preuve d’inactivité.

## Limites et vérification
- Les titres des publications sont traduits ; les pages externes restent la référence pour les détails techniques et la méthodologie.
- Une annonce de partenariat, un benchmark publié ou un produit présenté n’est pas assimilé à un revenu encaissé.
- Les montants commerciaux ne sont pas inventés en l’absence de données publiques.
- Les modifications ont été poussées sur la branche `health-candidate`. Le déploiement de production a été demandé sur le commit des réalisations, mais Vercel l’a refusé avec `402 payment_required` : la limite gratuite de plus de 100 déploiements par jour est atteinte. Les fichiers sont bien enregistrés sur GitHub ; le site public conserve l’ancienne version jusqu’à la réouverture du quota. Aucun changement de formule payante n’a été effectué.
