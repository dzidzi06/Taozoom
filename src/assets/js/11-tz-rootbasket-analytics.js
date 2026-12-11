(()=>{
 const $=id=>document.getElementById(id),body=$('tz-rb-rows'),status=$('tz-rb-status');
 if(!body||!status)return;
 const cacheKey='tz-root-basket-chain-v1';
 const fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const setText=(id,v)=>{const e=$(id);if(e)e.textContent=v};
 let rows=[],names=new Map(),sortBy='capital',loading=false,complete=false,totalSubnets=134,historyBySubnet=new Map(),validatorFlowBySubnet=new Map(),historyLoading=false;
 const readCache=()=>{try{return JSON.parse(localStorage.getItem(cacheKey)||'{}')}catch{return {}}};
 let cacheWritePending=false;
 const writeCache=v=>{
  if(cacheWritePending)return;cacheWritePending=true;
  const persist=()=>{cacheWritePending=false;try{localStorage.setItem(cacheKey,JSON.stringify(v))}catch{}};
  if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(persist,{timeout:3000});else setTimeout(persist,1200);
 };
 let cache=readCache();
 window.tzRootFundsBySubnet=window.tzRootFundsBySubnet||{};
 rows=Object.keys(cache).map(id=>cachedRow(Number(id))).filter(Boolean);render();
 if(rows.length)status.textContent='Mode cache : '+rows.length+'/131 subnets affichés immédiatement · vérification de la source en cours…';
 for(const [id,x] of Object.entries(cache)){if(Array.isArray(x.funds))window.tzRootFundsBySubnet[id]={funds:x.funds,savedAt:x.savedAt||0};}
 function cachedRow(id){const x=cache[id];if(!x)return null;if(Array.isArray(x.funds))window.tzRootFundsBySubnet[id]={funds:x.funds,savedAt:x.savedAt||0};return x.row?{...x.row,savedAt:x.savedAt||0}:null}
 function render(){
  const total=rows.reduce((s,r)=>s+(Number(r.capital)||0),0),unique=new Set(rows.flatMap(r=>r.hotkeys||[]));
  const sorted=[...rows].sort((a,b)=>(Number(b.capital)||0)-(Number(a.capital)||0));
  const deltaCell=(h,base)=>{if(!h||h[base]==null||h.latest_realizable_tao==null)return '<span class="unknown">'+(base==='week1_realizable_tao'?'Historique 7 j en constitution':'Comparaison 24 h indisponible')+'</span>';const before=Number(h[base]),after=Number(h.latest_realizable_tao),delta=after-before,pct=before?delta/before*100:null;return '<span class="'+(delta>=0?'positive':'negative')+'">'+(delta>=0?'+':'')+fmt(delta,2)+' τ</span><div class="small">'+(pct==null?'—':(pct>=0?'+':'')+fmt(pct,2)+' %')+'</div>';};
  const countCell=(v,key,matched)=>{if(!v||v[key]==null)return '<span class="unknown">'+(key.endsWith('_7d')?'Historique 7 j en constitution':'Comparaison 24 h indisponible')+'</span>';return '<span class="'+(key.includes('accumulators')?'positive':'negative')+'">'+fmt(v[key],0)+'</span><div class="small">'+fmt(v[matched],0)+' fonds comparés</div>';};
  body.innerHTML=sorted.map((r,i)=>{const h=historyBySubnet.get(Number(r.netuid)),v=validatorFlowBySubnet.get(Number(r.netuid));return '<tr><td>'+(i+1)+'</td><td><b>SN'+r.netuid+'</b><div class="small">'+esc(r.name)+'</div></td><td>'+fmt(r.capital,3)+' τ</td><td>'+fmt(r.validators,0)+'</td><td>'+(complete&&total>0?fmt(r.capital/total*100,2)+' %':'—')+'</td><td>'+deltaCell(h,'day1_realizable_tao')+'</td><td>'+deltaCell(h,'week1_realizable_tao')+'</td><td>'+countCell(v,'accumulators_24h','matched_24h')+'</td><td>'+countCell(v,'distributors_24h','matched_24h')+'</td><td>'+countCell(v,'accumulators_7d','matched_7d')+'</td><td>'+countCell(v,'distributors_7d','matched_7d')+'</td><td>'+(r.anchor?fmt(r.anchor,0):'—')+'</td></tr>';}).join('')||'<tr><td colspan="12">En attente des premières positions Root Basket.</td></tr>';
  setText('tz-rb-validators',complete?fmt(unique.size,0):fmt(unique.size,0)+' · partiel');
  setText('tz-rb-subnets',rows.length+' / '+(totalSubnets||131));
  setText('tz-rb-capital',(complete?'':'≥ ')+fmt(total,2)+' τ');
  const newest=Math.max(0,...rows.map(r=>Number(r.savedAt)||0));setText('tz-rb-updated',newest?new Date(newest).toLocaleString('fr-FR'):'—');
  setText('tz-updated','snapshot on-chain · Root Basket');
 }
 async function loadHistory(currentSnapshot=null,currentFlows=null){
  if(historyLoading)return;historyLoading=true;
  const el=$('tz-rb-history-status');
  try{
   if((!currentSnapshot||!currentFlows)&&typeof readRootBasketSnapshotData==='function'){
    const chain=await readRootBasketSnapshotData();currentSnapshot=currentSnapshot||chain?.rootBasket||null;currentFlows=currentFlows||chain?.rootBasketFlows||null;
   }
   if(!currentSnapshot?.payload?.validators||!currentFlows?.payload?.alpha_positions)throw Error('Snapshots Root Basket on-chain indisponibles');
   const currentAt=Date.parse(currentFlows.captured_at);
   const fetchBaseline=async(target,tolerance)=>{
    const from=new Date(target-tolerance).toISOString(),to=new Date(target).toISOString();
    const q=new URLSearchParams({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.root_basket_history',netuid:'eq.-1',order:'captured_at.desc',limit:'1',and:'(captured_at.gte.'+from+',captured_at.lte.'+to+')'});
    const response=await fetch('https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_chain_snapshots?'+q.toString(),{
     headers:{apikey:'sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen',Authorization:'Bearer sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen',Accept:'application/json'},cache:'no-store'
    });
    if(!response.ok)throw Error('Historique on-chain HTTP '+response.status);
    const found=await response.json();return Array.isArray(found)?found.find(x=>Number(x.provider_count)>=2&&Array.isArray(x.payload?.alpha_positions))||null:null;
   };
   const [dayBase,weekBase]=await Promise.all([
    fetchBaseline(currentAt-86400000,4*3600000),
    fetchBaseline(currentAt-7*86400000,8*3600000)
   ]);
   const aggregateMap=snapshot=>new Map((snapshot?.payload?.subnet_aggregates||[]).map(x=>[Number(x.netuid),x]));
   // Capital history comes from root_baskets snapshots; root_basket_flows only contains Alpha positions.
   const currentAgg=aggregateMap(currentSnapshot),dayAgg=aggregateMap(dayBase),weekAgg=aggregateMap(weekBase);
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
    const hotkeys=snapshot?.payload?.hotkeys||[];
    for(const entry of snapshot?.payload?.alpha_positions||[]){
     if(!Array.isArray(entry)||entry.length<3)continue;
     const id=Number(entry[0]),hotkey=String(hotkeys[Number(entry[1])]||'');
     if(!Number.isInteger(id)||!hotkey)continue;
     if(!out.has(id))out.set(id,new Map());
     try{out.get(id).set(hotkey,BigInt(entry[2]||'0'))}catch{}
    }
    return out;
   };
   const currentHoldings=holdingMap(currentFlows),flowMap=new Map();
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
   const validator24=[...validatorFlowBySubnet.values()].filter(x=>x.accumulators_24h!=null).length;
   const validator7=[...validatorFlowBySubnet.values()].filter(x=>x.accumulators_7d!=null).length;
   if(el)el.textContent='Historique blockchain (snapshots environ toutes les 4 h) : comparaison 24 h '+(dayBase?'disponible':'en constitution')+' · comparaison 7 j '+(weekBase?'disponible':'en constitution (première fenêtre complète à partir du 13 décembre)')+' · subnets comparables : '+historyBySubnet.size+' · validateurs comparables : '+validator24+' (24 h), '+validator7+' (7 j). Les flux comparent les quantités Alpha des mêmes validateurs ; les entrées/sorties de fonds nouveaux sont exclues.';
  }catch(e){if(el)el.textContent='Historique on-chain en constitution ou indisponible : '+e.message+'. Les positions actuelles restent consultables.';}
  finally{historyLoading=false;}
 }
 async function load(force=false){
  if(loading)return;loading=true;complete=false;
  const refresh=$('tz-rb-refresh');if(refresh)refresh.disabled=true;
  try{
   status.textContent='Lecture des positions Root Basket directement sur Subtensor…';
   if(typeof readRootBasketSnapshotData!=='function')throw Error('Lecteur des snapshots blockchain indisponible');
   const chain=await readRootBasketSnapshotData(!!force),snapshot=chain?.rootBasket,payload=snapshot?.payload;
   if(!payload||!Array.isArray(payload.validators))throw Error('Aucun snapshot Root Basket vérifié. Les dernières données locales sont conservées.');
   const appSubnets=typeof all!=='undefined'&&Array.isArray(all)?all:[];
   for(const x of appSubnets){const n=Number(x.netuid);if(n>0)names.set(n,x.name||x.subnet_name||x.symbol||('Subnet '+n));}
   // The dedicated Root Basket response is not the general chain snapshot: derive
   // the table's subnet list from its verified aggregates, not chain.priceMap.
   const aggregate=new Map((payload.subnet_aggregates||[]).map(x=>[Number(x.netuid),x]));
   const ids=[...aggregate.keys()].filter(n=>Number.isInteger(n)&&n>0).sort((a,b)=>a-b);
   if(!ids.length)throw Error('Aucune allocation subnet présente dans le snapshot Root Basket');
   totalSubnets=ids.length;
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
   const snapshotAge=Math.max(0,Math.round((Date.now()-savedAt)/60000));status.textContent='Positions Root Basket lues directement sur la blockchain · '+payload.validator_count+' validateurs · '+(payload.subnet_aggregates||[]).length+' subnets avec positions · bloc '+fmt(snapshot.block_number,0)+' · accord de '+snapshot.provider_count+' nœuds indépendants · snapshot il y a '+snapshotAge+' min.';
   window.dispatchEvent(new Event('tz-root-funds-updated'));
   await loadHistory(snapshot,chain.rootBasketFlows);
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