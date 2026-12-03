
(()=>{
 const descriptions=[
 ['GitHub','Présence du dépôt GitHub officiel dans les répertoires publics, puis activité du code sur 30 jours.','Vert : plus de 10 commits. Jaune : 1 à 10 commits. Rouge : aucun commit ou aucun dépôt officiel communiqué.'],
 ['X','Présence du compte X officiel dans les répertoires publics, puis communication de l’équipe sur 30 jours.','Vert : activité récente régulière. Jaune : activité faible ou ancienne. Rouge : aucun compte officiel communiqué ou aucune publication détectée sur 30 jours.'],
 ['API / Produit','Disponibilité des interfaces ou du produit suivis.','Vert : interfaces suivies opérationnelles. Jaune : service partiellement dégradé ou état incomplet. Rouge : panne confirmée ou aucune interface publique déclarée dans le registre contrôlé.'],
 ['Owner','Part de supply détenue par le propriétaire.','Vert : 10 % ou moins. Jaune : plus de 10 % jusqu’à 30 %. Rouge : plus de 30 %.'],
 ['Lock','Vérifie les deux verrous owner du protocole (OwnerLock et DecayingOwnerLock), l’auto-lock et la part d’Alpha verrouillée par rapport au stake total du hotkey owner (owner + nominators).','Vert : auto-lock activé et plus de 50 % de l’Alpha owner verrouillée. Jaune : de 10 à 50 %, ou plus de 50 % sans auto-lock. Rouge : moins de 10 %, ou verrouillage décroissant positif. Bleu : données on-chain non vérifiées.'],
 ['Miners','Nombre de coldkeys distinctes rémunérées, pas le nombre brut de lignes miners.','Vert : plus de 100 coldkeys. Jaune : de 20 à 99. Rouge : moins de 20.'],
 ['Burn / Buyback','Burn Alpha du réseau et buyback owner mesurés séparément. Les achats bruts du pool sont affichés à part.','Vert : burn Alpha et buyback owner actifs. Jaune : un seul est actif. Rouge : les deux sont mesurés à zéro. Un achat dans le pool ne compte pas comme un burn. Bleu : données indisponibles.'],

 ['Économie owner','Vérifie le cut protocolaire destiné à l’owner et les émissions supplémentaires attribuées aux UID détenus par son coldkey.','Vert : aucune émission supplémentaire détectée au-delà du cut protocolaire. Rouge : l’owner reçoit aussi des émissions de la part destinée aux participants via ses UID. Jaune : couverture partielle récente. Bleu : données absentes ou trop anciennes.'],

 ];
 function mount(){
  document.querySelectorAll('.health-icons .health-dot[title]').forEach(e=>e.removeAttribute('title'));
  if(!document.getElementById('tz-health-help')){
   const b=document.createElement('button');b.id='tz-health-help';b.type='button';b.textContent='ⓘ Comprendre les indicateurs';b.onclick=()=>document.getElementById('tz-health-modal').classList.add('open');document.body.appendChild(b);
   const m=document.createElement('div');m.id='tz-health-modal';m.innerHTML='<section class="tz-panel" role="dialog" aria-modal="true" aria-label="Explication des indicateurs"><button class="tz-close" type="button">Fermer ✕</button><h2>Comment lire la santé des subnets</h2><p class="tz-sub">Chaque logo synthétise un critère observable. La couleur décrit le résultat mesuré, pas une recommandation d’investissement.</p><div class="tz-colors"><span><i class="tz-dot" style="background:#48e0a7"></i> Vert : critère satisfait</span><span><i class="tz-dot" style="background:#ffd05c"></i> Jaune : situation intermédiaire</span><span><i class="tz-dot" style="background:#ff7186"></i> Rouge : seuil défavorable atteint</span><span><i class="tz-dot" style="background:#4f8dff"></i> Bleu : données absentes ou non vérifiées</span></div><div class="tz-grid">'+descriptions.map(x=>'<article class="tz-item"><b>'+x[0]+'</b><p>'+x[1]+'<br>'+x[2]+'</p></article>').join('')+'</div><p class="tz-sub" style="margin-top:14px">Un lien officiel absent des répertoires contrôlés est rouge. Le bleu est réservé aux sources indisponibles ou aux contrôles impossibles ; il ne signifie pas automatiquement zéro. Les statuts dépendent de la couverture et de la fraîcheur des sources.</p></section>';m.addEventListener('click',e=>{if(e.target===m||e.target.closest('.tz-close'))m.classList.remove('open')});document.body.appendChild(m);
  }
 }
 const observer=new MutationObserver(mount);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{mount();observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['title']})});
 else {mount();observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['title']})}
})();
