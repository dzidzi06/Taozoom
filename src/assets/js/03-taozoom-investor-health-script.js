
(()=>{
 const descriptions=[
 ['GitHub · 12 %','Présence et activité du dépôt officiel associé au subnet : dépôt identifiable, commits et évolution réelle du code.','La couleur tient compte de l’existence vérifiable du dépôt et de son activité. Une absence ne devient défavorable qu’après vérification sur Bittensor.ai et expiration du délai de 30 jours. Une donnée non vérifiable ou temporairement indisponible reste grise.'],
 ['Owner · 12 %','Concentration de l’Alpha détenu par le propriétaire du subnet. Ce critère mesure le poids économique du propriétaire dans l’offre, pas la qualité de son travail.','Vert : concentration faible. Jaune : concentration intermédiaire. Rouge : concentration élevée selon les seuils du tableau. Gris : répartition non vérifiée.'],
 ['Conviction / Lock · 12 %','Niveau d’Alpha réellement verrouillé par le propriétaire et durée/solidité du verrouillage, à partir des données on-chain disponibles.','Vert : verrouillage significatif et confirmé. Jaune : verrouillage partiel ou moins protecteur. Rouge : absence ou niveau très faible de verrouillage, ou signal défavorable confirmé. Gris : données de verrouillage non vérifiées.'],
 ['Root Basket · 10 %','Présence du subnet dans les Root Baskets : capital TAO alloué et nombre de validateurs qui le détiennent. Le tableau permet de comparer ces deux dimensions.','La couleur reflète la présence et le niveau de détention Root vérifiés. Gris : snapshot absent, trop ancien ou insuffisamment recoupé.'],
 ['API / Site · 12 %','Existence et disponibilité des points d’accès produit/API et du site officiel du subnet. Une API fonctionnelle et un site accessible sont des signaux distincts.','Vert : services vérifiés disponibles. Jaune : disponibilité partielle ou dégradée. Rouge : absence ou indisponibilité confirmée. Pour une absence officielle, la règle des 30 jours et la vérification croisée s’appliquent. Gris : contrôle incomplet ou panne temporaire.'],
 ['Flux · 10 %','Activité économique observée sur 30 jours : flux net, volume brut, nombre d’acheteurs distincts et nombre de vendeurs distincts.','Vert : flux net positif, volume brut d’au moins 10 TAO et au moins 5 acheteurs et 5 vendeurs distincts. Jaune : flux positif, mesures complètes, mais seuils d’activité non atteints. Rouge : flux nul ou négatif avec les cinq mesures vérifiées. Gris : une mesure manque.'],
 ['Réalisations · 10 %','Livrables et résultats concrets documentés : produit publié, déploiement réel, benchmark, intégration ou jalon vérifiable. Les annonces seules ne sont pas assimilées à des réalisations livrées.','Vert : réalisation concrète et vérifiable. Jaune : avancée en cours, pilote ou partenariat documenté sans livraison finale. Rouge : aucune réalisation vérifiable recensée. Gris : informations insuffisantes pour conclure.'],
 ['Revenue & Value Capture · 10 %','Capacité du subnet à capter de la valeur : revenus documentés, mécanismes de buyback, burn et autres retours économiques effectivement observés.','La couleur dépend des données économiques confirmées et de leur activité. Un burn ou un buyback doit être distingué d’un simple achat dans le pool. Rouge uniquement lorsqu’une absence d’activité est confirmée sur une couverture complète ; gris si les données sont incomplètes.'],
 ['Mineurs / Coldkeys · 12 %','Largeur de la participation côté mineurs, mesurée par le nombre de coldkeys distinctes rémunérées plutôt que par le nombre brut de lignes ou de hotkeys.','Vert : base de mineurs large. Jaune : participation intermédiaire. Rouge : nombre très faible de coldkeys rémunérées. Gris : données de rémunération ou déduplication non vérifiées.']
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
