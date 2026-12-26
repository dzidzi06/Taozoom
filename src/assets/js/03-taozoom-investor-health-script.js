
(()=>{
 const descriptions=[
 ['GitHub','Mesure le nombre de commits du dépôt officiel du subnet sur les 30 derniers jours. Le contrôle vérifie aussi que le dépôt est bien rattaché au subnet.','VERT : plus de 30 commits. JAUNE : de 6 à 30 commits. ROUGE : de 0 à 5 commits lorsque le dépôt et la période sont vérifiés. Une absence de dépôt ne devient rouge qu’après confirmation de l’absence et contrôles d’identité requis.'],
 ['Owner','Mesure la part d’Alpha détenue par le coldkey Owner, hors tokens verrouillés lorsque cette distinction est disponible. Un pourcentage élevé signifie une concentration plus forte.','VERT : 0 à 10 %. JAUNE : plus de 10 % et jusqu’à 20 %. ROUGE : plus de 20 %. GRIS : part Owner absente ou non vérifiée. Le signal est calculé à partir de la part mesurée ; les tokens verrouillés ne doivent pas être confondus avec la concentration libre.'],
 ['Conviction','Mesure exclusivement la proportion des Alpha du coldkey Owner qui sont réellement verrouillés. Les locks d’autres détenteurs et la conviction agrégée du subnet ne sont pas utilisés.','VERT : 80 à 100 % verrouillés. JAUNE : 40 à moins de 80 %. ROUGE : moins de 40 %, ou lock Owner confirmé en décroissance. GRIS : preuve on-chain, bloc de référence ou identité du coldkey Owner insuffisants.'],
 ['Root Basket','Mesure le capital liquidable en TAO détenu sur le subnet par les validateurs Root, à partir d’un snapshot complet et récent. Le nombre de validateurs détenteurs est affiché séparément.','VERT : plus de 800 TAO. JAUNE : de 300 à 800 TAO inclus. ROUGE : moins de 300 TAO uniquement si l’absence ou le faible montant est confirmé par un relevé complet. GRIS : snapshot trop ancien, incomplet ou confirmé par moins de deux fournisseurs.'],
 ['Site / API','Vérifie les surfaces publiques suivies pour le subnet : site officiel et interfaces/API lorsqu’elles sont déclarées. Le résultat correspond à la proportion des contrôles qui répondent.','VERT : au moins 80 % des surfaces contrôlées répondent. JAUNE : de 40 % à moins de 80 %. ROUGE : moins de 40 % lorsque tous les contrôles requis sont complets. L’absence totale n’est confirmée qu’après 30 jours et vérifications d’identité. GRIS : contrôle incomplet ou indisponible.'],
 ['Flux','Mesure sur 30 jours les achats et ventes en TAO, leur différence (flux net), le volume brut et le nombre d’acheteurs et vendeurs distincts.','VERT : flux net positif, volume brut d’au moins 10 TAO, au moins 5 acheteurs et 5 vendeurs distincts. JAUNE : flux net positif mais volume ou nombre de participants sous ces seuils. ROUGE : flux net nul ou négatif, avec les cinq mesures disponibles et vérifiées. GRIS : données ou période incomplètes.'],
 ['Réalisation','Recense les réalisations publiques documentées par TAO Daily pour le subnet : livraisons, développements, lancements ou partenariats. Il s’agit de preuves publiées, pas de simples promesses.','La couleur reprend l’état de vérification des éléments TAO Daily : réalisation documentée et confirmée, activité partielle/en cours, ou absence constatée dans une collecte complète. GRIS : collecte absente, incomplète ou trop ancienne. Une absence de publication n’est pas assimilée à zéro si la collecte n’est pas complète.'],
 ['Burn','Compte les événements de burn ou de buyback positifs observés pendant les 30 derniers jours. Un achat ordinaire dans un pool n’est pas automatiquement un burn ou un rachat confirmé.','VERT : plus de 2 événements. JAUNE : 1 ou 2 événements. ROUGE : 0 événement uniquement si l’historique des 30 jours est complet. GRIS : historique incomplet, périmé ou non vérifiable.'],
 ['Mineurs','Compte les coldkeys distinctes ayant reçu une incentive mineure strictement positive. Les doublons de hotkeys ou de lignes ne doivent pas gonfler le nombre de mineurs.','VERT : 50 coldkeys ou plus. JAUNE : de 5 à 49 coldkeys. ROUGE : de 0 à 4 coldkeys lorsque le relevé est complet. GRIS : collecte incomplète ou déduplication non vérifiée.'],
 ['Liquidité','Estime l’impact sur le prix d’un achat de référence de 100 TAO dans le pool Alpha/TAO, à partir des réserves TaoSwap. C’est une simulation de profondeur, pas une garantie de prix d’exécution.','VERT : impact inférieur ou égal à 1 %. JAUNE : impact supérieur à 1 % et inférieur ou égal à 3 %. ROUGE : impact supérieur à 3 %, si les réserves sont complètes et fraîches. GRIS : réserves absentes, nulles, périmées ou non vérifiables.']
 ];;
 function mount(){
  document.querySelectorAll('.health-icons .health-dot[title]').forEach(e=>e.removeAttribute('title'));
  if(!document.getElementById('tz-health-help')){
   const b=document.createElement('button');b.id='tz-health-help';b.type='button';b.className='btn';b.textContent='ⓘ Comprendre le tableau';b.setAttribute('aria-haspopup','dialog');b.onclick=()=>document.getElementById('tz-health-modal').classList.add('open');const sort=document.getElementById('sort');if(sort)sort.insertAdjacentElement('afterend',b);
   const m=document.createElement('div');m.id='tz-health-modal';m.innerHTML='<section class="tz-panel" role="dialog" aria-modal="true" aria-label="Comprendre le tableau de santé"><button class="tz-close" type="button">Fermer ✕</button><h2>Comprendre le tableau de santé</h2><p class="tz-sub">Ce tableau présente les 10 critères de santé de TaoZoom et leurs seuils actuels. Vert, jaune et rouge ne sont utilisés que lorsque les données nécessaires sont vérifiées ; le gris/bleu reste neutre lorsque les données manquent ou sont provisoires.</p><div class="tz-colors"><span><i class="tz-dot" style="background:#48e0a7"></i> Vert : critère validé par une source vérifiée.</span><span><i class="tz-dot" style="background:#ffd05c"></i> Jaune : critère partiellement validé ou seuil intermédiaire.</span><span><i class="tz-dot" style="background:#ff7186"></i> Rouge : signal défavorable confirmé selon la règle du critère.</span><span><i class="tz-dot" style="background:#8793a2"></i> Gris : donnée inconnue, couverture incomplète ou contrôle temporairement indisponible.</span></div><div class="tz-grid">'+descriptions.map(x=>'<article class="tz-item"><b>'+x[0]+'</b><p>'+x[1]+'<br>'+x[2]+'</p></article>').join('')+'</div><p class="tz-sub" style="margin-top:14px">Règle des 30 jours : pour un subnet de moins de 30 jours, une absence d’information reste provisoire et ne doit pas être pénalisée. Pour un subnet plus ancien, une absence ne peut devenir rouge qu’après les contrôles de confirmation prévus pour le critère. Une erreur API, un timeout, une donnée périmée ou un snapshot incomplet ne valent jamais zéro. La notation officielle exige 10 critères vérifiés sur 10 ; sinon le score reste indicatif et les critères inconnus restent neutres.</p></section>';;m.addEventListener('click',e=>{if(e.target===m||e.target.closest('.tz-close'))m.classList.remove('open')});document.body.appendChild(m);
  }
 }
 // Ne pas observer tout le document : les rendus fréquents du tableau déclenchaient
 // un nouveau parcours complet de la page à chaque mutation.
 const clearHealthTitles=root=>{
  if(root.nodeType!==1)return;
  if(root.matches?.('.health-icons .health-dot[title]'))root.removeAttribute('title');
  root.querySelectorAll?.('.health-icons .health-dot[title]').forEach(e=>e.removeAttribute('title'));
 };
 const observer=new MutationObserver(records=>{
  for(const record of records)for(const node of record.addedNodes)clearHealthTitles(node);
 });
 const start=()=>{
  mount();
  const rows=document.getElementById('rows');
  if(rows)observer.observe(rows,{childList:true,subtree:true});
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
 else start();
})();
