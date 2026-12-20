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


## Correction de la notation Santé — 7 décembre 2026

À la demande de l'utilisateur, les couleurs des indicateurs de la page principale ont été revues pour éviter que des informations mesurées et utiles restent artificiellement jaunes.

- GitHub : vert si le dépôt officiel est identifié et comporte au moins un commit sur 30 jours ; rouge si le dépôt est confirmé mais sans commit sur la période.
- X : vert si un compte ou une publication officielle est attribuable ; une absence confirmée reste rouge.
- API : vert si au moins une interface fonctionne et qu'aucune interface vérifiée n'est en échec ; état partiel/dégradé reste jaune.
- Burn : vert si la couverture des cinq champs économiques est complète et qu'un burn ou achat owner est mesuré ; l'absence de buyback reste explicitement visible dans le détail et n'est pas assimilée à un buyback positif.
- Lock : vert si l'auto-lock est actif ou si au moins 50 % de l'Alpha du hotkey owner est verrouillée ; rouge si moins de 10 % ou si le verrouillage est décroissant ; intermédiaire reste jaune.
- Mineurs : vert à partir de 20 coldkeys avec incentive positif ; jaune entre 1 et 19 ; rouge à zéro.
- Owner : vert lorsque l'identité owner et sa part de supply sont mesurées ; le pourcentage de concentration reste affiché dans le détail et ne signifie pas que cette concentration est souhaitable.
- Les données périmées ou non vérifiées restent bleues/neutres ; la fraîcheur est séparée de la couleur du signal.
- Les indicateurs d'économie owner conservent leurs alertes rouges lorsqu'une émission supplémentaire attribuée à des UID owner est détectée. Aucune alerte défavorable confirmée n'est convertie en vert.

Code modifié dans `src/assets/js/01-app.js`. Syntaxe JavaScript vérifiée avec succès après les deux commits : `f3fdc20bee319f0c792ca7f46630a3f714d86c06` et `1ee5db5230aed0f5a6de1ae95b64ab38d32907af`. Ce changement est frontend : le déploiement Vercel et le rendu public doivent être contrôlés séparément avant de déclarer la correction visible sur le site.


### Vérification Vercel de la correction Santé
- Déploiement frontend créé depuis le commit `1ee5db5230aed0f5a6de1ae95b64ab38d32907af` : `dpl_3qhTBnpANtyFGBtAYsuaRq5K3J4u`.
- État Vercel : `READY`, branche `health-candidate`.
- L'API de déploiement confirme que l'alias `taozoom.vercel.app` est attaché à ce déploiement.
- La promotion explicite via l'API Vercel a renvoyé 404 « Project not found » ; l'alias est néanmoins listé sur le déploiement READY. L'ouverture visuelle du domaine via l'outil de navigation n'a pas abouti, donc le rendu écran n'a pas pu être contrôlé.


## Notation des réalisations — 7 décembre 2026

La notation des bulles de l'onglet Réalisations a été recalibrée. Le vert indique un jalon déjà livré ou un résultat effectivement obtenu : benchmark publié avec résultat, modèle/produit disponible, déploiement présenté, activité commerciale mesurée, usage constaté, flux Gamma observé, ou lancement mainnet avec défi actif. Le jaune reste réservé aux partenariats annoncés, pipelines commerciaux, pilotes annoncés, programmes ouverts et promesses non encore livrées. Le rouge signale une information de faible pertinence éditoriale ; il ne signifie pas que le subnet est mauvais.

Exemples attendus : REAX SN92 (REAX 1.4 et 1.3, modèles publiés et classements obtenus) en vert ; Lium (facturations GPU rapportées et crédits Gamma consommés) en vert ; Engy (volume d'inférence mesuré) en vert ; Axonry et Zils (résultats de benchmarks rapportés) en vert ; RedTeam (banques encore dans le pipeline) en jaune ; OpenRoboto (accord de collecte annoncé) en jaune. Les limites méthodologiques et la distinction annonce / réalisation restent dans les textes.

Modifications : `src/assets/js/18-tz-realizations-relevance.js`, `src/api/taodaily.js`, `src/assets/css/taozoom.css`, cache-busting des scripts dans `src/index.html`. Syntaxe JavaScript vérifiée avant commit.


### Limite de déploiement — bulles Réalisations
- La correction est sauvegardée sur `health-candidate` dans les commits successifs, dernier commit de logique : `b63f48f7fdca002d8f28c1e5365019f4126c9a1d`.
- Les déploiements Vercel intermédiaires des commits de logique et de style ont été créés en état `READY`.
- La tentative de déploiement final de l'ensemble a été refusée par Vercel : HTTP 402 `api-deployments-free-per-day`, quota gratuit de 100 déploiements atteint, nouvelle tentative possible après 24 h.
- Le dernier script de notation (commit `b63f48f7fdca002d8f28c1e5365019f4126c9a1d`) est donc sauvegardé sur GitHub mais son inclusion dans le site public n'est pas encore confirmée. Ne pas annoncer la correction comme visible en production avant un nouveau déploiement.


## Localisation française du tableau de bord — 7 décembre 2026, 21:28 CET

- Traduction des libellés principaux de navigation : Explorateur, Panier Root, Indicateurs, Revenus ; titres et en-têtes principaux francisés.
- Traduction des onglets de détail subnet : Vue d’ensemble, Graphique, Informations, Transactions, Réalisations.
- Traduction des libellés visibles concernant le propriétaire, les mineurs, les validateurs, les mises en jeu, les retraits, les rachats et les indicateurs de santé.
- Dans « Réalisations », le serveur filtre maintenant les publications du subnet avant de traduire les 12 titres présentés. Cela évite de laisser en anglais des titres spécifiques à un subnet parce qu’ils se trouvaient au-delà des 12 premiers résultats du flux global.
- Si un service de traduction est momentanément indisponible, l’interface affiche un message explicatif en français plutôt qu’un titre anglais brut.
- Les identifiants HTML utilisés par les scripts ont été vérifiés après les changements de libellés ; les scripts concernés passent la vérification de syntaxe JavaScript.
- Fichiers modifiés : `src/index.html`, scripts `01`, `03` à `07`, `10`, `12`, `14`, `17`, et les deux copies de l’API Tao Daily.
- Déploiement public : non confirmé. La dernière tentative de déploiement complet de l’interface avait été bloquée par la limite quotidienne gratuite Vercel ; l’API Vercel renvoie actuellement « projet introuvable » avec l’identifiant de projet connu. Les modifications sont sauvegardées sur la branche `health-candidate`, mais elles ne doivent pas être considérées comme visibles sur le site tant qu’un déploiement READY et l’alias public n’ont pas été vérifiés.


### Mise à jour finale du déploiement — 21:36 CET
- Tête de branche après les derniers correctifs français : `87f03936860fb9966f6d0a1c2c4eab146ff7c15f`.
- Alias public toujours rattaché à `dpl_77LyrgJy84WAFB2Paw4kH8Q5Zika` (READY, commit `242953d82744acdfd6428ee24998606b33e02662`).
- Tentative explicite de déploiement de la tête de branche : HTTP 402, délai de réessai 86 400 secondes. La dernière version complète des traductions n’est donc pas encore en production.
- Le nom de projet `taozoom` permet d’accéder aux déploiements Vercel ; l’identifiant de projet passé comme nom est refusé. L’alias a été confirmé en omettant le filtre projectId.


### Vérification du classement des couleurs déjà publié
- Le déploiement auquel pointe `taozoom.vercel.app` est `dpl_77LyrgJy84WAFB2Paw4kH8Q5Zika`, état `READY`, commit `242953d82744acdfd6428ee24998606b33e02662`.
- Lecture des fichiers au commit déployé : `src/assets/js/18-tz-realizations-relevance.js` contient bien le classement des réalisations concrètes ; `src/assets/css/taozoom.css` contient le style vert `.tz-realization-status.achieved`. Le filtre des publications par subnet avant traduction et le repli français de l’interface Réalisations sont également présents dans les fichiers de ce déploiement.
- Le classement vert est donc inclus dans la version publique. Les derniers ajustements de langue dans les indicateurs Santé, les panneaux Revenus et certains libellés de détail sont postérieurs à ce commit et attendent le prochain déploiement.


## Diagnostic et correctifs de chargement — 8 décembre 2026

- Vérification des journaux Supabase sur la fenêtre 08:55–09:57 UTC : les appels Edge Function visibles pour le collecteur, le décodeur, les événements de chaîne, le contrôle de santé et les événements du propriétaire répondent en HTTP 200 dans l'échantillon consulté.
- Le point de charge le plus notable côté interface est confirmé : `taozoom-health` renvoie environ 1,02 Mo et prend environ 3,1 s en moyenne sur les deux appels observés. Les événements du propriétaire observés répondent en environ 0,85 s en moyenne.
- Cause de lenteur dans le démarrage du navigateur : les scripts externes étaient exécutés de façon synchrone dans l'en-tête, y compris Chart.js, et le premier chargement attendait la fin de la lecture de tous les snapshots de chaîne avant de démarrer les appels API de secours.
- Correctifs appliqués dans `src/index.html` : scripts externes passés en `defer` dans leur ordre d'origine, préconnexion aux domaines utilisés, version du script principal actualisée.
- Correctifs appliqués dans `src/assets/js/01-app.js` : lecture du snapshot de chaîne lancée en arrière-plan avec une attente initiale plafonnée à 2,5 s ; les API principales démarrent ensuite en parallèle ; une réponse de snapshot arrivée pendant les appels API est encore intégrée avant le rendu si elle est disponible. Les replis utilisent immédiatement le snapshot local validé au lieu d'attendre un rafraîchissement réseau encore en cours. Les appels au snapshot central ont un délai maximal de 6 s et les appels API principaux sont limités à deux tentatives de 8 s.
- Aucune donnée ni aucun onglet n'a été supprimé. Les caches locaux, les snapshots validés, les replis serveur et le rafraîchissement périodique sont conservés.
- Limites de vérification : l'API de journaux Vercel refuse l'accès (HTTP 403) et les URL publiques ne sont pas accessibles depuis l'environnement de contrôle ; le test visuel réel dans un navigateur n'a donc pas pu être exécuté. Les journaux Supabase consultés ne remplacent pas un test complet du navigateur.
- Les changements sont enregistrés ensemble dans un seul commit sur `health-candidate` afin d'éviter de multiplier les déploiements. La production ne sera déclarée corrigée qu'après un déploiement Vercel READY correspondant au commit et une vérification de l'alias public.


## Allègement de la réponse Santé — 8 décembre 2026

- Mesure PostgreSQL : les 135 lignes `emission_split` contenaient environ 1,77 Mo de tableaux `points` ; les 135 lignes `owner_economics` environ 674 Ko de tableaux `points`. Ces historiques ne sont pas nécessaires à l'affichage des pastilles de santé.
- Le proxy `src/api/health.js` calcule maintenant les indicateurs booléens nécessaires à la validation (présence de montants d'émission positifs, émissions owner supplémentaires, montant owner mesuré), puis retire uniquement les tableaux volumineux `points`, `owner_uids`, `miners` et `lock_entries` de la réponse compacte. Les enregistrements PostgreSQL et les historiques stockés ne sont pas modifiés.
- Les règles de validation frontend sont adaptées pour lire ces résumés compacts et conserver les mêmes décisions de statut. Les champs scalaires nécessaires aux tooltips, à l'owner network et au détail de conviction restent transmis. Les deux marqueurs de compactage sont portés directement par les résumés booléens utiles, sans marqueur supplémentaire redondant.
- La réponse expose des en-têtes de diagnostic avec la taille avant/après compactage pour mesurer le gain réel lors des prochains appels ; les longueurs de corps avant/après sont mesurées en caractères pour le diagnostic, sans dépendance à une API de runtime particulière.
- Version du script principal actualisée pour invalider le cache navigateur.
- Vérifications : syntaxe API et frontend contrôlée ; calculs des indicateurs compacts comparés à la méthode historique sur les 135 subnets ; aucun écart de logique attendu, 118 lignes owner avec émissions supplémentaires détectées par les mêmes champs, 132 lignes owner avec montants positifs mesurés et 133 lignes emission_split avec montants positifs. Le calcul PostgreSQL estime la taille JSON des lignes Santé à environ 4,3 Mo avant et 2,1 Mo après compactage (réduction d'environ 53 %, avant compression HTTP). Le déploiement READY et l'alias public restent à confirmer. Aucun test visuel navigateur n'est revendiqué sans accès à un navigateur de production.


- Optimisation complémentaire : les valeurs Santé sont désormais projetées sur les seuls champs réellement consommés par les pastilles, leurs infobulles, le détail du verrouillage et le regroupement des coldkeys owner. Les champs historiques détaillés restent stockés dans PostgreSQL ; ils ne sont plus transférés à chaque ouverture de la page principale. Les indicateurs calculés à partir des tableaux complets sont résumés avant projection.


- Mesure PostgreSQL après projection finale des champs : volume cumulé des objets `value` des indicateurs Santé pour 135 subnets, 3 866 071 caractères avant contre 349 831 après, soit **91,0 % de réduction** sur les objets de valeurs (avant compression HTTP). Les historiques complets restent en base et les champs consommés par l'interface sont conservés.


## Correction fiches subnet — 8 décembre 2026

- Diagnostic : `06-tz-subnet-tabs-js.js` créait les onglets `overview/chart/infos/trades/realisations`, puis `07-tz-tabs-recovery-js.js` réinitialisait le même panneau avec une autre liste (`overview/chart/infos/trades/rootbasket`). Les deux gestionnaires pouvaient se concurrencer et l'onglet Réalisations pouvait être masqué ou les activations devenir incohérentes.
- Correction : liste d'onglets unifiée dans le script principal avec `Réalisations` et `Panier Root`. Le script de récupération détecte maintenant une initialisation complète et n'ajoute pas un second gestionnaire.
- Ouverture : la fiche s'affiche désormais sans attendre la requête de santé du subnet. Les données de santé se chargent en arrière-plan. Un identifiant absent du dernier relevé affiche un message explicite au lieu de provoquer une exception lors de la lecture de `name`.
- Cache navigateur : versions des scripts mises à jour pour forcer le chargement des corrections.
- Vérification : syntaxe JavaScript des trois scripts modifiés validée. La vérification visuelle de bout en bout doit encore être confirmée sur le site public après déploiement.


## Retrait de l'onglet non demandé et sécurisation du secours — 8 décembre 2026

- Retrait de « Panier Root » / « Validateur du panier Root » de la fiche individuelle d'un subnet. Le tableau global Panier Root reste dans son onglet principal dédié, inchangé.
- Les cinq onglets de la fiche subnet sont désormais uniquement : Vue d’ensemble, Graphique, Informations, Transactions et Réalisations.
- Le script de secours ne doit plus créer de sixième onglet. Il reconnaît maintenant une structure principale déjà complète dès que le panneau Réalisations existe et évite de la reconstruire.
- Vérification syntaxique des deux scripts modifiés : OK. Cache navigateur renouvelé. Déploiement et test visuel public à confirmer.


## Chargements asynchrones des fiches subnet — 8 décembre 2026

- Diagnostic complémentaire : l'ouverture attendait séquentiellement les requêtes GitHub (statistiques de commits puis métadonnées du dépôt) avant de lancer les détails on-chain et le graphique. Une requête GitHub lente pouvait donc laisser la fiche partiellement chargée.
- Correction : chargement GitHub déplacé en tâche indépendante ; chaîne et graphique démarrent immédiatement en parallèle. Les erreurs GitHub ne bloquent plus le reste de la fiche. Les réponses GitHub d'une ancienne fiche ne peuvent plus écraser les champs de la fiche actuellement sélectionnée.
- Vérification syntaxique du script principal : OK. Cache navigateur renouvelé. Test visuel public toujours nécessaire pour certifier l'expérience sur mobile.


## Contrôle complémentaire — 2026-12-08 12:25 UTC

### Contrôles publics effectués
- Page publique `https://taozoom.vercel.app/` : HTTP 200.
- Scripts JS référencés par la page (01, 03–08, 15–18 et 09–13) : tous répondent HTTP 200 au contrôle.
- API `/api/data?path=/subnets/latest`, `/subnet-pools/latest`, `/subnet-emissions/latest` : HTTP 200 ; 136 entrées chacune, netuid 0 à 135 (le frontend exclut netuid 0).
- API `/api/economics?netuid=92`, `/api/health?netuid=92`, `/api/taodaily?netuid=92` : HTTP 200.
- Le chemin `/api/data` sans paramètre `path` répond 404 ; c'est le comportement attendu du routeur, qui exige `path`.

### Défaut fonctionnel corrigé
- La fonction `openDetail` ne relançait plus le rendu initial du graphique après l'ouverture d'une fiche subnet. Le graphique pouvait donc rester vide tant qu'une période n'était pas sélectionnée manuellement.
- Le rendu initial `drawChart('24h')` est rétabli en parallèle du chargement on-chain.
- Recherche du subnet rendue tolérante aux identifiants chaîne/nombre avec `Number(s.netuid)===id`.
- Version du script d'onglets incrémentée pour invalider le cache navigateur.

### Limites de vérification
- Les contrôles HTTP valident la disponibilité des fichiers et API, pas le fonctionnement visuel de chaque interaction dans un navigateur mobile.
- L'API Vercel de gestion des déploiements a renvoyé 403 Forbidden lors de la vérification ; l'état READY du nouveau déploiement ne peut donc pas être confirmé par cette voie.
- Vérification post-déploiement nécessaire : ouverture d'une fiche subnet, affichage du graphique, navigation entre les cinq onglets, fermeture/réouverture et test sur mobile.


## Correctif navigation fiches subnet — 2026-12-08

- Diagnostic : l'ouverture d'une fiche déclenchait deux chargements OHLC/événements en parallèle (appel depuis openDetail et MutationObserver du script d'onglets).
- Le script de récupération des onglets observait auparavant toutes les mutations de tout le document, alors que la fiche est présente statiquement dans index.html.
- Correction : chargement du graphique différé jusqu'au clic sur l'onglet « Graphique » ; un seul chargement par subnet sélectionné ; suppression de l'observateur global de récupération ; récupération exécutée une seule fois à l'initialisation.
- L'onglet global « Revenus » et son panneau #tz-revenue restent dans le conteneur principal ; aucun déplacement de ce panneau n'est effectué par le correctif.
- Scripts 01-app.js, 06-tz-subnet-tabs-js.js et 07-tz-tabs-recovery-js.js vérifiés par compilation syntaxique JavaScript après modification.
- Commit du cache HTML : b5390d4c2f32d39293c303873f73e8863fe03d90.
- Publication non confirmée : la page publique sert encore les anciennes versions des scripts. L'API Vercel renvoie 403 à la consultation et à la création de déploiement ; aucun accès CLI local autorisé n'est disponible ici. Ne pas considérer le correctif comme actif en production tant que les URL publiques ne servent pas les versions navfix1.


## Correctif navigation principale mobile — 2026-12-08

- Retour utilisateur : aucun changement visible après le correctif des scripts de fiche subnet.
- Nouveau diagnostic : la navigation globale `.tz-tabs` était définie en flex sans retour à la ligne ni grille mobile. Sur un écran étroit, les quatre boutons pouvaient se comprimer et se décaler, notamment « Revenus ».
- Correction CSS : grille stable à quatre colonnes sur grand écran et deux colonnes sur mobile ; largeur minimale contrôlée, boutons centrés, libellés non coupés.
- Cache CSS invalidé dans `src/index.html` : `taozoom.css?v=20261208-navgrid1`.
- Commits : CSS `5945ae14d6037c40f40ab83fdbec3fc2ee4131dd` ; HTML `3cdd0986ee57c23b3019552cf942859ba373038e`.
- À vérifier en production : la page publique doit référencer `navgrid1`, puis contrôler visuellement les quatre onglets sur mobile et la navigation après fermeture d'une fiche subnet. La validation visuelle réelle sur le téléphone n'est pas disponible depuis cet audit.


## Correctif clics des onglets de fiche subnet — 2026-12-08

- Retour utilisateur : le clic sur « Graphique » ou sur les autres sections de la fiche déclenche encore un blocage.
- Reprise du chemin d'exécution des onglets : le gestionnaire de navigation ne doit pas laisser une erreur de chargement du graphique interrompre l'interaction. Le subnet actif est désormais exposé explicitement via `window.__tzSelectedSubnet`, mis à jour à chaque ouverture de fiche ; l'appel du graphique vérifie cet identifiant et capture les erreurs asynchrones pour les afficher dans le panneau.
- Fichiers modifiés : `01-app.js`, `06-tz-subnet-tabs-js.js`, références de cache dans `index.html`.
- Vérification syntaxique JavaScript : OK pour les deux scripts.
- Vérification publique : la page `https://taozoom.vercel.app/` référence désormais les versions `navfix2` des deux scripts. Les fichiers JS publics correspondants sont accessibles via les URLs versionnées.
- Limite : aucune session de navigateur mobile réelle n'est disponible ici ; le clic réel sur chaque onglet doit encore être confirmé sur l'appareil.
- Commits : `c24c1144ef1ec892badf49982e47abda96d0a220`, `f9763a31217c2f3ca7255342ed5b2d31070ee45c`, `2b1c3c80fd85de6f73d7ca41f192a50f320c39a3`.


## Diagnostic démarrage lent — 2026-12-08

- Retour utilisateur : TaoZoom est difficile à charger alors que les autres sites fonctionnent normalement.
- Analyse du démarrage dans `01-app.js` : la page attendait les quatre réponses distantes principales avant d'afficher les lignes du tableau. Chaque appel API peut faire deux tentatives avec un délai de 8 secondes, ce qui peut retarder l'affichage en cas de fournisseur lent.
- Correctif : afficher immédiatement le dernier snapshot déjà enregistré dans le navigateur (API locale ou snapshot Subtensor), puis poursuivre l'actualisation distante. Le cache reste explicitement signalé comme cache et ne doit pas être présenté comme du direct.
- Fichiers : `src/assets/js/01-app.js`, cache-busting dans `src/index.html` (`20261208-cacheboot1`).
- Syntaxe JS vérifiée : OK.
- Commits : `c54629ca2b7bb9e8c1cebf9bdc27055279ffe84a`, `a52f236610fce6b5d648fb959415e97a61b8db81`.
- Limites de diagnostic : les API Vercel de journaux et d'historique de déploiement ont refusé l'accès (403). Aucun test réel de navigation mobile ni mesure réseau depuis le téléphone n'a été possible. La page publique doit encore être vérifiée pour confirmer le nouveau fichier chargé.


## Correctif de démarrage — 2026-12-08
- Constat : Chart.js était chargé comme script différé externe avant les scripts applicatifs. Le navigateur exécute les scripts `defer` dans l'ordre et peut donc retarder l'initialisation de TaoZoom si le CDN répond lentement.
- Correction : suppression du chargement initial de Chart.js dans `index.html`; ajout d'un chargeur à la demande dans `01-app.js`, appelé lors du rendu du graphique; l'onglet Graphique attend explicitement la bibliothèque avant de construire les chandeliers.
- Vérifications locales du contenu source : `new Function(...)` passe pour `01-app.js` et `06-tz-subnet-tabs-js.js`; cache-busting mis à jour vers `20261208-lazychart1`.
- Commits : `1e0e0339a0e5e24589904a9538ee3f66057d11eb` (application), `06a0b7be740d03505f115ef2c649da52fff5836a` (graphique), `dee5b6f3f54bab928ccd703b64ab1d6314bb7c9a` (HTML).
- Limite : les sources ont été sauvegardées sur la branche `health-candidate`; le chargement effectif des scripts et le comportement dans un navigateur public restent à confirmer après le déploiement Vercel. Ce correctif ne constitue pas une garantie de disponibilité 24 h/24.


## 2026-12-09 — Réduction du coût du script Santé

- Constat : le script Santé observait auparavant tout le document (body, sous-arbre complet et attributs title) et relançait mount() à chaque mutation. Or mount() reparcourait tous les indicateurs de santé sur toute la page. Les rendus fréquents du tableau pouvaient donc multiplier les parcours DOM et contribuer aux ralentissements.
- Correction : initialisation unique du panneau d’aide ; observation limitée au corps du tableau #rows ; traitement uniquement des nouveaux nœuds ajoutés pour retirer les infobulles des indicateurs.
- Contrôle : syntaxe JavaScript vérifiée avec new Function. Référence HTML cache-bustée vers 20261209-observer-scope1.
- Limite : correction enregistrée sur health-candidate. Le contrôle du déploiement public reste bloqué par les réponses Vercel 403 ; aucune confirmation de mise en production n’est revendiquée.


## 2026-12-09 — Allègement de l’ouverture des fiches subnet

- Constat : un clic sur un subnet déclenchait trois appels TaoMarketCap, cinq appels secondaires, puis jusqu’à quatre appels de secours si une seule des deux sources principales échouait. La lecture de l’historique des transactions owner était également attendue avant la fin du rendu de la fiche.
- Correction : suppression de l’appel initial à la table complète des subnets ; réduction du chargement initial à deux lectures TaoMarketCap et trois lectures secondaires ; activation du groupe de secours uniquement si les deux sources principales sont absentes ; chargement de l’historique owner en arrière-plan après l’affichage.
- Contrôles : syntaxe de `01-app.js` vérifiée ; ancienne requête initiale `/subnets/table/` absente ; fichier public servi en HTTP 200 et contenant le nouveau code ; page publique servie en HTTP 200 et référençant `01-app.js?v=20261209-subnetload1`.
- Commits : `f4769f1a7c2812c70b8330f3e25f43ff50f50305` (JavaScript), `c79c9d1f9e133b8dd24c0c9ad2247c37450189d2` (cache-busting HTML).
- Limite : la publication du nouveau fichier est confirmée par le contenu public, mais le blocage visuel sur un téléphone ne peut être considéré comme résolu qu’après un essai réel dans le navigateur. L’API de gestion des déploiements Vercel continue de répondre 403.

- Complément : les appels non essentiels de la fiche (santé, activité 24 h, enrichissement TaoSwap, économie et détail metagraph) sont maintenant échelonnés après l’affichage du panneau, avec contrôle d’identifiant pour ignorer les tâches d’un ancien subnet si l’utilisateur change de fiche rapidement. Syntaxe vérifiée ; commits complémentaires : `48f4327a5c26cee46d2ffae6a5cb97bd8fccf64f` (chargements échelonnés), `03375311602746a51760a7c8ef4bf875c557c740` (cache-busting).

## 2026-12-09 — Onglet Indicateurs : tableau de secours et graphiques

- Constat : le script `10-taoswap-metrics.js` injectait volontairement un tableau « Données réseau brutes » lorsque Chart.js ou un graphique échouait. Cela ajoutait un tableau non souhaité dans Indicateurs et masquait le défaut d'affichage.
- Correction : suppression complète de la génération du tableau brut ; ajout de trois sources CDN de secours pour Chart.js (jsDelivr, cdnjs, unpkg), avec délai maximal par source et tentative suivante en cas d'échec ; rendu indépendant des 17 graphiques pour qu'une erreur sur un canvas ne bloque pas les autres ; affichage de l'erreur précise au lieu d'un tableau de données brutes.
- Contrôles : syntaxe JavaScript vérifiée avec `new Function` ; vérification GitHub confirmant l'absence de « Données réseau brutes » et de `renderFallback` ; 17 identifiants de graphiques présents dans la page ; hauteurs CSS des graphiques présentes pour mobile et desktop.
- Commits : `669c357d79d51a1d57a62b72f89704527695ca74` (script Indicateurs), `92408fa868dac59305bdc2348e5cff620efa4f02` (cache-busting HTML).
- Limite : la connexion Vercel ne permet pas de confirmer ici l'état du dernier déploiement public (outil de lecture du déploiement inaccessible). Le code est sauvegardé sur GitHub, branche `health-candidate`. La vérification visuelle finale des graphiques reste à effectuer sur le site.

## 2026-12-09 — Blocage lors du passage aux onglets d'une fiche subnet

- Constat : l'activation de l'onglet Graphique attendait la fin de la collecte de l'historique owner avant de dessiner les chandeliers. Cette collecte pouvait parcourir jusqu'à 10 pages de 100 opérations, avec un délai de 20 secondes par page. En parallèle, une réponse owner tardive pouvait encore modifier le panneau d'un subnet différent.
- Correction : affichage du graphique OHLC dès que les chandeliers sont reçus ; chargement de l'historique owner en arrière-plan ; redessin des marqueurs uniquement si la fiche et la requête sont toujours celles en cours ; pagination owner initiale limitée à 3 pages (300 opérations) pour éviter une collecte excessive ; protection des mises à jour DOM owner/history contre les réponses d'un ancien subnet.
- Contrôles : syntaxe de `01-app.js` et `06-tz-subnet-tabs-js.js` vérifiée ; contrôle des références cache-busting dans `index.html` ; vérification que le rendu OHLC précède l'appel owner et qu'aucun `await loadOwnerChartEvents` ne bloque le graphique.
- Commits : `483b99111dcd683930585a957892983fbe9801bb` (garde anti-réponse obsolète owner), `ef9cb69d2511c976cf3b9512975f93f1d14fdaf3` (graphique immédiat et owner asynchrone), `8ed44bd82ff9ec56a452f54f3ed0d0269bbfda71` (cache-busting).
- Limite : la validation du code et des références GitHub est terminée ; l'accès de gestion Vercel ne permet pas de confirmer le déploiement public ni un test réel sur Android.


## 2026-12-09 — Suppression de la dépendance CDN du graphique subnet

- Constat : le moteur OHLC de l'onglet Graphique dessine déjà les chandeliers directement sur un canvas, mais attendait malgré tout le chargement de Chart.js depuis jsDelivr. Cette bibliothèque externe n'est pas nécessaire à ce rendu et pouvait retarder ou empêcher l'ouverture du graphique si le CDN était lent ou bloqué.
- Correction : suppression de l'attente Chart.js pour le graphique OHLC subnet ; le rendu du canvas démarre directement après réception des prix. En cas d'échec réel de chargement, l'identifiant de subnet est réinitialisé afin qu'un nouveau clic sur Graphique puisse relancer une tentative.
- Contrôles : syntaxe de `06-tz-subnet-tabs-js.js` vérifiée ; attente externe supprimée ; code sauvegardé sur `health-candidate`.
- Commit : `fb8fae9d064034a18b494b350347f7b6f3b88521`.
- Limite : les journaux Vercel et l'état de déploiement ne sont pas accessibles via l'API de gestion (403). La réponse HTTP publique et les scripts servis seront contrôlés séparément ; aucune validation visuelle Android n'est revendiquée.


## 2026-12-09 — Navigation principale sur mobile

- Constat : la barre principale utilisait une rangée flex sans retour à la ligne. Sur les écrans étroits, la largeur cumulée des quatre onglets pouvait pousser « Revenus » hors de la zone visible et donner l'impression que les onglets étaient décalés.
- Correction : passage à une grille de deux colonnes sous 700 px ; les quatre onglets restent visibles sans défilement horizontal. Cache CSS actualisé dans `index.html`.
- Contrôles : quatre onglets présents dans le HTML ; règles responsive ajoutées ; modifications sauvegardées sur `health-candidate`.
- Commits : `703ade3e5e875a7b7c7f9dc17bdf403ee598516f` (CSS), `7eeb27aa4ea4760b0a477ac806db258663369a01` (HTML).
- Limite : la page publique consultée ne référence pas encore cette version CSS ; l'accès Vercel nécessaire pour publier en production renvoie 403.


## 2026-12-09 — Sortie explicite du panneau subnet (blocage de navigation)

- Diagnostic : l'ouverture d'un subnet affiche une modale plein écran sur mobile (`.modal.open` avec `position:fixed; inset:0; z-index:10` et hauteur 100dvh). Cette modale recouvre volontairement la page principale. La seule sortie visible était une petite croix, ce qui pouvait donner l'impression que tout le site était figé et empêchait de revenir aux onglets principaux.
- Correction : remplacement de la croix par un bouton explicite « Retour au site », conservé dans l'en-tête sticky ; fermeture également possible en cliquant le fond ou avec la touche Échap. À la fermeture, invalidation des requêtes du subnet courant afin d'empêcher les réponses tardives de modifier l'écran après le retour.
- Contrôles : syntaxe JavaScript vérifiée ; accolades CSS équilibrées ; cache JS/CSS actualisé dans le HTML.
- Commits : `b3c91eb84ae117f6f6dc5d07ac0eb72d494903b5` (fermeture + invalidation), `067294c00d8126272ea9265310edb81b284c5559` (bouton sticky), ``2e40377e11e74410293bb1929fb1ec4be71c4c6e`` (HTML/cache).
- Limite : la modale plein écran est le comportement de détail voulu ; elle ne doit plus empêcher de revenir à la page principale via une commande explicite. Test visuel réel Android non disponible depuis cet environnement.
