(()=>{const $=x=>document.getElementById(x),api='/api/data?path=',fmt=(n,d=1)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—',short=s=>s?String(s).slice(0,7)+'…'+String(s).slice(-5):'—',esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let rows=[],lim=10,selected=null,cache=new Map(),rootStaleAge=0;
const ROOT_CACHE_PREFIX='tz-root-tab-cache-v1:';
function readRootCache(key){try{return JSON.parse(localStorage.getItem(ROOT_CACHE_PREFIX+key)||'null')}catch(e){return null}}
function saveRootCache(key,data){try{localStorage.setItem(ROOT_CACHE_PREFIX+key,JSON.stringify({at:Date.now(),data}))}catch(e){}}
function rootCacheKey(path){if(path.startsWith('taoswap/v2/subnets/0/validators/')){const query=path.split('?')[1]||'',page=new URLSearchParams(query).get('page')||'1';return 'taoswap-root-validators-page-'+page}return path.startsWith('subnets/0/validators/')?'validators':path.startsWith('bittensor/subnets/0/trades')?'trades':path.includes('trading-volume')?'volume':'other'}
const rootRefreshes=new Map();
const get=async (p,timeoutMs=0)=>{
 const key=rootCacheKey(p),saved=readRootCache(key),age=saved?.at?Date.now()-Number(saved.at):Infinity;
 if(saved?.data){
  rootStaleAge=Math.max(rootStaleAge,age);
  if(age>120000&&!rootRefreshes.has(key)){
   const refresh=fetch(api+encodeURIComponent(p),{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error('API '+r.status);const data=await r.json();saveRootCache(key,data);return data;}).catch(()=>null).finally(()=>rootRefreshes.delete(key));
   rootRefreshes.set(key,refresh);
  }
  return saved.data;
 }
 let lastError;
 for(let attempt=0;attempt<2;attempt++){
  try{
   const options={cache:'no-store'};
   if(timeoutMs>0)options.signal=AbortSignal.timeout(timeoutMs);
   const r=await fetch(api+encodeURIComponent(p),options);
   if(!r.ok)throw Error('API '+r.status);
   const data=await r.json();saveRootCache(key,data);return data;
  }catch(e){lastError=e;if(attempt===0)await new Promise(resolve=>setTimeout(resolve,350));}
 }
 throw lastError||Error('Source Root indisponible');
};
function tab(which){const home=$('tz-home-view');if(home)home.style.display=which==='home'?'':'none';const heading=$('tz-explorer-heading');if(heading)heading.style.display=which==='overview'?'flex':'none';$('tz-overview-view').style.display=which==='overview'?'':'none';$('tz-root').style.display=which==='root'?'block':'none';$('tz-metrics').style.display=which==='metrics'?'block':'none';$('tz-revenue').style.display=which==='revenue'?'block':'none';$('tz-emissions').style.display=which==='emissions'?'block':'none';$('tz-home-tab')?.classList.toggle('active',which==='home');$('tz-overview').classList.toggle('active',which==='overview');$('tz-root-tab').classList.toggle('active',which==='root');$('tz-metrics-tab').classList.toggle('active',which==='metrics');$('tz-revenue-tab').classList.toggle('active',which==='revenue');$('tz-emissions-tab').classList.toggle('active',which==='emissions');if(which==='root'){if(!rows.length)load();window.tzLoadRootBasketAnalytics?.();}if(which==='metrics')window.tzLoadTaoswapMetrics?.();if(which==='revenue')window.tzLoadRevenue?.();}
window.tzSetMainTab=tab;window.tzSetMainTab('home');$('tz-home-tab').onclick=()=>tab('home');$('tz-overview').onclick=()=>tab('overview');$('tz-root-tab').onclick=()=>tab('root');$('tz-metrics-tab').onclick=()=>tab('metrics');$('tz-revenue-tab').onclick=()=>tab('revenue');$('tz-emissions-tab').onclick=()=>tab('emissions');
function render(){let q=$('tz-search').value.toLowerCase(),a=rows.filter(v=>(v.name||'').toLowerCase().includes(q)||(v.hotkey||'').toLowerCase().includes(q)).slice(0,lim);$('tz-validators').innerHTML=a.map(v=>'<tr data-hk="'+esc(v.hotkey)+'" class="'+(selected===v.hotkey?'sel':'')+'"><td>'+v.rank+'</td><td><b>'+esc(v.name||short(v.hotkey))+'</b><div class="tz-muted">'+esc(short(v.hotkey))+'</div></td><td>'+(window.tzFormatTao?window.tzFormatTao(v.tao,2):fmt(v.tao,2)+' τ')+'</td><td>'+fmt(v.share,2)+' %</td><td>'+fmt(v.nominator_count??v.nominators,0)+'</td></tr>').join('')||'<tr><td colspan="5">Aucun résultat</td></tr>';document.querySelectorAll('#tz-validators tr[data-hk]').forEach(x=>x.onclick=()=>select(x.dataset.hk))}
async function loadTaoSwapRootValidators(){
 const all=[];let page=1,first=null;
 while(page<=20){
  const payload=await get('taoswap/v2/subnets/0/validators/?page_size=500&page='+page,15000);
  if(!Array.isArray(payload?.results)||typeof payload?.pagination?.has_next!=='boolean')throw Error('Réponse TaoSwap validators invalide ou pagination absente');
  if(page===1)first=payload;
  all.push(...payload.results);
  if(payload.pagination.has_next!==true)break;
  page++;
 }
 if(page>20)throw Error('Pagination TaoSwap validators anormalement longue');
 if(!all.length)throw Error('TaoSwap n’a retourné aucun validateur Root');
 const validators=all.map(row=>{
  const stake=Number(row?.stake);
  const rao=Number.isFinite(stake)&&stake>=0?Math.round(stake*1e9):null;
  const item={hotkey:String(row?.hotkey||''),name:row?.identity?.name||row?.name||null};
  if(rao!==null)item.total_hotkey_alpha=String(rao);
  const nominators=row?.nominator_count??row?.delegator_count??row?.count_delegators??row?.nominators;
  if(nominators!==null&&nominators!==undefined&&Number.isFinite(Number(nominators)))item.nominator_count=Number(nominators);
  return item;
 }).filter(row=>row.hotkey&&row.total_hotkey_alpha!==undefined);
 if(!validators.length)throw Error('Aucun validateur Root avec stake TAO exploitable');
 return {_embedded:{validators},yields_as_of:first?.yields_as_of||null,as_of_block:first?.as_of_block||null,source:'TaoSwap'};
}
async function load(){
 rootStaleAge=0;
 $('tz-status').textContent='Récupération du classement et des mouvements Root…';
 // Le classement est prioritaire ; les transactions et volumes ne doivent pas retarder son affichage.
 const tradesTask=get('bittensor/subnets/0/trades?limit=100',10000)
  .then(value=>({status:'fulfilled',value}),reason=>({status:'rejected',reason}));
 let v=null,rootSnapshotFallback=false,rootTaoSwapFallback=false;
 try{v=await loadTaoSwapRootValidators()}catch(taoSwapError){
  try{const fallback=await get('subnets/0/validators/latest');if(Array.isArray(fallback?._embedded?.validators)){v=fallback;rootTaoSwapFallback=true}else v=null}catch(_){v=null}
 }
 if(!v){
  try{
   const chain=typeof window.tzReadRootBasketSnapshotData==='function'
    ?await window.tzReadRootBasketSnapshotData()
    :await (async()=>{const r=await fetch('/api/root-basket',{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Snapshot Root HTTP '+r.status);return r.json()})();
   const snapshot=chain?.rootBasket,payload=snapshot?.payload;
   if(!payload||!Array.isArray(payload.validators)||Number(snapshot.provider_count)<2)throw Error('Aucun snapshot Root validé disponible');
   v={
    _embedded:{validators:payload.validators.map(x=>({
     hotkey:x.hotkey,
     name:x.name||x.display_name||null,
     total_hotkey_alpha:String(x.nav_tao_rao??Math.round(Number(x.nav_tao||0)*1e9)),
     stake_alpha:String(x.nav_tao_rao??Math.round(Number(x.nav_tao||0)*1e9)),
     nominator_count:null
    }))},
    block_number:snapshot.block_number,
    provider_count:snapshot.provider_count
   };
   rootSnapshotFallback=true;
  }catch(fallbackError){
   $('tz-status').textContent='Classement Root temporairement indisponible. Les positions vérifiées restent consultables dans la répartition par subnet.';
   return;
  }
 }
 rows=(v._embedded?.validators||[]).map(x=>({...x,tao:Number(x.total_hotkey_alpha??x.stake_alpha??NaN)/1e9})).filter(x=>x.hotkey&&Number.isFinite(x.tao)&&x.tao>=0).sort((a,b)=>b.tao-a.tao);
 let total=rows.reduce((s,x)=>s+x.tao,0);
 rows.forEach((x,i)=>{x.rank=i+1;x.share=total?x.tao/total*100:0});
 $('tz-total').textContent=window.tzFormatTao?window.tzFormatTao(total,0):fmt(total,0)+' τ';
 $('tz-count').textContent=fmt(rows.length,0);
 $('tz-updated').textContent=v.source==='TaoSwap'?'TaoSwap · rendements au '+(v.yields_as_of||'dernier relevé'):'Bloc '+(v.block_number||v.as_of_block||'—');
 render();
 const staleNote=rootStaleAge?' · cache local de secours, '+Math.floor(rootStaleAge/3600000)+' h '+Math.floor(rootStaleAge%3600000/60000)+' min de retard':'';
 $('tz-trades').innerHTML='<tr><td colspan="6">Chargement des mouvements en arrière-plan…</td></tr>';
 $('tz-status').textContent='Classement chargé · '+rows.length+' validateurs'+(v.source==='TaoSwap'?' · source TaoSwap':'')+(rootTaoSwapFallback?' · source de secours activée':'')+' · transactions et volumes en cours de chargement'+(rootSnapshotFallback?' · classement issu du snapshot blockchain vérifié':'')+staleNote+'.';
 tradesTask.then(tr=>{
  if(tr.status==='rejected'){
   $('tz-trades').innerHTML='<tr><td colspan="6">Historique des mouvements temporairement indisponible</td></tr>';
   return;
  }
  const t=tr.value,trades=t._embedded?.trades||t.data||[];
  $('tz-trades').innerHTML=trades.slice(0,50).map(x=>'<tr><td>'+esc(x.timestamp||x.time?new Date(x.timestamp||x.time).toLocaleString('fr-FR'):'—')+'</td><td>'+esc(x.action||x.side||'—')+'</td><td>'+fmt(x.value_tao??(x.tao_rao?Number(x.tao_rao)/1e9:NaN),4)+' τ</td><td>'+esc(short(x.wallet||x.coldkey||x.signer))+'</td><td>'+esc(short(x.validator||x.hotkey))+'</td><td>'+fmt(x.block_number||x.height,0)+'</td></tr>').join('')||'<tr><td colspan="6">Aucun mouvement</td></tr>';
  $('tz-status').textContent='Classement chargé · '+rows.length+' validateurs'+(v.source==='TaoSwap'?' · source TaoSwap':'')+(rootTaoSwapFallback?' · source de secours activée':'')+' · '+trades.length+' dernières transactions'+(rootSnapshotFallback?' · classement issu du snapshot blockchain vérifié':'')+staleNote+'.';
 });
}
let selectionRequest=0;
async function readValidatorBasket(hotkey){
  const url='/api/root-basket-validator?hotkey='+encodeURIComponent(String(hotkey||''));
  const response=await fetch(url,{
   headers:{Accept:'application/json'},
   cache:'no-store',signal:AbortSignal.timeout(12000)
  });
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(body.detail||body.error||('HTTP '+response.status));
  if(!body.ok||!Array.isArray(body.holdings))throw Error(body.error||'Composition du validateur indisponible');
  return body;
}
async function select(hk){
 selected=hk;render();const request=++selectionRequest;
 const validator=rows.find(x=>String(x.hotkey||'')===String(hk||''));
 $('tz-detail-title').textContent='Composition du basket · '+(validator?.name||short(hk));
 $('tz-detail-note').textContent='Lecture des positions du validateur…';
 $('tz-positions').innerHTML='<span class="tz-muted">Chargement des subnets détenus…</span>';
 try{
  const snapshot=await readValidatorBasket(hk);
  if(request!==selectionRequest)return;
  const holdings=snapshot.holdings;
  const found=holdings.map(h=>{
   const netuid=Number(h.netuid);
   const rao=Number(h.realizable_tao_rao);
   const tao=Number.isFinite(rao)?rao/1e9:(Number.isFinite(Number(h.realizable_tao))?Number(h.realizable_tao):null);
   return {n:netuid,tao,alpha:Number(h.alpha),spot:Number(h.spot_tao)};
  }).filter(x=>Number.isInteger(x.n)&&x.n>0&&x.tao!==null&&Number.isFinite(x.tao))
   .sort((a,b)=>b.tao-a.tao);
  const data={found,failed:0,requested:holdings.length,seen:found.length,complete:found.length===holdings.length};
  cache.set(hk,data);draw(data);
  $('tz-detail-note').textContent=found.length+' subnets détenus · exposition réalisable estimée '+fmt(found.reduce((sum,x)=>sum+x.tao,0),6)+' τ · bloc '+fmt(snapshot.block_number,0)+' · '+snapshot.provider_count+' nœuds concordants.';
  if(!found.length)$('tz-positions').innerHTML='<span class="tz-muted">Ce validateur est confirmé, mais aucune position exploitable ne figure dans le snapshot.</span>';
 }catch(e){
  if(request!==selectionRequest)return;
  $('tz-detail-note').textContent='Composition indisponible : '+e.message;
  $('tz-positions').innerHTML='<span class="tz-muted">Aucune composition affichée plutôt que des positions non vérifiées.</span>';
 }
}
window.addEventListener('tz-root-funds-updated',()=>{if(selected)select(selected)});window.addEventListener('tz-currency-changed',()=>{render();const cached=cache.get(selected);if(selected&&cached)draw(cached)});
function draw(d){let total=d.found.reduce((sum,x)=>sum+(x.tao||0),0),a=d.found.filter(x=>x.tao!=null),max=Math.max(1,...a.map(x=>x.tao));$('tz-detail-note').textContent=a.length+' positions identifiées · exposition réalisable estimée '+(window.tzFormatTao?window.tzFormatTao(total,2):fmt(total,6)+' τ')+' · '+d.seen+'/'+d.requested+' subnets vérifiés'+(d.complete?' · couverture complète':' · couverture partielle')+'.';$('tz-positions').style.maxHeight='560px';$('tz-positions').style.overflowY='auto';$('tz-positions').innerHTML=a.map(x=>'<div class="tz-bar"><span>SN'+x.n+'</span><div class="tz-track"><div class="tz-fill" style="width:'+Math.max(1,x.tao/max*100)+'%"></div></div><b>'+(window.tzFormatTao?window.tzFormatTao(x.tao,1):fmt(x.tao,1)+' τ')+'</b></div>').join('')||'<span class="tz-muted">Aucune position exploitable.</span>'}
document.querySelectorAll('[data-lim]').forEach(b=>b.onclick=()=>{lim=+b.dataset.lim;document.querySelectorAll('[data-lim]').forEach(x=>x.classList.toggle('active',x===b));render()});$('tz-search').oninput=render;
})();