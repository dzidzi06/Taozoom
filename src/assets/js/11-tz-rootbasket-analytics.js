(()=>{
 const $=id=>document.getElementById(id),body=$('tz-rb-rows'),status=$('tz-rb-status');
 if(!body||!status)return;
 const endpoint='/api/data?path=',cacheKey='tz-root-basket-btai-v1',ttl=4*60*60*1000,requestGap=2200;
 let lastRequestAt=0;
 const fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const setText=(id,v)=>{const e=$(id);if(e)e.textContent=v};
 let rows=[],names=new Map(),sortBy='capital',loading=false,complete=false,failed=0,loaded=0,totalSubnets=131,quotaBlocked=false,historyBySubnet=new Map(),validatorFlowBySubnet=new Map(),historyLoading=false;
 const readCache=()=>{try{return JSON.parse(localStorage.getItem(cacheKey)||'{}')}catch{return {}}};
 const writeCache=v=>{try{localStorage.setItem(cacheKey,JSON.stringify(v))}catch{}};
 let cache=readCache();
 window.tzRootFundsBySubnet=window.tzRootFundsBySubnet||{};
 rows=Object.keys(cache).map(id=>cachedRow(Number(id))).filter(Boolean);render();
 if(rows.length)status.textContent='Mode cache : '+rows.length+'/131 subnets affichés immédiatement · vérification de la source en cours…';
 for(const [id,x] of Object.entries(cache)){if(Array.isArray(x.funds))window.tzRootFundsBySubnet[id]={funds:x.funds,savedAt:x.savedAt||0};}
 async function getRootFunds(netuid){const url='https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-root-cache?netuid='+encodeURIComponent(netuid);const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});const payload=await response.json().catch(()=>({}));if(!response.ok){const e=Error(payload.detail||payload.error||('HTTP '+response.status));e.apiCode=response.status===429?'RATE_LIMITED':'';throw e;}return payload;}
 async function get(path){
  const elapsed=Date.now()-lastRequestAt;
  if(lastRequestAt&&elapsed<requestGap)await wait(requestGap-elapsed);
  lastRequestAt=Date.now();
  const r=await fetch(endpoint+encodeURIComponent('bittensor-ai/'+path),{headers:{Accept:'application/json'},cache:'default'});
  const j=await r.json().catch(()=>({}));
  if(!r.ok){const e=Error(j.detail||j.title||j.error||j.code||('HTTP '+r.status));e.apiCode=j.code||(r.status===429?'RATE_LIMITED':'');const reset=Number(r.headers.get('x-ratelimit-reset')||0);e.retryAfter=Number(j.retry_after_s||r.headers.get('retry-after')||0)||(reset>Date.now()/1000?reset-Date.now()/1000:0);throw e;}
  if(j&&j.error)throw Error(j.error);return j;
 }
 function cachedRow(id){const x=cache[id];if(!x)return null;if(Array.isArray(x.funds))window.tzRootFundsBySubnet[id]={funds:x.funds,savedAt:x.savedAt||0};if(x.row)return {...x.row,savedAt:x.savedAt||0};if(x.data)return normalize(id,x.data,x.savedAt||0);return null}
 function normalize(id,payload,savedAt){
  const data=payload.data||[],meta=payload.meta||{},funds=Array.isArray(data)?data:[];
  const capitalRaw=meta.totals?.realizable_tao_rao;
  const capital=capitalRaw==null?funds.reduce((s,f)=>s+Number(f.realizable_tao_rao||0),0)/1e9:Number(capitalRaw)/1e9;
  const anchor=funds.reduce((m,f)=>Math.max(m,Number(f.anchor_height||0)),0);
  return {netuid:Number(id),name:names.get(Number(id))||'Subnet',capital,funds:funds.filter(f=>Number(f.realizable_tao_rao||0)>0).length,validators:funds.filter(f=>f.hotkey).length,hotkeys:funds.map(f=>f.hotkey).filter(Boolean),anchor,savedAt};
 }
 function render(){
  const total=rows.reduce((s,r)=>s+(Number(r.capital)||0),0),unique=new Set(rows.flatMap(r=>r.hotkeys||[]));
  const sorted=[...rows].sort((a,b)=>(Number(b.capital)||0)-(Number(a.capital)||0));
  const deltaCell=(h,base)=>{if(!h||h[base]==null||h.latest_realizable_tao==null)return '<span class="unknown">Collecte…</span>';const before=Number(h[base]),after=Number(h.latest_realizable_tao),delta=after-before,pct=before?delta/before*100:null;return '<span class="'+(delta>=0?'positive':'negative')+'">'+(delta>=0?'+':'')+fmt(delta,2)+' τ</span><div class="small">'+(pct==null?'—':(pct>=0?'+':'')+fmt(pct,2)+' %')+'</div>';};
  const countCell=(v,key,matched)=>{if(!v||v[key]==null)return '<span class="unknown">Collecte…</span>';return '<span class="'+(key.includes('accumulators')?'positive':'negative')+'">'+fmt(v[key],0)+'</span><div class="small">'+fmt(v[matched],0)+' fonds comparés</div>';};
  body.innerHTML=sorted.map((r,i)=>{const h=historyBySubnet.get(Number(r.netuid)),v=validatorFlowBySubnet.get(Number(r.netuid));return '<tr><td>'+(i+1)+'</td><td><b>SN'+r.netuid+'</b><div class="small">'+esc(r.name)+'</div></td><td>'+fmt(r.capital,3)+' τ</td><td>'+fmt(r.validators,0)+'</td><td>'+(complete&&total>0?fmt(r.capital/total*100,2)+' %':'—')+'</td><td>'+deltaCell(h,'day1_realizable_tao')+'</td><td>'+deltaCell(h,'week1_realizable_tao')+'</td><td>'+countCell(v,'accumulators_24h','matched_24h')+'</td><td>'+countCell(v,'distributors_24h','matched_24h')+'</td><td>'+countCell(v,'accumulators_7d','matched_7d')+'</td><td>'+countCell(v,'distributors_7d','matched_7d')+'</td><td>'+(r.anchor?fmt(r.anchor,0):'—')+'</td></tr>';}).join('')||'<tr><td colspan="12">En attente des premières positions Root Basket.</td></tr>';
  setText('tz-rb-validators',complete?fmt(unique.size,0):fmt(unique.size,0)+' · partiel');
  setText('tz-rb-subnets',rows.length+' / '+(totalSubnets||131));
  setText('tz-rb-capital',(complete?'':'≥ ')+fmt(total,2)+' τ');
  const newest=Math.max(0,...rows.map(r=>Number(r.savedAt)||0));setText('tz-rb-updated',newest?new Date(newest).toLocaleString('fr-FR'):'—');
  setText('tz-updated','snapshot on-chain · Root Basket');
 }
 async function loadHistory(currentSnapshot=null){
  if(historyLoading)return;historyLoading=true;
  const el=$('tz-rb-history-status');
  try{
   if(!currentSnapshot&&typeof readChainSnapshotData==='function'){
    const chain=await readChainSnapshotData();currentSnapshot=chain?.rootBasket||null;
   }
   if(!currentSnapshot?.payload?.validators)throw Error('Aucun snapshot Root Basket on-chain disponible');
   const cutoff=new Date(Date.now()-8*86400000).toISOString();
   const q=new URLSearchParams({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.root_baskets',netuid:'eq.-1',captured_at:'gte.'+cutoff,order:'block_number.desc',limit:'220'});
   const response=await fetch('https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_chain_snapshots?'+q.toString(),{
    headers:{apikey:'sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen',Authorization:'Bearer sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen',Accept:'application/json'},cache:'no-store'
   });
   if(!response.ok)throw Error('Historique on-chain HTTP '+response.status);
   const fetched=await response.json(),snapshots=(Array.isArray(fetched)?fetched:[]).filter(x=>Number(x.provider_count)>=2&&Array.isArray(x.payload?.validators));
   if(!snapshots.some(x=>x.block_hash===currentSnapshot.block_hash))snapshots.push(currentSnapshot);
   snapshots.sort((x,y)=>Date.parse(x.captured_at)-Date.parse(y.captured_at));
   const current=snapshots[snapshots.length-1],currentAt=Date.parse(current.captured_at);
   const baseline=(target,tolerance)=>{
    const prior=snapshots.filter(x=>Date.parse(x.captured_at)<=target).sort((x,y)=>Date.parse(y.captured_at)-Date.parse(x.captured_at))[0];
    return prior&&target-Date.parse(prior.captured_at)<=tolerance?prior:null;
   };
   const dayBase=baseline(currentAt-86400000,2*3600000),weekBase=baseline(currentAt-7*86400000,6*3600000);
   const aggregateMap=snapshot=>new Map((snapshot?.payload?.subnet_aggregates||[]).map(x=>[Number(x.netuid),x]));
   const currentAgg=aggregateMap(current),dayAgg=aggregateMap(dayBase),weekAgg=aggregateMap(weekBase);
   const ids=new Set([...currentAgg.keys(),...dayAgg.keys(),...weekAgg.keys(),...rows.map(x=>Number(x.netuid))]);
   historyBySubnet=new Map();
   for(const id of ids){
    const value={};
    if(dayBase){value.day1_realizable_tao=Number(dayAgg.get(id)?.realizable_tao??0);value.latest_realizable_tao=Number(currentAgg.get(id)?.realizable_tao??0);}
    if(weekBase){value.week1_realizable_tao=Number(weekAgg.get(id)?.realizable_tao??0);value.latest_realizable_tao=Number(currentAgg.get(id)?.realizable_tao??0);}
    if(Object.keys(value).length)historyBySubnet.set(id,value);
   }
   const holdingMap=snapshot=>{
    const out=new Map();
    for(const validator of snapshot?.payload?.validators||[]){
     for(const holding of validator.holdings||[]){
      const id=Number(holding.netuid);if(!Number.isInteger(id))continue;
      if(!out.has(id))out.set(id,new Map());
      try{out.get(id).set(validator.hotkey,BigInt(holding.alpha_rao||'0'))}catch{}
     }
    }
    return out;
   };
   const currentHoldings=holdingMap(current),flowMap=new Map();
   const compare=(base,suffix)=>{
    if(!base)return;
    const before=holdingMap(base),allIds=new Set([...before.keys(),...currentHoldings.keys()]);
    for(const id of allIds){
     const old=before.get(id)||new Map(),now=currentHoldings.get(id)||new Map();
     let matched=0,accumulators=0,distributors=0;
     for(const [hotkey,oldAlpha] of old){
      if(!now.has(hotkey))continue;
      const delta=now.get(hotkey)-oldAlpha;matched++;
      if(delta>0n)accumulators++;else if(delta<0n)distributors++;
     }
     const item=flowMap.get(id)||{};
     item['accumulators_'+suffix]=accumulators;item['distributors_'+suffix]=distributors;item['matched_'+suffix]=matched;
     flowMap.set(id,item);
    }
   };
   compare(dayBase,'24h');compare(weekBase,'7d');validatorFlowBySubnet=flowMap;
   render();
   const ready24=dayBase?historyBySubnet.size:0,ready7=weekBase?historyBySubnet.size:0;
   const validator24=[...validatorFlowBySubnet.values()].filter(x=>x.accumulators_24h!=null).length;
   const validator7=[...validatorFlowBySubnet.values()].filter(x=>x.accumulators_7d!=null).length;
   if(el)el.textContent='Historique blockchain : '+snapshots.length+' snapshots horaires · comparaison 24 h : '+(dayBase?'disponible':'en constitution')+' · 7 j : '+(weekBase?'disponible':'en constitution')+' · validateurs comparables : '+validator24+' (24 h), '+validator7+' (7 j). Les flux comparent les quantités Alpha des mêmes validateurs ; les entrées/sorties de fonds nouveaux sont exclues.';
  }catch(e){if(el)el.textContent='Historique on-chain en constitution ou indisponible : '+e.message+'. Les positions actuelles restent consultables.';}
  finally{historyLoading=false;}
 }
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function load(force=false){
  if(loading)return;loading=true;failed=0;loaded=0;complete=false;
  const refresh=$('tz-rb-refresh');if(refresh)refresh.disabled=true;
  try{
   status.textContent='Lecture des positions Root Basket directement sur Subtensor…';
   if(typeof readChainSnapshotData!=='function')throw Error('Lecteur des snapshots blockchain indisponible');
   const chain=await readChainSnapshotData(!!force),snapshot=chain?.rootBasket,payload=snapshot?.payload;
   if(!payload||!Array.isArray(payload.validators))throw Error('Aucun snapshot Root Basket vérifié. Les dernières données locales sont conservées.');
   const appSubnets=typeof all!=='undefined'&&Array.isArray(all)?all:[];
   for(const x of appSubnets){const n=Number(x.netuid);if(n>0)names.set(n,x.name||x.subnet_name||x.symbol||('Subnet '+n));}
   if(typeof chainSubnetRows==='function')for(const x of chainSubnetRows(chain)){if(x.netuid>0&&!names.has(x.netuid))names.set(x.netuid,x.name||('Subnet '+x.netuid));}
   const ids=[...chain.priceMap.keys()].filter(n=>Number.isInteger(n)&&n>0).sort((a,b)=>a-b);
   if(!ids.length)throw Error('La liste des subnets n’est pas disponible dans le snapshot');
   totalSubnets=ids.length;
   const aggregate=new Map((payload.subnet_aggregates||[]).map(x=>[Number(x.netuid),x]));
   const fundsBySubnet=new Map();
   for(const validator of payload.validators){
    for(const holding of validator.holdings||[]){
     const id=Number(holding.netuid);if(!Number.isInteger(id)||id<=0)continue;
     if(!fundsBySubnet.has(id))fundsBySubnet.set(id,[]);
     fundsBySubnet.get(id).push({
      hotkey:validator.hotkey,nav_tao:validator.nav_tao,spot_nav_tao:validator.spot_nav_tao,
      owner_name:null,anchor_height:snapshot.block_number,
      alpha_rao:holding.alpha_rao,spot_tao_rao:holding.spot_tao_rao,realizable_tao_rao:holding.realizable_tao_rao,
      alpha:holding.alpha,spot_tao:holding.spot_tao,realizable_tao:holding.realizable_tao,
      share_of_fund_ratio:Number(validator.spot_nav_tao)>0?Number(holding.spot_tao)/Number(validator.spot_nav_tao):null
     });
    }
   }
   const savedAt=Date.parse(snapshot.captured_at)||Date.now();
   for(const id of ids){
    const agg=aggregate.get(id),funds=fundsBySubnet.get(id)||[];
    const row={
     netuid:id,name:names.get(id)||('Subnet '+id),
     capital:Number(agg?.realizable_tao??0),funds:funds.length,
     validators:Number(agg?.validators_count??funds.length),hotkeys:funds.map(x=>x.hotkey).filter(Boolean),
     anchor:Number(snapshot.block_number)||0,savedAt
    };
    cache[id]={row,savedAt,funds};window.tzRootFundsBySubnet[id]={funds,savedAt};
   }
   rows=ids.map(cachedRow).filter(Boolean);writeCache(cache);
   complete=rows.length===ids.length;render();
   status.textContent='Positions Root Basket lues directement sur la blockchain · '+payload.validator_count+' validateurs · '+(payload.subnet_aggregates||[]).length+' subnets avec positions · bloc '+fmt(snapshot.block_number,0)+' · accord de '+snapshot.provider_count+' nœuds indépendants.';
   window.dispatchEvent(new Event('tz-root-funds-updated'));
   await loadHistory(snapshot);
  }catch(e){
   rows=Object.keys(cache).map(id=>cachedRow(Number(id))).filter(Boolean);complete=false;render();
   status.textContent='Snapshot blockchain temporairement indisponible : '+e.message+'. '+(rows.length?'Dernières positions locales conservées.':'Aucune position locale disponible pour le moment.');
  }finally{loading=false;if(refresh)refresh.disabled=false;}
 }
 const sort=$('tz-rb-sort'),refresh=$('tz-rb-refresh'),tab=$('tz-root-tab');
 if(sort){sort.innerHTML='<option value="capital">Capital Root ↓</option>';sort.addEventListener('change',()=>{sortBy=sort.value;render()})}
 if(refresh)refresh.addEventListener('click',()=>load(true));
 if(tab)tab.addEventListener('click',()=>{if(!rows.length)load();loadHistory()});
 if(tab&&tab.classList.contains('active'))load();
 window.tzLoadRootBasketAnalytics=load;
})();