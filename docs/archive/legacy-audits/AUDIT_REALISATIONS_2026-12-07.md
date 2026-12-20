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


## Extension éditoriale — dossiers supplémentaires du 7 décembre
Dossiers détaillés ajoutés au catalogue statique :
- SN25 UR : tableau de bord public, trafic chiffré, utilisateurs et fournisseurs ; compétition ouverte sur le routage.
- SN51 Lium : locations GPU facturées, crédits Gamma consommés et burns financés par les revenus du produit.
- SN53 Engy : volume d'inférence de plus de 3 000 milliards de tokens sur 30 jours et mécanisme de burn lié à l'usage.
- SN54 Yanez : ARR estimé communiqué par le fondateur, ventes et client social non nommé ; distinction explicite entre estimation et chiffre audité.
- SN61 RedTeam : pipeline d'intégration de trois banques Fortune 500, sans les présenter comme des contrats signés.
- SN64 Chutes : partenariat de lancement Tencent Cloud / Hy4 et clarifications publiques sur la politique de valeur.
- SN65 TPN : utilisateurs, exécutions payantes et défi de compression Gemma.
- SN99 Axonry : résultat rapporté sur Humanity's Last Exam avec comparaison circonscrite au benchmark.
- SN116 Carbon : lancement mainnet et première compétition de physique IA.
- SN127 Zils : top 10 JevBench avec un modèle d'environ 4 milliards de paramètres.
Les statuts et précautions sont intégrés dans chaque fiche. Les métriques provenant des équipes ou de la presse sont identifiées comme rapportées ; les pipelines ne sont pas assimilés à des ventes, les benchmarks à une preuve universelle, et les revenus estimés à des comptes audités.

### Sources supplémentaires
- UR SN25 : https://taodaily.io/ur-sn25-opens-live-dashboard-as-encrypted-traffic-hits-7-gb-per-minute/
- UR routage : https://taodaily.io/ur-sn25-opens-its-routing-algorithms-to-competition-on-apex-sn1/
- Lium / Gamma : https://taodaily.io/what-the-chain-says-about-gamma-47-7k-spent-but-bittensors-new-economy-is-just-getting-started/
- Lium burns : https://taodaily.io/manual-burns-are-becoming-a-real-economic-force-across-bittensor/
- Engy : https://taodaily.io/engy-sn53-handles-more-ai-tokens-than-venice-despite-28x-valuation-gap/
- Yanez : https://taodaily.io/how-yanez-sn54-moved-from-doubled-sales-to-an-estimated-500000-in-arr/
- RedTeam : https://taodaily.io/three-fortune-500-banks-are-now-in-redteams-pipeline/
- Chutes / Hy4 : https://taodaily.io/chutes-sn64-becomes-launch-partner-for-tencents-new-hy4-ai-model/
- Chutes / valeur : https://taodaily.io/chutes-breaks-its-silence-on-burns-locks-and-leadership/
- TPN, Axonry, Zils : https://taodaily.io/urnetwork-sn25-tpn-sn65-axonry-sn99-and-zils-sn127-deliver-major-milestones-on-bittensor/
- Carbon : https://taodaily.io/carbon-sn116-goes-live-on-bittensor-mainnet-with-first-physics-ai-challenge/

Déploiement vérifié après cette extension : commit `4d2b554854fa78fb2cd8bad897c089d6871418b8` publié avec l'état Vercel `READY` (déploiement `dpl_21PMJPESGg7JgNULhRU9ieTGSQaC`). L'alias `taozoom.vercel.app` pointe sur ce déploiement. Les six fichiers contrôlés (`15`, `16`, `17`, endpoint API, `index.html` et cet audit) correspondent au contenu du commit publié. Les quatre scripts JavaScript contrôlés passent une vérification de syntaxe. Le chargement réel dans un navigateur externe n'a toutefois pas pu être automatisé depuis cet environnement.
