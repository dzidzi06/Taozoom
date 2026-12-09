# Snapshots historiques centralisés

La fonction Edge `taozoom-snapshot-collector` collecte les données directement depuis les fournisseurs publics quand c'est possible, puis conserve un instantané persistant dans Supabase. Les routes internes Vercel restent un repli de transport, mais uniquement si leur cache n'est ni marqué `STALE` ni plus ancien que la fenêtre autorisée pour le dataset.

## Sources et fréquences

| Jeu de données | Source primaire | Fréquence cible | Rétention |
|---|---|---:|---:|
| Prix TAO | API publique TAO | 15 min | 90 jours |
| Métriques des subnets | API publique TAO | 4 h | 90 jours |
| Pools des subnets | API publique TAO | 4 h | 90 jours |
| Émissions des subnets | API publique TAO | 4 h | 90 jours |
| Métriques réseau Taoswap | API publique Taoswap | 15 min | 90 jours |
| Historique réseau Taoswap 30 jours | API publique Taoswap | 1 fois/jour | 3 copies quotidiennes |

Les instantanés larges des métriques, pools et émissions couvrent les entrées publiées par les routes utilisées, y compris le netuid 0. Le nombre réel d'entrées est conservé dans `row_count`.

## Déclenchement et reprise

- Le cron marché est planifié toutes les 15 minutes.
- Les gros datasets sont relancés en fonction de leur dernier `snapshot_slot` réellement enregistré, et non d'une fenêtre horaire fixe.
- Si une lecture de fraîcheur échoue, le collecteur tente une collecte large plutôt que de supposer que les données sont récentes.
- Chaque dataset conserve son dernier succès, sa dernière tentative, sa source et sa dernière erreur dans `taozoom_collector_state`.
- Une réponse source trop ancienne est rejetée. Aucun snapshot périmé n'est re-étiqueté comme actuel.
- Une panne n'écrase pas le dernier snapshot valide et ne crée pas de faux zéro.

## Surveillance

L'API santé contrôle les six datasets marché et les onze datasets blockchain. Chaque statut expose l'âge de la donnée et le dernier horodatage connu. Le statut global affiché dans l'en-tête du site combine les deux collectes : à jour, dégradé ou indisponible.

## Sécurité

- La table `public.taozoom_market_snapshots` a RLS activé.
- Lecture publique seule pour `anon` et `authenticated`.
- Aucun droit public d'insertion, de modification ou de suppression.
- Les écritures sont effectuées par les fonctions Edge avec une clé serveur, après validation du jeton collector conservé dans Vault.
- Le jeton et les clés serveur ne sont jamais stockés dans le dépôt.
- La vue `taozoom_backup_chain_latest` est réservée à `service_role` et sert à la surveillance privée ainsi qu'à l'export de récupération.

## Limites

Les routes Vercel de secours et la source directe TAO peuvent dépendre du même fournisseur de données : elles ne constituent donc pas deux fournisseurs indépendants. Les données Taoswap ont une source primaire directe, mais pas encore de fournisseur secondaire équivalent validé. Si la source primaire et le repli échouent, TaoZoom conserve le dernier snapshot valide et indique son âge.

Les snapshots commencent à la mise en service et ne reconstituent pas rétroactivement les données antérieures. Les historiques complets restent soumis à la politique de rétention ci-dessus.


## Détails Taoswap par subnet

La fonction `taozoom-snapshot-collector` traite 34 subnets par exécution, toutes les 15 minutes. Un cycle complet couvre donc environ 135 subnets en une heure.

- Source primaire : endpoint public Taoswap `/v2/subnets/{netuid}`.
- Repli réseau : proxy TaoZoom avec cache limité en âge ; il ne constitue pas un fournisseur indépendant, car il interroge le même service Taoswap.
- Stockage : une ligne par netuid dans `public.taozoom_subnet_details`. Le payload valide précédent n'est jamais remplacé par une réponse vide ou une erreur.
- En cas d'échec, la dernière tentative et son erreur sont enregistrées séparément.
- La table autorise la lecture publique, mais seules les fonctions Edge avec la clé serveur peuvent écrire.
- La fiche subnet lit d'abord le snapshot Supabase et ne contacte le proxy que si aucun snapshot n'existe.

La cadence de 34 subnets par quart d'heure limite la charge fournisseur et évite 135 appels externes à chaque ouverture de fiche. Les subnets non servis par l'API Taoswap restent explicitement marqués comme manquants ; leurs données blockchain continuent d'être disponibles séparément.

### Compactage et couverture vérifiés

Les 135 subnets ont été collectés et vérifiés. Les grosses listes de neurones ne sont pas conservées dans cette table : leurs montants quotidiens par rôle sont calculés avant stockage et conservés dans `role_amounts_tao`. La taille moyenne observée est d'environ 2,7 kB par payload, sans perte des montants Miners / Validators / Owner nécessaires à la répartition.
