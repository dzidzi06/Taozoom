# Snapshots historiques centralisés

La fonction Edge `taozoom-snapshot-collector` conserve les réponses déjà mises en cache par le proxy interne TaoZoom. Elle ne contacte pas directement les fournisseurs de données.

## Fréquences
- Prix TAO : un snapshot toutes les 15 minutes.
- Métriques subnet, pools et émissions : un snapshot toutes les 4 heures.
- Rétention : 90 jours, avec purge lors d'une collecte complète de 4 heures.

Les snapshots de métriques, pools et émissions couvrent actuellement les 134 entrées publiées par les routes utilisées, y compris le netuid 0. Le nombre réel d'entrées est conservé dans `row_count`.

## Sécurité
- La table `public.taozoom_market_snapshots` a RLS activé.
- Lecture publique seule pour `anon` et `authenticated`.
- Aucun droit public d'insertion, de modification ou de suppression.
- Les écritures sont effectuées par la fonction Edge avec la clé serveur, après validation du jeton collector conservé dans Vault.
- Le jeton et la clé serveur ne sont jamais stockés dans le dépôt.

## Coût et limites
Les appels de collecte relisent les routes internes préchauffées. Ils réutilisent donc les caches existants au lieu de multiplier les appels aux API externes. La fréquence de quatre heures pour les gros jeux de données limite le volume stocké ; le prix TAO est conservé plus finement.

Une panne de collecte ne crée pas de faux zéro : aucun snapshot n'est inséré pour un dataset en erreur. L'historique commence à la mise en service et ne reconstitue pas rétroactivement les données antérieures.
