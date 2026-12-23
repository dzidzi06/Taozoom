(()=>{
const modal=document.getElementById('modal'),dialog=modal?.querySelector('.dialog'),nav=document.getElementById('tz-detail-tabs'),panels=document.getElementById('tz-detail-panels');
if(!dialog||!nav||!panels)return;
const labels={commits:'Activité du code · GitHub',owner:'Concentration du coldkey Owner',conviction:'Verrouillage des Alpha de l’Owner',root:'Présence dans le Root Basket',health:'Site officiel & disponibilité API',market:'Flux net & participants du marché',delivery:'Réalisations documentées',economy:'Burn et rachats mesurés',miners:'Mineurs réellement rémunérés'};
const weights={commits:12,owner:12,conviction:12,root:10,health:12,market:10,delivery:10,economy:10,miners:12};
const rules={
 commits:'Nombre de commits du dépôt officiel sur 30 jours : 0 = 0 · 1–4 = 20 · 5–9 = 40 · 10–14 = 60 · 15–19 = 80 · 20 ou plus = 100. Aucun dépôt GitHub communiqué après 30 jours et trois répertoires officiels vérifiés = 0 ; lien absent confirmé = rouge dans l’Explorateur.',
 owner:'Part de l’offre détenue par le coldkey Owner : score = 100 − (2 × pourcentage Owner), limité entre 0 et 100. Le signal d’émission L2 vers des UID détenus par l’Owner reste affiché à titre informatif et n’influence pas la note : il ne permet pas de mesurer la part réellement conservée par l’équipe, car le stake des tiers derrière ces UID (L3), les retenues applicatives (L4) et la délégation Root (L5) ne sont pas mesurés.',
 conviction:'Part d’Alpha du coldkey Owner réellement verrouillée : 80 % du score dépend du pourcentage verrouillé et 20 % de l’activation de l’auto-lock. Un verrouillage décroissant est traité comme un signal de sortie. Il s’agit du verrouillage de l’Owner, pas de la conviction de tous les détenteurs.',
 root:'Score combinant le nombre de validateurs Root détenteurs (65 %, progression jusqu’à 100 validateurs) et la dispersion de leurs positions (35 %, indice HHI). Calcul uniquement avec un snapshot récent confirmé par au moins deux fournisseurs. Aucune position constatée dans un snapshot complet = 0.',
 health:'La note mesure la disponibilité des interfaces publiques suivies. La présence d’un site officiel est affichée séparément et son absence ne bloque pas la note API si une interface publique est publiée et mesurée. Vert : toutes les interfaces vérifiées sont OK. Jaune : au moins une interface est dégradée. Rouge : toutes les interfaces mesurées sont en échec. Si aucune interface n’est trouvée, l’absence vaut 0 uniquement après 30 jours et trois registres officiels vérifiés ; sinon le critère reste inconnu.',
 market:'Activité de trading sur 30 jours : flux net = achats − ventes. 60 points si le flux est positif ; jusqu’à 20 points selon les acheteurs distincts (score maximal à 10) ; jusqu’à 20 points selon les vendeurs distincts (score maximal à 10). Un volume brut d’au moins 10 TAO et au moins 5 acheteurs et 5 vendeurs sont requis pour le vert. Flux positif mais activité insuffisante = jaune ; flux nul ou négatif avec données complètes = rouge. Données absentes ou incomplètes = gris / non noté.',
 delivery:'Publications TAO Daily sur 90 jours, classées en développements/lancements et partenariats. Le score mesure les preuves publiques trouvées, pas la réalisation certaine d’un contrat.',
 economy:'Activité mesurée sur 30 jours, uniquement si tous les champs sont vérifiés : burn réseau significatif à partir de 1 α ; rachat Owner significatif à partir de 1 α brûlé, 1 τ brûlé ou 1 τ acheté dans le pool. Aucun des deux = 50 (neutre), un des deux = 75, les deux = 100. Les poussières inférieures aux seuils ne comptent pas. Une donnée incomplète ou périmée est exclue.',
 miners:'Nombre de coldkeys distinctes ayant reçu une incentive mineure positive : 0 = 0 · 1–4 = 20 · 5–19 = 40 · 20–49 = 60 · 50–99 = 80 · 100 ou plus = 100. Le relevé doit être complet.'
};
let navButton=nav.querySelector('[data-tab="notation"]');
if(!navButton){navButton=document.createElement('button');navButton.type='button';navButton.textContent='Notation';navButton.dataset.tab='notation';navButton.setAttribute('aria-selected','false');nav.appendChild(navButton);}
let panel=document.getElementById('tz-detail-panel-notation');
if(!panel){panel=document.createElement('section');panel.className='tz-detail-panel';panel.id='tz-detail-panel-notation';panels.appendChild(panel);}
if(panel.dataset.tzRatingReady==='1')return;
panel.dataset.tzRatingReady='1';
const fmt=n=>Number(n).toLocaleString('fr-FR',{maximumFractionDigits:1});
const clamp=n=>Math.max(0,Math.min(100,n));
const num=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
function deepValue(obj,keys,depth=0){if(!obj||typeof obj!=='object'||depth>5)return null;for(const key of keys)if(obj[key]!==undefined&&obj[key]!==null)return obj[key];for(const value of Object.values(obj)){if(value&&typeof value==='object'){const found=deepValue(value,keys,depth+1);if(found!==null)return found;}}return null;}
const shortNames={commits:'GitHub',owner:'Owner',conviction:'Lock',root:'Root',health:'API / site',market:'Flux',delivery:'Travaux',economy:'Burn',miners:'Mineurs'};
panel.innerHTML='<div class="tz-rating-head"><div><div class="eyebrow">ÉVALUATION DU SUBNET</div><h2>Notation globale</h2><p>Score de structure et d’activité, calculé à partir de données on-chain et de sources publiques vérifiées.</p></div><div class="tz-rating-total"><strong id="tz-rating-score">—</strong><span>/ 100</span><small id="tz-rating-status">Collecte des données</small></div></div><div class="tz-rating-coverage"><div><span>Critères notés sur les 9 suivis</span><strong id="tz-rating-records">0/9</strong></div><p>Les neuf critères restent toujours visibles. Chaque ligne indique si elle est notée, à compléter, périmée ou non vérifiée.</p><div><span>Poids réellement évaluables dans la note</span><strong id="tz-rating-coverage">0 %</strong></div><div class="tz-rating-track"><i id="tz-rating-coverage-bar"></i></div><p id="tz-rating-coverage-note">Les absences confirmées comptent comme 0 ; seules les sources en panne ou les mesures non vérifiables restent exclues.</p></div><div class="tz-rating-grid"><article class="tz-rating-card"><h3>Profil de notation</h3><div id="tz-rating-radar" class="tz-rating-radar"></div><p class="tz-rating-note">Le radar affiche uniquement les critères disposant d’une mesure fiable.</p></article><article class="tz-rating-card"><h3>Méthode de notation</h3><div id="tz-rating-method"></div></article></div><article class="tz-rating-card tz-rating-detail"><h3>Détail des scores</h3><div id="tz-rating-rows"></div></article><article class="tz-rating-card"><h3>Règles de conversion</h3><div id="tz-rating-rules"></div></article><article class="tz-rating-card"><h3>Évolution de la notation</h3><p id="tz-rating-history">L’historique commence lorsque la couverture permet de calculer une note suffisamment fiable. Il est conservé sur cet appareil.</p><div id="tz-rating-history-chart"></div></article><article class="tz-rating-card"><h3>Comprendre la note</h3><p>La note est une moyenne pondérée des critères réellement disponibles. Une absence confirmée après vérification des sources officielles vaut 0 et apparaît en rouge. Une panne de collecte, une API payante indisponible ou une donnée trop ancienne reste « non vérifiée » et n’est jamais assimilée à une absence.</p><p><strong>90–100 :</strong> Très solide · <strong>70–89 :</strong> Solide · <strong>50–69 :</strong> Intermédiaire · <strong>30–49 :</strong> Fragile · <strong>0–29 :</strong> Faible.</p><p>La note reste descriptive : elle ne prédit pas le prix de l’Alpha et ne constitue pas une recommandation d’investissement.</p><button id="tz-rating-refresh" class="btn" type="button">↻ Actualiser la notation</button></article>';
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function commitScore(n){return n===0?0:n<=4?20:n<=9?40:n<=14?60:n<=19?80:100}
function marketParticipantScore(n){return n===null?null:Math.min(20,Math.max(0,n)/10*20)}
function minerScore(n){return n===0?0:n<=4?20:n<=19?40:n<=49?60:n<=99?80:100}
function ageText(seconds){if(!Number.isFinite(Number(seconds)))return '';const s=Math.max(0,Number(seconds));return s<3600?'il y a '+Math.round(s/60)+' min':s<86400?'il y a '+fmt(s/3600)+' h':'il y a '+fmt(s/86400)+' j'}
function radar(items){
 const valid=items.filter(x=>x.score!==null);if(valid.length<3)return '<p class="tz-rating-empty">Radar disponible lorsque trois critères au minimum disposent de données vérifiées.</p>';
 const cx=180,cy=165,r=112,N=valid.length,pt=(v,i)=>{const a=-Math.PI/2+2*Math.PI*i/N,rr=r*v/100;return (cx+rr*Math.cos(a)).toFixed(1)+','+(cy+rr*Math.sin(a)).toFixed(1)};
 const rings=[25,50,75,100].map(v=>'<polygon points="'+valid.map((_,i)=>pt(v,i)).join(' ')+'"/>').join('');
 const axes=valid.map((x,i)=>{const [x2,y2]=pt(100,i).split(',');return '<line x1="'+cx+'" y1="'+cy+'" x2="'+x2+'" y2="'+y2+'"/>';}).join('');
 const poly='<polygon class="tz-rating-area" points="'+valid.map((x,i)=>pt(x.score,i)).join(' ')+'"/>';
 const dots=valid.map((x,i)=>'<circle cx="'+pt(x.score,i).replace(',','" cy="')+'" r="4"/>').join('');
 const names=valid.map((x,i)=>{const a=-Math.PI/2+2*Math.PI*i/N,rr=145;return '<text x="'+(cx+rr*Math.cos(a)).toFixed(1)+'" y="'+(cy+rr*Math.sin(a)).toFixed(1)+'" text-anchor="middle">'+esc(x.short)+'</text>'}).join('');
 return '<svg viewBox="0 0 360 330" role="img" aria-label="Radar des scores">'+rings+axes+poly+dots+names+'</svg>';
}
function historyKey(id){return 'taozoom:rating-history:v2:'+id}
function renderHistory(id){
 try{
  const rows=JSON.parse(localStorage.getItem(historyKey(id))||'[]').slice(-30);
  if(rows.length<2)return;
  const max=Math.max(100,...rows.map(x=>x.score));
  document.getElementById('tz-rating-history-chart').innerHTML='<div class="tz-rating-history-bars">'+rows.map(x=>'<span title="'+esc(new Date(x.at).toLocaleDateString('fr-FR')+' · '+fmt(x.score)+'/100')+'" style="height:'+Math.max(3,x.score/max*100)+'%"></span>').join('')+'</div><small>'+rows.length+' relevés enregistrés sur cet appareil</small>';
 }catch(e){}
}
const healthCache=new Map();
async function getHealthRows(id){
 const requiredIndicators=['github','owner','lock','api','burn','miners'];
 const shared=typeof window.tzGetSharedHealthRows==='function'?await window.tzGetSharedHealthRows(id):null;
 const sharedRows=Array.isArray(shared)?shared.filter(row=>row&&Number(row.netuid)===id).map(row=>({...row,value:row.value&&typeof row.value==='object'?row.value:{}})):[];
 const cached=healthCache.get(id);
 if(cached&&cached.rows&&Date.now()-cached.at<60000){
  const merged=new Map([...cached.rows,...sharedRows].map(row=>[row.indicator,row]));
  return [...merged.values()];
 }
 if(cached?.promise)return cached.promise;
 // Le registre partagé peut être partiel : on conserve ses indicateurs valides
 // puis on complète uniquement les trous avec la route détaillée autoritaire.
 const sharedRowUsable=row=>row&&['fresh','aging'].includes(String(row.freshness||''))&&String(row.status||'').toLowerCase()!=='unknown'&&Number.isFinite(Date.parse(row.verified_at||row.observed_at||''))&&Date.parse(row.verified_at||row.observed_at||'')<=Date.now()+5*60*1000;
 const missing=requiredIndicators.filter(key=>!sharedRows.some(row=>row.indicator===key&&sharedRowUsable(row)));
 if(!missing.length){healthCache.set(id,{at:Date.now(),rows:sharedRows});return sharedRows;}
 const entry={at:0,rows:null,promise:null};
 entry.promise=fetch('/api/health?netuid='+encodeURIComponent(id)+'&detail=1',{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(12000)}).then(async response=>{
  if(!response.ok)throw Error('Registre santé HTTP '+response.status);
  const payload=await response.json();
  if(!Array.isArray(payload?.data)||(payload.ok!==true&&payload.backup!==true))throw Error('Réponse du registre santé incomplète');
  const backup=payload.backup===true;
  const generated=Date.parse(payload.generated_at||'');
  if(!backup&&(!Number.isFinite(generated)||Date.now()-generated>10*60*1000))throw Error('Registre santé trop ancien');
  const apiRows=payload.data.filter(row=>Number(row.netuid)===id);
  if(!apiRows.length&&!sharedRows.length)throw Error('Aucun indicateur publié pour ce subnet');
  entry.backup=backup;
  if(backup)apiRows.forEach(row=>{row.freshness='stale';row.status='unknown';row.backup_stale=true;const verified=Date.parse(row.verified_at||row.updated_at||row.observed_at||'');row.age_seconds=Number.isFinite(verified)?Math.max(0,Math.floor((Date.now()-verified)/1000)):null;});
  const merged=new Map();
  for(const row of apiRows)merged.set(row.indicator,row);
  // A fresh shared row wins only when the detailed endpoint did not return
  // that indicator; stale/unknown API rows must not erase a verified tab value.
  for(const row of sharedRows){
   const current=merged.get(row.indicator);
   const usable=['fresh','aging'].includes(String(row.freshness||''))&&String(row.status||'').toLowerCase()!=='unknown';
   const currentUsable=current&&['fresh','aging'].includes(String(current.freshness||''))&&String(current.status||'').toLowerCase()!=='unknown';
   if(!current||(!currentUsable&&usable))merged.set(row.indicator,row);
  }
  entry.rows=[...merged.values()];entry.at=Date.now();return entry.rows;
 }).finally(()=>{entry.promise=null});
 healthCache.set(id,entry);
 return entry.promise;
}
function verifiedRow(rows,key){
 const row=rows.find(x=>x&&x.indicator===key);if(!row)return null;
 const freshness=String(row.freshness||'').toLowerCase();
 if(freshness!=='fresh'&&freshness!=='aging')return null;
 const noOwnerAlphaConfirmed=key==='lock'&&row.value?.locks_known===true&&row.value?.stale!==true&&
  Number(row.value?.owner_locked_alpha)===0&&Number(row.value?.owner_total_alpha)===0&&
  Number(row.value?.lock_entries)===0&&Boolean(row.value?.owner_coldkey)&&
  row.value?.owner_lock_decaying==null&&row.value?.owner_cut_auto_lock_enabled===false&&
  row.value?.owner_auto_lock_enabled!==true&&String(row.source||'').toLowerCase().includes('bittensor.ai');
 const absenceFlag=row.value?.absence_confirmed===true;
 const ageDays=Number(row.value?.subnet_age_days),registryChecks=Number(row.value?.identity_registry_checks);
 if(absenceFlag&&(['github','x','api'].includes(key))&&!(Number.isFinite(ageDays)&&ageDays>=30&&Number.isFinite(registryChecks)&&registryChecks>=3))return null;
 if(String(row.status||'').toLowerCase()==='unknown'&&!noOwnerAlphaConfirmed)return null;
 // Les collecteurs peuvent publier observed_at sans verified_at.
 // La fraîcheur calculée par le registre reste la règle de référence par indicateur.
 let verified=Date.parse(row.verified_at||row.observed_at||'');
 if(!Number.isFinite(verified)){
  const ageSeconds=num(row.age_seconds);
  if(ageSeconds!==null&&ageSeconds>=0)verified=Date.now()-ageSeconds*1000;
 }
 if(!Number.isFinite(verified)||verified>Date.now()+5*60*1000)return null;
 row.__rating_verified_at=new Date(verified).toISOString();
 return row;
}
function addMetric(item,score,detail,source,row=null){
 if(!Number.isFinite(score))return;
 item.score=clamp(score);item.detail=detail;item.source=source||'Source vérifiée';
 item.at=row?.verified_at||row?.observed_at||row?.__rating_verified_at||'';
 item.freshness=row?.freshness||'fresh';
 item.ageSeconds=num(row?.age_seconds);
 item.status=row?.status||'measured';
}
function criterionState(x){
  if(x.score!==null)return {label:'NOTÉ',kind:'scored'};
  if(x.freshness==='stale'||x.backup_stale)return {label:'PÉRIMÉ',kind:'stale'};
  if(x.status==='unknown'||!x.status)return {label:'NON VÉRIFIÉ',kind:'unknown'};
  return {label:'À COMPLÉTER',kind:'pending'};
 }
 function renderRows(items){
  const host=document.getElementById('tz-rating-rows');
  host.innerHTML=items.map(x=>{
   const score=x.score===null?'—':fmt(x.score)+'/100';
   const state=criterionState(x);
   const freshness=x.freshness==='aging'?' · donnée vieillissante':'';
   const age=x.ageSeconds!==null?' · '+ageText(x.ageSeconds):'';
   const at=x.at?' · '+new Date(x.at).toLocaleString('fr-FR'):'';
   return '<div class="tz-rating-row"><div><strong>'+esc(x.label)+'</strong><small>'+x.weight+' % du score · <span class="tz-rating-state '+state.kind+'">'+state.label+'</span></small></div><b>'+score+'</b><span>'+esc(x.detail)+' · '+esc(x.source)+freshness+age+at+'</span></div>';
  }).join('');
 }
async function load(){
 const id=Number(window.__tzSelectedSubnet);
 if(!Number.isInteger(id)||id<1)return;
 if(loadingFor===id)return;
 const run=++seq;loadingFor=id;
 const items=Object.keys(weights).map(key=>({key,label:labels[key],short:shortNames[key],weight:weights[key],score:null,detail:'Aucune mesure récente et vérifiée disponible',source:'—',at:'',freshness:'',ageSeconds:null,status:'unknown'}));
 const scoreEl=document.getElementById('tz-rating-score'),statusEl=document.getElementById('tz-rating-status'),coverageEl=document.getElementById('tz-rating-coverage'),recordsEl=document.getElementById('tz-rating-records'),bar=document.getElementById('tz-rating-coverage-bar'),coverageNote=document.getElementById('tz-rating-coverage-note');
 document.getElementById('tz-rating-radar').innerHTML='<p class="tz-rating-empty">Calcul des critères mesurés…</p>';document.getElementById('tz-rating-history-chart').innerHTML='';document.getElementById('tz-rating-history').textContent='Historique en attente d’une couverture suffisante pour SN'+id+'.';
 const method=document.getElementById('tz-rating-method'),rules=document.getElementById('tz-rating-rules');
 scoreEl.textContent='—';statusEl.textContent='Collecte des données';coverageEl.textContent='0 %';if(recordsEl)recordsEl.textContent='0/9';bar.style.width='0%';
 coverageNote.textContent='Lecture des indicateurs vérifiés pour SN'+id+'…';
 method.innerHTML='<p>Les neuf critères suivis sont toujours présentés individuellement : code, concentration Owner, verrouillage, Root Basket, disponibilité, flux net et participants, réalisations, burn/rachats et mineurs rémunérés. Le signal d’émission L2 vers les UID de l’Owner reste informatif et est exclu du calcul, car il ne mesure pas le montant finalement conservé par l’équipe.</p><p>Les données sont contrôlées par date et par source. Une absence confirmée dans les répertoires officiels est notée 0. Une collecte en panne, incomplète ou périmée reste non notée. Une note provisoire est calculée dès qu’au moins un critère est vérifié ; elle est accompagnée de sa couverture. Le classement Top 5 reste réservé aux subnets ayant au moins six critères et 60 % du poids disponibles.</p>';
 rules.innerHTML=Object.keys(weights).map(k=>'<div class="tz-rating-rule"><strong>'+esc(labels[k])+' · '+weights[k]+' %</strong><p>'+esc(rulesText(k))+'</p></div>').join('');
 renderRows(items);
 let healthError='';
 // La fiche Notation ne lance plus de collectes locales par subnet.
 // Elle consomme exclusivement le moteur partagé qui alimente aussi le classement.
 // The shared homepage engine is the single source of truth for all nine criterion scores.
 if(typeof window.tzGetSubnetRating==='function'){
  try{
   const shared=await window.tzGetSubnetRating(id);
   if(shared?.criteria){
    for(const item of items){
     const score=shared.criteria[item.key];
     item.score=Number.isFinite(score)?clamp(score):null;
     item.status=item.score===null?'unknown':'measured';
     const detail=shared.details?.[item.key]||{};
     item.source=item.score===null?'Moteur central · mesure non vérifiée':detail.basis==='verified_health_status'?'Statut santé vérifié · '+String(detail.source||'registre partagé'):'Moteur central TaoZoom';
     item.detail=item.score===null?'Aucune mesure suffisamment fraîche et vérifiée dans le registre commun':detail.basis==='verified_health_status'?'Note de repli issue du statut santé vérifié ('+String(detail.status||'')+') : '+String(detail.detail||'mesure détaillée incomplète'):'Score calculé à partir des mesures détaillées vérifiées';
     item.at=detail.verified_at||'';
     item.freshness=detail.freshness||'';
     item.ageSeconds=detail.age_seconds??null;
    }
   }
  }catch(error){healthError=(healthError?healthError+' · ':'')+'synchronisation centrale indisponible : '+String(error?.message||error).slice(0,100);}
 }
 if(run!==seq||id!==Number(window.__tzSelectedSubnet)){if(run===seq)loadingFor=null;return;}
 const available=items.filter(x=>x.score!==null);
 if(recordsEl)recordsEl.textContent=available.length+'/9';
 const weight=available.reduce((a,x)=>a+x.weight,0),eligible=available.length>=6&&weight>=60;
 const score=available.length>0&&weight>0?available.reduce((a,x)=>a+x.score*x.weight,0)/weight:null;
 scoreEl.textContent=score===null?'—':fmt(score);
 statusEl.textContent=score===null?'Aucune donnée vérifiée':!eligible?'Note provisoire · '+available.length+'/9 critères':weight<70?'Note partielle · '+available.length+'/9 critères':score>=90?'Très solide':score>=70?'Solide':score>=50?'Intermédiaire':score>=30?'Fragile':'Faible';
 coverageEl.textContent=weight+' % des poids';
 bar.style.width=weight+'%';
 const aging=available.filter(x=>x.freshness==='aging').length;
 coverageNote.textContent=available.length+' critère(s) réellement noté(s) sur 9 · '+aging+' donnée(s) vieillissante(s). Les critères non vérifiés restent visibles mais ne sont pas transformés en zéros. En dessous de 6 critères et 60 % du poids, la note globale est provisoire et n’entre pas dans le Top 5.'+(healthCache.get(id)?.backup?' Sauvegarde historique utilisée : ses données ne sont pas notées.':'')+(healthError?' Registre santé indisponible : '+healthError+'.':'');
 renderRows(items);document.getElementById('tz-rating-radar').innerHTML=radar(items);
 if(score!==null&&eligible){
  try{const key=historyKey(id),hist=JSON.parse(localStorage.getItem(key)||'[]'),last=hist[hist.length-1];if(!last||Date.now()-last.at>6*3600000){hist.push({at:Date.now(),score,coverage:weight});localStorage.setItem(key,JSON.stringify(hist.slice(-90)))}}catch(e){}
  renderHistory(id);
 }
 if(run===seq)loadingFor=null;
}
function rulesText(key){return rules[key]||''}
let seq=0,loadingFor=null;
function safeLoad(){
 load().catch(error=>{
  loadingFor=null;
  const status=document.getElementById('tz-rating-status'),note=document.getElementById('tz-rating-coverage-note'),rows=document.getElementById('tz-rating-rows');
  if(status)status.textContent='Erreur de calcul';
  if(note)note.textContent='La notation n’a pas pu être calculée : '+String(error?.message||error).slice(0,180);
  if(rows&&!rows.children.length)rows.innerHTML='<p class="tz-rating-empty">Le calcul a rencontré une erreur. Utilisez « Actualiser la notation » pour réessayer.</p>';
 });
}
nav.addEventListener('click',e=>{if(e.target.closest('[data-tab="notation"]'))safeLoad()},true);
document.getElementById('tz-rating-refresh')?.addEventListener('click',()=>{const id=Number(window.__tzSelectedSubnet);if(Number.isInteger(id))healthCache.delete(id);loadingFor=null;safeLoad()});
const obs=new MutationObserver(()=>{if(modal?.classList.contains('open')&&panel.classList.contains('active'))safeLoad()});
obs.observe(modal,{attributes:true,attributeFilter:['class']});
window.addEventListener('tz-subnet-selected',()=>{loadingFor=null;if(modal?.classList.contains('open')&&panel.classList.contains('active'))setTimeout(safeLoad,0)});
})();
