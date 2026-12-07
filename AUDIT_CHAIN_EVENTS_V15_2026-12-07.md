# TaoZoom — correction du curseur Chain Events, 7 décembre 2026

## Correction appliquée

La fonction `taozoom-chain-events` utilisait le plus petit finalized head parmi tous les RPC joignables. Un seul nœud en retard pouvait donc limiter inutilement le curseur, même lorsque deux autres nœuds avaient déjà finalisé les blocs suivants.

Le ciblage utilise désormais le **deuxième finalized head le plus élevé**. Cela garantit qu'au moins deux RPC joignables ont finalisé le bloc cible. Chaque RPC ne vote sur un hash de bloc que si son propre finalized head couvre ce bloc. Le consensus des hashes reste 2-of-4; aucune donnée non finalisée ne peut faire avancer le curseur.

Correction secondaire : l'attribution du fournisseur de métadonnées en mode archive fallback reprend désormais le fournisseur réellement utilisé, au lieu d'étiqueter systématiquement OnFinality.

## Déploiement et test

- Fonction : `taozoom-chain-events`
- Version active : **v15**
- Vérification de configuration : JWT reste désactivé car la fonction valide son jeton interne.
- Déclenchement manuel via la file HTTP Supabase : requête 1293
- Réponse : **HTTP 200**
- Statut : `complete`
- Durée : **16,452 ms**
- Blocs traités : **60/60**
- Curseur précédent : 9 667 728
- Nouveau curseur : **9 667 788**
- Finalized head cible : 9 669 484
- Têtes RPC observées : Opentensor 9 669 484, Blockmachine 9 669 484, OnFinality 9 669 483, archive Opentensor 9 669 483
- Échecs : aucun
- Consensus : 2-of-4

Le test confirme que v15 s'exécute et enregistre un lot complet. Le retard historique reste d'environ **1 696 blocs** au moment du test; il n'est pas encore résorbé.

## Qualité des données historiques

Sur les deux dernières heures avant ce contrôle, 2 390 blocs étaient enregistrés :
- 1 268 blocs avec confiance 2-of-4 (dont quelques blocs avec trois réponses concordantes)
- 1 122 blocs avec `single-archive-fallback`

Le fallback archive permet de préserver les événements historiques lorsque plusieurs RPC ont élagué leur état. Il reste toutefois une source unique et est conservé comme confiance dégradée; il ne doit pas être présenté comme un consensus multi-RPC.

## Capacité de rattrapage

Le collecteur conserve 60 blocs par exécution, toutes les trois minutes. Le dernier test a pris environ 16,5 secondes. Le débit théorique est de 20 blocs/minute. Le réseau avançant autour de 5 blocs/minute dans les captures comparées, le rattrapage devrait continuer à réduire le retard si les durées et les succès restent stables. Cette estimation n'est pas une garantie.

## À poursuivre

1. Vérifier plusieurs exécutions planifiées de v15 et l'évolution du curseur.
2. Surveiller la proportion de blocs en `single-archive-fallback`.
3. Laisser terminer la rotation Santé des 134 subnets avant de certifier la fraîcheur de tous les indicateurs.
4. Ne pas annoncer de disponibilité 24/7 garantie sur la seule base de ce test.

Aucun déploiement Vercel n'est nécessaire : seul le backend Supabase a changé.


## Vérification complémentaire — 10:09 UTC

Deux exécutions v15 consécutives sont maintenant confirmées :

| Heure UTC | Résultat | Blocs | Durée |
|---|---|---:|---:|
| 10:07 | HTTP 200 | 60/60 | 16,91 s |
| 10:09 | HTTP 200 | 60/60 | 11,47 s |

Le curseur est passé de 9 667 728 à 9 667 848. Les exécutions planifiées continuent donc à avancer par lots complets après le changement de quorum.

## Santé des 134 subnets — 10:08 UTC

- API : 134/134 données fraîches sur 8 h.
- Burn : 134/134 données fraîches sur 8 h.
- Indicateurs tournants (emission split, GitHub, lock, miners, owner economics, X) : 59/134 frais sur 8 h, 68/134 sur 14 h.
- Owner : 3/133 frais sur 8 h; fréquence prévue quotidienne.

La rotation continue, mais elle n'est pas encore complète. Les indicateurs tournants doivent atteindre 134/134 avant de déclarer la couverture fraîche.

## Avis Supabase

L'analyseur de performance signale sept index inutilisés (niveau information). Aucun index n'a été supprimé : une suppression pourrait dégrader des requêtes futures et n'est pas justifiée par cet avis seul. Aucun avis de santé Supabase n'a été remonté.
