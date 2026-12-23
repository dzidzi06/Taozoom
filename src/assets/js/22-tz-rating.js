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
 if(absenceFlag&&(['github','x','api'].includes(key))&&!(Number.isFinite(ageDays)&&ageDays>=30&&row.value?.bittensor_identity_checked===true))return null;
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
 method.innerHTML='<p>Les neuf critères suivis sont toujours présentés individuellement : code, concentration Owner, verrouillage, Root Basket, disponibilité, flux net et participants, réalisations, burn/rachats et mineurs rémunérés. Le signal d’émission L2 vers les UID de l’Owner reste informatif et est exclu du calcul, car il ne mesure pas le montant finalement conservé par l’équipe.</p><p>Les données sont contrôlées par date et par source. Une absence confirmée dans les répertoires officiels est notée 0. Une collecte en panne, incomplète ou périmée reste non notée. Le score global n’apparaît qu’avec au moins six critères et 60 % du poids total disponibles.</p>';
 rules.innerHTML=Object.keys(weights).map(k=>'<div class="tz-rating-rule"><strong>'+esc(labels[k])+' · '+weights[k]+' %</strong><p>'+esc(rulesText(k))+'</p></div>').join('');
 renderRows(items);
 let healthError='';
 const tasks=[];
 tasks.push((async()=>{
  try{
   const health=await getHealthRows(id);if(run!==seq)return;
   const healthBackup=healthCache.get(id)?.backup===true;
   for(const item of items){
    const raw=health.find(x=>x&&x.indicator===item.key);
    if(raw){
     const rawValue=raw.value&&typeof raw.value==='object'?raw.value:{};
     item.detail=String(rawValue.detail||raw.detail||(healthBackup?'Donnée issue de la sauvegarde historique ; exclue du score':'Mesure non vérifiable actuellement'));
     item.source=String(raw.source||'Registre Santé');
     item.at=raw.verified_at||raw.observed_at||'';
     item.freshness=raw.freshness||(healthBackup?'stale':'');
     item.ageSeconds=num(raw.age_seconds);
     item.status=raw.status||'unknown';
    }
   }
   const row=k=>verifiedRow(health,k),value=k=>row(k)?.value||null;
   const gh=row('github'),gv=value('github');
   if(gh){
    const commits=num(gv?.commits_30d),repo=String(gv?.repository||'');
    if(commits!==null&&(commits>0||Number(gv?.subnet_age_days)>=30))addMetric(items.find(x=>x.key==='commits'),commitScore(commits),commits+' commit(s) sur 30 jours · '+(commits===0?'inactivité confirmée après 30 jours · ':'')+(repo?'dépôt officiel vérifié':'activité GitHub mesurée'),gh.source||'GitHub API',gh);
    else if(!repo&&Number(gv?.subnet_age_days)>=30&&gv?.bittensor_identity_checked===true&&gv?.bittensor_has_github_link===false&&(gv?.absence_confirmed===true||/dépôt github introuvable/i.test(String(gv?.detail||''))))addMetric(items.find(x=>x.key==='commits'),0,'Aucun dépôt GitHub exploitable après 30 jours · trois registres officiels vérifiés',gh.source||'Répertoires publics',gh);
   }
   const ownerRow=row('owner'),owner=value('owner'),ownerPct=num(owner?.owner_pct);
   if(ownerRow&&ownerPct!==null){
    const concentration=clamp(100-2*ownerPct);
    const econRow=row('owner_economics'),econ=value('owner_economics');
    const measured=econ?.health_has_measured_owner_amount===true&&typeof econ?.owner_extra_emission_detected==='boolean';
    const extraText=!measured?' · signal L2 non vérifié (informatif uniquement)':econ.owner_extra_emission_detected?' · émission L2 vers des UID détenus par l’Owner détectée (hors calcul de la note)':' · aucune émission L2 vers des UID détenus par l’Owner détectée';
    // L2 measures emissions assigned to owner-held UIDs, not the share ultimately retained by the team.
    // Keep this signal informational until L3/L4 attribution is measurable; score only verified owner concentration.
    addMetric(items.find(x=>x.key==='owner'),concentration,'Owner : '+fmt(ownerPct)+' % de l’offre'+extraText,ownerRow.source||'TaoMarketCap + données on-chain',ownerRow);
   }
   const lockRow=row('lock'),lock=value('lock'),ratio=num(lock?.owner_locked_ratio_pct);
   const lockedAlpha=num(lock?.owner_locked_alpha),ownerTotalAlpha=num(lock?.owner_total_alpha);
   const auto=lock?.owner_cut_auto_lock_enabled===true||lock?.owner_auto_lock_enabled===true;
   // A complete provider snapshot can confirm that the owner has no Alpha and no lock.
   // In that case the denominator is zero, so the ratio is undefined but the verified score is zero.
   const noOwnerAlphaConfirmed=lock?.locks_known===true&&ratio===null&&lockedAlpha===0&&ownerTotalAlpha===0&&
    lock?.owner_lock_decaying==null&&auto===false;
   if(lockRow&&lock?.locks_known===true&&(ratio!==null||noOwnerAlphaConfirmed)){
    const decaying=lock.owner_lock_decaying===true||num(lock.owner_decaying_locked_alpha_rao)>0;
    const score=decaying?0:noOwnerAlphaConfirmed?0:clamp(ratio*.8+(auto?20:0));
    const lockDetail=noOwnerAlphaConfirmed
     ?'Aucun Alpha détenu par le coldkey Owner sur ce subnet · absence de lock confirmée'
     :'Alpha verrouillée : '+fmt(ratio)+' % · auto-lock '+(auto?'activé':'désactivé')+(decaying?' · mode décroissant':'');
    addMetric(items.find(x=>x.key==='conviction'),score,lockDetail,lockRow.source||'Données de verrouillage on-chain',lockRow);
   }
   const apiRow=row('api'),api=value('api'),total=num(api?.surfaces_total),ok=num(api?.surfaces_ok),verified=num(api?.surfaces_verified);
   const apiAbsenceConfirmed=api?.absence_confirmed===true&&Number(api?.subnet_age_days)>=30&&Number(api?.identity_registry_checks)>=3&&api?.bittensor_identity_checked===true;
   if(apiRow&&total===0&&apiAbsenceConfirmed){
    addMetric(items.find(x=>x.key==='health'),0,'Aucune interface publique identifiée après 30 jours et trois registres officiels vérifiés',apiRow.source||'Metagraphed · registre de sondes',apiRow);
   }else if(apiRow&&total!==null&&total>0&&ok!==null&&verified!==null&&verified>=total){
    const websiteState=api?.website_reachable===true?'site officiel accessible et vérifié':api?.website_declared===true?'site officiel déclaré':'site officiel non confirmé';
    addMetric(items.find(x=>x.key==='health'),clamp(ok/total*100),ok+'/'+total+' interface(s) vérifiée(s) · '+websiteState,apiRow.source||'Sondes publiques',apiRow);
   }
   const marketItem=items.find(x=>x.key==='market');
   const applyMarketSnapshot=(data,source,verifiedAt,freshness='fresh',ageSeconds=0)=>{
    const buy=num(data.buy),sell=num(data.sell),total=num(data.total),buyers=num(data.buyers),sellers=num(data.sellers);
    if(buy===null||sell===null||total===null||buyers===null||sellers===null)throw Error('Champs de trading incomplets');
    const net=buy-sell,participantScore=marketParticipantScore(buyers)+marketParticipantScore(sellers);
    const score=clamp(Math.min(total<10?79:100,(net>0?60:0)+participantScore));
    const green=net>0&&total>=10&&buyers>=5&&sellers>=5;
    const detail='Flux net '+fmt(net)+' τ · achats '+fmt(buy)+' τ · ventes '+fmt(sell)+' τ · volume brut '+fmt(total)+' τ · '+fmt(buyers,0)+' acheteurs / '+fmt(sellers,0)+' vendeurs distincts sur 30 jours';
    addMetric(marketItem,score,detail,source,{verified_at:verifiedAt,freshness,age_seconds:ageSeconds,status:net>0?(green?'green':'yellow'):'red'});
    marketItem.status=net>0?(green?'green':'yellow'):'red';
   };
   const sharedMarket=typeof window.tzGetMarketActivitySnapshot==='function'?window.tzGetMarketActivitySnapshot(id,'30d'):null;
   if(sharedMarket&&sharedMarket.freshness&&['fresh','aging'].includes(sharedMarket.freshness)&&[sharedMarket.buy,sharedMarket.sell,sharedMarket.total,sharedMarket.buyers,sharedMarket.sellers].every(v=>num(v)!==null)){
    try{applyMarketSnapshot(sharedMarket,sharedMarket.source||'Cache marché partagé',sharedMarket.verified_at,sharedMarket.freshness,Math.max(0,Math.floor((Date.now()-Date.parse(sharedMarket.verified_at))/1000)));}
    catch(error){marketItem.detail='Flux du marché partagé incomplet : '+String(error?.message||error).slice(0,120);marketItem.status='unknown';}
   }else{
    try{
     const end=new Date(),start=new Date(end.getTime()-30*86400000);
     const params=new URLSearchParams({start:start.toISOString(),end:end.toISOString(),resolution:'1d'});
     const response=await fetch('/api/data?path='+encodeURIComponent('/bittensor/subnets/'+id+'/trading-volume?'+params.toString()),{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});
     if(!response.ok)throw Error('Trading-volume HTTP '+response.status);
     const raw=await response.json();
     // The trading-volume endpoint publishes the 30-day aggregates in
     // raw.current. Read that canonical object first; only then use root-level
     // compatibility fields. Do not accidentally pick a daily bucket.
     const current=raw?.current||raw?.data?.current||raw?.result?.current||null;
     const read=(keys)=>{
      let foundKey='',v=null;
      for(const source of [current,raw]){
       if(!source||typeof source!=='object')continue;
       for(const key of keys){
        if(source[key]!==undefined&&source[key]!==null&&source[key]!==''){foundKey=key;v=source[key];break;}
       }
       if(v!==null)break;
      }
      if(v===null){v=deepValue(raw,keys);foundKey=keys.find(k=>k.endsWith('_rao'))||'';}
      if(v===null||v===undefined||v==='')return null;
      const candidate=v&&typeof v==='object'?(v.current_value??v.current??v.total??v.value??v.amount??v.sum??v.volume):v;
      const n=Number(candidate);if(!Number.isFinite(n))return null;
      return foundKey.endsWith('_rao')?n/1e9:n;
     };
     const data={
      buy:read(['buy_volume_tao','buy_volume_tao_rao','buy_volume_rao','buy_volume','tao_buy_volume','buy_tao','buy_amount_tao','buy_amount_rao']),
      sell:read(['sell_volume_tao','sell_volume_tao_rao','sell_volume_rao','sell_volume','tao_sell_volume','sell_tao','sell_amount_tao','sell_amount_rao']),
      total:read(['total_volume_tao','volume_tao','total_volume_tao_rao','volume_tao_rao','total_volume_rao','volume_rao','total_volume','volume']),
      buyers:read(['unique_buyers','unique_buyers_count','buyers_count','buyer_count','distinct_buyers']),
      sellers:read(['unique_sellers','unique_sellers_count','sellers_count','seller_count','distinct_sellers'])
     };
     if(data.total===null&&data.buy!==null&&data.sell!==null)data.total=data.buy+data.sell;
     applyMarketSnapshot(data,'API trading-volume Bittensor · agrégats current 30 j',raw?.as_of_time||new Date().toISOString());
    }catch(error){marketItem.detail='Flux du marché non vérifié : '+String(error?.message||error).slice(0,120);marketItem.status='unknown';}
   }
   
   const burnRow=row('burn'),burn=value('burn'),coverage=burn?.field_coverage||{};
   const required=['alpha_burn_30d','buyback_tao_30d','buyback_alpha_30d','owner_pool_buys_tao_30d','owner_pool_buys_alpha_30d'];
   const dataAt=Date.parse(burn?.data_time||'');
   const complete=burnRow&&burn?.coverage==='complete'&&burn?.stale!==true&&required.every(k=>coverage[k]===true)&&Number.isFinite(dataAt)&&Date.now()-dataAt<=45*86400000;
   const alphaBurn=num(burn?.alpha_burn_30d),buyback=num(burn?.buyback_alpha_30d),buybackTaoValue=num(burn?.buyback_tao_30d??burn?.buybacks_30d),buybackTaoRao=num(burn?.buyback_tao_30d_rao),buybackTao=buybackTaoValue!==null?buybackTaoValue:(coverage.buyback_tao_30d===true&&buybackTaoRao!==null?buybackTaoRao/1e9:null),poolBuysTao=num(burn?.owner_pool_buys_tao_30d);
   if(complete&&alphaBurn!==null&&buyback!==null&&buybackTao!==null&&poolBuysTao!==null){
    const networkBurnPositive=alphaBurn>=1;
    const ownerBuybackPositive=buyback>=1||buybackTao>=1||poolBuysTao>=1;
    const active=(networkBurnPositive?1:0)+(ownerBuybackPositive?1:0),score=active===2?100:active===1?75:0;
    addMetric(items.find(x=>x.key==='economy'),score,'Burn réseau 30 j : '+fmt(alphaBurn)+' α · burn rachat Owner : '+fmt(buyback)+' α / '+fmt(buybackTao)+' τ · achats pool Owner : '+fmt(poolBuysTao)+' τ · seuils : 1 α / 1 τ',burnRow.source||'Bittensor.ai · données vérifiées',burnRow);
   }
   const minerRow=row('miners'),miners=value('miners');
   const minerCount=num(miners?.coldkeys_with_positive_incentive??miners?.distinct_rewarded_coldkeys??miners?.miners??miners?.rewarded_miners??miners?.miner_count);
   if(minerRow&&miners?.complete===true&&minerCount!==null){
    addMetric(items.find(x=>x.key==='miners'),minerScore(minerCount),minerCount+' coldkey(s) distincte(s) avec incentive mineur positive',minerRow.source||'Metagraph · incentives',minerRow);
   }
  }catch(error){
   healthError=error?.message||'erreur de lecture';
  }
 })());
 tasks.push((async()=>{
  try{
   let chain;
   if(typeof window.tzReadRootBasketSnapshotData==='function'){
    chain=await window.tzReadRootBasketSnapshotData();
   }else{
    const response=await fetch('/api/root-basket',{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('Root Basket snapshot HTTP '+response.status);
    const bundle=await response.json();
    chain={rootBasket:bundle.rootBasket,rootBasketFlows:bundle.rootBasketFlows};
   }
   if(run!==seq)return;
   const snapshot=chain?.rootBasket,payload=snapshot?.payload;
   const captured=Date.parse(snapshot?.captured_at||''),providers=num(snapshot?.provider_count);
   if(!payload||!Array.isArray(payload.validators)||!Array.isArray(payload.subnet_aggregates)||!Number.isFinite(captured)||Date.now()-captured>2*3600000||providers===null||providers<2)return;
   const aggregate=payload.subnet_aggregates.find(x=>Number(x.netuid)===id);
   const holders=payload.validators.map(v=>({holding:(v.holdings||[]).find(h=>Number(h.netuid)===id)})).filter(x=>x.holding);
   const expectedValidators=num(payload.validator_count);
   const validatorSnapshotComplete=expectedValidators!==null&&payload.validators.length===expectedValidators&&payload.validators.every(validator=>Array.isArray(validator?.holdings));
   if(!aggregate&&!holders.length&&validatorSnapshotComplete){
    addMetric(items.find(x=>x.key==='root'),0,'Aucune position Root Basket identifiée dans un snapshot complet · '+providers+' fournisseurs','Snapshot Root Basket on-chain',{verified_at:snapshot.captured_at,freshness:'fresh',age_seconds:Math.floor((Date.now()-captured)/1000)});
    return;
   }
   if(!aggregate&&!holders.length)return;
   const amounts=holders.map(x=>num(x.holding.realizable_tao??x.holding.spot_tao)).filter(x=>x!==null&&x>0);
   const capital=num(aggregate?.realizable_tao)??amounts.reduce((sum,x)=>sum+x,0);
   const count=num(aggregate?.validators_count)??holders.length;
   if(aggregate&&count===0){
    addMetric(items.find(x=>x.key==='root'),0,'Aucune position Root Basket : absence confirmée dans le snapshot complet · '+providers+' fournisseurs','Snapshot Root Basket on-chain',{verified_at:snapshot.captured_at,freshness:'fresh',age_seconds:Math.floor((Date.now()-captured)/1000)});
    return;
   }
   if(!aggregate&&!holders.length)return;
   if(capital<=0||count<=0||!amounts.length)return;
   const sum=amounts.reduce((a,b)=>a+b,0),hhi=amounts.reduce((s,x)=>s+(x/sum)**2,0);
   const breadth=clamp(count/100*100),dispersion=clamp((1-hhi)*100),score=breadth*.65+dispersion*.35;
   addMetric(items.find(x=>x.key==='root'),score,count+' validateur(s) Root · '+fmt(capital)+' τ liquidables · concentration mesurée', 'Snapshot on-chain · '+providers+' fournisseurs',{verified_at:snapshot.captured_at,freshness:'fresh',age_seconds:Math.floor((Date.now()-captured)/1000)});
  }catch(e){}
 })());
 tasks.push((async()=>{
  try{
   if(typeof window.tzGetRealizationSummary!=='function')return;
   const data=await window.tzGetRealizationSummary(id);if(run!==seq||!data)return;
   const launches=num(data.launches),partnerships=num(data.partnerships),hasPositiveEvidence=(launches??0)+(partnerships??0)>0;
   // Positive TAO Daily evidence remains usable when a secondary search failed; a zero requires a complete search.
   if(data.complete!==true&&!hasPositiveEvidence)return;
   const evidenceAt=Date.parse(hasPositiveEvidence?(data.latest_publication_at||''):(data.at||''));
   if(launches===null||partnerships===null||!Number.isFinite(evidenceAt)||evidenceAt>Date.now()||Date.now()-evidenceAt>90*86400000)return;
   const points=launches+partnerships*2,score=clamp(Math.min(6,points)/6*100);
   addMetric(items.find(x=>x.key==='delivery'),score,launches+' publication(s) de développement/lancement · '+partnerships+' partenariat(s) documenté(s) sur 90 jours',data.source||'TAO Daily',{verified_at:new Date(evidenceAt).toISOString(),freshness:'fresh',age_seconds:Math.floor((Date.now()-evidenceAt)/1000)});
  }catch(e){}
 })());
 await Promise.allSettled(tasks);
 if(run!==seq||id!==Number(window.__tzSelectedSubnet)){if(run===seq)loadingFor=null;return;}
 const available=items.filter(x=>x.score!==null);
 if(recordsEl)recordsEl.textContent=available.length+'/9';
 const weight=available.reduce((a,x)=>a+x.weight,0),enough=available.length>=6&&weight>=60;
 const score=enough?available.reduce((a,x)=>a+x.score*x.weight,0)/weight:null;
 scoreEl.textContent=score===null?'—':fmt(score);
 statusEl.textContent=score===null?'Couverture insuffisante · '+available.length+'/9 critères':weight<70?'Note partielle · '+available.length+'/9 critères':score>=90?'Très solide':score>=70?'Solide':score>=50?'Intermédiaire':score>=30?'Fragile':'Faible';
 coverageEl.textContent=weight+' % des poids';
 bar.style.width=weight+'%';
 const aging=available.filter(x=>x.freshness==='aging').length;
 coverageNote.textContent=available.length+' critère(s) réellement noté(s) sur 9 · '+aging+' donnée(s) vieillissante(s). Les critères non vérifiés restent visibles mais ne sont pas transformés en zéros. La note apparaît à partir de 6 critères et 60 % du poids.'+(healthCache.get(id)?.backup?' Sauvegarde historique utilisée : ses données ne sont pas notées.':'')+(healthError?' Registre santé indisponible : '+healthError+'.':'');
 renderRows(items);document.getElementById('tz-rating-radar').innerHTML=radar(items);
 if(score!==null){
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
