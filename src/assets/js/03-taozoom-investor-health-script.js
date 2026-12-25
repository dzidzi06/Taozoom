
(()=>{
 const descriptions=[
 ['GitHub','Présence du dépôt GitHub officiel dans les répertoires publics, puis activité du code sur 30 jours.','Vert : plus de 10 commits. Jaune : 1 à 10 commits. Rouge : aucun commit ou aucun dépôt officiel communiqué.'],
 ['Flux','Flux net du subnet et activité des acheteurs et vendeurs sur 30 jours.','Vert : flux net positif, volume brut ≥ 10 τ et au moins 5 acheteurs et 5 vendeurs distincts. Jaune : flux positif avec mesures complètes mais seuils non atteints. Rouge : flux nul ou négatif avec les 5 mesures vérifiées. Gris : une ou plusieurs mesures manquantes.'],
 ['API / Produit','Disponibilité des interfaces publiques mesurées. La présence d’un site officiel est suivie séparément et ne bloque pas la note de disponibilité API.','Vert : toutes les interfaces vérifiées sont opérationnelles. Jaune : au moins une interface est dégradée. Rouge : toutes les interfaces mesurées sont en échec, ou aucune interface n’est trouvée après confirmation indépendante. Bleu : données non vérifiées.'],
 ['Propriétaire','Part de l’offre totale détenue par le propriétaire.','Vert : 10 % ou moins. Jaune : plus de 10 % jusqu’à 30 %. Rouge : plus de 30 %.'],
 ['Verrouillage','Vérifie les données de verrouillage HotkeyLock et DecayingHotkeyLock de la clé active du propriétaire, le verrouillage automatique et la part d’Alpha verrouillée par rapport au TotalHotkeyAlpha (propriétaire + délégateurs).','Vert : verrouillage automatique activé et plus de 50 % de l’Alpha du propriétaire verrouillée. Jaune : de 10 à 50 %, ou plus de 50 % sans verrouillage automatique. Rouge : moins de 10 %, ou verrouillage décroissant positif. Bleu : données de la chaîne non vérifiées.'],
 ['Mineurs','Nombre de clés froides distinctes rémunérées, pas le nombre brut de lignes de mineurs.','Vert : plus de 100 clés froides. Jaune : de 20 à 99. Rouge : moins de 20.'],
 ['Burn','Nombre d’opérations de destruction confirmées sur une fenêtre glissante de 30 jours.','Vert : plus de 2 opérations. Jaune : 1 à 2 opérations. Rouge : 0 opération uniquement si la couverture est complète. Gris : historique incomplet ou non vérifiable. Les achats du pool ne sont pas comptés comme des destructions.'],

 ['Travaux','Évalue les livrables et résultats techniques ou commerciaux documentés : produit publié, benchmark public, déploiement réel ou jalon vérifiable.','Vert : réalisation importante publiée ou déployée. Jaune : développement actif, pilote, partenariat ou objectif annoncé mais pas encore livré. Rouge : aucune réalisation suffisamment documentée dans le registre. Une promesse seule ne vaut jamais un résultat ; rouge ne prouve pas l’inactivité du subnet.'],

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
