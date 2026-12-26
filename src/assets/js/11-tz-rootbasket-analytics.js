(()=>{
 const $=id=>document.getElementById(id),body=$('tz-rb-rows'),status=$('tz-rb-status');
 if(!body||!status)return;
 const cacheKey='tz-root-basket-chain-v1';
 const fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const setText=(id,v)=>{const e=$(id);if(e)e.textContent=v};
 let rows=[],names=new Map(),sortBy='capital',loading=false,complete=false,totalSubnets=134,historyBySubnet=new Map(),validatorFlowBySubnet=new Map(),flow24hBySubnet=new Map(),historyLoading=false,lastLoadAt=0,betaBasketBySubnet=new Map(),betaBasketMeta=null,betaBasketLoadedAt=0,betaBasketLoading=false,betaBasketError='';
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
  const sorted=[...rows].sort((a,b)=>{const av=Number(a[sortBy]),bv=Number(b[sortBy]);const aValid=Number.isFinite(av),bValid=Number.isFinite(bv);if(aValid!==bValid)return aValid?-1:1;if(!aValid)return Number(a.netuid)-Number(b.netuid);return bv-av||Number(a.netuid)-Number(b.netuid)});
  const deltaCell=(h,base)=>{if(!h||h[base]==null||h.latest_realizable_tao==null)return '<span class="unknown">'+(base==='week1_realizable_tao'?'Historique 7 j en constitution':'Comparaison 24 h indisponible')+'</span>';const before=Number(h[base]),after=Number(h.latest_realizable_tao),delta=after-before,pct=before?delta/before*100:null;return '<span class="'+(delta>=0?'positive':'negative')+'">'+(delta>=0?'+':'')+fmt(delta,2)+' τ</span><div class="small">'+(pct==null?'—':(pct>=0?'+':'')+fmt(pct,2)+' %')+'</div>';};
  const countCell=(v,key,matched)=>{if(!v||v[key]==null)return '<span class="unknown">'+(key.endsWith('_7d')?'Historique 7 j en constitution':'Comparaison 24 h indisponible')+'</span>';return '<span class="'+(key.includes('accumulators')?'positive':'negative')+'">'+fmt(v[key],0)+'</span><div class="small">'+fmt(v[matched],0)+' fonds comparés</div>';};
  body.innerHTML=sorted.map((r,i)=>{const h=historyBySubnet.get(Number(r.netuid)),v=validatorFlowBySubnet.get(Number(r.netuid)),beta=betaBasketBySubnet.get(Number(r.netuid));const betaLabel=betaBasketError?'Beta Baskets TaoSwap (dernier cache) : ':'Beta Baskets TaoSwap : ';const betaCell=beta?'<div class="small" title="Agrégat indépendant TaoSwap des Beta Baskets : fonds issus des dividendes Root, distincts des positions Root directes">'+betaLabel+fmt(beta.realizable_tao,3)+' τ · '+fmt(beta.nav_pct,2)+' % NAV · '+fmt(beta.funds,0)+' fonds</div>':betaBasketError?'<div class="small unknown">Beta Baskets TaoSwap : dernier relevé indisponible</div>':'<div class="small unknown">Beta Baskets TaoSwap : comparaison en attente</div>';return '<tr><td>'+(i+1)+'</td><td><b>SN'+r.netuid+'</b><div class="small">'+esc(r.name)+'</div></td><td>'+fmt(r.capital,3)+' τ'+betaCell+'</td><td>'+fmt(r.validators,0)+'</td><td>'+(complete&&total>0?fmt(r.capital/total*100,2)+' %':'—')+'</td><td>'+deltaCell(h,'day1_realizable_tao')+'</td><td>'+deltaCell(h,'week1_realizable_tao')+'</td><td>'+countCell(v,'accumulators_24h','matched_24h')+'</td><td>'+countCell(v,'distributors_24h','matched_24h')+'</td><td>'+countCell(v,'accumulators_7d','matched_7d')+'</td><td>'+countCell(v,'distributors_7d','matched_7d')+'</td><td>'+(r.anchor?fmt(r.anchor,0):'—')+'</td></tr>';}).join('')||'<tr><td colspan="12">En attente des premières positions Root Basket.</td></tr>';
  setText('tz-rb-validators',complete?fmt(unique.size,0):fmt(unique.size,0)+' · partiel');
  setText('tz-rb-subnets',rows.length+' / '+(totalSubnets||131));
  setText('tz-rb-capital',(complete?'':'≥ ')+fmt(total,2)+' τ');
  const newest=Math.max(0,...rows.map(r=>Number(r.savedAt)||0));setText('tz-rb-updated',newest?new Date(newest).toLocaleString('fr-FR'):'—');
  setText('tz-updated','snapshot on-chain · Root Basket');
 }
 async function loadTaoSwapBetaBaskets(force=false){
  if(betaBasketLoading)return;
  if(!force&&betaBasketBySubnet.size&&Date.now()-betaBasketLoadedAt<15*60*1000)return;
  betaBasketLoading=true;
  try{
   const url='/api/data?path='+encodeURIComponent('taoswap/v1/beta-baskets/subnets/');
   const response=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Error('TaoSwap Beta Baskets HTTP '+response.status);
   const payload=await response.json();
   if(!Array.isArray(payload?.results)||!payload?.meta)throw Error('Réponse agrégée TaoSwap incomplète');
   const next=new Map();
   for(const item of payload.results){
    const id=Number(item.netuid),capital=Number(item.realizable_tao),share=Number(item.nav_pct),funds=Number(item.funds);
    if(!Number.isInteger(id)||id<1||!Number.isFinite(capital)||capital<0)continue;
    next.set(id,{realizable_tao:capital,nav_pct:Number.isFinite(share)?share:null,funds:Number.isFinite(funds)?funds:0});
   }
   if(!next.size)throw Error('Aucune allocation Beta Basket exploitable');
   betaBasketBySubnet=next;betaBasketMeta=payload.meta;betaBasketLoadedAt=Date.now();betaBasketError='';
  }catch(error){betaBasketError=String(error).slice(0,180);}
  finally{
   betaBasketLoading=false;render();
   const base=status.textContent.replace(/ · Comparaison TaoSwap Beta Baskets.*$/,'');
   if(betaBasketMeta)status.textContent=base+(betaBasketError?' · Comparaison TaoSwap indisponible · dernier bloc '+fmt(betaBasketMeta.as_of_block,0):' · Comparaison indépendante TaoSwap Beta Baskets (fonds issus des dividendes Root, distincts des positions Root directes) : '+fmt(betaBasketMeta.funds,0)+' fonds · NAV '+fmt(betaBasketMeta.total_nav_tao,2)+' τ · bloc '+fmt(betaBasketMeta.as_of_block,0));
   else if(betaBasketError)status.textContent=base+' · Comparaison TaoSwap Beta Baskets indisponible (positions Subtensor conservées)';
  }
 }
 function renderFlowRankings(){
  const host=$('tz-rb-flows-ranking');if(!host)return;
  const entries=[...flow24hBySubnet.entries()].map(([id,v])=>({id:Number(id),name:names.get(Number(id))||('Subnet '+id),acc:v.acc_alpha_24h||0n,dist:v.dist_alpha_24h||0n,accFunds:v.accumulators_24h||0,distFunds:v.distributors_24h||0,matched:v.matched_24h||0}));
  const fmtAlpha=value=>{const n=Number(value)/1e9;return Number.isFinite(n)?fmt(n,2)+' α':'—';};
  const flowAmounts=(x,raw)=>{
   const price=typeof window.tzGetSubnetAlphaPrice==='function'?window.tzGetSubnetAlphaPrice(x.id):null;
   const alpha=Number(raw)/1e9;
   return Number.isFinite(price)&&price>0&&Number.isFinite(alpha)?{price,tao:alpha*price}:null;
  };
  const list=(items,type)=>items.length?items.map((x,i)=>{
   const raw=type==='acc'?x.acc:x.dist,amount=flowAmounts(x,raw),tao=amount?'≈ '+fmt(amount.tao,3)+' τ '+(type==='acc'?'achetés':'distribués'):'Équivalent TAO indisponible';
   return '<div class="tz-rb-flow-row"><span class="tz-rb-flow-rank">'+(i+1)+'</span><span class="tz-rb-flow-name"><b>SN'+x.id+'</b><small>'+esc(x.name)+'</small></span><span class="tz-rb-flow-values"><strong class="'+(type==='acc'?'positive':'negative')+'">'+(type==='acc'?'+':'−')+fmtAlpha(raw)+'</strong><small class="tz-rb-flow-tao '+(amount?(type==='acc'?'positive':'negative'):'unknown')+'">'+tao+'</small></span><small class="tz-rb-flow-count">'+(type==='acc'?x.accFunds:x.distFunds)+' fonds · '+x.matched+' comparés</small></div>';
  }).join(''):'<p class="tz-muted">Pas encore de comparaison 24 h disponible.</p>';
  const topAcc=entries.filter(x=>x.acc>0n).sort((a,b)=>a.acc===b.acc?0:(a.acc>b.acc?-1:1)).slice(0,10);
  const topDist=entries.filter(x=>x.dist>0n).sort((a,b)=>a.dist===b.dist?0:(a.dist>b.dist?-1:1)).slice(0,10);
  host.innerHTML='<div class="tz-rb-flow-grid"><article class="tz-panel"><h3>Top 10 · subnets les plus accumulés</h3><p class="tz-muted">Hausse nette des quantités Alpha détenues par les mêmes fonds validateurs Root sur 24 h.</p>'+list(topAcc,'acc')+'</article><article class="tz-panel"><h3>Top 10 · subnets les plus vendus</h3><p class="tz-muted">Baisse nette des quantités Alpha détenues par les mêmes fonds validateurs Root sur 24 h.</p>'+list(topDist,'dist')+'</article></div>';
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
    const q=new URLSearchParams({target:String(target),tolerance:String(tolerance)});
    const response=await fetch('/api/root-basket-history?'+q.toString(),{headers:{accept:'application/json'},signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('Historique on-chain HTTP '+response.status);
    const result=await response.json();return result?.snapshot||null;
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
     let matched=0,accumulators=0,distributors=0,accAlpha=0n,distAlpha=0n;
     for(const [hotkey,oldAlpha] of old){
      if(!now.has(hotkey))continue;
      const delta=now.get(hotkey)-oldAlpha;matched++;
      if(delta>0n){accumulators++;accAlpha+=delta;}else if(delta<0n){distributors++;distAlpha+=(-delta);}
     }
     const item=flowMap.get(id)||{};
     item['accumulators_'+suffix]=accumulators;item['distributors_'+suffix]=distributors;item['matched_'+suffix]=matched;
     item['acc_alpha_'+suffix]=accAlpha;item['dist_alpha_'+suffix]=distAlpha;
     flowMap.set(id,item);
    }
   };
   compare(dayBase,'24h');compare(weekBase,'7d');validatorFlowBySubnet=flowMap;flow24hBySubnet=new Map([...flowMap].filter(([,v])=>v.accumulators_24h!=null));renderFlowRankings();
   render();
   const validator24=[...validatorFlowBySubnet.values()].filter(x=>x.accumulators_24h!=null).length;
   const validator7=[...validatorFlowBySubnet.values()].filter(x=>x.accumulators_7d!=null).length;
   if(el)el.textContent='';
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
   rows=ids.map(cachedRow).filter(Boolean);writeCache(cache);lastLoadAt=Date.now();
   complete=rows.length===ids.length;render();
   const snapshotAge=Math.max(0,Math.round((Date.now()-savedAt)/60000));status.textContent='Positions Root Basket lues directement sur la blockchain · '+payload.validator_count+' validateurs · '+(payload.subnet_aggregates||[]).length+' subnets avec positions · bloc '+fmt(snapshot.block_number,0)+' · accord de '+snapshot.provider_count+' nœuds indépendants · snapshot il y a '+snapshotAge+' min.';
   window.dispatchEvent(new Event('tz-root-funds-updated'));
   void loadTaoSwapBetaBaskets(!!force);
   await loadHistory(snapshot,chain.rootBasketFlows);
  }catch(e){
   rows=Object.keys(cache).map(id=>cachedRow(Number(id))).filter(Boolean);complete=false;render();
   status.textContent='Snapshot blockchain temporairement indisponible : '+e.message+'. '+(rows.length?'Dernières positions locales conservées.':'Aucune position locale disponible pour le moment.');
  }finally{loading=false;if(refresh)refresh.disabled=false;}
 }
 const sort=$('tz-rb-sort'),refresh=$('tz-rb-refresh'),tab=$('tz-root-tab');
 if(sort){sort.innerHTML='<option value="capital">Capital Root ↓</option><option value="validators">Nombre de validateurs détenteurs ↓</option>';sort.addEventListener('change',()=>{sortBy=sort.value;render()})}
 if(refresh)refresh.addEventListener('click',()=>load(true));
 if(tab)tab.addEventListener('click',()=>{if(!rows.length||Date.now()-lastLoadAt>300000)load();else{loadHistory();void loadTaoSwapBetaBaskets()}});
 if(tab&&tab.classList.contains('active'))load();
 window.addEventListener('tz-subnet-prices-updated',renderFlowRankings);
 window.tzLoadRootBasketAnalytics=load;
})();