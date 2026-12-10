(()=>{const $=x=>document.getElementById(x),api='/api/data?path=',fmt=(n,d=1)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—',short=s=>s?String(s).slice(0,7)+'…'+String(s).slice(-5):'—',esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let rows=[],lim=10,selected=null,cache=new Map(),rootStaleAge=0;
const ROOT_CACHE_PREFIX='tz-root-tab-cache-v1:';
function readRootCache(key){try{return JSON.parse(localStorage.getItem(ROOT_CACHE_PREFIX+key)||'null')}catch(e){return null}}
function saveRootCache(key,data){try{localStorage.setItem(ROOT_CACHE_PREFIX+key,JSON.stringify({at:Date.now(),data}))}catch(e){}}
function rootCacheKey(path){return path.startsWith('subnets/0/validators/')?'validators':path.startsWith('bittensor/subnets/0/trades')?'trades':path.includes('trading-volume')?'volume':'other'}
const get=async p=>{
 const key=rootCacheKey(p);let lastError;
 for(let attempt=0;attempt<2;attempt++){
  try{
   const r=await fetch(api+encodeURIComponent(p),{cache:'no-store'});
   if(!r.ok)throw Error('API '+r.status);
   const data=await r.json();saveRootCache(key,data);return data;
  }catch(e){lastError=e;if(attempt===0)await new Promise(resolve=>setTimeout(resolve,350));}
 }
 const saved=readRootCache(key);
 if(saved?.data){rootStaleAge=Math.max(rootStaleAge,Date.now()-(Number(saved.at)||Date.now()));return saved.data;}
 throw lastError||Error('Source Root indisponible');
};
function tab(which){$('tz-overview-view').style.display=which==='overview'?'':'none';$('tz-root').style.display=which==='root'?'block':'none';$('tz-metrics').style.display=which==='metrics'?'block':'none';$('tz-revenue').style.display=which==='revenue'?'block':'none';$('tz-overview').classList.toggle('active',which==='overview');$('tz-root-tab').classList.toggle('active',which==='root');$('tz-metrics-tab').classList.toggle('active',which==='metrics');$('tz-revenue-tab').classList.toggle('active',which==='revenue');if(which==='root'&&!rows.length)load();if(which==='metrics')window.tzLoadTaoswapMetrics?.();if(which==='revenue')window.tzLoadRevenue?.()}
window.tzSetMainTab=tab;$('tz-overview').onclick=()=>tab('overview');$('tz-root-tab').onclick=()=>tab('root');$('tz-metrics-tab').onclick=()=>tab('metrics');$('tz-revenue-tab').onclick=()=>tab('revenue');
function render(){let q=$('tz-search').value.toLowerCase(),a=rows.filter(v=>(v.name||'').toLowerCase().includes(q)||(v.hotkey||'').toLowerCase().includes(q)).slice(0,lim);$('tz-validators').innerHTML=a.map(v=>'<tr data-hk="'+esc(v.hotkey)+'" class="'+(selected===v.hotkey?'sel':'')+'"><td>'+v.rank+'</td><td><b>'+esc(v.name||short(v.hotkey))+'</b><div class="tz-muted">'+esc(short(v.hotkey))+'</div></td><td>'+fmt(v.tao,2)+' τ</td><td>'+fmt(v.share,2)+' %</td><td>'+fmt(v.nominator_count??v.nominators,0)+'</td></tr>').join('')||'<tr><td colspan="5">Aucun résultat</td></tr>';document.querySelectorAll('#tz-validators tr[data-hk]').forEach(x=>x.onclick=()=>select(x.dataset.hk))}
async function load(){
 rootStaleAge=0;
 $('tz-status').textContent='Récupération du classement et des mouvements Root…';
 const now=Date.now(),start=new Date(now-86400000).toISOString(),end=new Date(now).toISOString();
 const [vr,tr,volr]=await Promise.allSettled([
  get('subnets/0/validators/latest'),
  get('bittensor/subnets/0/trades?limit=100'),
  get('bittensor/subnets/0/trading-volume?start='+encodeURIComponent(start)+'&end='+encodeURIComponent(end)+'&resolution=1h')
 ]);
 if(vr.status==='rejected'){
  $('tz-status').textContent='Classement Root indisponible : '+vr.reason.message+'.';
  return;
 }
 const v=vr.value;
 rows=(v._embedded?.validators||[]).map(x=>({...x,tao:Number(x.total_hotkey_alpha??x.stake_alpha??0)/1e9})).sort((a,b)=>b.tao-a.tao);
 let total=rows.reduce((s,x)=>s+x.tao,0);
 rows.forEach((x,i)=>{x.rank=i+1;x.share=total?x.tao/total*100:0});
 $('tz-total').textContent=fmt(total,0)+' τ';
 $('tz-count').textContent=fmt(rows.length,0);
 $('tz-updated').textContent='Bloc '+(v.block_number||v.as_of_block||'—');
 render();
 const staleNote=rootStaleAge?' · cache local de secours, '+Math.floor(rootStaleAge/3600000)+' h '+Math.floor(rootStaleAge%3600000/60000)+' min de retard':'';
 if(volr.status==='fulfilled'&&volr.value.current){
  $('tz-buy').textContent=fmt(Number(volr.value.current.buy_volume_tao),1)+' τ';
  $('tz-sell').textContent=fmt(Number(volr.value.current.sell_volume_tao),1)+' τ';
 }else{$('tz-buy').textContent='—';$('tz-sell').textContent='—'}
 if(tr.status==='rejected'){
  $('tz-trades').innerHTML='<tr><td colspan="6">Historique des mouvements temporairement indisponible</td></tr>';
  $('tz-status').textContent='Classement chargé · '+rows.length+' validateurs · '+(volr.status==='fulfilled'?'volumes 24 h agrégés':'volumes 24 h indisponibles')+' · historique des transactions indisponible'+staleNote+'.';
  return;
 }
 const t=tr.value,trades=t._embedded?.trades||t.data||[];
 $('tz-trades').innerHTML=trades.slice(0,50).map(x=>'<tr><td>'+esc(x.timestamp||x.time?new Date(x.timestamp||x.time).toLocaleString('fr-FR'):'—')+'</td><td>'+esc(x.action||x.side||'—')+'</td><td>'+fmt(x.value_tao??(x.tao_rao?Number(x.tao_rao)/1e9:NaN),4)+' τ</td><td>'+esc(short(x.wallet||x.coldkey||x.signer))+'</td><td>'+esc(short(x.validator||x.hotkey))+'</td><td>'+fmt(x.block_number||x.height,0)+'</td></tr>').join('')||'<tr><td colspan="6">Aucun mouvement</td></tr>';
 $('tz-status').textContent='Données chargées · '+rows.length+' validateurs · '+trades.length+' dernières transactions · '+(volr.status==='fulfilled'?'volumes 24 h agrégés':'volumes 24 h indisponibles')+staleNote+'.';
}
const ROOT_BASKET_DIRECT_URL='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_chain_snapshots';
const ROOT_BASKET_PUBLIC_KEY='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
let rootBasketDirectCache=null,rootBasketDirectAt=0,rootBasketDirectPromise=null;
async function readLatestRootBasketDirect(){
 if(rootBasketDirectCache&&Date.now()-rootBasketDirectAt<30000)return rootBasketDirectCache;
 if(rootBasketDirectPromise)return rootBasketDirectPromise;
 rootBasketDirectPromise=(async()=>{
  const q=new URLSearchParams({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.root_baskets',netuid:'eq.-1',order:'block_number.desc',limit:'3'});
  const response=await fetch(ROOT_BASKET_DIRECT_URL+'?'+q.toString(),{
   headers:{apikey:ROOT_BASKET_PUBLIC_KEY,Authorization:'Bearer '+ROOT_BASKET_PUBLIC_KEY,Accept:'application/json'},
   cache:'no-store',signal:AbortSignal.timeout(10000)
  });
  if(!response.ok)throw Error('Snapshot Root Basket HTTP '+response.status);
  const candidates=await response.json();
  const row=(Array.isArray(candidates)?candidates:[]).find(x=>Number(x.provider_count)>=2&&Array.isArray(x.payload?.validators));
  if(!row)throw Error('Aucun snapshot Root Basket confirmé par au moins 2 nœuds');
  rootBasketDirectCache=row;rootBasketDirectAt=Date.now();return row;
 })();
 try{return await rootBasketDirectPromise}
 finally{rootBasketDirectPromise=null}
}
let selectionRequest=0;
// Le classement Tao.com expose les hotkeys en SS58 (prefixe Bittensor 42),
// tandis que le snapshot Root Basket conserve la cle publique brute en hex.
const SS58_ALPHABET='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function ss58HotkeyToHex(value){
 const address=String(value||'').trim();
 if(!address||address.length<40||address.length>60)return null;
 let number=0n;
 for(const char of address){
  const digit=SS58_ALPHABET.indexOf(char);
  if(digit<0)return null;
  number=number*58n+BigInt(digit);
 }
 const bytes=[];
 while(number>0n){bytes.unshift(Number(number&255n));number>>=8n;}
 for(let i=0;i<address.length&&address[i]==='1';i++)bytes.unshift(0);
 // Bittensor utilise le prefixe SS58 42 : 1 octet de prefixe,
 // 32 octets de cle publique et 2 octets de checksum.
 if(bytes.length!==35||bytes[0]!==42)return null;
 return bytes.slice(1,33).map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
function normalizeHotkey(value){
 const raw=String(value||'').trim().toLowerCase();
 if(/^0x[0-9a-f]{64}$/.test(raw))return raw.slice(2);
 if(/^[0-9a-f]{64}$/.test(raw))return raw;
 return ss58HotkeyToHex(raw)||raw;
}
async function select(hk){
 selected=hk;render();const request=++selectionRequest;
 const validator=rows.find(x=>normalizeHotkey(x.hotkey)===normalizeHotkey(hk));
 $('tz-detail-title').textContent='Basket · '+(validator?.name||short(hk));
 $('tz-detail-note').textContent='Lecture du dernier snapshot Root Basket confirmé…';
 $('tz-positions').innerHTML='<span class="tz-muted">Chargement des subnets détenus…</span>';
 try{
  const snapshot=await readLatestRootBasketDirect(),payload=snapshot.payload;
  if(request!==selectionRequest)return;
  const target=normalizeHotkey(hk);
  const match=payload.validators.find(v=>normalizeHotkey(v.hotkey)===target);
  if(!match)throw Error('Identifiant absent du snapshot confirmé (bloc '+snapshot.block_number+'). Classement et snapshot à synchroniser.');
  const holdings=Array.isArray(match.holdings)?match.holdings:[];
  const found=holdings.map(h=>{
   const netuid=Number(h.netuid);
   const rao=Number(h.realizable_tao_rao);
   const tao=Number.isFinite(rao)?rao/1e9:(Number.isFinite(Number(h.realizable_tao))?Number(h.realizable_tao):null);
   return {n:netuid,tao,alpha:Number(h.alpha),spot:Number(h.spot_tao),anchor:Number(snapshot.block_number)};
  }).filter(x=>Number.isInteger(x.n)&&x.n>0&&x.tao!==null&&Number.isFinite(x.tao))
   .sort((a,b)=>b.tao-a.tao);
  const data={found,failed:0,requested:holdings.length,seen:found.length,complete:found.length===holdings.length};
  cache.set(hk,data);draw(data);
  $('tz-detail-note').textContent=found.length+' subnets détenus · exposition réalisable estimée '+fmt(found.reduce((s,x)=>s+x.tao,0),6)+' τ · bloc '+fmt(snapshot.block_number,0)+' · '+snapshot.provider_count+' nœuds concordants.';
  if(!found.length)$('tz-positions').innerHTML='<span class="tz-muted">Le validateur est confirmé, mais aucune position exploitable ne figure dans ce snapshot.</span>';
 }catch(e){
  if(request!==selectionRequest)return;
  $('tz-detail-note').textContent='Composition indisponible : '+e.message;
  $('tz-positions').innerHTML='<span class="tz-muted">Aucune composition affichée plutôt que des positions non vérifiées.</span>';
 }
}
window.addEventListener('tz-root-funds-updated',()=>{if(selected)select(selected)});
function draw(d){let total=d.found.reduce((s,x)=>s+(x.tao||0),0),a=d.found.filter(x=>x.tao!=null).slice(0,20),max=Math.max(1,...a.map(x=>x.tao));$('tz-detail-note').textContent=a.length+' positions identifiées · exposition réalisable estimée '+fmt(total,1)+' τ · '+d.seen+'/'+d.requested+' subnets vérifiés'+(d.complete?' · couverture complète':' · couverture partielle')+'.';$('tz-positions').innerHTML=a.map(x=>'<div class="tz-bar"><span>SN'+x.n+'</span><div class="tz-track"><div class="tz-fill" style="width:'+Math.max(1,x.tao/max*100)+'%"></div></div><b>'+fmt(x.tao,1)+' τ</b></div>').join('')||'<span class="tz-muted">Aucune position exploitable.</span>'}
document.querySelectorAll('[data-lim]').forEach(b=>b.onclick=()=>{lim=+b.dataset.lim;document.querySelectorAll('[data-lim]').forEach(x=>x.classList.toggle('active',x===b));render()});$('tz-search').oninput=render;
})();