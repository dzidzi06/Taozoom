(()=>{const $=id=>document.getElementById(id);let snapshot=null;const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const pct=n=>(n>0?'+':'')+Number(n).toLocaleString('fr-FR',{maximumFractionDigits:2})+' %';function row(x,v){return '<button class="tz-home-row" type="button" data-netuid="'+x.netuid+'"><span class="tz-home-row-id">SN '+x.netuid+'</span><span class="tz-home-row-name">'+esc(x.name)+'</span><strong class="'+(v>=0?'positive':'negative')+'">'+pct(v)+'</strong></button>'}function render(){if(typeof window.tzGetHomeData!=='function')return; snapshot=window.tzGetHomeData();const a=snapshot.subnets||[];const up=a.filter(x=>Number.isFinite(Number(x.change24))&&x.change24>0),down=a.filter(x=>Number.isFinite(Number(x.change24))&&x.change24<0),flat=a.filter(x=>Number.isFinite(Number(x.change24))&&x.change24===0),valid=up.length+down.length+flat.length;const tao=snapshot.taoUsd;if(tao>0)$('tz-home-tao-price').textContent='$'+tao.toLocaleString('fr-FR',{maximumFractionDigits:2});$('tz-home-count').textContent=a.length.toLocaleString('fr-FR');$('tz-home-up').textContent=up.length;$('tz-home-down').textContent=down.length;$('tz-home-up-legend').textContent='Hausse '+up.length;$('tz-home-down-legend').textContent='Baisse '+down.length;$('tz-home-flat-legend').textContent='Stable '+flat.length;const upPct=valid?up.length/valid*100:0,downPct=valid?down.length/valid*100:0,flatPct=valid?flat.length/valid*100:0;
const dominance=[{key:'ACHAT',count:up.length},{key:'VENTE',count:down.length},{key:'NEUTRE',count:flat.length}].sort((x,y)=>y.count-x.count);const tied=valid>0&&dominance[0].count===dominance[1].count;const dominanceValue=$('tz-home-dominance'),dominanceNote=$('tz-home-dominance-note');if(dominanceValue&&dominanceNote){dominanceValue.textContent=valid?(tied?'ÉQUILIBRE':dominance[0].key):'N/D';dominanceValue.classList.remove('tz-dominance-buy','tz-dominance-sell','tz-dominance-neutral','tz-dominance-equilibrium');if(valid)dominanceValue.classList.add(tied?'tz-dominance-equilibrium':dominance[0].key==='ACHAT'?'tz-dominance-buy':dominance[0].key==='VENTE'?'tz-dominance-sell':'tz-dominance-neutral');dominanceNote.textContent=valid?(tied?'Aucune catégorie ne domine · '+dominance[0].count+' subnets à égalité':dominance[0].count+' subnets · '+(dominance[0].count/valid*100).toLocaleString('fr-FR',{maximumFractionDigits:1})+' % des '+valid+' subnets évalués'):'Aucune variation vérifiée disponible';}$('tz-home-up-bar').style.width=upPct+'%';$('tz-home-down-bar').style.width=downPct+'%';const flatBar=$('tz-home-flat-bar');if(flatBar)flatBar.style.width=flatPct+'%';$('tz-home-up-list').innerHTML=rank('change24',true);$('tz-home-down-list').innerHTML=rank('change24',false);scheduleRatingLeaderboard();}function rank(key,rising){const items=(snapshot?.subnets||[]).filter(x=>Number.isFinite(Number(x[key]))).sort((a,b)=>rising?Number(b[key])-Number(a[key]):Number(a[key])-Number(b[key])).slice(0,5);return items.length?items.map(x=>row(x,Number(x[key]))).join(''):'<p>Aucune variation vérifiée disponible pour cette période.</p>'}function updateRank(){if(!snapshot)return;const u=$('tz-home-up-period').value,d=$('tz-home-down-period').value;$('tz-home-up-list').innerHTML=rank(u,true);$('tz-home-down-list').innerHTML=rank(d,false)}
const ratingWeights={commits:10,owner:10,conviction:10,root:10,health:10,market:10,delivery:10,economy:10,miners:10,liquidity:10};
const ratingCache={at:0,items:[],allItems:[],loaded:false,failed:false,loading:false};
let ratingMarketWarmupStarted=false;
const n=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
const clamp=v=>Math.max(0,Math.min(100,v));
const thresholdScore=(v,green,yellow)=>v>green?100:v>=yellow?50:0;
const commitScore=v=>v>30?100:v>=6?50:0;
const minerScore=v=>v===0?0:v<=4?20:v<=19?40:v<=49?60:v<=99?80:100;
const marketParticipantScore=v=>v===null?null:Math.min(20,Math.max(0,v)/10*20);
async function getLiquidityScores(){
 if(typeof window.tzGetLiquidityScoreMap!=='function')return new Map();
 try{return await window.tzGetLiquidityScoreMap();}
 catch(error){console.warn('Notation liquidité indisponible',error?.message||error);return new Map();}
}
function scoreSubnet(rows,rootScores,deliveryScores,liquidityScores){
 const items=[],by=new Map(rows.map(r=>[r.indicator,r]));
 const valid=k=>{
  const r=by.get(k);if(!r)return null;
  const freshness=String(r.freshness||'').toLowerCase();if(!['fresh','aging'].includes(freshness))return null;
  const v=r.value||{},ageDays=n(v.subnet_age_days);
  if(v.absence_confirmed===true&&['github','api'].includes(k)&&!(ageDays!==null&&ageDays>=30&&v.bittensor_identity_checked===true))return null;
  const ownerLockIdentityVerified=k==='lock'&&v.locks_known===true&&Number.isSafeInteger(n(v.as_of_block))&&n(v.as_of_block)>0&&String(v.ratio_basis||'').toLowerCase().includes('coldkey owner');
  const ownerLockDecaying=ownerLockIdentityVerified&&(v.owner_lock_decaying===true||(n(v.owner_decaying_locked_alpha_rao)||0)>0);
  const noOwnerAlphaConfirmed=k==='lock'&&ownerLockIdentityVerified&&v.stale!==true&&n(v.owner_locked_alpha)===0&&n(v.owner_total_alpha)===0&&n(v.lock_entries)===0&&!!v.owner_coldkey&&v.owner_lock_decaying===false&&v.owner_cut_auto_lock_enabled===false&&v.owner_auto_lock_enabled!==true;
  if(String(r.status||'').toLowerCase()==='unknown'&&!noOwnerAlphaConfirmed&&!ownerLockDecaying)return null;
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
 if(ownerRow&&ownerPct!==null&&ownerPct>=0&&ownerPct<=100)add('owner',ownerPct<=10?100:ownerPct<=20?50:0);
 const lockRow=valid('lock'),convictionScore=window.tzRatingCore?.convictionScore(lockRow);
 // Même définition que la fiche Notation : King conviction TaoSwap en priorité,
 // Owner-lock Bittensor.ai uniquement comme fallback explicitement identifié.
 if(lockRow&&Number.isFinite(convictionScore))add('conviction',convictionScore);
 const apiRow=valid('api'),api=apiRow?.value||{},total=n(api.surfaces_total),ok=n(api.surfaces_ok),verified=n(api.surfaces_verified);
 const apiAbsence=api.absence_confirmed===true&&n(api.subnet_age_days)>=30&&n(api.identity_registry_checks)>=3&&api.bittensor_identity_checked===true;
 if(apiRow&&total===0&&apiAbsence)add('health',0);
 else if(apiRow&&total!==null&&total>0&&ok!==null&&verified!==null&&verified>=total)add('health',clamp(ok/total*100));
 const marketRow=valid('market'),market=marketRow?.value||{};
 if(marketRow&&market.complete===true&&market.stale!==true&&[market.buy,market.sell,market.total,market.buyers,market.sellers].every(v=>n(v)!==null)){
  const buy=n(market.buy),sell=n(market.sell),volume=n(market.total),buyers=n(market.buyers),sellers=n(market.sellers),net=buy-sell;
  const participants=marketParticipantScore(buyers)+marketParticipantScore(sellers);
  add('market',clamp(Math.min(volume<10?79:100,(net>0?60:0)+participants)));
 }
 // Burn score is the same verified 30-day on-chain operation count used by
 // the subnet detail rating and Explorer. Economic volumes remain supplemental.
 const burnRow=valid('burn'),burn=burnRow?.value||{};
 const eventCount=n(burn.event_count_30d??burn.burn_events_30d);
 if(burnRow&&burn.burn_events_complete===true&&burn.stale!==true&&eventCount!==null){
  add('economy',eventCount>2?100:eventCount>0?50:0);
 }
 const minerRow=valid('miners'),miners=minerRow?.value||{},count=n(miners.coldkeys_with_positive_incentive??miners.distinct_rewarded_coldkeys??miners.miners??miners.rewarded_miners??miners.miner_count);
 if(minerRow&&miners.complete===true&&count!==null)add('miners',minerScore(count));
 const rootScore=rootScores?.get(Number(rows[0]?.netuid));if(Number.isFinite(rootScore))add('root',rootScore);
 const subnetId=Number(rows[0]?.netuid);
 const deliveryScore=deliveryScores?.get(subnetId);
 const deliveryRow=valid('delivery'),delivery=deliveryRow?.value||{};
 if(Number.isFinite(deliveryScore))add('delivery',clamp(deliveryScore));
 else if(deliveryRow&&delivery.complete===true&&n(delivery.score)!==null)add('delivery',clamp(n(delivery.score)));
 const liquidityScore=liquidityScores?.get(Number(rows[0]?.netuid));if(Number.isFinite(liquidityScore))add('liquidity',liquidityScore);
 const weight=items.reduce((s,x)=>s+x.weight,0),missing=Object.keys(ratingWeights).filter(key=>!items.some(item=>item.key===key));
 const indicativeScore=weight>0?items.reduce((s,x)=>s+x.score*x.weight,0)/weight:null;return {score:items.length===10&&weight===100?indicativeScore:null,indicativeScore,coverage:weight,count:items.length,complete:items.length===10&&weight===100,missing,criteria:Object.fromEntries(items.map(x=>[x.key,x.score]))};
}
let rootScoreCache={at:0,values:new Map()};
let deliveryScoreCache={at:0,values:new Map(),promise:null};
async function getDeliveryScores(existingRows=[]){
 const expectedCount=(snapshot?.subnets||[]).filter(x=>Number.isInteger(Number(x.netuid))&&Number(x.netuid)>0).length;
 if(deliveryScoreCache.at&&Date.now()-deliveryScoreCache.at<(deliveryScoreCache.values.size>=expectedCount?600000:60000))return deliveryScoreCache.values;
 if(deliveryScoreCache.promise)return deliveryScoreCache.values;
 const subnets=(snapshot?.subnets||[]).filter(x=>Number.isInteger(Number(x.netuid))&&Number(x.netuid)>0);
 const values=new Map(deliveryScoreCache.values);
 // Réutiliser d'abord les synthèses TAO Daily déjà publiées par le collecteur
 // partagé : on ne recherche en direct que les subnets réellement manquants.
 const now=Date.now();
 for(const row of existingRows){
  if(!row||row.indicator!=='delivery'||row.value?.complete!==true)continue;
  const id=Number(row.netuid),score=n(row.value.score),verifiedAt=Date.parse(row.verified_at||row.observed_at||'');
  const age=now-verifiedAt;
  if(Number.isInteger(id)&&id>0&&score!==null&&score>=0&&score<=100&&
    Number.isFinite(verifiedAt)&&verifiedAt<=now+5*60000&&age<=14*3600000&&
    ['fresh','aging'].includes(String(row.freshness||'')))values.set(id,score);
 }
 deliveryScoreCache.values=values;
 // TAO Daily ne doit jamais bloquer le calcul global : 144 recherches subnet
 // peuvent prendre plusieurs minutes. On renvoie immédiatement le cache courant,
 // puis on enrichit les scores en arrière-plan et on relance le classement à la fin.
 deliveryScoreCache.promise=(async()=>{
  let cursor=0;
  const worker=async()=>{
   while(cursor<subnets.length){
    const subnet=subnets[cursor++],id=Number(subnet.netuid),name=String(subnet.name||'').trim();
    if(values.has(id))continue;
    try{
     let summary;
     if(typeof window.tzGetRealizationSummary==='function')summary=await window.tzGetRealizationSummary(id,name);
     else{
      const params=new URLSearchParams({netuid:String(id),name,summary:'1'});
      const response=await fetch('/api/taodaily?'+params.toString(),{headers:{accept:'application/json'},signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error('TAO Daily HTTP '+response.status);
      summary=(await response.json())?.delivery;
     }
     const score=n(summary?.score),verifiedAt=Date.parse(summary?.verified_at||summary?.at||'');
     if(summary?.complete===true&&score!==null&&score>=0&&score<=100&&Number.isFinite(verifiedAt)&&verifiedAt<=Date.now()+5*60000&&Date.now()-verifiedAt<=8*3600000)values.set(id,score);
    }catch(error){console.warn('Notation TAO Daily indisponible pour SN'+id,error?.message||error)}
   }
  };
  await Promise.all(Array.from({length:3},worker));
  deliveryScoreCache.values=values;
  deliveryScoreCache.at=Date.now();
  return values;
 })().finally(()=>{
  deliveryScoreCache.promise=null;
  if(snapshot){
   // La première passe du classement peut encore être en cours lorsque TAO Daily
   // termine. Attendre sa fin évite de perdre le recalcul sur ratingCache.loading.
   const refreshAfterInitial=(remaining=60)=>{
    if(ratingCache.loading&&remaining>0){setTimeout(()=>refreshAfterInitial(remaining-1),500);return;}
    ratingCache.loaded=false;
    loadRatingLeaderboard(true).catch(error=>console.warn('Recalcul différé de la notation impossible',error));
   };
   setTimeout(()=>refreshAfterInitial(),250);
  }
 });
 return deliveryScoreCache.values;
}
async function getRootScores(){
 if(rootScoreCache.values.size&&Date.now()-rootScoreCache.at<300000)return rootScoreCache.values;
 try{
  let chain=typeof window.tzReadRootBasketSnapshotData==='function'?await window.tzReadRootBasketSnapshotData():null;
  if(!chain){const response=await fetch('/api/root-basket',{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Root Basket indisponible');const bundle=await response.json();chain={rootBasket:bundle.rootBasket,rootBasketFlows:bundle.rootBasketFlows};}
  const snap=chain?.rootBasket,p=snap?.payload,captured=Date.parse(snap?.captured_at||''),providers=n(snap?.provider_count);
  if(!p||!Array.isArray(p.validators)||!Array.isArray(p.subnet_aggregates)||!Number.isFinite(captured)||Date.now()-captured>2*3600000||providers===null||providers<2)return new Map();
  const expected=n(p.validator_count),complete=expected!==null&&p.validators.length===expected&&p.validators.every(v=>Array.isArray(v?.holdings));if(!complete)return new Map();
  const values=new Map();
  for(const agg of p.subnet_aggregates){const id=Number(agg.netuid),count=n(agg.validators_count);if(!Number.isInteger(id)||count===null)continue;if(count===0){values.set(id,0);continue;}
   const holdings=p.validators.map(v=>(v.holdings||[]).find(h=>Number(h.netuid)===id)).filter(Boolean);
   const amounts=holdings.map(h=>n(h.realizable_tao??h.spot_tao)).filter(v=>v!==null&&v>0);if(!amounts.length)continue;
   const observedCapital=n(agg.realizable_tao??agg.spot_tao),total=observedCapital!==null?observedCapital:amounts.reduce((x,y)=>x+y,0);
   const score=window.tzRatingCore?.rootCapitalScore(total);if(Number.isFinite(score))values.set(id,score);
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
 // Ne pas effacer un classement déjà vérifié pendant un recalcul asynchrone.
 if(!ratingCache.allItems.length)host.innerHTML='<p>Calcul des notes à partir des indicateurs vérifiés…</p>';
 const previousAllItems=ratingCache.allItems.slice(),previousAt=ratingCache.at;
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
  const [rootScores,deliveryScores,liquidityScores]=await Promise.all([
   getRootScores(),
   getDeliveryScores(healthRows).catch(()=>new Map()),
   getLiquidityScores()
  ]);
  const evaluated=[...grouped.entries()].map(([id,rows])=>({netuid:id,name:names.get(id)||'Subnet '+id,...scoreSubnet(rows,rootScores,deliveryScores,liquidityScores)}));
  const missingCounts={};for(const item of evaluated)for(const key of item.missing||[])missingCounts[key]=(missingCounts[key]||0)+1;
  const newlyComplete=evaluated.filter(item=>item.complete);
  // Conserver les notes officielles complètes, mais publier aussi un score indicatif
  // normalisé sur les seuls critères vérifiés afin que la Notation reste informative.
  const retained=new Map();
  if(previousAllItems.length&&Date.now()-previousAt<8*3600000){for(const item of previousAllItems)if(item.complete)retained.set(Number(item.netuid),item)}
  for(const item of evaluated)retained.set(Number(item.netuid),item);
  ratingCache.diagnostics={total:evaluated.length,complete:newlyComplete.length,missingCounts,rootScores:rootScores.size,retained:retained.size>newlyComplete.length};
  ratingCache.allItems=[...retained.values()];
  const officialItems=ratingCache.allItems.filter(item=>item.complete);
  const rankingItems=officialItems.length?officialItems:ratingCache.allItems.filter(item=>item.count>0&&Number.isFinite(item.indicativeScore)).sort((a,b)=>b.count-a.count||b.indicativeScore-a.indicativeScore);
  ratingCache.items=rankingItems.slice().sort((a,b)=>officialItems.length?(b.score-a.score||b.count-a.count):(b.indicativeScore-a.indicativeScore||b.count-a.count)).slice(0,5);
  window.__tzNotationScores=new Map(ratingCache.allItems.map(item=>[Number(item.netuid),item]));
  if(newlyComplete.length||!previousAllItems.length||Date.now()-previousAt>=8*3600000)window.dispatchEvent(new Event('tz-rating-scores-updated'));
  ratingCache.at=Date.now();ratingCache.loaded=true;ratingCache.failed=false;renderRatingLeaderboard();
 }catch(error){ratingCache.at=Date.now();ratingCache.loaded=true;ratingCache.failed=true;host.innerHTML='<p>Classement temporairement indisponible : '+esc(error.message||error)+'.</p>';if(tag)tag.textContent='Source de notation indisponible'}finally{ratingCache.loading=false}
}
// Le score initial peut être calculé avant le chargement des réserves de pools.
// Recalculer une fois le snapshot de liquidité partagé disponible.
window.addEventListener('tz-liquidity-snapshot-updated',()=>{
 const retry=(remaining=40)=>{
  if(ratingCache.loading&&remaining>0){setTimeout(()=>retry(remaining-1),250);return;}
  ratingCache.loaded=false;
  loadRatingLeaderboard(true).catch(error=>console.warn('Recalcul après chargement de la liquidité impossible',error));
 };
 setTimeout(()=>retry(),150);
});
let ratingScheduled=false;
function scheduleRatingLeaderboard(){
 if(ratingScheduled||ratingCache.loaded||ratingCache.loading)return;
 ratingScheduled=true;
 const run=()=>{ratingScheduled=false;loadRatingLeaderboard()};
 if(typeof window.requestIdleCallback==="function")window.requestIdleCallback(run,{timeout:5000});
 else setTimeout(run,3500);
}
window.tzGetNotationScores=()=>window.__tzNotationScores||new Map();
function renderRatingLeaderboard(){
 const host=$('tz-home-rating-list'),tag=$('tz-home-rating-note');if(!host)return;
 if(!ratingCache.items.length){const d=ratingCache.diagnostics||{},labels={commits:'GitHub',owner:'Owner',conviction:'Conviction',root:'Root Basket',health:'Site / API',market:'Marché',delivery:'Réalisations TAO Daily',economy:'Burn / Buyback',miners:'Mineurs',liquidity:'Liquidité · achat 100 TAO'};const blockers=Object.entries(d.missingCounts||{}).sort((a,b)=>b[1]-a[1]).map(([key,count])=>(labels[key]||key)+': '+count).join(' · ');host.innerHTML='<p>Aucun critère vérifié exploitable pour le moment.</p>'+(blockers?'<p class="tz-home-rating-coverage">Critères bloquants : '+esc(blockers)+'</p>':'');if(tag)tag.textContent='Diagnostic : '+(d.complete||0)+' / '+(d.total||0)+' subnets complets. Les données manquantes ne sont pas assimilées à zéro.';return}
 const hasOfficial=ratingCache.items.some(x=>x.complete);if(tag)tag.textContent=hasOfficial?'Classement officiel · 10/10 critères vérifiés.':'Scores indicatifs uniquement · couverture affichée pour chaque subnet ; aucun classement officiel 10/10 disponible.';
 host.innerHTML=ratingCache.items.map((x,i)=>{const shown=x.complete?x.score:x.indicativeScore;return '<button class="tz-home-row" type="button" data-netuid="'+x.netuid+'"><span class="tz-home-row-id">#'+(i+1)+' · SN '+x.netuid+'</span><span class="tz-home-row-name">'+esc(x.name)+'<small class="tz-home-rating-coverage">'+x.count+'/10 critères · '+x.coverage+' % du poids'+(x.complete?' · officiel':' · indicatif')+'</small></span><strong class="positive">'+shown.toLocaleString('fr-FR',{maximumFractionDigits:1})+'/100</strong></button>'}).join('');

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