# TaoZoom — contrôle de continuité complémentaire (7 décembre 2026, 12:30 UTC)

## Vérifications production depuis le précédent audit

### Exécutions planifiées
- Sur la fenêtre 11:31–12:30 UTC, les 101 réponses HTTP inscrites dans `net._http_response` sont toutes en HTTP 200.
- Aucun HTTP 4xx/5xx n'apparaît dans cette fenêtre.
- Le collecteur de santé a actualisé 134/134 subnets à 12:24:05 UTC, avec 134 mises à jour, 134 lignes d'historique et 0 erreur.
- Chain Events v16 a continué à enregistrer des blocs jusqu'à 12:30 UTC. Dernier lot : 15 blocs, HTTP 200, consensus 2-of-5, cinq RPC joignables, aucun échec déclaré.
- Chain Decoder v9 a traité des lots de 40 blocs jusqu'à 12:29 UTC, HTTP 200, sans échec déclaré.
- TaoZoom Collector v105 a poursuivi la rotation subnet jusqu'à SN64 à 12:29 UTC, avec 7 enregistrements et 7 lignes d'historique sauvegardés.
- Chain Indexer v19 a été confirmé par les journaux d'invocation : appel du 12:16:35 UTC, version 19, HTTP 200, durée 35,354 secondes.

### Rotation des indicateurs de santé
À 12:29 UTC, chaque indicateur tournant avait 134 entrées en base, mais seulement 106/134 fraîches sur 8 heures et 110/134 sur 14 heures :
- emission_split : 106/134 sur 8 h
- github : 106/134 sur 8 h
- lock : 106/134 sur 8 h
- miners : 106/134 sur 8 h
- owner_economics : 106/134 sur 8 h
- x : 106/134 sur 8 h
API et burn : 134/134 frais sur 8 heures.

Le détail des entrées périmées montre 28 subnets, SN65 à SN92. Le curseur du collecteur est à SN64 et progresse d'un subnet environ toutes les trois minutes. Le cycle est donc en cours de rattrapage ; il ne faut pas présenter la rotation comme achevée tant que ces 28 entrées ne sont pas renouvelées. Le prochain contrôle doit confirmer que le curseur dépasse SN92 et que les six indicateurs reviennent à 134/134 frais sur 8 heures.

### Root Basket history
- Dernière capture : 12:02:21 UTC.
- Contenu : 191 validateurs, 133 subnets, 3 fournisseurs concordants.
- La règle v19 demande une capture lorsque l'âge de la précédente atteint 3 h 45 (intervalle de 4 h moins une marge de 15 minutes), puis réessaie à chaque passage de l'indexeur.
- Au contrôle de 12:30 UTC, la prochaine capture n'était pas encore due. L'exécution planifiée de l'après-midi doit confirmer le rattrapage automatique.

### Incident et limites
- Un épisode HTTP 502 du collecteur de santé à 11:54 UTC avait affecté les appels subnet ; les cycles ultérieurs sont revenus en HTTP 200, notamment la collecte complète de 134 subnets à 12:24 UTC.
- Le suivi de deux heures des runs du collecteur contient 46 succès, un échec et un run partiel. L'échec est celui du 11:54 UTC ; le run partiel de 11:38 UTC correspond à une erreur GitHub 404 isolée pour SN47. Les exécutions suivantes ont repris.
- Les tâches cron Chain Events, Chain Decoder, Chain Indexer, Collector watchdog, Health Collector et Surface Health sont toutes actives.
- Aucun changement frontend n'a été effectué et aucun déploiement Vercel n'a été lancé. Les journaux Vercel restent inaccessibles via la connexion actuelle (403) ; le rendu du site public n'est donc pas certifié par cet audit.

## Conclusion à 12:30 UTC
L'infrastructure de collecte de chaîne fonctionne de manière régulière sur la fenêtre observée, avec cinq RPC disponibles et des réponses HTTP 200. La version v19 de l'indexeur est maintenant confirmée en production. En revanche, la rotation des six indicateurs de santé est encore incomplète (106/134 frais sur 8 heures) et doit terminer son rattrapage ; la capture Root Basket suivante doit également être observée. La disponibilité 24 h/24 n'est pas certifiée : il faut encore vérifier la fin de ces cycles et la continuité sur une période prolongée.


## Contrôle supplémentaire — 12:32 UTC

- L'indexeur v19 a de nouveau exécuté son cycle planifié à 12:31:28 UTC : HTTP 200, version 19 confirmée dans les journaux, durée 28,666 secondes.
- Le cycle a sauvegardé 135 prix Alpha avec les cinq RPC, TAO/USD, émission de bloc, Root Basket (191 validateurs, 133 subnets, 7 781 positions Alpha) et les poids d'émission des neuf subnets sélectionnés. Aucun échec n'était signalé dans le corps de réponse observé.
- Le collecteur de subnets a avancé de SN64 à SN65 à 12:32 UTC : HTTP 200, 7 enregistrements et 7 lignes d'historique sauvegardés.
- Les six indicateurs tournants sont passés de 106/134 à 107/134 frais sur 8 heures. Le rattrapage progresse, mais reste incomplet.
- Root Basket history n'a pas encore généré de nouvelle capture : la précédente date de 12:02:21 UTC et le délai de quatre heures moins quinze minutes n'est pas encore atteint. Ce n'est pas un échec à ce stade.
