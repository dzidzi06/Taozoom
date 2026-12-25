
(()=>{
 const descriptions=[
 ['GitHub','Le logo vérifie que le subnet possède un dépôt officiel identifiable et que le code évolue réellement. La mesure porte sur les commits des 30 derniers jours.','VERT : activité soutenue, à partir de 20 commits sur 30 jours. JAUNE : activité présente mais plus faible, de 1 à 19 commits. ROUGE : 0 commit après 30 jours de suivi, ou dépôt officiel confirmé absent après les vérifications requises. GRIS : dépôt ou activité non vérifiable, collecte indisponible ou délai de 30 jours non atteint.'],
 ['Owner','Mesure la concentration de l’Alpha entre les mains du coldkey Owner. Plus le pourcentage détenu par l’Owner est élevé, plus la concentration est forte.','VERT : concentration faible. JAUNE : concentration intermédiaire. ROUGE : concentration élevée. GRIS : pourcentage Owner absent ou non vérifié. La note associée utilise le calcul 100 − (2 × pourcentage Owner) ; le signal d’émission vers des UID de l’Owner est informatif et n’entre pas dans ce calcul.'],
 ['Conviction / Lock','Mesure uniquement les Alpha du coldkey Owner réellement verrouillés, ainsi que l’activation de l’auto-lock. Ce n’est pas une mesure du verrouillage de tous les détenteurs du subnet.','VERT : part verrouillée élevée avec auto-lock actif. JAUNE : verrouillage partiel ou auto-lock désactivé. ROUGE : absence de lock confirmée, ou verrouillage décroissant (signal de sortie). GRIS : données on-chain de verrouillage incomplètes ou non vérifiées. Le score combine 80 % du taux d’Alpha Owner verrouillé et 20 % pour l’auto-lock actif.'],
 ['Root Basket','Mesure l’exposition des validateurs Root au subnet : nombre de validateurs détenteurs, capital TAO détenu et dispersion des positions.','VERT : présence Root importante et positions réparties entre plusieurs validateurs. JAUNE : exposition ou dispersion intermédiaire. ROUGE : aucune position dans un snapshot complet. GRIS : snapshot absent, trop ancien ou non confirmé par au moins deux fournisseurs. Le score combine 65 % du nombre de validateurs (progression jusqu’à 100) et 35 % de la dispersion des positions.'],
 ['API / Site','Vérifie les interfaces publiques du subnet (API et services suivis) et indique séparément si le site officiel est accessible. Un site absent ne signifie pas automatiquement qu’une API est indisponible.','VERT : toutes les interfaces contrôlées répondent correctement. JAUNE : certaines interfaces répondent, d’autres sont dégradées ou indisponibles. ROUGE : toutes les interfaces mesurées sont en échec ; l’absence totale d’interface n’est confirmée qu’après 30 jours et trois registres officiels vérifiés. GRIS : contrôle incomplet, panne temporaire ou absence pas encore confirmée.'],
 ['Flux','Mesure sur 30 jours les achats, les ventes, le flux net (achats moins ventes), le volume brut et le nombre d’acheteurs et vendeurs distincts.','VERT : flux net positif, volume brut d’au moins 10 TAO, au moins 5 acheteurs et 5 vendeurs distincts. JAUNE : flux net positif, mais volume ou nombre de participants sous ces seuils. ROUGE : flux net nul ou négatif avec les cinq mesures disponibles et vérifiées. GRIS : une mesure manque ou le snapshot 30 jours n’est pas fiable.'],
 ['Réalisations','Recense les réalisations publiques documentées par TAO Daily : développements/lancements et partenariats. Le critère mesure les preuves publiées, pas les promesses.','VERT : réalisations concrètes et documentées. JAUNE : activité ou avancées documentées mais limitées, en cours ou sans livraison clairement établie. ROUGE : aucune réalisation recensée dans une collecte complète. GRIS : collecte TAO Daily incomplète, absente ou trop ancienne pour conclure.'],
 ['Burn','Observe l’activité de destruction et de rachat sur 30 jours. Le burn réseau et les rachats Owner sont distingués ; un achat brut dans le pool n’est pas automatiquement un burn.','VERT : plus de 2 opérations de burn/rachat positives sur la période. JAUNE : 1 opération positive. ROUGE : 0 opération uniquement si les données couvrent complètement les 30 jours. GRIS : historique incomplet, champs manquants ou données non vérifiables.'],
 ['Mineurs','Compte les coldkeys distinctes ayant réellement reçu une incentive mineure positive. On ne compte pas les lignes ou les hotkeys en double.','VERT : 100 coldkeys ou plus. JAUNE : de 20 à 99 coldkeys. ROUGE : de 0 à 19 coldkeys, si le relevé est complet. GRIS : relevé des incentives incomplet ou déduplication non vérifiée.']
 ];
 function mount(){
  document.querySelectorAll('.health-icons .health-dot[title]').forEach(e=>e.removeAttribute('title'));
  if(!document.getElementById('tz-health-help')){
   const b=document.createElement('button');b.id='tz-health-help';b.type='button';b.className='btn';b.textContent='ⓘ Comprendre le tableau';b.setAttribute('aria-haspopup','dialog');b.onclick=()=>document.getElementById('tz-health-modal').classList.add('open');const sort=document.getElementById('sort');if(sort)sort.insertAdjacentElement('afterend',b);
   const m=document.createElement('div');m.id='tz-health-modal';m.innerHTML='<section class="tz-panel" role="dialog" aria-modal="true" aria-label="Comprendre le tableau de santé"><button class="tz-close" type="button">Fermer ✕</button><h2>Comprendre le tableau de santé</h2><p class="tz-sub">Ce tableau synthétise l’état vérifié des neuf critères de santé de chaque subnet. Les couleurs décrivent uniquement la qualité ou le résultat des contrôles, pas une recommandation d’investissement.</p><div class="tz-colors"><span><i class="tz-dot" style="background:#48e0a7"></i> Vert : critère validé par une source vérifiée.</span><span><i class="tz-dot" style="background:#ffd05c"></i> Jaune : critère partiellement validé ou seuil intermédiaire.</span><span><i class="tz-dot" style="background:#ff7186"></i> Rouge : signal défavorable confirmé selon la règle du critère.</span><span><i class="tz-dot" style="background:#8793a2"></i> Gris : donnée inconnue, couverture incomplète ou contrôle temporairement indisponible.</span></div><div class="tz-grid">'+descriptions.map(x=>'<article class="tz-item"><b>'+x[0]+'</b><p>'+x[1]+'<br>'+x[2]+'</p></article>').join('')+'</div><p class="tz-sub" style="margin-top:14px">Une donnée temporairement indisponible ou non vérifiée reste grise : elle n’est jamais transformée automatiquement en zéro. Le rouge n’est utilisé que lorsqu’un signal défavorable est confirmé selon les règles propres au critère.</p></section>';;m.addEventListener('click',e=>{if(e.target===m||e.target.closest('.tz-close'))m.classList.remove('open')});document.body.appendChild(m);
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
