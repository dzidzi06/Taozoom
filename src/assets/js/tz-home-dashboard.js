(()=>{const $=id=>document.getElementById(id);let snapshot=null;const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const pct=n=>(n>0?'+':'')+Number(n).toLocaleString('fr-FR',{maximumFractionDigits:2})+' %';function row(x,v){return '<button class="tz-home-row" type="button" data-netuid="'+x.netuid+'"><span class="tz-home-row-id">SN '+x.netuid+'</span><span class="tz-home-row-name">'+esc(x.name)+'</span><strong class="'+(v>=0?'positive':'negative')+'">'+pct(v)+'</strong></button>'}function render(){if(typeof window.tzGetHomeData!=='function')return; snapshot=window.tzGetHomeData();const a=snapshot.subnets||[];const up=a.filter(x=>Number.isFinite(Number(x.change24))&&x.change24>0),down=a.filter(x=>Number.isFinite(Number(x.change24))&&x.change24<0),flat=a.filter(x=>Number.isFinite(Number(x.change24))&&x.change24===0),valid=up.length+down.length+flat.length;const tao=snapshot.taoUsd;if(tao>0)$('tz-home-tao-price').textContent='$'+tao.toLocaleString('fr-FR',{maximumFractionDigits:2});$('tz-home-count').textContent=a.length.toLocaleString('fr-FR');$('tz-home-up').textContent=up.length;$('tz-home-down').textContent=down.length;$('tz-home-up-legend').textContent='Hausse '+up.length;$('tz-home-down-legend').textContent='Baisse '+down.length;$('tz-home-flat-legend').textContent='Stable '+flat.length;const upPct=valid?up.length/valid*100:0,downPct=valid?down.length/valid*100:0,flatPct=valid?flat.length/valid*100:0;
const dominance=[{key:'ACHAT',count:up.length},{key:'VENTE',count:down.length},{key:'NEUTRE',count:flat.length}].sort((x,y)=>y.count-x.count);const tied=valid>0&&dominance[0].count===dominance[1].count;const dominanceValue=$('tz-home-dominance'),dominanceNote=$('tz-home-dominance-note');if(dominanceValue&&dominanceNote){dominanceValue.textContent=valid?(tied?'ÉQUILIBRE':dominance[0].key):'N/D';dominanceValue.classList.remove('tz-dominance-buy','tz-dominance-sell','tz-dominance-neutral','tz-dominance-equilibrium');if(valid)dominanceValue.classList.add(tied?'tz-dominance-equilibrium':dominance[0].key==='ACHAT'?'tz-dominance-buy':dominance[0].key==='VENTE'?'tz-dominance-sell':'tz-dominance-neutral');dominanceNote.textContent=valid?(tied?'Aucune catégorie ne domine · '+dominance[0].count+' subnets à égalité':dominance[0].count+' subnets · '+(dominance[0].count/valid*100).toLocaleString('fr-FR',{maximumFractionDigits:1})+' % des '+valid+' subnets évalués'):'Aucune variation vérifiée disponible';}$('tz-home-up-bar').style.width=upPct+'%';$('tz-home-down-bar').style.width=downPct+'%';const flatBar=$('tz-home-flat-bar');if(flatBar)flatBar.style.width=flatPct+'%';$('tz-home-up-list').innerHTML=rank('change24',true);$('tz-home-down-list').innerHTML=rank('change24',false);scheduleRatingLeaderboard();}function rank(key,rising){const items=(snapshot?.subnets||[]).filter(x=>Number.isFinite(Number(x[key]))).sort((a,b)=>rising?Number(b[key])-Number(a[key]):Number(a[key])-Number(b[key])).slice(0,5);return items.length?items.map(x=>row(x,Number(x[key]))).join(''):'<p>Aucune variation vérifiée disponible pour cette période.</p>'}function updateRank(){if(!snapshot)return;const u=$('tz-home-up-period').value,d=$('tz-home-down-period').value;$('tz-home-up-list').innerHTML=rank(u,true);$('tz-home-down-list').innerHTML=rank(d,false)}
const ratingWeights={commits:12,owner:12,conviction:12,root:10,health:12,market:10,delivery:10,economy:10,miners:12};
const ratingCache={at:0,items:[],allItems:[],loaded:false,failed:false,loading:false};
let ratingMarketWarmupStarted=false;
let ratingRootRefreshPending=false;
window.addEventListener('tz-root-basket-snapshot-updated',()=>{
 // Le premier calcul peut finir avant l'arrivée du snapshot Root Basket.
 // Relancer alors la notation sans lancer de calcul concurrent.
 if(ratingCache.loading){ratingRootRefreshPending=true;return;}
 ratingCache.loaded=false;
 loadRatingLeaderboard(true);
});
const n=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
const clamp=v=>Math.max(0,Math.min(100,v));
const thresholdScore=(v,green,yellow)=>v>green?100:v>=yellow?50:0;
const commitScore=v=>v>30?100:v>=6?50:0;
const minerScore=v=>v===0?0:v<=4?20:v<=19?40:v<=49?60:v<=99?80:100;
const marketParticipantScore=v=>v===null?null:Math.min(20,Math.max(0,v)/10*20);
function scoreSubnet(rows,rootScores,deliveryScores){
 const items=[],by=new Map(rows.map(r=>[r.indicator,r]));
 const valid=k=>{
  const r=by.get(k);if(!r)return null;
  const freshness=String(r.freshness||'').toLowerCase();if(!['fresh','aging'].includes(freshness))return null;
  const v=r.value||{},ageDays=n(v.subnet_age_days);
  if(v.absence_confirmed===true&&['github','api'].includes(k)&&!(ageDays!==null&&ageDays>=30&&v.bittensor_identity_checked===true))return null;
  const noOwnerAlphaConfirmed=k==='lock'&&v.locks_known===true&&v.stale!==true&&n(v.owner_locked_alpha)===0&&n(v.owner_total_alpha)===0&&n(v.lock_entries)===0&&!!v.owner_coldkey&&v.owner_lock_decaying==null&&v.owner_cut_auto_lock_enabled===false&&v.owner_auto_lock_enabled!==true&&String(r.source||'').toLowerCase().includes('bittensor.ai');
  if(String(r.status||'').toLowerCase()==='unknown'&&!noOwnerAlphaConfirmed)return null;
  let verified=Date.parse(r.verified_at||r.observed_at||'');
  if(!Number.isFinite(verified)){const age=n(r.age_seconds);if(age!==null&&age>=0)verified=Date.now()-age*1000;}
  if(!Number.isFinite(verified)||verified>Date.now()+5*60000)return null;
  return r;
 };
 const add=(key,score)=>{if(Number.isFinite(score))items.push({key,score:clamp(score),weight:ratingWeights[key]})};
 const gh=valid('github'),g=gh?.value||{},commits=n(g.commits_30d),repo=String(g.repository||'');
 if(gh&&commits!==null&&(commits>0||n(g.subnet_age_days)>=30))add('commits',commitScore(commits));
 else if(gh&&!repo&&n(g.subnet_age_days)>=30&&g.bittensor_identity_checked===true&&g.bittensor_has_github_link===false&&(g.absence_confirmed===true||/dépôt github introuvable/i.test(String(g.detail||''))))add('commits',0);
 const ownerRow=valid('owner'),owner=ownerRow?.value||{},ownerPct=n(owner.owner_pct);
 // Le critère Owner est autonome : une mesure Owner vérifiée est notée
 // selon son seuil même si le snapshot Conviction est absent ou en retard.
 if(ownerRow&&ownerPct!==null&&ownerPct>=0)add('owner',ownerPct<=10?100:ownerPct<=20?50:0);
 const lockRow=valid('lock'),lock=lockRow?.value||{},lockedRatio=n(lock.owner_locked_ratio_pct);
 const ratio=lockedRatio,lockedAlpha=n(lock.owner_locked_alpha),ownerTotalAlpha=n(lock.owner_total_alpha);
 const auto=lock.owner_cut_auto_lock_enabled===true||lock.owner_auto_lock_enabled===true;
 const noOwnerAlphaConfirmed=lock.locks_known===true&&ratio===null&&lockedAlpha===0&&ownerTotalAlpha===0&&lock.owner_lock_decaying==null&&auto===false;
 if(lockRow&&lock.locks_known===true&&(ratio!==null||noOwnerAlphaConfirmed)){
  const decaying=lock.owner_lock_decaying===true||n(lock.owner_decaying_locked_alpha_rao)>0;
  add('conviction',decaying||noOwnerAlphaConfirmed?0:ratio>=80?100:ratio>=40?50:0);
 }
 const apiRow=valid('api'),api=apiRow?.value||{},total=n(api.surfaces_total),ok=n(api.surfaces_ok),verified=n(api.surfaces_verified);
 const apiAbsence=api.absence_confirmed===true&&n(api.subnet_age_days)>=30&&n(api.identity_registry_checks)>=3&&api.bittensor_identity_checked===true;
 if(apiRow&&total===0&&apiAbsence)add('health',0);
 else if(apiRow&&total!==null&&total>0&&ok!==null&&verified!==null&&verified>=total)add('health',clamp(ok/total*100));
 const market=typeof window.tzGetMarketActivitySnapshot==='function'?window.tzGetMarketActivitySnapshot(Number(rows[0]?.netuid),'30d'):null;
 if(market&&['fresh','aging'].includes(String(market.freshness||''))&&[market.buy,market.sell,market.total,market.buyers,market.sellers].every(v=>n(v)!==null)){
  const buy=n(market.buy),sell=n(market.sell),volume=n(market.total),buyers=n(market.buyers),sellers=n(market.sellers),net=buy-sell;
  const participants=marketParticipantScore(buyers)+marketParticipantScore(sellers);
  add('market',clamp(Math.min(volume<10?79:100,(net>0?60:0)+participants)));
 }
 const burnRow=valid('burn'),burn=burnRow?.value||{},coverage=burn.field_coverage||{},required=['alpha_burn_30d','buyback_tao_30d','buyback_alpha_30d','owner_pool_buys_tao_30d','owner_pool_buys_alpha_30d'];
 const dataAt=Date.parse(burn.data_time||''),complete=!!burnRow&&burn.coverage==='complete'&&burn.stale!==true&&required.every(k=>coverage[k]===true)&&Number.isFinite(dataAt)&&Date.now()-dataAt<=30*86400000;
 const alphaBurn=n(burn.alpha_burn_30d),buyback=n(burn.buyback_alpha_30d),buybackTao=n(burn.buyback_tao_30d??burn.buybacks_30d),buybackTaoRao=n(burn.buyback_tao_30d_rao),poolBuysTao=n(burn.owner_pool_buys_tao_30d);
 const measuredBuybackTao=buybackTao!==null?buybackTao:(coverage.buyback_tao_30d===true&&buybackTaoRao!==null?buybackTaoRao/1e9:null);
 if(complete&&alphaBurn!==null&&buyback!==null&&measuredBuybackTao!==null&&poolBuysTao!==null){
  const homeSubnet=typeof window.tzGetHomeData==='function'?(window.tzGetHomeData().subnets||[]).find(x=>Number(x.netuid)===Number(rows[0]?.netuid)):null;
  const alphaPrice=n(burn.alpha_price_tao??burn.alpha_tao_price??burn.price_tao??homeSubnet?.price);
  const burnValue=n(burn.burn_tao_equivalent_30d??burn.alpha_burn_tao_30d??burn.burn_value_tao_30d)??(alphaPrice!==null?alphaBurn*alphaPrice:null);
  const buybackValue=measuredBuybackTao??(alphaPrice!==null?buyback*alphaPrice:null);
  if(burnValue!==null&&buybackValue!==null){
   const equivalentTao=Math.max(0,burnValue)+Math.max(0,buybackValue)+Math.max(0,poolBuysTao);
   add('economy',equivalentTao>=10?100:equivalentTao>=1?50:0);
  }
 }
 const minerRow=valid('miners'),miners=minerRow?.value||{},count=n(miners.coldkeys_with_positive_incentive??miners.distinct_rewarded_coldkeys??miners.miners??miners.rewarded_miners??miners.miner_count);
 if(minerRow&&miners.complete===true&&count!==null)add('miners',minerScore(count));
 const rootScore=rootScores?.get(Number(rows[0]?.netuid));if(Number.isFinite(rootScore))add('root',rootScore);
 const deliveryRow=valid('delivery'),delivery=deliveryRow?.value||{};
 if(deliveryRow&&delivery.complete===true&&n(delivery.score)!==null)add('delivery',clamp(n(delivery.score)));
 const weight=items.reduce((s,x)=>s+x.weight,0),missing=Object.keys(ratingWeights).filter(key=>!items.some(item=>item.key===key));
 return {score:items.length===9&&weight===100?items.reduce((s,x)=>s+x.score*x.weight,0)/weight:null,coverage:weight,count:items.length,complete:items.length===9&&weight===100,missing,criteria:Object.fromEntries(items.map(x=>[x.key,x.score]))};
}
let rootScoreCache={at:0,values:new Map()};
let deliveryScoreCache={at:0,values:new Map()};
function getDeliveryScores(){return Promise.resolve(new Map());}
async function getRootScores(){
 if(rootScoreCache.values.size&&Date.now()-rootScoreCache.at<300000)return rootScoreCache.values;
 try{
  let chain=typeof window.tzReadRootBasketSnapshotData==='function'?await window.tzReadRootBasketSnapshotData():null;
  if(!chain){const response=await fetch('/api/root-basket',{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Root Basket indisponible');const bundle=await response.json();chain={rootBasket:bundle.rootBasket,rootBasketFlows:bundle.rootBasketFlows};}
  const snap=chain?.rootBasket,p=snap?.payload,captured=Date.parse(snap?.captured_at||''),providers=n(snap?.provider_count);
  // Les agrégats par subnet sont la source prioritaire du score Root.
  // Une seule ligne validator incomplète ne doit plus invalider tous les subnets.
  if(!p||!Array.isArray(p.subnet_aggregates)||!Number.isFinite(captured)||Date.now()-captured>2*3600000||providers===null||providers<2)return new Map();
  const validators=Array.isArray(p.validators)?p.validators:[];
  const validatorSnapshotComplete=validators.length>0&&validators.every(v=>Array.isArray(v?.holdings));
  const values=new Map();
  const aggregateIds=new Set();
  for(const agg of p.subnet_aggregates){
   const id=Number(agg.netuid),count=n(agg.validators_count);
   if(!Number.isInteger(id)||count===null||count<0)continue;
   aggregateIds.add(id);
   if(count===0){values.set(id,0);continue;}
   let total=n(agg.realizable_tao??agg.spot_tao);
   if(total===null&&validatorSnapshotComplete){
    const holdings=validators.map(v=>(v.holdings||[]).find(h=>Number(h.netuid)===id)).filter(Boolean);
    const amounts=holdings.map(h=>n(h.realizable_tao??h.spot_tao)).filter(v=>v!==null&&v>=0);
    if(amounts.length===holdings.length&&amounts.length>0)total=amounts.reduce((x,y)=>x+y,0);
   }
   if(total===null||total<0)continue;
   values.set(id,total>800?100:total>=300?50:0);
  }
  // Some complete Root snapshots omit subnets with no Root positions from
  // subnet_aggregates. When every validator has a holdings array, absence from
  // every holdings list is a measured zero, not a missing data point.
  if(validatorSnapshotComplete){
   const subnetIds=new Set((window.tzGetHomeData?.().subnets||[]).map(x=>Number(x.netuid)).filter(id=>Number.isInteger(id)&&id>0));
   for(const id of subnetIds){
    if(aggregateIds.has(id))continue;
    const holdings=validators.map(v=>(v.holdings||[]).find(h=>Number(h.netuid)===id)).filter(Boolean);
    if(!holdings.length){values.set(id,0);continue;}
    const amounts=holdings.map(h=>n(h.realizable_tao??h.spot_tao));
    if(amounts.every(v=>v!==null&&v>=0)){
     const total=amounts.reduce((x,y)=>x+y,0);
     values.set(id,total>800?100:total>=300?50:0);
    }
   }
  }
  rootScoreCache={at:Date.now(),values};return values;
 }catch(_){return new Map();}
}
async function loadRatingLeaderboard(force=false){
 const host=$('tz-home-rating-list'),tag=$('tz-home-rating-note');if(!host)return;
 if(!Array.isArray(snapshot?.subnets)||!snapshot.subnets.length){host.innerHTML='<p>Chargement des données du réseau…</p>';return}
 if(!force&&ratingCache.loaded&&Date.now()-ratingCache.at<(ratingCache.failed?60000:(ratingCache.items.length===5?600000:60000))){renderRatingLeaderboard();return}
 if(ratingCache.loading)return;
 ratingCache.loading=true;
 host.innerHTML='<p>Calcul des notes à partir des indicateurs vérifiés…</p>';
 try{
  let healthRows=[];
  if(typeof window.tzGetSharedHealthSnapshot==='function'){
   healthRows=await window.tzGetSharedHealthSnapshot();
   if(!Array.isArray(healthRows)||!healthRows.length)throw Error('Snapshot santé partagé indisponible');
  }else{
   const response=await fetch('/api/health-fast',{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(22000)});
   if(!response.ok)throw Error('Registre santé HTTP '+response.status);
   const payload=await response.json();
   if(payload?.mode!=='fast-live'||!Array.isArray(payload.data)||!payload.data.length)throw Error('Registre santé incomplet');
   healthRows=payload.data;
  }
  const grouped=new Map();for(const row of healthRows){const id=Number(row.netuid);if(!Number.isInteger(id)||id<1)continue;if(!grouped.has(id))grouped.set(id,[]);grouped.get(id).push(row)}
  const names=new Map((snapshot?.subnets||[]).map(x=>[Number(x.netuid),x.name]));
  // Ne pas bloquer le Top 5 sur la collecte marché 30 j (jusqu'à 143 requêtes).
  // Le classement initial utilise les données déjà disponibles ; une seconde passe
  // est déclenchée en arrière-plan lorsque le cache marché est prêt.
  if(!ratingMarketWarmupStarted){
   ratingMarketWarmupStarted=true;
   const marketWarmup=typeof window.tzWarmMarketHealth==='function'?window.tzWarmMarketHealth():Promise.resolve(null);
   marketWarmup.then(()=>{ratingCache.loaded=false;loadRatingLeaderboard(true)}).catch(error=>console.warn('Actualisation différée du score marché indisponible',error));
  }
  const [rootScores,deliveryScores]=await Promise.all([
   getRootScores(),
   getDeliveryScores().catch(()=>new Map())
  ]);
  const evaluated=[...grouped.entries()].map(([id,rows])=>({netuid:id,name:names.get(id)||'Subnet '+id,...scoreSubnet(rows,rootScores,deliveryScores)}));
  const missingCounts={};for(const item of evaluated)for(const key of item.missing||[])missingCounts[key]=(missingCounts[key]||0)+1;
  ratingCache.diagnostics={total:evaluated.length,complete:evaluated.filter(x=>x.complete).length,missingCounts,rootScores:rootScores.size};
  ratingCache.allItems=evaluated.filter(item=>item.complete);ratingCache.items=ratingCache.allItems.slice().sort((a,b)=>b.score-a.score).slice(0,5);window.__tzNotationScores=new Map(ratingCache.allItems.map(item=>[Number(item.netuid),item]));window.dispatchEvent(new Event('tz-rating-scores-updated'));
  ratingCache.at=Date.now();ratingCache.loaded=true;ratingCache.failed=false;renderRatingLeaderboard();
 }catch(error){ratingCache.at=Date.now();ratingCache.loaded=true;ratingCache.failed=true;host.innerHTML='<p>Classement temporairement indisponible : '+esc(error.message||error)+'.</p>';if(tag)tag.textContent='Source de notation indisponible'}finally{
  ratingCache.loading=false;
  if(ratingRootRefreshPending){ratingRootRefreshPending=false;setTimeout(()=>loadRatingLeaderboard(true),0)}
 }
}
let ratingScheduled=false;
function scheduleRatingLeaderboard(){
 if(ratingScheduled||ratingCache.loaded||ratingCache.loading)return;
 ratingScheduled=true;
 // Le calcul des notes démarre dès que le snapshot réseau est affiché.
 // Il lit le registre Santé local déjà hydraté et ne bloque pas le rendu du tableau.
 const run=()=>{ratingScheduled=false;loadRatingLeaderboard()};
 setTimeout(run,0);
}
window.tzGetNotationScores=()=>window.__tzNotationScores||new Map();
function renderRatingLeaderboard(){
 const host=$('tz-home-rating-list'),tag=$('tz-home-rating-note');if(!host)return;
 if(!ratingCache.items.length){const d=ratingCache.diagnostics||{},labels={commits:'GitHub',owner:'Owner',conviction:'Conviction',root:'Root Basket',health:'Site / API',market:'Marché',delivery:'Réalisations TAO Daily',economy:'Burn / Buyback',miners:'Mineurs'};const blockers=Object.entries(d.missingCounts||{}).sort((a,b)=>b[1]-a[1]).map(([key,count])=>(labels[key]||key)+': '+count).join(' · ');host.innerHTML='<p>Aucun subnet ne remplit actuellement les 9 critères vérifiés sur 9.</p>'+(blockers?'<p class="tz-home-rating-coverage">Critères bloquants : '+esc(blockers)+'</p>':'');if(tag)tag.textContent='Diagnostic : '+(d.complete||0)+' / '+(d.total||0)+' subnets complets · Root Basket évalué pour '+(d.rootScores||0)+' subnets. Les données manquantes ne sont pas assimilées à zéro.';return}
 host.innerHTML=ratingCache.items.map((x,i)=>'<button class="tz-home-row" type="button" data-netuid="'+x.netuid+'"><span class="tz-home-row-id">#'+(i+1)+' · SN '+x.netuid+'</span><span class="tz-home-row-name">'+esc(x.name)+'<small class="tz-home-rating-coverage">'+x.count+'/9 critères évaluables · '+x.coverage+' % du poids</small></span><strong class="positive">'+x.score.toLocaleString('fr-FR',{maximumFractionDigits:1})+'/100</strong></button>').join('');

}
async function loadFearGreed(){
 const value=$('tz-home-sentiment'),note=$('tz-home-sentiment-note');if(!value||!note)return;
 const classes=['tz-fng-extreme-fear','tz-fng-fear','tz-fng-neutral','tz-fng-greed','tz-fng-extreme-greed'];
 const parse=payload=>{const item=Array.isArray(payload?.data)?payload.data[0]:null,score=Number(item?.value);return item&&Number.isFinite(score)&&score>=0&&score<=100?item:null};
 const paint=(item,stale=false)=>{
  const score=Number(item.value),classification=String(item.value_classification||'').trim(),key=classification.toLowerCase();
  value.classList.remove(...classes);
  value.textContent=score+'/100';
  const cls=key.includes('extreme fear')?'tz-fng-extreme-fear':key==='fear'?'tz-fng-fear':key==='neutral'?'tz-fng-neutral':key==='greed'?'tz-fng-greed':key.includes('extreme greed')?'tz-fng-extreme-greed':'tz-fng-neutral';
  value.classList.add(cls);
  const stamp=Number(item.timestamp),date=Number.isFinite(stamp)?new Date(stamp*1000).toLocaleDateString('fr-FR'):'date non précisée';
  note.textContent=(classification||'Sentiment crypto')+' · '+date+' · '+(stale?'dernière valeur enregistrée':'marché crypto global');
 };
 let cached=null,cachedAt=0;
 try{const entry=JSON.parse(localStorage.getItem('tz-home-fng-v1')||'null');cached=parse(entry?.data);cachedAt=Number(entry?.savedAt)||0}catch(_){}
 const cacheAge=Date.now()-cachedAt;
 if(cached&&cacheAge>=0&&cacheAge<30*60000){paint(cached);return}
 if(cached&&cacheAge>=0&&cacheAge<24*3600000){paint(cached,true);note.textContent+=' · actualisation…'}
 else{value.classList.remove(...classes);value.textContent='…';note.textContent='Récupération de l’indice…'}
 try{
  let payload=null,lastError=null;
  for(const url of ['/api/fear-greed','https://api.alternative.me/fng/?limit=1&format=json']){
   try{
    const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(url.startsWith('/')?10000:8000)});
    if(!response.ok)throw Error('HTTP '+response.status);
    const candidate=await response.json();
    if(!parse(candidate))throw Error('Réponse Fear & Greed invalide');
    payload=candidate;break;
   }catch(error){lastError=error}
  }
  if(!payload)throw lastError||Error('Source Fear & Greed indisponible');
  const item=parse(payload);
  try{localStorage.setItem('tz-home-fng-v1',JSON.stringify({savedAt:Date.now(),data:payload}))}catch(_){}
  paint(item);
 }catch(error){
  if(cached&&cacheAge>=0&&cacheAge<24*3600000){paint(cached,true);note.textContent+=' · source momentanément indisponible'}
  else{value.classList.remove(...classes);value.textContent='N/D';note.textContent='Indice indisponible · '+String(error?.message||error).slice(0,90)}
 }
}
let reserveCharts={},reserveLoadPromise=null,reservesBusy=false;
const taoFmt=v=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:0}).format(v)+' τ';
function reserveNumber(value){
 if(value===null||value===undefined||value==='')return null;
 const number=Number(value);return Number.isFinite(number)?number:null;
}
function renderReserveSvg(canvas,label,rows,key,color){
 const parent=canvas?.parentElement;if(!parent)return;
 const points=rows.map(row=>({time:row.time,value:reserveNumber(row[key])})).filter(point=>point.value!==null&&Number.isFinite(Date.parse(point.time)));
 if(!points.length)throw Error('Aucune valeur exploitable pour '+label);
 const old=parent.querySelector('[data-tz-reserve-svg="'+canvas.id+'"]');if(old)old.remove();
 canvas.style.display='none';
 const values=points.map(point=>point.value),min=Math.min(...values),max=Math.max(...values),span=max-min||Math.max(Math.abs(max)*.02,1);
 const x=i=>52+(points.length<2?0:i/(points.length-1))*728;
 const y=v=>16+(max-v)/span*154;
 const line=points.map((point,i)=>(i?'L':'M')+x(i).toFixed(2)+' '+y(point.value).toFixed(2)).join(' ');
 const area=line+' L '+x(points.length-1).toFixed(2)+' 180 L 52 180 Z';
 const last=points[points.length-1];
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 800 220');svg.setAttribute('preserveAspectRatio','none');
 svg.setAttribute('role','img');svg.setAttribute('aria-label',label+' · '+points.length+' points');
 svg.dataset.tzReserveSvg=canvas.id;svg.style.cssText='display:block;width:100%;height:100%;overflow:visible';
 svg.innerHTML='<defs><linearGradient id="tz-reserve-fill-'+canvas.id+'" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="'+color+'" stop-opacity=".24"/><stop offset="100%" stop-color="'+color+'" stop-opacity="0"/></linearGradient></defs>'+
  '<g stroke="#34465d" stroke-width="1"><path d="M52 16H780 M52 98H780 M52 180H780" fill="none"/></g>'+
  '<path d="'+area+'" fill="url(#tz-reserve-fill-'+canvas.id+')"/>'+
  '<path d="'+line+'" fill="none" stroke="'+color+'" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'+
  '<circle cx="'+x(points.length-1)+'" cy="'+y(last.value)+'" r="4" fill="'+color+'"><title>'+new Date(last.time).toLocaleString('fr-FR')+' · '+taoFmt(last.value)+'</title></circle>'+
  '<g fill="#91a2b9" font-size="12"><text x="52" y="207">'+new Date(points[0].time).toLocaleDateString('fr-FR')+'</text><text x="780" y="207" text-anchor="end">'+new Date(last.time).toLocaleDateString('fr-FR')+'</text></g>';
 parent.appendChild(svg);
}
async function loadTaoReserves(){
 if(reservesBusy)return;reservesBusy=true;
 const cacheKey='tz-home-tao-reserves-v2',now=Date.now();
 const renderRows=async rows=>{
  if(!Array.isArray(rows)||!rows.length)throw Error('Aucun historique de réserves disponible');
  const specs=[['tz-home-subnets-tao-chart','TAO dans les subnets','subnets_stake_tao','#55d6a0','tz-home-subnets-tao-value'],['tz-home-root-tao-chart','TAO sur Root','root_stake_tao','#b69cff','tz-home-root-tao-value']];
  const normalized=rows.filter(row=>row&&Number.isFinite(Date.parse(row.time))).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
  if(!normalized.length)throw Error('Historique réseau sans dates valides');
  const ChartClass=null; // Les réserves utilisent un SVG léger : Chart.js reste réservé aux graphiques interactifs.
  for(const [id,label,key,color,valueId] of specs){
   const series=normalized.filter(row=>reserveNumber(row[key])!==null);
   if(!series.length)throw Error('Historique sans valeurs pour '+label);
   const latest=series[series.length-1];
   $(valueId).textContent=taoFmt(reserveNumber(latest[key]));
   const canvas=$(id);if(!canvas)continue;
   const oldSvg=canvas.parentElement?.querySelector('[data-tz-reserve-svg="'+id+'"]');if(oldSvg)oldSvg.remove();
   if(ChartClass){
    try{
     if(reserveCharts[id])reserveCharts[id].destroy();
     canvas.style.display='block';
     reserveCharts[id]=new ChartClass(canvas.getContext('2d'),{type:'line',data:{labels:series.map(row=>row.time),datasets:[{label,data:series.map(row=>reserveNumber(row[key])),borderColor:color,backgroundColor:color+'20',borderWidth:2,pointRadius:0,pointHoverRadius:4,tension:.2,fill:true,spanGaps:false}]},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:false},tooltip:{callbacks:{title:items=>items.length?new Date(series[items[0].dataIndex].time).toLocaleString('fr-FR'):'',label:item=>label+' : '+taoFmt(item.parsed.y)}}},scales:{x:{ticks:{color:'#91a2b9',maxTicksLimit:7,maxRotation:0},grid:{display:false}},y:{ticks:{color:'#a9bad0',maxTicksLimit:5,callback:v=>new Intl.NumberFormat('fr-FR',{notation:'compact',maximumFractionDigits:1}).format(v)},grid:{color:'#34465d'}}}}});
     continue;
    }catch(error){if(reserveCharts[id]){try{reserveCharts[id].destroy()}catch(_){}}reserveCharts[id]=null}
   }
   renderReserveSvg(canvas,label,series,key,color);
  }
 };
 try{
  let saved=null;try{saved=JSON.parse(localStorage.getItem(cacheKey)||'null')}catch(_){}
  if(saved?.rows?.length&&now-Number(saved.savedAt)<8*60*60*1000){
   try{await renderRows(saved.rows);return}catch(_){/* Bad local cache must not block the network refresh. */}
  }
  const from=new Date(now-30*86400000).toISOString(),to=new Date(now).toISOString();
  const route='taoswap/network-metrics/history/?date_from='+encodeURIComponent(from)+'&date_to='+encodeURIComponent(to)+'&resolution=hour';
  const response=await fetch('/api/data?path='+encodeURIComponent(route),{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw Error('Historique réseau HTTP '+response.status);
  const payload=await response.json(),rows=Array.isArray(payload?.results)?payload.results:[];
  if(!rows.length)throw Error('Historique réseau vide');
  const usable=rows.filter(row=>row&&Number.isFinite(Date.parse(row.time))&&(reserveNumber(row.subnets_stake_tao)!==null||reserveNumber(row.root_stake_tao)!==null));
  if(!usable.length)throw Error('Historique réseau reçu sans valeurs de réserves TAO');
  try{localStorage.setItem(cacheKey,JSON.stringify({savedAt:Date.now(),rows:usable}))}catch(_){}
  await renderRows(usable);
 }catch(error){
  if(!$('tz-home-subnets-tao-value').textContent||$('tz-home-subnets-tao-value').textContent==='—')$('tz-home-subnets-tao-value').textContent='N/D';
  if(!$('tz-home-root-tao-value').textContent||$('tz-home-root-tao-value').textContent==='—')$('tz-home-root-tao-value').textContent='N/D';
  for(const id of ['tz-home-subnets-tao-chart','tz-home-root-tao-chart']){
   const canvas=$(id),parent=canvas?.parentElement;
   if(parent&&!parent.querySelector('.bubble-empty')&&!parent.querySelector('[data-tz-reserve-svg="'+id+'"]')){
    const p=document.createElement('p');p.className='bubble-empty';p.textContent='Historique temporairement indisponible';parent.appendChild(p);
   }
  }
  console.warn('TaoZoom · graphiques des réserves TAO :',error);
 }finally{reservesBusy=false}
}
function open(id){if(Number.isInteger(id)&&typeof window.openDetail==='function')window.openDetail(id)}document.addEventListener('click',e=>{const b=e.target.closest('.tz-home-row');if(b)open(Number(b.dataset.netuid))});$('tz-header-search-form')?.addEventListener('submit',e=>{e.preventDefault();const q=$('tz-header-search').value.trim();const a=snapshot?.subnets||[];const m=q.match(/^(?:sn\s*)?(\d{1,3})$/i);const x=m?a.find(v=>Number(v.netuid)===Number(m[1])):a.find(v=>String(v.name||'').toLowerCase().includes(q.toLowerCase())||String(v.symbol||'').toLowerCase()===q.toLowerCase());if(x)open(Number(x.netuid));else $('tz-header-search').setCustomValidity('Subnet introuvable.');$('tz-header-search').reportValidity()});$('tz-header-search')?.addEventListener('input',()=> $('tz-header-search').setCustomValidity(''));$('tz-home-search-form')?.addEventListener('submit',e=>{e.preventDefault();const q=$('tz-home-search').value.trim();$('tz-home-search').setCustomValidity('');if(!q)return;const a=snapshot?.subnets||[];const numeric=q.match(/^(?:sn\s*)?(\d{1,3})$/i);const x=numeric?a.find(v=>Number(v.netuid)===Number(numeric[1])):a.find(v=>String(v.name||'').toLowerCase().includes(q.toLowerCase())||String(v.symbol||'').toLowerCase()===q.toLowerCase());if(x)open(Number(x.netuid));else $('tz-home-search').setCustomValidity('Subnet introuvable dans les données chargées.');$('tz-home-search').reportValidity();});$('tz-home-up-period')?.addEventListener('change',updateRank);$('tz-home-down-period')?.addEventListener('change',updateRank);window.addEventListener('tz-home-data-updated',render);window.addEventListener('tz-subnet-prices-updated',render);window.addEventListener('tz-currency-changed',render);const loadHomeExtras=()=>{loadFearGreed();loadTaoReserves()};
if(typeof window.requestIdleCallback==="function")window.requestIdleCallback(loadHomeExtras,{timeout:6500});else setTimeout(loadHomeExtras,4500);
setTimeout(render,300);setTimeout(render,1500);})();