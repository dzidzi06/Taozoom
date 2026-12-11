
const API='/api/data';let all=[],pools=[],emissions=[],volumes=new Map(),chart=null,selected=null,selectedOwnerKey=null,ownerEventsCache=new Map(),ownerEventsInFlight=new Map(),repoCache={},analysisCache={};
const $=id=>document.getElementById(id);
const currencyMode=(()=>{try{return localStorage.getItem('taozoom:currency')==='usd'?'usd':'tao'}catch(_){return 'tao'}})();
window.__tzCurrencyMode=currencyMode;window.__tzTaoUsd=null;
window.tzFormatTao=(value,decimals=2)=>{const n=Number(value);if(value===null||value===undefined||value===''||!Number.isFinite(n))return '—';const mode=window.__tzCurrencyMode||'tao',rate=Number(window.__tzTaoUsd);if(mode==='usd'){if(!(rate>0))return '—';return '(v,d=3)=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';const signed=(v,d=2)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':(Number(v)>0?'+':'')+fmt(v,d);const money=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?'$'+Number(v).toLocaleString('en-US',{maximumFractionDigits:2}):'—';const rao=v=>v===null||v===undefined?null:Number(v)/1e9;
const pick=(o,keys)=>{for(const k of keys){if(o&&o[k]!==undefined&&o[k]!==null)return o[k]}return null};
const embedded=x=>{if(Array.isArray(x))return x;if(x&&x._embedded){for(const v of Object.values(x._embedded))if(Array.isArray(v))return v}if(x&&Array.isArray(x.data))return x.data;return []};
const apiMemory=new Map();let apiStaleCount=0,apiStaleAgeMs=0,apiLoading=false,lastSuccessfulLoad=0;
const CACHEABLE=['/subnets/latest','/subnet-pools/latest','/tao/price/latest','/subnet-emissions/latest'];
const CENTRAL_SNAPSHOT_DATASETS={
  '/subnets/latest':'subnet_metrics',
  '/subnet-pools/latest':'subnet_pools',
  '/tao/price/latest':'tao_price',
  '/subnet-emissions/latest':'subnet_emissions'
};
const CENTRAL_SNAPSHOT_TTL_MS={
  '/tao/price/latest':30*60*1000,
  '/subnets/latest':5*60*60*1000,
  '/subnet-pools/latest':5*60*60*1000,
  '/subnet-emissions/latest':5*60*60*1000
};
const CENTRAL_SNAPSHOT_URL='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_market_snapshots';
const CENTRAL_SNAPSHOT_KEY='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
async function readCentralSnapshot(path){
  const dataset=CENTRAL_SNAPSHOT_DATASETS[path];if(!dataset)return null;
  const query=new URLSearchParams({select:'payload,captured_at',dataset:'eq.'+dataset,order:'snapshot_slot.desc',limit:'1'});
  const response=await fetch(CENTRAL_SNAPSHOT_URL+'?'+query.toString(),{
    headers:{apikey:CENTRAL_SNAPSHOT_KEY,Authorization:'Bearer '+CENTRAL_SNAPSHOT_KEY,Accept:'application/json'},
    cache:'no-store',signal:AbortSignal.timeout(6000)
  });
  if(!response.ok)throw Error('Central snapshot HTTP '+response.status);
  const rows=await response.json(),row=Array.isArray(rows)?rows[0]:null;
  if(!row||!row.payload)throw Error('Aucun snapshot central disponible');
  const at=Date.parse(row.captured_at);
  return {data:row.payload,at:Number.isFinite(at)?at:Date.now()};
}
function saveCentralSnapshot(path,snapshot){
  if(!snapshot?.data)return;
  apiMemory.set(path,{data:snapshot.data,at:snapshot.at});
  try{localStorage.setItem('taozoom:v1:'+path,JSON.stringify({data:snapshot.data,at:snapshot.at}))}catch(e){}
}
const CHAIN_SNAPSHOT_URL='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_chain_snapshots';
let chainSnapshotCache=null,chainSnapshotReadAt=0,chainSnapshotPromise=null;
const CHAIN_SNAPSHOT_STORAGE_KEY='taozoom:chain-snapshot:v1';
function readPersistedChainSnapshot(){
 try{
  const saved=JSON.parse(localStorage.getItem(CHAIN_SNAPSHOT_STORAGE_KEY)||'null');
  if(!saved||!saved.result||Date.now()-Number(saved.savedAt||0)>7*86400000)return null;
  const value=saved.result;
  return {...value,priceMap:new Map(value.priceMap||[]),dynamic:new Map(value.dynamic||[]),emissions:new Map(value.emissions||[]),readAt:Number(saved.savedAt)||0};
 }catch(e){return null}
}
function persistChainSnapshot(value){
 try{
  const result={...value,priceMap:[...value.priceMap.entries()],dynamic:[...value.dynamic.entries()],emissions:[...value.emissions.entries()]};
  localStorage.setItem(CHAIN_SNAPSHOT_STORAGE_KEY,JSON.stringify({savedAt:Date.now(),result}));
 }catch(e){console.warn('TaoZoom local chain cache unavailable',e)}
}
async function readChainSnapshotData(force=false){
 if(!chainSnapshotCache){chainSnapshotCache=readPersistedChainSnapshot();chainSnapshotReadAt=chainSnapshotCache?.readAt||0}
 if(!force&&chainSnapshotCache&&Date.now()-chainSnapshotReadAt<120000)return chainSnapshotCache;
 if(chainSnapshotPromise)return chainSnapshotPromise;
 chainSnapshotPromise=(async()=>{
  const headers={apikey:CENTRAL_SNAPSHOT_KEY,Authorization:'Bearer '+CENTRAL_SNAPSHOT_KEY,Accept:'application/json'};
  const fetchRows=async(params)=>{
   const q=new URLSearchParams(params);
   const response=await fetch(CHAIN_SNAPSHOT_URL+'?'+q.toString(),{headers,cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error('Chain snapshot HTTP '+response.status);
   return response.json();
  };
  const [prices,dynamic,weights]=await Promise.all([
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.alpha_prices',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
   fetchRows({select:'netuid,payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.dynamic_info',order:'netuid.asc',limit:'200'}),
   fetchRows({select:'netuid,payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.emission_weights',order:'captured_at.desc',limit:'200'})
  ]);
  const [blockEmission,rootBasket,rootBasketFlows,taoUsd]=await Promise.all([
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.block_emission',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.root_baskets',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.root_basket_flows',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.tao_usd_price',netuid:'eq.-1',order:'block_number.desc',limit:'1'})
  ]);
  const priceRow=Array.isArray(prices)?prices.find(x=>Number(x.provider_count)>=2):null;
  const priceMap=new Map((priceRow?.payload?.prices||[]).map(x=>[Number(x.netuid),Number(x.price_rao)/1e9]).filter(x=>Number.isInteger(x[0])&&Number.isFinite(x[1])&&x[1]>0));
  const latestByNetuid=(rows)=>{
   const out=new Map();
   for(const row of Array.isArray(rows)?rows:[]){
    const id=Number(row.netuid);
    if(!Number.isInteger(id)||Number(row.provider_count)<2||out.has(id)||!row.payload)continue;
    out.set(id,{payload:row.payload,block_number:Number(row.block_number),block_hash:row.block_hash,captured_at:row.captured_at,provider_count:Number(row.provider_count)});
   }
   return out;
  };
  const result={
   priceMap,priceBlock:priceRow?Number(priceRow.block_number):null,
   priceAt:priceRow?.captured_at||null,
   dynamic:latestByNetuid(dynamic),emissions:latestByNetuid(weights),
   blockEmission:Array.isArray(blockEmission)&&blockEmission[0]?.provider_count>=2?blockEmission[0]:null,
   rootBasket:Array.isArray(rootBasket)&&rootBasket[0]?.provider_count>=2?rootBasket[0]:null,
   rootBasketFlows:Array.isArray(rootBasketFlows)&&rootBasketFlows[0]?.provider_count>=2?rootBasketFlows[0]:null,
   taoUsd:Array.isArray(taoUsd)&&taoUsd[0]?.provider_count>=2?taoUsd[0]:null,
   readAt:Date.now()
  };
  chainSnapshotCache=result;chainSnapshotReadAt=Date.now();persistChainSnapshot(result);return result;
 })();
 try{return await chainSnapshotPromise}
 catch(error){
  const fallback=chainSnapshotCache||readPersistedChainSnapshot();
  if(fallback){chainSnapshotCache=fallback;console.warn('Using last verified TaoZoom chain snapshot after upstream failure',error);return fallback}
  throw error;
 }finally{chainSnapshotPromise=null}
}
function chainSubnetRows(chain){
 return [...chain.dynamic.entries()].map(([netuid,row])=>{
  const p=row.payload||{},identity=p.subnet_identity||{};
  const xMatch=String(identity.additional||'').match(/(?:^|\s)X:\s*(https?:\/\/[^\s|]+)/i);
  return {netuid,name:identity.subnet_name||p.subnet_name||('Sous-réseau '+netuid),symbol:p.token_symbol||'α',price_tao:chain.priceMap.get(netuid)||null,github_repo:identity.github_repo||null,logo_url:identity.logo_url||null,subnet_url:identity.subnet_url||null,website:identity.subnet_url||null,x_url:xMatch?.[1]||null,additional:identity.additional||null,description:identity.description||null,owner_hotkey:p.owner_hotkey||null,owner_coldkey:p.owner_coldkey||null};
 }).filter(x=>Number.isInteger(x.netuid));
}
function chainPoolRows(chain){
 return [...chain.dynamic.entries()].map(([netuid,row])=>{
  const p=row.payload||{};
  return {netuid,tao_in_tao:Number(p.tao_in_rao)/1e9,alpha_in_tao:Number(p.alpha_in_rao)/1e9,price_tao:chain.priceMap.get(netuid)||null,chain_block:row.block_number,chain_captured_at:row.captured_at};
 }).filter(x=>Number.isInteger(x.netuid)&&Number.isFinite(x.tao_in_tao)&&Number.isFinite(x.alpha_in_tao));
}
function readSaved(path){try{const raw=localStorage.getItem('taozoom:v1:'+path);return raw?JSON.parse(raw):null}catch(e){return null}}
function saveGood(path,data){apiMemory.set(path,{data,at:Date.now()});if(CACHEABLE.includes(path)){try{localStorage.setItem('taozoom:v1:'+path,JSON.stringify({data,at:Date.now()}))}catch(e){}}}
async function get(path){
  const mem=apiMemory.get(path),saved=mem||readSaved(path);
  const controllerTimeout=8000;
  let lastError;
  let centralSnapshot=null;
  if(CENTRAL_SNAPSHOT_DATASETS[path]){
    try{
      centralSnapshot=await readCentralSnapshot(path);
      const age=centralSnapshot?Math.max(0,Date.now()-centralSnapshot.at):Infinity;
      const ttl=CENTRAL_SNAPSHOT_TTL_MS[path]||0;
      if(centralSnapshot?.data&&age<=ttl&&(!saved?.data||centralSnapshot.at>=(saved.at||0))){
        saveCentralSnapshot(path,centralSnapshot);
        apiStaleCount++;
        apiStaleAgeMs=Math.max(apiStaleAgeMs,age);
        return centralSnapshot.data;
      }
    }catch(error){lastError=error}
  }
  for(let attempt=0;attempt<2;attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),controllerTimeout);
    try{
      const response=await fetch(API+'?path='+encodeURIComponent(path),{headers:{accept:'application/hal+json, application/json'},signal:controller.signal,cache:'no-store'});
      clearTimeout(timer);
      if(!response.ok){
        const err=new Error('API '+response.status);err.status=response.status;lastError=err;
        if(response.status===429||response.status===503||response.status>=500){
          const retry=Number(response.headers.get('Retry-After'));
          if(attempt<2){await new Promise(resolve=>setTimeout(resolve,Math.min(2000,Number.isFinite(retry)&&retry>0?retry*1000:700*(attempt+1))));continue}
        }
        throw err;
      }
      const data=await response.json();saveGood(path,data);return data;
    }catch(error){
      clearTimeout(timer);lastError=error;
      if(attempt<2){await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));continue}
    }
  }
  if(path==='/subnets/latest'||path==='/subnet-pools/latest'){
    try{
      const chain=chainSnapshotCache||readPersistedChainSnapshot();
       if(!chain)throw new Error('Snapshot blockchain encore en cours de chargement');
      const dynamicRows=chainSubnetRows(chain),poolRows=chainPoolRows(chain);
      const sourceRows=path==='/subnets/latest'?dynamicRows:poolRows;
      if(sourceRows.length&&(path!=='/subnets/latest'||sourceRows.length>=100)){
        const stamps=[...chain.dynamic.values()].map(x=>Date.parse(x.captured_at)).filter(Number.isFinite);
        const at=stamps.length?Math.min(...stamps):Date.now();
        apiStaleCount++;apiStaleAgeMs=Math.max(apiStaleAgeMs,Date.now()-at);
        return path==='/subnets/latest'?{_embedded:{subnets:dynamicRows}}:{_embedded:{subnet_pools:poolRows}};
      }
    }catch(error){lastError=lastError||error}
  }
  if(CACHEABLE.includes(path)){
    try{
      const central=centralSnapshot||await readCentralSnapshot(path);
      if(central&&central.data&&(!saved?.data||central.at>=(saved.at||0))){
        const age=Math.max(0,Date.now()-central.at);
        apiStaleCount++;apiStaleAgeMs=Math.max(apiStaleAgeMs,age);
        saveCentralSnapshot(path,central);
        return central.data;
      }
    }catch(error){lastError=lastError||error}
  }
  if(saved&&saved.data){apiStaleCount++;apiStaleAgeMs=Math.max(apiStaleAgeMs,Date.now()-(saved.at||Date.now()));return saved.data}
  throw lastError||new Error('Source indisponible');
}
function subnetLogoUrl(s){const candidates=[s?.logo_url,s?.logo,s?.image_url,s?.icon_url,s?.meta?.logo_url,s?.meta?.logo_url_cached,s?.meta?.chain_logo?.url,s?.chain_logo?.url,s?.identity?.logo_url,s?.profile?.logo_url];for(const value of candidates){if(typeof value!=='string'||!value.trim())continue;try{const u=new URL(value.trim());if(u.protocol==='https:')return u.href}catch(e){}}return null}
function normSub(s){return {raw:s,netuid:Number(pick(s,['netuid','subnet_id','id'])),name:pick(s,['name','subnet_name','description'])||'Sous-réseau '+pick(s,['netuid','subnet_id','id']),symbol:pick(s,['symbol','token_symbol'])||'α',logoUrl:subnetLogoUrl(s),price:Number(pick(s,['price_tao','alpha_price_tao','price','price_in_tao'])),change24:null,change7:null,change30:null,repo:pick(s,['repo_url','github_repo','github_url']),repoSource:pick(s,['repo_source'])}}
function normPool(p){return Number(pick(p,['netuid','subnet_id']))}
function reserve(p){const v=pick(p,['tao_in_tao','tao_reserve','tao_in_pool','tao_in_rao']);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?(p.tao_in_tao!==undefined||p.tao_reserve!==undefined||p.tao_in_pool!==undefined?n:n/1e9):null}
function alphaReserve(p){const v=pick(p,['alpha_in_tao','alpha_reserve','alpha_in_pool','alpha_in_rao']);if(v===null)return null;const n=Number(v);return Number.isFinite(n)&&n>0?(p.alpha_in_tao!==undefined||p.alpha_reserve!==undefined||p.alpha_in_pool!==undefined?n:n/1e9):null}
function ownerSellImpactPercent(p,ownerAlpha){const tao=reserve(p),alpha=alphaReserve(p),q=Number(ownerAlpha);if(!(tao>0)||!(alpha>0)||!(q>0)||!Number.isFinite(q))return null;const remainingRatio=alpha/(alpha+q);return Math.max(0,Math.min(100,(1-remainingRatio*remainingRatio)*100))}
const ownerHaircutCache=new Map(),ownerHaircutQueue=[];let ownerHaircutActive=0;
function cachedOwnerAlpha(id){try{const x=JSON.parse(localStorage.getItem('taozoom:owner-alpha:'+id)||'null');if(x&&Date.now()-x.at<4*3600000&&Number(x.alpha)>0)return Number(x.alpha)}catch(e){}return null}
function observeOwnerHaircuts(){const cells=[...document.querySelectorAll('[data-owner-haircut]')];if(!cells.length)return;if(!('IntersectionObserver'in window)){cells.slice(0,12).forEach(el=>queueOwnerHaircut(Number(el.dataset.ownerHaircut)));return}if(!window.ownerHaircutObserver)window.ownerHaircutObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){const id=Number(entry.target.dataset.ownerHaircut);window.ownerHaircutObserver.unobserve(entry.target);queueOwnerHaircut(id)}},{root:document.querySelector('.scroll'),rootMargin:'180px'});cells.forEach(el=>window.ownerHaircutObserver.observe(el))}
function queueOwnerHaircut(id){if(!Number.isInteger(id)||ownerHaircutCache.has(id))return;const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(!el)return;const saved=cachedOwnerAlpha(id);if(saved!==null){ownerHaircutCache.set(id,saved);renderOwnerHaircutCell(id,saved);return}ownerHaircutCache.set(id,'loading');ownerHaircutQueue.push(id);drainOwnerHaircutQueue()}
function renderOwnerHaircutCell(id,alpha){const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(!el)return;const p=pools.find(row=>normPool(row)===id)||{},impact=ownerSellImpactPercent(p,alpha);el.textContent=impact===null?'—':fmt(impact,2)+'%';el.className=impact===null?'muted':'neg';el.title=impact===null?'Réserves ou solde du propriétaire indisponibles':'Vente théorique de la totalité des '+fmt(alpha,4)+' α détenus par le propriétaire · impact spot estimé'}
async function drainOwnerHaircutQueue(){while(ownerHaircutActive<3&&ownerHaircutQueue.length){const id=ownerHaircutQueue.shift();ownerHaircutActive++;(async()=>{try{const data=await get('/subnets/'+encodeURIComponent(id)+'/metagraph');const rows=chainRows(data,['neurons','metagraph','items']);const owner=rows.find(n=>String(n.role||n.type||'').toLowerCase()==='owner'||n.is_owner===true);const alpha=owner?chainStakeAlpha(owner):null;if(alpha!==null&&alpha>0){try{localStorage.setItem('taozoom:owner-alpha:'+id,JSON.stringify({alpha,at:Date.now()}))}catch(e){}ownerHaircutCache.set(id,alpha);renderOwnerHaircutCell(id,alpha)}else{ownerHaircutCache.delete(id);const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(el){el.textContent='—';el.title='Solde Alpha du propriétaire non publié par le métagraphe'}}}catch(e){ownerHaircutCache.delete(id);const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(el){el.textContent='—';el.title='Lecture du solde du propriétaire indisponible'}}finally{ownerHaircutActive--;drainOwnerHaircutQueue()}})()}}
function repoParts(url){try{const u=new URL(url);if(u.hostname.toLowerCase()!=='github.com')return null;const p=u.pathname.split('/').filter(Boolean);if(p.length<2)return null;return {owner:p[0],name:p[1].replace(/\.git$/,'')}}catch{return null}}
function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function metric(obj,keys,scale=1){const v=pick(obj,keys);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?n/scale:null}
async function ghRepo(repo){if(repoCache[repo])return repoCache[repo];const p=repoParts(repo);if(!p)return null;repoCache[repo]=fetch('https://api.github.com/repos/'+encodeURIComponent(p.owner)+'/'+encodeURIComponent(p.name),{headers:{accept:'application/vnd.github+json'}}).then(async r=>{if(!r.ok)throw Error('GitHub '+r.status);const j=await r.json();return {full:j.full_name,url:j.html_url,stars:j.stargazers_count,forks:j.forks_count,language:j.language,pushed:j.pushed_at,description:j.description}}).catch(e=>({error:e.message}));return repoCache[repo]}
async function githubCommitCount(repo,days){
 const p=repoParts(repo);if(!p)throw Error('Dépôt GitHub invalide');
 const key=repo+'|commits|'+days;if(analysisCache[key])return analysisCache[key];
 analysisCache[key]=(async()=>{
  const until=new Date(),since=new Date(until.getTime()-days*86400000);
  const base='https://api.github.com/repos/'+encodeURIComponent(p.owner)+'/'+encodeURIComponent(p.name);
  const url=base+'/commits?since='+encodeURIComponent(since.toISOString())+'&until='+encodeURIComponent(until.toISOString())+'&per_page=1';
  const r=await fetch(url,{headers:{accept:'application/vnd.github+json'}});
  if(!r.ok)throw Error('GitHub commits '+r.status);
  const rows=await r.json();if(!Array.isArray(rows))throw Error('Réponse GitHub invalide');
  if(!rows.length)return 0;
  const link=r.headers.get('Link')||'';
  const last=link.match(/<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="last"/i);
  if(last)return Number(last[1]);
  const next=link.match(/<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="next"/i);
  if(next)return Number(next[1])-1;
  return rows.length;
 })().catch(e=>{delete analysisCache[key];throw e});
 return analysisCache[key];
}
async function commitWindowStats(repo){
 const [d7,d30]=await Promise.all([githubCommitCount(repo,7),githubCommitCount(repo,30)]);
 return {d7,d30};
}
async function commitStats(repo){if(analysisCache[repo])return analysisCache[repo];const p=repoParts(repo);if(!p)throw Error('URL GitHub invalide');analysisCache[repo]=(async()=>{const base='https://api.github.com/repos/'+encodeURIComponent(p.owner)+'/'+encodeURIComponent(p.name),h={accept:'application/vnd.github+json'};const r=await fetch(base+'/commits?per_page=5',{headers:h});if(!r.ok)throw Error('GitHub commits '+r.status);const cs=await r.json();if(!Array.isArray(cs)||!cs.length)throw Error('Aucun commit public');const ds=await Promise.all(cs.map(async c=>{const x=await fetch(base+'/commits/'+c.sha,{headers:h});if(!x.ok)throw Error('Détail commit '+x.status);const j=await x.json();return {date:j.commit?.author?.date||j.commit?.committer?.date,lines:Number(j.stats?.additions||0)+Number(j.stats?.deletions||0)}}));const a=ds.filter(x=>x.date).sort((x,y)=>new Date(y.date)-new Date(x.date)),sum=a.reduce((n,x)=>n+x.lines,0),days=a.length>1?Math.max(1,(new Date(a[0].date)-new Date(a[a.length-1].date))/86400000):1;return {big:Math.max(...a.map(x=>x.lines)),avg:sum/a.length,perDay:sum/days,count:a.length}})();return analysisCache[repo]}
async function load(){
  if(apiLoading)return;apiLoading=true;apiStaleCount=0;apiStaleAgeMs=0;
  // Afficher immédiatement le dernier snapshot local pendant que les sources distantes se mettent à jour.
  if(!all.length&&!window.__tzHomeCacheBootRendered){
    window.__tzHomeCacheBootRendered=true;
    try{
      const cachedChain=chainSnapshotCache||readPersistedChainSnapshot();
      const savedSubnets=readSaved('/subnets/latest');
      const savedPools=readSaved('/subnet-pools/latest');
      const savedEmissions=readSaved('/subnet-emissions/latest');
      if(savedSubnets?.data){
        all=embedded(savedSubnets.data).map(normSub).filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1);
        if(savedPools?.data)pools=embedded(savedPools.data);
        if(savedEmissions?.data)emissions=embedded(savedEmissions.data);
      }
      if(!all.length&&cachedChain?.dynamic?.size>=100){
        all=chainSubnetRows(cachedChain).map(normSub).filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1);
        pools=chainPoolRows(cachedChain);
        cachedChain.priceMap?.forEach((price,id)=>{const row=all.find(x=>x.netuid===id);if(row&&Number.isFinite(price))row.price=price});
      }
      if(all.length){
        $('subcount').textContent=all.length;
        loadVolumes();
        render();
        if($('count'))$('count').textContent='Affichage du dernier cache · actualisation en cours…';
        const status=document.querySelector('header .status');
        if(status){status.style.color='#e7b45b';status.firstChild.textContent='● CACHE LOCAL · ACTUALISATION ';}
      }
    }catch(error){console.warn('Cache local de démarrage indisponible',error)}
  }
  if($('count'))$('count').textContent='Mise à jour…';
  const previousCount=all.length;
  try{
    let chain=chainSnapshotCache||readPersistedChainSnapshot();const chainRefresh=readChainSnapshotData().catch(error=>{console.warn('Direct Subtensor snapshots unavailable',error);return null});if(!chain)chain=await Promise.race([chainRefresh,new Promise(resolve=>setTimeout(()=>resolve(null),2500))]);
    const ageMs=value=>{const time=Date.parse(value||'');return Number.isFinite(time)?Math.max(0,Date.now()-time):Infinity};
    const markChainStale=age=>{apiStaleCount++;if(Number.isFinite(age))apiStaleAgeMs=Math.max(apiStaleAgeMs,age)};
    if(chain){
      const priceAge=ageMs(chain.priceAt);if(priceAge>30*60000)markChainStale(priceAge);
      const dynamicAges=[...chain.dynamic.values()].map(x=>ageMs(x.captured_at));
      if(chain.dynamic.size<100||!dynamicAges.length||Math.max(...dynamicAges)>2*3600000)markChainStale(dynamicAges.length?Math.max(...dynamicAges):Infinity);
      const rootAge=ageMs(chain.rootBasket?.captured_at);if(rootAge>45*60000)markChainStale(rootAge);
    }
    const chainUsdPayload=chain?.taoUsd?.payload||null,chainUsd=Number(chainUsdPayload?.accepted_price_usd),chainUsdSnapshotAge=ageMs(chain?.taoUsd?.captured_at);
    const chainUsdFresh=!!chainUsdPayload?.fresh&&chainUsdSnapshotAge<30*60000&&Number.isFinite(chainUsd)&&chainUsd>0;
    const results=await Promise.allSettled([get('/subnets/latest'),get('/subnet-pools/latest'),chainUsdFresh?Promise.resolve(null):get('/tao/price/latest'),get('/subnet-emissions/latest')]);
    if(!chain)chain=await Promise.race([chainRefresh,new Promise(resolve=>setTimeout(()=>resolve(null),250))]);
    const val=i=>results[i].status==='fulfilled'?results[i].value:null;
    const sr=val(0),pr=val(1),tr=val(2),er=val(3);
    if(sr){const next=embedded(sr).map(normSub).filter(x=>Number.isFinite(x.netuid));if(next.length)all=next.filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1)}
    if(pr){const next=embedded(pr);if(next.length)pools=next}
    if(er)emissions=embedded(er);
    try{
      if(chain?.priceMap?.size){
        const chainDirectory=chainSubnetRows(chain),byNetuid=new Map(chainDirectory.map(x=>[x.netuid,x]));
        all.forEach(x=>{
          const direct=chain.priceMap.get(x.netuid),onchain=byNetuid.get(x.netuid);
          if(Number.isFinite(direct)&&direct>0)x.price=direct;
          if(onchain){x.name=onchain.name||x.name;x.symbol=onchain.symbol||x.symbol;x.github_repo=onchain.github_repo||x.github_repo;x.repo_url=onchain.github_repo||x.repo_url;x.logo_url=onchain.logo_url||x.logo_url;x.website=onchain.website||x.website;x.subnet_url=onchain.subnet_url||x.subnet_url;x.x_url=onchain.x_url||x.x_url;x.owner_hotkey=onchain.owner_hotkey||x.owner_hotkey;x.owner_coldkey=onchain.owner_coldkey||x.owner_coldkey;}
        });
      }
      const directPools=chain?chainPoolRows(chain):[];
      if(directPools.length){
        const merged=new Map(pools.map(p=>[normPool(p),p]));
        directPools.forEach(p=>merged.set(p.netuid,{...(merged.get(p.netuid)||{}),...p}));
        pools=[...merged.values()];
      }
      if(!all.length&&chain?.dynamic?.size>=100)all=chainSubnetRows(chain).map(normSub).filter(x=>x.netuid>=1);
    }catch(error){console.warn('Direct Subtensor snapshots unavailable',error)}
    if(!all.length)throw new Error('Données réseau non disponibles');
    const externalUsd=tr?Number(pick(tr,['price_usd','price','usd_price'])):null;window.__tzTaoUsd=chainUsdFresh?chainUsd:(Number.isFinite(externalUsd)&&externalUsd>0?externalUsd:(chainUsd>0?chainUsd:null));
    if(chainUsdFresh){
      $('taoprice').textContent=money(chainUsd);
      $('taoprice').title='Prix oracle TAO/USD lu sur la blockchain · bloc '+(chainUsdPayload.fed_at_block??'—');
    }else if(Number.isFinite(externalUsd)&&externalUsd>0){
      $('taoprice').textContent=money(externalUsd);
      $('taoprice').title='Prix externe de secours ; oracle blockchain périmé ou indisponible';
    }else if(chainUsd>0&&Number.isFinite(chainUsd)){
      $('taoprice').textContent=money(chainUsd)+'*';
      $('taoprice').title='Dernier prix oracle blockchain conservé · bloc '+(chainUsdPayload.fed_at_block??'—')+' · âge snapshot '+Math.round(chainUsdSnapshotAge/60000)+' min';
    }
    const pm=new Map(pools.map(p=>[normPool(p),p]));
    all.forEach(x=>{const p=pm.get(x.netuid)||{};for(const [k,keys] of [['change24',['price_change_percent_24h']],['change7',['price_change_percent_1w']],['change30',['price_change_percent_30d']]]){const z=pick(p,keys);if(z!==null)x[k]=Number(z)}});
    $('subcount').textContent=all.length||'—';await loadVolumes();render();lastSuccessfulLoad=Date.now();
    const failed=results.filter(x=>x.status==='rejected').length;
    const stale=apiStaleCount>0||failed>0||!sr||!pr||(!tr&&!chainUsdFresh);
    const ageLabel=apiStaleAgeMs<3600000?Math.max(1,Math.round(apiStaleAgeMs/60000))+' min':Math.round(apiStaleAgeMs/3600000)+' h';$('updated').textContent=(stale?' · CACHE '+ageLabel:' · '+new Date().toLocaleTimeString('fr-FR'));
    const status=document.querySelector('header .status');if(status){status.style.color=stale?'#e7b45b':'var(--green)';status.firstChild.textContent=stale?'● MODE SECOURS ':'● LIVE DATA '}
    if(failed&&previousCount===0)$('count').textContent='Données partielles · nouvelle tentative automatique';
  }catch(e){
    $('count').textContent=all.length?'Source indisponible · affichage des dernières données':'Connexion en attente · nouvelle tentative automatique';
    if(all.length){await loadVolumes();render()}
    const status=document.querySelector('header .status');if(status){status.style.color='#e7b45b';status.firstChild.textContent='● MODE SECOURS '}
  }finally{apiLoading=false}
}
async function loadVolumes(){volumes=new Map();let total=0,net=0,has=0;for(const x of all){const v={buy_volume_24h_tao:pick(x.raw,['buy_volume_24h_tao']),sell_volume_24h_tao:pick(x.raw,['sell_volume_24h_tao'])};volumes.set(x.netuid,v);const buy=metric(v,['buy_volume_24h_tao']),sell=metric(v,['sell_volume_24h_tao']);if(buy!==null&&sell!==null){total+=buy+sell;net+=buy-sell;has++}}$('volume24').textContent=has?fmt(total,1)+' τ':'—';$('netflow24').textContent=has?(net>0?'+':'')+fmt(net,1)+' τ':'—';$('netflow24').className='kvalue '+(net>0?'pos':net<0?'neg':'')}
function volumeData(id){const v=volumes.get(id);if(!v)return {buy:null,sell:null,total:null,net:null};const b=metric(v,['buy_volume_24h_tao']),s=metric(v,['sell_volume_24h_tao']);return {buy:b,sell:s,total:b!==null&&s!==null?b+s:null,net:b!==null&&s!==null?b-s:null,raw:v}}
function emissionData(id){return emissions.find(e=>Number(pick(e,['netuid','subnet_id']))===id)||null}
function emissionFields(e){
 if(!e)return {tao:null,share:null};
 const tao=metric(e,['emissions_per_day_tao']);
 const raw=numericValue(e.emission_percent);
 let share=raw===null?null:(raw>1?raw/100:raw);
 if(share===null&&tao!==null){
  const total=emissions.reduce((sum,row)=>sum+(numericValue(row?.emissions_per_day_tao)||0),0);
  if(total>0)share=tao/total;
 }
 return {tao,share};
}
function updateBreadth(){const up=all.filter(x=>x.change24>0).length,down=all.filter(x=>x.change24<0).length,positive=all.filter(x=>volumeData(x.netuid).net>0).length,negative=all.filter(x=>volumeData(x.netuid).net<0).length;$('breadthup').textContent=up;$('breadthdown').textContent=down;$('breadthin').textContent=positive;$('breadthout').textContent=negative;}
const subnetHealth=new Map();
const sharedHealth=new Map();let sharedHealthLoading=false;
function healthFreshness(row){
 const explicit=String(row?.freshness||"").toLowerCase();
 if(["fresh","aging","stale","unverified"].includes(explicit))return explicit;
 const stamp=Date.parse(row?.verified_at||row?.observed_at||"");
 if(!Number.isFinite(stamp))return "unverified";
 const age=Date.now()-stamp;
 return age<=36*3600000?"fresh":age<=7*86400000?"aging":"stale";
}
function normalizeConfirmedMissingLinksRow(row){
 if(!row||!row.value||typeof row.value!=="object")return row;
 const detail=String(row.value.detail||"").toLowerCase();
 const missingGithub=row.indicator==="github"&&(detail.includes("dépôt github officiel non identifié")||detail.includes("aucun dépôt github officiel communiqué"));
 const missingX=row.indicator==="x"&&(detail.includes("aucun compte x officiel attribuable")||detail.includes("aucun compte x officiel communiqué")||detail.includes("compte ou flux x non attribuable"));
 const missingApi=row.indicator==="api"&&(detail.includes("aucune interface publique suivie par le registre")||detail.includes("aucune interface publique vérifiée dans le registre"));
 if(!missingGithub&&!missingX&&!missingApi)return row;
 const confirmedDetail=missingGithub?"Aucun dépôt GitHub officiel trouvé dans les répertoires publics contrôlés":missingX?"Aucun compte X officiel trouvé dans les répertoires publics contrôlés":"Aucune interface publique déclarée et suivie dans le registre contrôlé";
 return {...row,status:"red",verified_at:row.verified_at||row.updated_at||row.observed_at||null,value:{...row.value,absence_confirmed:true,detail:confirmedDetail}};
}
function normalizeOwnerLockRow(row){
 if(row?.indicator!=="lock"||!row.value||typeof row.value!=="object")return row;
 const source=String(row.source||"").toLowerCase();
 if(source.includes("hotkeylock + decayinghotkeylock + totalhotkeyalpha"))return row;
 return {...row,status:"unknown",verified_at:null,value:{...row.value,detail:"Ancienne mesure owner lock non alignée sur le TotalHotkeyAlpha du hotkey owner (owner + nominators) · nouvelle vérification en attente",revalidation_required:true}};
}
function normalizeOwnerEconomicsRow(row){
 if(row?.indicator!=="owner_economics"||!row.value||typeof row.value!=="object")return row;
 const points=Array.isArray(row.value.points)?row.value.points:[];
 const source=String(row.source||"").toLowerCase();
 const compact=typeof row.value.health_has_measured_owner_amount==="boolean";
 const extraAlpha=compact?Number(row.value.owner_extra_emission_alpha_30d||0):points.reduce((sum,p)=>{const n=Number(p?.owner_uid_alpha??0);return sum+(Number.isFinite(n)&&n>0?n:0)},0);
 const extraShare=compact?Number(row.value.owner_extra_emission_share_sum_30d||0):points.reduce((sum,p)=>{const n=Number(p?.owner_attributed_share??0);return sum+(Number.isFinite(n)&&n>0?n:0)},0);
 if(row.value.owner_extra_emission_detected===true||extraAlpha>1e-12||extraShare>1e-12)return {...row,status:"red",value:{...row.value,owner_extra_emission_detected:true,owner_extra_emission_alpha_30d:extraAlpha,owner_extra_emission_share_sum_30d:extraShare,detail:"ALERTE : émission supplémentaire attribuée à des UID détenus par l'owner, en plus de son cut protocolaire"}};
 const hasMeasuredOwnerAmount=compact?row.value.health_has_measured_owner_amount===true:points.some(p=>["owner_uid_alpha","owner_attributed_share","owner_cut_alpha","owner_validator_dividends_alpha"].some(key=>{const n=Number(p?.[key]);return Number.isFinite(n)&&n>0}));
 if(source.includes("metagraphed")&&!hasMeasuredOwnerAmount)return {...row,status:"unknown",verified_at:null,value:{...row.value,revalidation_required:true,detail:"Ancienne source Metagraphed : aucun montant owner positif confirmé sur la fenêtre · mesure économique en attente"}};
 return row;
}
function normalizeLegacyEmissionSplitRow(row){
 if(row?.indicator!=="emission_split"||!row.value||typeof row.value!=="object")return row;
 if(!String(row.source||"").toLowerCase().includes("metagraphed"))return row;
 const points=Array.isArray(row.value.points)?row.value.points:[];
 const measuredFields=["total_tao","uid_alpha","gamma_alpha","miner_alpha","owner_alpha","validator_alpha","burned_alpha","removed_alpha"];
 const hasPositiveAmount=typeof row.value.health_has_positive_emission_amount==="boolean"?row.value.health_has_positive_emission_amount:points.some(p=>measuredFields.some(key=>{const n=Number(p?.[key]);return Number.isFinite(n)&&n>0}));
 if(hasPositiveAmount)return row;
 return {...row,status:"unknown",verified_at:null,value:{...row.value,revalidation_required:true,detail:"Ancienne source Metagraphed : aucun montant d'émission positif confirmé sur la fenêtre · mesure en attente"}};
}
async function loadSharedHealth(){
 if(sharedHealthLoading)return;sharedHealthLoading=true;
 try{
  const response=await fetch('/api/health',{headers:{accept:'application/json'},cache:'no-store'});
  if(!response.ok)throw new Error('shared health unavailable');
  const payload=await response.json();const next=new Map();
  const snapshotMonitor=$('tz-snapshot-status');
  if(snapshotMonitor&&payload.market_snapshots){
   const marketDatasets=Array.isArray(payload.market_snapshots.datasets)?payload.market_snapshots.datasets:[];
   const chainDatasets=Array.isArray(payload.chain_snapshots?.datasets)?payload.chain_snapshots.datasets:[];
   const subnetDetailDataset=payload.subnet_details?[payload.subnet_details]:[];
   const names={tao_price:'Prix TAO',subnet_metrics:'Métriques des subnets',subnet_pools:'Pools des subnets',subnet_emissions:'Émissions des subnets',taoswap_network_metrics:'Métriques réseau Taoswap',taoswap_network_history_30d:'Historique réseau 30 jours',alpha_prices:'Prix Alpha on-chain',block_emission:'Émissions bloc',dynamic_info:'Métadonnées des subnets',emission_weights:'Poids d’émission',root_baskets:'Root Basket',root_basket_flows:'Flux Root Basket',root_basket_history:'Historique Root Basket',rpc_health:'Santé RPC',tao_usd_price:'Prix TAO on-chain',chain_events:'Événements blockchain',chain_activity:'Activité blockchain',taoswap_subnet_details:'Fiches Taoswap des subnets'};
   const describe=item=>{
    const age=item.age_seconds===null?'jamais':item.age_seconds<3600?Math.max(1,Math.round(item.age_seconds/60))+' min':Math.round(item.age_seconds/3600)+' h';
    return (names[item.dataset]||item.dataset)+': '+item.freshness+' · '+age+(item.last_error?' · dernière tentative en erreur':'');
   };
   const detail=[...marketDatasets,...chainDatasets,...subnetDetailDataset].map(describe);
   const status=payload.data_pipeline?.status||payload.market_snapshots.status;
   snapshotMonitor.textContent=status==='fresh'?' · Collectes centrales à jour':status==='degraded'?' · Collectes centrales dégradées':status==='aging'?' · Certaines données à actualiser':' · Collectes centrales indisponibles';
   snapshotMonitor.title=detail.join(' | ')||'Aucun état de collecte disponible';
  }
  const statusMap={red:'bad',yellow:'warn',green:'good',unknown:'unknown'};
  for(const rawRow of (payload.data||[])){
   const row=normalizeLegacyEmissionSplitRow(normalizeOwnerLockRow(normalizeOwnerEconomicsRow(normalizeConfirmedMissingLinksRow(rawRow))));
   const id=Number(row.netuid);if(!Number.isInteger(id))continue;
   const items=next.get(id)||{};
   const at=Date.parse(row.verified_at||row.updated_at||row.observed_at||'')||Date.now();
   const detail=row.value?.detail||row.value?.label||row.value?.summary||('Statut '+row.status);
   items[row.indicator]={status:statusMap[row.status]||'unknown',detail,at,source:row.source||'',value:row.value||null,freshness:healthFreshness(row),age_seconds:row.age_seconds??null};
   next.set(id,items);
  }
  for(const logo of (payload.logos||[])){
   const id=Number(logo.netuid);if(!Number.isInteger(id)||typeof logo.logo_url!=='string')continue;
   const items=next.get(id)||{};items.logo={status:'unknown',detail:'Logo officiel enregistré dans les métadonnées du subnet',value:{logo_url:logo.logo_url,name:logo.name||null,symbol:logo.symbol||null},source:'Métadonnées publiques du subnet'};next.set(id,items);
  }
  sharedHealth.clear();for(const [id,items] of next){const merged={...readSubnetHealth(id),...items};sharedHealth.set(id,merged);saveSubnetHealth(id,merged);}
  if(next.size)render();
 }catch(e){}finally{sharedHealthLoading=false}
}
async function loadSubnetHealth(id){const current=sharedHealth.get(Number(id))||{};if(current.github?.value&&Number.isFinite(Number(current.github.value.commits_30d)))return current.github;try{const response=await fetch('/api/health?netuid='+encodeURIComponent(id),{headers:{accept:'application/json'},cache:'no-store'});if(!response.ok)throw new Error('Health API '+response.status);const payload=await response.json(),items={...current},statusMap={red:'bad',yellow:'warn',green:'good',unknown:'unknown'};for(const rawRow of payload.data||[]){const row=normalizeLegacyEmissionSplitRow(normalizeOwnerLockRow(normalizeOwnerEconomicsRow(normalizeConfirmedMissingLinksRow(rawRow))));if(Number(row.netuid)!==Number(id))continue;const at=Date.parse(row.verified_at||row.updated_at||row.observed_at||'')||Date.now();items[row.indicator]={status:statusMap[row.status]||'unknown',detail:row.value?.detail||'',at,source:row.source||'',value:row.value||null,freshness:healthFreshness(row),age_seconds:row.age_seconds??null}}sharedHealth.set(Number(id),items);return items.github||null}catch(error){console.warn('Subnet health unavailable for SN'+id,error.message);return current.github||null}}
function readSubnetHealth(id){
 let local={};
 try{const x=JSON.parse(localStorage.getItem('taozoom:health:'+id)||'null');if(x&&Date.now()-x.savedAt<=7*86400000)local=x.items||{}}catch(e){}
 return {...local,...(sharedHealth.get(Number(id))||{})};
}
function saveSubnetHealth(id,items){
 try{localStorage.setItem('taozoom:health:'+id,JSON.stringify({savedAt:Date.now(),items}))}catch(e){}
}
function setSubnetHealth(id,key,status,detail){
 const items=readSubnetHealth(id);items[key]={status,detail:detail||'',at:Date.now()};saveSubnetHealth(id,items);
 const el=document.querySelector('[data-health="'+id+'-'+key+'"]');
 if(el){el.className='health-dot '+status;el.title=healthTitle(key,items[key]);}
}
function healthTitle(key,item){
 const labels={github:'GitHub',x:'X',api:'Disponibilité des interfaces publiques',owner:'Concentration de l’owner',lock:'Conviction owner',miners:'Mineurs rémunérés',burn:'Burns / buybacks',owner_economics:'Économie owner'};
 if(!item)return labels[key]+': non vérifié · aucune donnée exploitable';
 const when=new Date(item.at||Date.now()).toLocaleString('fr-FR');
 const states={green:'VERT · signal confirmé / seuil atteint',good:'VERT · signal confirmé / seuil atteint',yellow:'JAUNE · signal intermédiaire',warn:'JAUNE · signal intermédiaire',red:'ROUGE · signal défavorable confirmé',bad:'ROUGE · signal défavorable confirmé',unknown:'BLEU · donnée non vérifiée'};
 const raw=String(item.status||'unknown');
 const freshness={fresh:'donnée fraîche',aging:'donnée à actualiser',stale:'donnée périmée',unverified:'fraîcheur non vérifiée'}[item.freshness||'unverified'];
 const age=Number.isFinite(Number(item.age_seconds))&&item.age_seconds!==null?' · âge '+(item.age_seconds<3600?Math.round(item.age_seconds/60)+' min':Math.round(item.age_seconds/3600)+' h'):'';
 const notes={github:" · vert = dépôt officiel identifié avec au moins un commit sur 30 jours",x:" · vert = compte ou publication officielle attribuable",api:" · vert = au moins une interface fonctionnelle et aucune interface en échec",owner:" · vert = identité owner et part de supply mesurées ; la concentration reste à interpréter",lock:" · vert = auto-lock actif ou au moins 50 % de l’Alpha du hotkey owner verrouillée",miners:" · vert = au moins 20 coldkeys avec incentive mineur positif",burn:" · vert = couverture complète et burn ou achat owner mesuré"};const note=notes[key]||"";
 const source=item.source?' · source : '+item.source:'';
 const refreshError=item.value&&item.value.last_refresh_error?' · dernier échec de mise à jour : '+item.value.last_refresh_error:'';
 const coverageMissing=key==='owner_economics'?item.value?.coverage_complete_30d!==true:key==='emission_split'?!(Array.isArray(item.value?.complete_windows)?[1,7,30].every(day=>item.value.complete_windows.includes(day)):Array.isArray(item.value?.windows)&&[1,7,30].every(day=>item.value.windows.some(w=>w&&w.window_days===day&&w.validated_complete===true))):false;
 const isGreen=raw==='green'||raw==='good';
 const neutralized=(item.freshness==='stale'||item.freshness==='unverified')?' · couleur neutralisée : mesure trop ancienne ou non vérifiée':isGreen&&coverageMissing?' · vert neutralisé : couverture 30 jours non démontrée':'';
 return labels[key]+': '+(isGreen&&coverageMissing?'NON VÉRIFIÉ':(states[raw]||states.unknown))+' · '+(item.detail||'Détail non publié')+note+' · '+freshness+age+' · mesure du '+when+source+refreshError+neutralized;
}
const HEALTH_GLYPHS={"github":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M12 .9a11.1 11.1 0 0 0-3.5 21.6c.5.1.7-.2.7-.5v-2.1c-3.1.7-3.8-1.3-3.8-1.3-.5-1.3-1.2-1.6-1.2-1.6-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 1.7 2.6 1.2 3.2.9.1-.7.4-1.2.7-1.5-2.5-.3-5.1-1.2-5.1-5.5 0-1.2.4-2.2 1.2-3-.2-.3-.5-1.4.1-3 0 0 .9-.3 3.1 1.2a10.6 10.6 0 0 1 5.5 0c2.1-1.5 3-1.2 3-1.2.6 1.6.3 2.7.1 3 .7.8 1.2 1.8 1.2 3 0 4.3-2.6 5.2-5.1 5.5.4.4.8 1 .8 2.1V22c0 .3.2.6.8.5A11.1 11.1 0 0 0 12 .9Z\"/></svg>","x":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 14.7 5.6 22H2.5l7.2-8.3L1.8 2h6.4l4.4 6.8L18.9 2Zm-1.1 17.9h1.7L7.3 4H5.4l12.4 15.9Z\"/></svg>","api":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M4 3h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 10h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Zm2-7v2h2V6H6Zm0 10v2h2v-2H6Zm5-10v2h7V6h-7Zm0 10v2h7v-2h-7Z\"/></svg>","owner":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"m3 6 5.1 4.1L12 3l3.9 7.1L21 6l-1.7 12H4.7L3 6Zm2.2 14h13.6v2H5.2v-2Z\"/></svg>","lock":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M7 10V7a5 5 0 0 1 10 0v3h1.5A1.5 1.5 0 0 1 20 11.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20.5v-9A1.5 1.5 0 0 1 5.5 10H7Zm2 0h6V7a3 3 0 0 0-6 0v3Z\"/></svg>","miners":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M14.2 2.2a1 1 0 0 1 1.4 0l2.2 2.2a1 1 0 0 1 0 1.4l-1.3 1.3 2.7 2.7-2.1 2.1-2.7-2.7-5.7 5.7 2.7 2.7-2.1 2.1-2.7-2.7-1.3 1.3a1 1 0 0 1-1.4 0l-2.2-2.2a1 1 0 0 1 0-1.4L14.2 2.2ZM3 20h8v2H3v-2Z\"/></svg>","burn":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M13.2 2.2c.7 4.1-2.1 5.4-2.1 8.1 0 1.1.7 1.9 1.7 2.2-.1-2.3 1.5-3.8 2.9-5.1 2 2.2 3.3 4.5 3.3 7.2A7 7 0 0 1 5 14.7c0-2.4 1.2-4.6 3.7-7.1-.1 2.5.3 3.5 1.2 4.2.2-3.6 3.8-5.2 3.3-9.6Z\"/></svg>"};
function healthDisplayStatus(key,item,raw){
 const value=item?.value&&typeof item.value==="object"?item.value:{};
 const detail=String(value.detail||item?.detail||"");
 const freshness=item?.freshness||"unverified";
 if(freshness==="stale"||freshness==="unverified")return "unknown";
 if(raw==="red"||raw==="bad")return "bad";
 if(key==="github"){
  const commits=Number(value.commits_30d);
  if(value.repository&&Number.isFinite(commits))return commits>0?"good":"bad";
 }
 if(key==="x"){
  const account=String(value.handle||value.username||value.account||value.account_handle||"");
  if(value.absence_confirmed===true)return "bad";
  if(account||/@[A-Za-z0-9_]{2,}/.test(detail))return "good";
 }
 if(key==="api"){
  const total=Number(value.surfaces_total),ok=Number(value.surfaces_ok),failed=Number(value.surfaces_failed),verified=Number(value.surfaces_verified);
  if(Number.isFinite(total)&&total>0&&verified>0){
   if(failed>=total)return "bad";
   if(failed===0&&ok>0)return "good";
   return "warn";
  }
 }
 if(key==="burn"){
  const fields=value.field_coverage&&typeof value.field_coverage==="object"?Object.values(value.field_coverage):[];
  const complete=value.coverage==="complete"&&fields.length>=5&&fields.every(Boolean)&&(!Array.isArray(value.missing_fields)||value.missing_fields.length===0)&&value.stale!==true;
  const burn=Number(value.alpha_burn_30d),buyback=Number(value.buyback_tao_30d),ownerBuy=Number(value.owner_pool_buys_tao_30d);
  if(complete&&[burn,buyback,ownerBuy].some(n=>Number.isFinite(n)&&n>0))return "good";
 }
 if(key==="lock"){
  const ratio=Number(value.owner_locked_ratio_pct);
  const auto=value.owner_cut_auto_lock_enabled===true||value.owner_auto_lock_enabled===true;
  const decaying=value.owner_lock_decaying===true;
  if(decaying||(Number.isFinite(ratio)&&ratio<10))return "bad";
  if(auto||(Number.isFinite(ratio)&&ratio>=50))return "good";
  if(Number.isFinite(ratio))return "warn";
 }
 if(key==="miners"){
  const count=Number(value.rewarded_miners??value.miner_count??value.coldkeys_with_positive_incentive);
  const parsed=detail.match(/(\\d+) coldkey\\(s\\) distincte\\(s\\) avec incentive mineur positif/i);
  const measured=Number.isFinite(count)?count:parsed?Number(parsed[1]):null;
  if(measured!==null)return measured>=20?"good":measured>0?"warn":"bad";
 }
 if(key==="owner"){
  const pct=detail.match(/Owner\\s+([0-9]+(?:[.,][0-9]+)?)% de la supply/i);
  if(value.owner_coldkey&&pct)return "good";
 }
 const completeWindows=Array.isArray(value.complete_windows)?value.complete_windows:Array.isArray(value.windows)?value.windows.filter(w=>w&&w.validated_complete===true).map(w=>Number(w.window_days)):[];
 const coverageVerified=key==="owner_economics"?value.coverage_complete_30d===true:key==="emission_split"?[1,7,30].every(day=>completeWindows.includes(day)):true;
 const isGreen=raw==="green"||raw==="good";
 if(isGreen&&!coverageVerified)return "unknown";
 return ({green:"good",yellow:"warn",red:"bad",good:"good",warn:"warn",bad:"bad",unknown:"warn"})[raw]||"unknown";
}
function healthDot(id,key,glyph){
 const item=readSubnetHealth(id)[key],raw=item&&item.status?item.status:"unknown";
 const freshness=item?.freshness||"unverified";
 const status=healthDisplayStatus(key,item,raw);
 return '<span class="health-dot '+status+'" data-health="'+id+'-'+key+'" data-freshness="'+freshness+'" title="'+esc(healthTitle(key,item))+'">'+(HEALTH_GLYPHS[key]||glyph)+'</span>';
}
function healthCell(id){return '<div class="health-icons">'+healthDot(id,"github","GH")+healthDot(id,"x","𝕏")+healthDot(id,"api","API")+healthDot(id,"owner","👑")+healthDot(id,"lock","🔒")+healthDot(id,"miners","⛏")+healthDot(id,"burn","💣")+healthDot(id,"owner_economics","$")+'</div>';}
function subnetMark(x){const label=String(x.symbol||x.name||'α').replace(/[^A-Za-z0-9]/g,'').slice(0,2).toUpperCase()||'α';const hue=(Math.abs(Number(x.netuid)||0)*47+193)%360;const fallback='<span class="subnet-mark-fallback">'+esc(label)+'</span>';const logo=x.logoUrl||readSubnetHealth(x.netuid).logo?.value?.logo_url||subnetLogoUrl(x.raw);return '<span class="subnet-mark" style="--subnet-hue:'+hue+'" aria-label="Logo du subnet '+x.netuid+'" title="SN '+x.netuid+'">'+(logo?'<img class="subnet-logo-img" src="'+esc(logo)+'" alt="Logo SN '+x.netuid+'" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">':'')+fallback+'</span>'}
function render(){all.forEach(x=>{const repo=readSubnetHealth(x.netuid).github?.value?.repository;if(repo)x.repo=repo});updateBreadth();const q=$('search').value.toLowerCase(),f=$('filter').value;let list=all.filter(x=>{const v=volumeData(x.netuid);return (String(x.netuid).includes(q)||x.name.toLowerCase().includes(q)||x.symbol.toLowerCase().includes(q))&&(f==='all'||(f==='up'?x.change24>0:f==='down'?x.change24<0:f==='inflow'?v.net>0:f==='outflow'?v.net<0:!!repoParts(x.repo)))});const order=$('sort')?.value||'netuid';list.sort((a,b)=>{if(order==='volume')return (volumeData(b.netuid).total??-Infinity)-(volumeData(a.netuid).total??-Infinity);if(order==='inflow')return (volumeData(b.netuid).net??-Infinity)-(volumeData(a.netuid).net??-Infinity);if(order==='outflow')return (volumeData(a.netuid).net??Infinity)-(volumeData(b.netuid).net??Infinity);if(order==='emission')return (emissionFields(emissionData(b.netuid)).tao??-Infinity)-(emissionFields(emissionData(a.netuid)).tao??-Infinity);if(order==='change')return (b.change24??-Infinity)-(a.change24??-Infinity);return a.netuid-b.netuid});$('count').textContent=list.length+' / '+all.length+' subnets';$('rows').innerHTML=list.map(x=>{const p=pools.find(p=>normPool(p)===x.netuid)||{},r=reserve(p),lp=numericValue(pick(p,['price_tao','alpha_price_tao','price'])),ownerHaircut=ownerHaircutCache.get(x.netuid),v=volumeData(x.netuid),em=emissionFields(emissionData(x.netuid)),gh=repoParts(x.repo)?'<a href="'+esc(x.repo)+'" target="_blank" rel="noopener" onclick="event.stopPropagation()">GitHub ↗</a>':'<span class="muted">—</span>';return '<tr data-id="'+x.netuid+'"><td><div class="subnet-identity">'+subnetMark(x)+'<span class="subnet-identity-copy"><span class="name">SN '+x.netuid+'</span><span class="ticker">'+esc(x.name)+' · '+esc(x.symbol)+'</span></span></div></td><td>'+healthCell(x.netuid)+'</td><td>'+window.tzFormatAlphaPrice(x.price,6)+'</td><td class="'+(x.change24>0?'pos':x.change24<0?'neg':'muted')+'">'+signed(x.change24)+'%</td><td class="'+(x.change7>0?'pos':x.change7<0?'neg':'muted')+'">'+signed(x.change7)+'%</td><td class="'+(x.change30>0?'pos':x.change30<0?'neg':'muted')+'">'+signed(x.change30)+'%</td><td>'+window.tzFormatTao(v.total,2)+'</td><td class="pos">'+window.tzFormatTao(v.buy,2)+'</td><td class="neg">'+window.tzFormatTao(v.sell,2)+'</td><td class="'+(v.net>0?'pos':v.net<0?'neg':'muted')+'">'+(window.__tzCurrencyMode==='usd'&&window.__tzTaoUsd>0?window.tzFormatTao(v.net,2):signed(v.net,2))+'</td><td>'+window.tzFormatTao(em.tao,4)+'</td><td>'+ (em.share===null?'—':fmt(em.share*100,3)+'%')+'</td><td>'+window.tzFormatAlphaPrice(lp,6)+'</td><td class="muted" data-owner-haircut="'+x.netuid+'">'+(typeof ownerHaircut==='number'?fmt(ownerSellImpactPercent(p,ownerHaircut),2)+'%':ownerHaircut==='loading'?'Calcul…':'—')+'</td><td>'+(r!==null?window.tzFormatTao(r,2):'—')+'</td></tr>'}).join('')||'<tr><td colspan="15" class="muted">Aucun résultat.</td></tr>';document.querySelectorAll('tbody tr[data-id]').forEach(tr=>tr.addEventListener('click',()=>openDetail(Number(tr.dataset.id))));observeOwnerHaircuts()}
$('search').addEventListener('input',render);$('filter').addEventListener('change',render);$('sort').addEventListener('change',render);$('refresh').onclick=load;
async function loadEconomics(id){
 const box=$('econarea');if(!box)return;box.innerHTML='<div class="small">Chargement des snapshots économiques on-chain…</div>';
 try{
  const response=await fetch('/api/economics?netuid='+encodeURIComponent(id),{cache:'no-store'});
  if(!response.ok)throw new Error('Source indisponible ('+response.status+')');
  const d=await response.json();if(selected!==id)return;
  // Les champs burn/buyback ne sont affichés que lorsqu'une mesure exploitable est disponible ; les parts d'émission sont lues directement sur la blockchain.
  const card=(label,value,note='')=>'<div class="detail"><span class="klabel">'+label+'</span><strong>'+value+'</strong>'+(note?'<div class="small">'+note+'</div>':'')+'</div>';
  // Les quantités Alpha (dTAO) sont aussi valorisées en TAO au prix spot du subnet.
  // Les montants TAO sont réciproquement exprimés en équivalent Alpha lorsque le prix est disponible.
  const subnetPrice=Number((all||[]).find(x=>Number(x.netuid)===Number(id))?.price);
  const pairedMetric=(value,unit)=>{
   if(value===null||value===undefined||value===''||!Number.isFinite(Number(value)))return 'Non publié';
   const n=Number(value),primary=fmt(n,4)+unit;
   if(!(subnetPrice>0))return primary+' · équivalent indisponible';
   if(unit.includes('α'))return primary+' · ≈ '+fmt(n*subnetPrice,6)+' τ';
   if(unit.includes('τ'))return primary+' · ≈ '+fmt(n/subnetPrice,4)+' α (dTAO)';
   return primary;
  };
  const chainBurnRow=readSubnetHealth(id).burn||null;
  const chainBurn=chainBurnRow?.value||{};
  const chainMetric=(value,unit)=>pairedMetric(value,unit);
  const chainCoverage=({complete:'Complète',partial:'Partielle',stale:'Dernière mesure conservée · source actuellement indisponible',none:'Aucune donnée exploitable',unavailable:'Sources indisponibles'})[chainBurn.coverage]||'Non documentée';
  const chainVerified=chainBurnRow?.at?new Date(chainBurnRow.at).toLocaleString('fr-FR'):'Horodatage non disponible';
  const chainMissing=Array.isArray(chainBurn.missing_fields)&&chainBurn.missing_fields.length?' · Champs absents : '+chainBurn.missing_fields.join(', '):'';
  const chainFallback=chainBurn.fallback_metrics||null;
  const chainFallbackNote=chainFallback?'<div class="small" style="margin-top:7px">Mesure complémentaire non reconstruite par l’indexeur autonome : burn '+(chainFallback.alpha_burn_30d===null||chainFallback.alpha_burn_30d===undefined?'non publié':fmt(chainFallback.alpha_burn_30d,4)+' α')+' · buybacks '+(chainFallback.buybacks_30d===null||chainFallback.buybacks_30d===undefined?'non publiés':fmt(chainFallback.buybacks_30d,4)+' τ')+'. Ces chiffres ne remplacent pas les champs on-chain détaillés.</div>':'';
  const chainSource='Mesure complémentaire ; burn et buyback ne sont pas encore reconstruits par l’indexeur autonome';
  const chainBurnCards=card('Burn réseau · Alpha détruits',chainMetric(chainBurn.alpha_burn_30d,' α'),'Burn Alpha 30 jours, hors buyback owner')+
   card('Buyback owner · TAO',chainMetric(chainBurn.buybacks_30d,' τ'),'Montant TAO déclaré par le champ owner_buyback_burn')+
   card('Buyback owner · Alpha',chainMetric(chainBurn.buyback_alpha_30d,' α'),'Alpha associés au buyback owner brûlé')+
   card('Achats bruts du pool · TAO',chainMetric(chainBurn.owner_pool_buys_tao_30d,' τ'),'Achats owner dans le pool : ne signifient pas à eux seuls un burn')+
   card('Achats bruts du pool · Alpha',chainMetric(chainBurn.owner_pool_buys_alpha_30d,' α'),'Alpha achetés dans le pool, affichés séparément du burn');
  const chainBurnSection='<section style="margin-bottom:16px"><h4 style="margin:0 0 8px;color:var(--green)">Mesures complémentaires · 30 jours</h4><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px">'+chainBurnCards+'</div><div class="small" style="margin-top:7px">Couverture : '+esc(chainCoverage)+' · Dernière vérification : '+esc(chainVerified)+' · Source : '+esc(chainSource)+esc(chainMissing)+'. Une valeur à 0 est une mesure nulle ; « Non publié » signifie que le champ est absent.</div>'+chainFallbackNote+'</section>';

  const alpha=d.alphaBurn30d?(d.alphaBurn30d.value!=null?pairedMetric(d.alphaBurn30d.value,' α'):d.alphaBurn30d.display+' α · équivalent TAO non calculé'):'—',buy=d.buybacks30d?(d.buybacks30d.value!=null?pairedMetric(d.buybacks30d.value,' τ'):d.buybacks30d.display+' τ · équivalent dTAO non calculé'):'—',buyNote=d.buybacksUsd30d?d.buybacksUsd30d.display+' · agrégat tao.eco, distinct des champs on-chain détaillés ci-dessus':'Donnée non publiée',em=d.emissions30d?d.emissions30d.display+' τ':'—',coverage=d.coveragePct===null?'—':fmt(d.coveragePct,2)+'%',ownerShare=d.ownerBuybackSharePct===null?'Non publié':fmt(d.ownerBuybackSharePct,2)+'%',ownerNote=d.ownerBuyCount===null?'Part owner non publiée':d.ownerBuyCount+' opération(s) · données complémentaires';
  const revenues=(d.revenues||[]).map(x=>card('Revenu externe · '+x.status.toUpperCase(),esc(x.display),'Revenu externe déclaré')).join('');
  const oe=d.ownerEconomics||null,es=d.emissionSplit||null,ol=oe&&(oe.latest||(oe.points||[])[0]),sp=es&&(es.points||[])[0];
  const pct=v=>v===null||v===undefined||v===''?'—':Number.isFinite(Number(v))?fmt(Number(v)*100,2)+'%':'—',num=(v,suffix='')=>v===null||v===undefined||v===''?'—':Number.isFinite(Number(v))?fmt(Number(v),2)+suffix:'—';
  const ownerCards=ol?card('Cut protocole owner',pct(ol.owner_cut_share),'Part reconstruite du budget d’émission')+card('Cut owner estimé',(ol.owner_cut_alpha==null?'—':pairedMetric(ol.owner_cut_alpha,' α')+' /j'),'Montant reconstruit, pas un revenu net')+card('Émission vers UID attribué',(ol.owner_uid_alpha==null?'—':pairedMetric(ol.owner_uid_alpha,' α')+' /j'),'Mesure neuron_daily · ne prouve pas la propriété économique')+card('Part attribuée au hotkey',pct(ol.owner_attributed_share),'Part reconstruite; attribution parfois non résolue')+card('UID owner observés',String(ol.owner_uid_count??'—'),'Nombre de positions identifiées'):card('Économie owner','Non disponible','Aucune mesure enregistrée pour ce subnet');
  const ownerSection='<section style="margin-top:16px"><h4 style="margin:0 0 8px;color:var(--green)">Économie owner · L1 / L2</h4><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px">'+ownerCards+'</div><div class="small" style="margin-top:7px">'+esc(oe?.interpretation||'Données owner non disponibles ou attribution incomplète')+' · '+esc(oe?.point_count??0)+' point(s) historique(s) · '+esc(oe?.updated_at||'horodatage non communiqué')+'</div></section>';
  const splitCards=sp?card('Part owner',pct(sp.owner_share),'Reconstituée')+card('Part validateurs',pct(sp.validator_share),'Répartition mesurée / reconstruite selon la source')+card('Part mineurs',pct(sp.miner_share),'Répartition mesurée / reconstruite selon la source')+card('Mineur médian',num(es?.miner_earnings?.p50_usd_day,' $/j'),'Estimation reconstruite')+card('Top mineur',num(es?.miner_earnings?.top_usd_day,' $/j'),'Estimation reconstruite'):card('Répartition des émissions','Non disponible','Aucune mesure enregistrée pour ce subnet');
  const splitSection='<section style="margin-top:16px"><h4 style="margin:0 0 8px;color:var(--green)">Répartition des émissions</h4><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px">'+splitCards+'</div><div class="small" style="margin-top:7px">'+esc(es?.detail||'Données de répartition non disponibles')+' · '+esc(es?.point_count??0)+' point(s) sur la fenêtre demandée · '+esc(es?.updated_at||'horodatage non communiqué')+'</div></section>';
  
  const missing=(d.alphaBurn30d||d.buybacks30d||d.emissions30d)?'':'<div class="small">Aucune mesure exploitable détectée pour ce subnet. Une donnée absente ne signifie pas zéro.</div>';
  box.innerHTML=chainBurnSection+'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px">'+card('Alpha brûlé · 30 jours',alpha,'Mesure complémentaire · voir la section on-chain ci-dessus')+card('Buybacks agrégés',buy,buyNote)+card('Émissions · 30 jours',em,'Subvention réseau en TAO')+card('Couverture buybacks',coverage,'Buybacks ÷ émissions')+card('Part owner des buybacks',ownerShare,ownerNote)+revenues+'</div>'+ownerSection+splitSection+missing+'<div class="small" style="margin-top:10px">Snapshots blockchain · '+esc(d.updated||'Horodatage non communiqué')+'. Les revenus « reported » sont déclarés/publiés ; les « estimates » sont des estimations externes. La part owner est le pourcentage des buybacks signé par la coldkey owner, lorsqu’une mesure est disponible. Horodatage du classement owner : '+esc(d.ownerSourceUpdated||'non communiqué')+'.</div><div style="margin-top:10px;display:flex;gap:12px;flex-wrap:wrap"></div>';
 }catch(error){if(selected!==id)return;box.innerHTML='<div class="small">Les snapshots économiques on-chain sont temporairement indisponibles. Aucun chiffre n’est remplacé par zéro.</div><div style="margin-top:10px"></div>'}
}

const marketActivityCache=new Map();
function activityValue(obj,keys){
 const raw=deepValue(obj,keys);
 if(raw===null)return null;
 const v=raw&&typeof raw==='object'?pick(raw,['current_value','current','total','value','amount','sum','volume']):raw;
 if(v===null)return null;
 const n=Number(v);if(!Number.isFinite(n))return null;
 const key=keys.find(k=>deepValue(obj,[k])!==null)||'';
 return key.endsWith('_rao')?n/1e9:n;
}
function marketActivityFallback(id,period){
 const subnet=all.find(s=>s.netuid===id),raw=subnet?.raw||{},v=volumeData(id);
 if(period==='24h'){
  const buy=v.buy??activityValue(raw,['buy_volume_24h_tao_rao','buy_volume_24h_tao']);
  const sell=v.sell??activityValue(raw,['sell_volume_24h_tao_rao','sell_volume_24h_tao']);
  return {buy,sell,total:buy!==null&&sell!==null?buy+sell:(v.total??activityValue(raw,['volume_24h_tao_rao','volume_24h_tao'])),buys:null,sells:null,buyers:null,sellers:null,traders:null};
 }
 const suffix=period==='30d'?'30d':'7d';
 const buy=activityValue(raw,['buy_volume_'+suffix+'_tao_rao','buy_volume_'+suffix+'_tao']);
 const sell=activityValue(raw,['sell_volume_'+suffix+'_tao_rao','sell_volume_'+suffix+'_tao']);
 return {buy,sell,total:buy!==null&&sell!==null?buy+sell:activityValue(raw,['volume_'+suffix+'_tao_rao','volume_'+suffix+'_tao','volume_'+suffix]),buys:null,sells:null,buyers:null,sellers:null,traders:null};
}
async function loadMarketActivity(id,period){
 const box=$('marketactivity');if(!box)return;
 document.querySelectorAll('[data-market-period]').forEach(b=>b.classList.toggle('active',b.dataset.marketPeriod===period));
 const key=id+'|'+period,cached=marketActivityCache.get(key);
 if(cached&&Date.now()-cached.at<120000){renderMarketActivity(cached.data,period);return}
 box.innerHTML='<div class="bubble-empty">Chargement des volumes…</div>';
 const end=new Date(),days=period==='24h'?1:period==='30d'?30:7,start=new Date(end.getTime()-days*86400000);
 // L’API accepte uniquement les résolutions 1h et 1d (pas 6h).
 const resolution=period==='24h'?'1h':'1d';
 const params=new URLSearchParams({start:start.toISOString(),end:end.toISOString(),resolution});
 try{
  const raw=await get('/bittensor/subnets/'+id+'/trading-volume?'+params.toString());
  const data={
   buy:activityValue(raw,['buy_volume_tao_rao','buy_volume_rao','buy_volume_tao','tao_buy_volume','buy_volume','buy_tao','buy_amount_tao','buy_amount_rao','buy_volume_24h_tao_rao']),
   sell:activityValue(raw,['sell_volume_tao_rao','sell_volume_rao','sell_volume_tao','tao_sell_volume','sell_volume','sell_tao','sell_amount_tao','sell_amount_rao','sell_volume_24h_tao_rao']),
   total:activityValue(raw,['volume_tao_rao','total_volume_tao_rao','volume_rao','total_volume_rao','volume_tao','total_volume','volume']),
   buys:activityValue(raw,['buy_count','buy_trades_count','buys_count','number_of_buys','buy_trades','buys']),
   sells:activityValue(raw,['sell_count','sell_trades_count','sells_count','number_of_sells','sell_trades','sells']),
   buyers:activityValue(raw,['unique_buyers','unique_buyers_count','buyers_count','buyer_count','distinct_buyers']),
   sellers:activityValue(raw,['unique_sellers','unique_sellers_count','sellers_count','seller_count','distinct_sellers']),
   traders:activityValue(raw,['unique_traders','unique_traders_count','traders_count','distinct_traders'])
  };
  if(data.total===null&&data.buy!==null&&data.sell!==null)data.total=data.buy+data.sell;
  const fallback=marketActivityFallback(id,period);
  for(const field of ['buy','sell','total','buys','sells','buyers','sellers','traders'])if(data[field]===null)data[field]=fallback[field];
  marketActivityCache.set(key,{at:Date.now(),data});renderMarketActivity(data,period);
 }catch(e){
  const fallback=marketActivityFallback(id,period);
  if(fallback.buy!==null||fallback.sell!==null||fallback.total!==null){marketActivityCache.set(key,{at:Date.now(),data:fallback});renderMarketActivity(fallback,period)}
  else box.innerHTML='<div class="bubble-empty">Volume non communiqué pour cette période. Les données ne sont pas estimées ni remplacées par zéro.</div>';
 }
}
function renderMarketActivity(data,period){
 const d=data||{},buy=numericValue(d.buy),sell=numericValue(d.sell),total=numericValue(d.total)??(buy!==null&&sell!==null?buy+sell:null);
 const buys=numericValue(d.buys),sells=numericValue(d.sells),buyers=numericValue(d.buyers),sellers=numericValue(d.sellers),traders=numericValue(d.traders);
 let bars='';
 if(buy!==null&&sell!==null){
  bars=comparisonBar(buy,sell,['Achats','Ventes'],[fmt(buy,1)+' τ',fmt(sell,1)+' τ']);
 }else if(total!==null){
  const width=total>0?100:0;
  bars='<div class="comparison-bar-block"><div class="comparison-bar-labels"><span><b>Volume total</b><strong>'+fmt(total,1)+' τ</strong></span></div><div class="comparison-bar-track" role="img" aria-label="Volume total '+fmt(total,1)+' TAO"><span class="comparison-bar-buy" style="width:'+width+'%"></span></div></div>';
 }
 const cards=[];
 if(total!==null)cards.push(['Volume total',fmt(total,1)+' τ']);
 if(buys!==null)cards.push(['Nombre d’achats',fmt(buys,0)]);
 if(sells!==null)cards.push(['Nombre de ventes',fmt(sells,0)]);
 if(buyers!==null)cards.push(['Acheteurs uniques',fmt(buyers,0)]);
 if(sellers!==null)cards.push(['Vendeurs uniques',fmt(sellers,0)]);
 if(traders!==null)cards.push(['Traders uniques',fmt(traders,0)]);
 const periodLabel=period==='24h'?'24 dernières heures':period==='30d'?'30 derniers jours':'7 derniers jours';
 if(!bars&&!cards.length){$('marketactivity').innerHTML='<div class="bubble-empty">Volume non communiqué pour cette période. Les données ne sont pas estimées ni remplacées par zéro.</div>';return}
 $('marketactivity').innerHTML=(bars?'<div class="market-comparisons">'+bars+'</div>':'')+(cards.length?'<div class="market-activity-grid">'+cards.map(([k,v])=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+v+'</strong></div>').join('')+'</div>':'')+'<div class="small market-source">'+periodLabel+' · Achats et ventes séparés uniquement lorsque les deux mesures sont disponibles.</div>';
}

function comparisonBar(buy,sell,labels=['Achats','Ventes'],values=null){
 const a=numericValue(buy),b=numericValue(sell),sum=(a??0)+(b??0),valid=a!==null&&b!==null&&sum>0;
 const left=valid?a/sum*100:0,right=valid?b/sum*100:0;
 const shown=values||[a===null?'—':fmt(a,2),b===null?'—':fmt(b,2)];
 return '<div class="comparison-bar-block"><div class="comparison-bar-labels"><span><b>'+esc(labels[0])+'</b><strong>'+(valid?shown[0]:'—')+'</strong></span><span><b>'+esc(labels[1])+'</b><strong>'+(valid?shown[1]:'—')+'</strong></span></div><div class="comparison-bar-track" role="img" aria-label="'+esc(labels[0]+' '+shown[0]+' ; '+labels[1]+' '+shown[1])+'">'+(valid?'<span class="comparison-bar-buy" style="width:'+left+'%"></span><span class="comparison-bar-sell" style="width:'+right+'%"></span>':'<span class="comparison-bar-unknown"></span>')+'</div></div>';
}
function progressBar(value,label){
 const n=numericValue(value);if(n===null)return '';
 const pct=Math.max(0,Math.min(100,n>1?n:n*100));
 return '<div class="percentage-progress"><div><span>'+esc(label)+'</span><strong>'+fmt(pct,2)+'%</strong></div><div class="percentage-progress-track"><span style="width:'+pct+'%"></span></div></div>';
}

const taoswapSubnetCache=new Map(),taoswapSubnetCacheAt=new Map();
function numericValue(value){if(value===null||value===undefined||value===''||typeof value==='boolean')return null;const n=Number(value);return Number.isFinite(n)?n:null}
function firstValue(objects,keys){for(const obj of objects){const v=pick(obj,keys);if(v!==null&&v!==undefined&&v!=='')return v}return null}
function externalHttpUrl(value){
 if(value&&typeof value==='object')value=value.url||value.href||value.value;
 if(typeof value!=='string')return null;
 let raw=value.trim();if(!raw)return null;
 if(!/^https?:\/\//i.test(raw)){if(!/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}(?:[/:?#].*)?$/i.test(raw))return null;raw='https://'+raw}
 try{const u=new URL(raw);if(!['http:','https:'].includes(u.protocol))return null;return u.toString()}catch{return null}
}
function subnetSocialLinks(id,taoData){
 const x=all.find(s=>s.netuid===id),raw=x?.raw||{},identities=[taoData?.identity,taoData?.subnet_identity,raw.identity,raw.subnet_identity,raw.subnetIdentity].filter(v=>v&&typeof v==='object'),sources=[taoData||{},raw,...identities];
 const github=externalHttpUrl(firstValue(sources,['repo_url','github_repo','github_url','github']));
 let xValue=firstValue(sources,['x_url','twitter_url','twitter','x','twitter_handle','x_handle','x_id']);
 let xUrl=externalHttpUrl(xValue);
 if(!xUrl&&typeof xValue==='string'){const handle=xValue.trim().replace(/^@/,'');if(/^[A-Za-z0-9_]{1,15}$/.test(handle))xUrl='https://x.com/'+encodeURIComponent(handle)}
 const website=externalHttpUrl(firstValue(sources,['website_url','website','subnet_url','homepage','web','external_url','url']));
 const link=(label,url,detail)=>'<a class="subnet-social-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer"><b>'+label+' ↗</b><span>'+esc(detail||url.replace(/^https?:\/\//,''))+'</span></a>';
 const missing=label=>'<div class="subnet-social-link unavailable"><b>'+label+'</b><span>Non publié par les sources consultées</span></div>';
 const box=$('socialarea');if(!box)return;
 box.innerHTML='<div class="subnet-social-grid">'+(github?link('GitHub',github,'Dépôt public'):missing('GitHub'))+(xUrl?link('X',xUrl,'Compte officiel'):missing('X'))+(website?link('Site officiel',website,'Site du subnet'):missing('Site officiel'))+'</div>';
}
function emissionDailyTao(neuron,fallbackPrice=null){
 const direct=numericValue(neuron?.daily_rewards);
 if(direct!==null)return direct;
 const alpha=numericValue(neuron?.daily_rewards_alpha),price=numericValue(neuron?.token_price)??numericValue(fallbackPrice);
 return alpha!==null&&price!==null?alpha*price:null;
}
function renderTaoswapEmissionSplit(data){
 const box=$('emissionsplit');if(!box)return;
 const d=data||{},weights=d.emission_weights||{},chainWeights=d._chainEmissionWeights||null;
 // TaoSwap renvoie selon les subnets des parts en fraction (0.41) ou en pourcentage (41).
 const fraction=(v)=>{const n=numericValue(v);if(n===null||n<0)return null;const pct=n<=1?n*100:n;return pct<=100.5?Math.min(100,pct):null};
 const chainPercent=(v)=>{const n=numericValue(v);return n!==null&&n>=0&&n<=100.5?Math.min(100,n):null};
 const neurons=Array.isArray(d.neurons)?d.neurons:[];
 const tokenPrice=numericValue(d.token_price);
 const roleAmount=(role)=>{
  const stored=numericValue(d.role_amounts_tao?.[role]);
  if(stored!==null)return stored;
  let sum=0,count=0;
  for(const neuron of neurons){
   const kind=String(neuron.type||neuron.role||'').toLowerCase();
   const isOwner=neuron.is_owner===true||neuron.owner===true||kind==='owner';
   const isValidator=kind==='validator'||neuron.is_validator===true||neuron.validator_permit===true;
   const isMiner=kind==='miner'||(neuron.validator_permit===false&&neuron.is_validator!==true);
   if(role==='owner'?!isOwner:isOwner)continue;
   if(role==='validator'&&!isValidator)continue;
   if(role==='miner'&&!isMiner)continue;
   const amount=emissionDailyTao(neuron,tokenPrice);
   if(amount!==null){sum+=amount;count++}
  }
  return count?sum:null;
 };
 const ownerDailyTao=numericValue(d.owner_emission_per_day_tao??d.owner_daily_rewards_tao);
 const ownerNeuronTao=roleAmount('owner');
 const ownerAlphaDay=numericValue(d.owner_emission_per_day);
 const ownerAlphaTao=ownerAlphaDay!==null&&tokenPrice!==null?ownerAlphaDay*tokenPrice:null;
 let validatorShare=chainWeights?chainPercent(chainWeights.validator):fraction(weights.validator??d.validator_emission);
 let minerShare=chainWeights?chainPercent(chainWeights.miner):fraction(weights.miner??d.miner_emission);
 let ownerShare=chainWeights?chainPercent(chainWeights.owner):fraction(weights.owner??d.owner_emission);
 let protocolFallback=false;
 // Si TaoSwap omet une ou plusieurs parts, reconstruire d'abord la part manquante
 // à partir des deux autres. Si les trois champs sont absents, appliquer la
 // répartition protocolaire Bittensor 41/41/18, explicitement signalée.
 if(!chainWeights){
  if(ownerShare===null)ownerShare=validatorShare!==null&&minerShare!==null&&validatorShare+minerShare<=100.5?Math.max(0,100-validatorShare-minerShare):18;
  if(validatorShare===null&&minerShare!==null&&minerShare+ownerShare<=100.5)validatorShare=Math.max(0,100-minerShare-ownerShare);
  if(minerShare===null&&validatorShare!==null&&validatorShare+ownerShare<=100.5)minerShare=Math.max(0,100-validatorShare-ownerShare);
  if(validatorShare===null&&minerShare===null){validatorShare=(100-ownerShare)/2;minerShare=(100-ownerShare)/2;protocolFallback=true;}
  if(ownerShare===18&&(weights.owner===undefined&&d.owner_emission===undefined))protocolFallback=true;
 }
 // Ne jamais masquer la barre si TaoSwap renvoie des parts presentes mais incoherentes.
 // Dans ce cas, afficher explicitement la repartition protocolaire indicative 41/41/18.
 const reportedTotal=(validatorShare??0)+(minerShare??0)+(ownerShare??0);
 if(!chainWeights&&(![validatorShare,minerShare,ownerShare].every(v=>v!==null)||reportedTotal<99.5||reportedTotal>100.5)){
  validatorShare=41;minerShare=41;ownerShare=18;protocolFallback=true;
 }
 const subnetDailyTao=typeof selected==='number'?emissionFields(emissionData(selected)).tao:null;
 const ownerShareEstimate=subnetDailyTao!==null&&ownerShare!==null?subnetDailyTao*ownerShare/100:null;
 const ownerTaoDay=ownerDailyTao!==null?ownerDailyTao:(ownerNeuronTao!==null?ownerNeuronTao:(ownerAlphaTao!==null?ownerAlphaTao:ownerShareEstimate));
 const ownerAmountEstimated=ownerDailyTao===null&&ownerNeuronTao===null&&ownerAlphaTao===null&&ownerShareEstimate!==null;
 const main=[
  {key:'validator',label:'Validators',pct:validatorShare,tao:roleAmount('validator'),cls:'validator'},
  {key:'miner',label:'Miners',pct:minerShare,tao:roleAmount('miner'),cls:'miner'},
  {key:'owner',label:'Owner',pct:ownerShare,tao:ownerTaoDay,cls:'owner'}
 ];
 const chainUnallocated=chainWeights?(chainPercent(chainWeights.unallocated_percent)||0):0;
 const gamma=Array.isArray(d.gamma_emission_shares)?d.gamma_emission_shares:[];
 const gammaEntries=gamma.map((g,i)=>({key:'gamma-'+i,label:'Gamma · SN'+(g.netuid??'?'),pct:fraction(g.share),tao:numericValue(g.tao_per_day),cls:'gamma'}));
 const pctSum=main.reduce((s,e)=>s+(e.pct??0),0),pctComplete=main.every(e=>e.pct!==null),barValid=pctComplete&&(chainWeights?Math.abs(pctSum+chainUnallocated-100)<=0.5:pctSum>=99.5&&pctSum<=100.5);
 const fmtTao=v=>v===null?'—':fmt(v,6)+' τ / jour';
 const fmtPct=v=>v===null?'—':fmt(v,2)+' %';
 const segment=e=>'<span class="emission-split-segment '+e.cls+'" style="width:'+Math.max(0,Math.min(100,e.pct||0))+'%" title="'+esc(e.label)+' · '+fmtPct(e.pct)+'"></span>';
 const mainRows=main.map(e=>'<div class="emission-split-row"><span class="emission-split-name"><i class="'+e.cls+'"></i>'+esc(e.label)+'</span><strong>'+fmtPct(e.pct)+'</strong><span class="emission-split-tao">'+fmtTao(e.tao)+'</span></div>').join('')+(chainWeights&&chainUnallocated>0?'<div class="emission-split-row"><span class="emission-split-name"><i class="unallocated"></i>Non attribué</span><strong>'+fmtPct(chainUnallocated)+'</strong><span class="emission-split-tao">—</span></div>':'');
 const gammaSum=gammaEntries.reduce((s,e)=>s+(e.pct??0),0);
 const gammaRows=gammaEntries.map(e=>'<div class="emission-split-row"><span class="emission-split-name"><i class="gamma"></i>'+esc(e.label)+'</span><strong>'+fmtPct(e.pct)+'</strong><span class="emission-split-tao">'+fmtTao(e.tao)+'</span></div>').join('');
 const mainTaoKnown=main.every(e=>e.tao!==null),mainTao=mainTaoKnown?main.reduce((s,e)=>s+e.tao,0):null;
 const gammaTaoKnown=gammaEntries.length>0&&gammaEntries.every(e=>e.tao!==null),gammaTao=gammaTaoKnown?gammaEntries.reduce((s,e)=>s+e.tao,0):null;
 const notes=[];
 if(d._sourceUnavailable&&!chainWeights)notes.push('La source détaillée ne répond pas pour ce subnet. La barre affiche uniquement la répartition protocolaire indicative 41 % / 41 % / 18 % ; les montants individuels non publiés restent indisponibles.');
 if(d._sourceUnavailable&&chainWeights)notes.push('La source complémentaire TaoSwap ne répond pas. La répartition ci-dessus reste lue directement sur la blockchain.');
 if(chainWeights)notes.push('Parts lues directement dans le runtime Subtensor au bloc '+(chainWeights.block_number??d.as_of_block??'—')+', avec accord de '+(chainWeights.provider_count??2)+' nœuds. La part non attribuée est conservée séparément ; aucun pourcentage n’est artificiellement redistribué.');
 if(!pctComplete)notes.push('Répartition principale incomplète : certaines parts ne sont pas publiées.');
 if(pctComplete&&!barValid)notes.push('Les parts Owner, Validators et Miners ne totalisent pas 100 % ; la barre proportionnelle est masquée.');
 if(!mainTaoKnown)notes.push('Montants TAO/jour partiels : une ou plusieurs récompenses de rôle ne sont pas disponibles.');
 if(ownerAmountEstimated)notes.push('Montant Owner/jour estimé à partir de l’émission quotidienne du subnet et de sa part Owner ; ce n’est pas une récompense individuelle observée.');
 if(protocolFallback)notes.push('Répartition protocolaire indicative affichée (41 % validateurs / 41 % mineurs / 18 % owner), car les parts TaoSwap sont absentes ou incohérentes ; ce graphique ne représente pas une mesure individuelle vérifiée du subnet.');
 if(gammaEntries.length)notes.push('Gamma est présenté séparément : ses parts sont des allocations sur l’émission Alpha et ne sont pas ajoutées une seconde fois à la barre principale.');
 box.innerHTML='<div class="emission-split-top"><div><span class="klabel">Émission quotidienne · répartition principale</span><strong>'+(mainTao===null?'—':fmt(mainTao,6)+' τ / jour')+'</strong></div><span class="tag">Bloc '+esc(d.as_of_block??'—')+'</span></div>'+(barValid?'<div class="emission-split-bar emission-split-bar-large" role="img" aria-label="Répartition des émissions : '+main.map(e=>e.label+' '+fmtPct(e.pct)).join(', ')+(chainWeights&&chainUnallocated>0?', non attribué '+fmtPct(chainUnallocated):'')+'">'+main.map(segment).join('')+(chainWeights&&chainUnallocated>0?segment({cls:'unallocated',label:'Non attribué',pct:chainUnallocated}):'')+'</div>':'<div class="bubble-empty">Graphique principal indisponible : parts incomplètes ou incohérentes.</div>')+'<div class="emission-split-columns"><span>Acteur</span><span>Part des émissions</span><span>Montant quotidien</span></div><div class="emission-split-legend emission-split-legend-large">'+mainRows+'</div>'+(gammaEntries.length?'<div class="emission-gamma-block"><div class="emission-gamma-heading"><strong>Allocations Gamma</strong><span>'+(gammaTao===null?'—':fmt(gammaTao,6)+' τ / jour')+'</span></div>'+(gammaEntries.every(e=>e.pct!==null)&&gammaSum<=100.5?'<div class="emission-split-bar emission-split-bar-large emission-gamma-bar">'+gammaEntries.filter(e=>e.pct>0).map(segment).join('')+'</div>':'<div class="small">Barre Gamma indisponible : parts non publiées ou incohérentes.</div>')+'<div class="emission-split-columns"><span>Allocation</span><span>Part</span><span>Montant quotidien</span></div><div class="emission-split-legend emission-split-legend-large">'+gammaRows+'</div></div>':'<div class="small emission-no-gamma">Aucune allocation Gamma publiée pour ce subnet.</div>')+'<div class="small emission-split-note">'+notes.map(esc).join(' ')+'</div>';
}
async function readCentralTaoswapSubnetDetail(id){
 const endpoint='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_subnet_details';
 const query=new URLSearchParams({select:'payload,captured_at,last_attempt_at,last_success_at,last_error,source',netuid:'eq.'+id,limit:'1'});
 const response=await fetch(endpoint+'?'+query.toString(),{
  headers:{apikey:CENTRAL_SNAPSHOT_KEY,Authorization:'Bearer '+CENTRAL_SNAPSHOT_KEY,Accept:'application/json'},
  cache:'no-store',signal:AbortSignal.timeout(6000)
 });
 if(!response.ok)throw Error('Snapshot Taoswap HTTP '+response.status);
 const rows=await response.json(),row=Array.isArray(rows)?rows[0]:null;
 if(!row||!row.payload||typeof row.payload!=='object')return null;
 const capturedAt=Date.parse(row.captured_at||row.last_success_at||'');
 return {...row,capturedAt:Number.isFinite(capturedAt)?capturedAt:null};
}
async function loadTaoswapSubnet(id){
 const social=$('socialarea'),split=$('emissionsplit');
 if(social)social.innerHTML='<div class="bubble-empty">Lecture des liens GitHub, X et site officiel…</div>';
 if(split)split.innerHTML='<div class="bubble-empty">Lecture de la répartition des émissions…</div>';
 let chain=null;
 try{chain=await readChainSnapshotData()}catch(error){console.warn('Direct subnet chain snapshot unavailable',error)}
 const enrich=(source)=>{
  const data={...(source||{})},dynamic=chain?.dynamic.get(id),emission=chain?.emissions.get(id);
  if(dynamic){
   const p=dynamic.payload||{},identity=p.subnet_identity||{};
   data._chainDynamicInfo={...p,block_number:dynamic.block_number,captured_at:dynamic.captured_at,provider_count:dynamic.provider_count};
   data.owner_hotkey=p.owner_hotkey||data.owner_hotkey;
   data.owner_coldkey=p.owner_coldkey||data.owner_coldkey;
   data.name=identity.subnet_name||p.subnet_name||data.name;
   data.github_repo=identity.github_repo||data.github_repo;
   data.subnet_url=identity.subnet_url||data.subnet_url;
   data.discord=identity.discord||data.discord;
   const xMatch=String(identity.additional||'').match(/(?:^|\s)X:\s*(https?:\/\/[^\s|]+)/i);if(xMatch)data.x_url=xMatch[1];
   data.description=identity.description||data.description;
   data.logo_url=identity.logo_url||data.logo_url;
   data.additional=identity.additional||data.additional;
  }
  if(emission){
   const p=emission.payload||{},shares=p.shares_percent||{};
   data.emission_weights={...(data.emission_weights||{}),burn:shares.burn,recycle:shares.recycle,owner:shares.owner,validator:shares.validator,miner:shares.miner};
   data._chainEmissionWeights={...shares,unallocated_percent:p.unallocated_percent,reported_total_percent:p.reported_total_percent,provider_count:emission.provider_count,block_number:emission.block_number,block_hash:emission.block_hash};
   data.as_of_block=emission.block_number;
  }
  return data;
 };
 const render=(data)=>{
  taoswapSubnetCache.set(id,data);taoswapSubnetCacheAt.set(id,Date.now());
  if(selected!==id)return;
  subnetSocialLinks(id,data);renderTaoswapEmissionSplit(data);
  if(social&&data._snapshotCapturedAt){
   const age=Math.max(0,Date.now()-Number(data._snapshotCapturedAt));
   const ageLabel=age<3600000?Math.max(1,Math.round(age/60000))+' min':Math.round(age/3600000)+' h';
   const note='Snapshot central Taoswap · '+ageLabel+(data._snapshotLastError?' · dernière actualisation en échec':'');
   social.insertAdjacentHTML('beforeend','<div class="small" style="margin-top:8px">'+esc(note)+'</div>');
  }else if(social&&data._snapshotFallback){
   social.insertAdjacentHTML('beforeend','<div class="small" style="margin-top:8px">Repli temporaire du fournisseur · date du dernier relevé non confirmée.</div>');
  }
 };
 if(taoswapSubnetCache.has(id)&&Date.now()-(taoswapSubnetCacheAt.get(id)||0)<300000){
  const cached=enrich(taoswapSubnetCache.get(id));render(cached);return cached;
 }
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  let central=null;
  try{central=await readCentralTaoswapSubnetDetail(id)}catch(error){console.warn('Snapshot central Taoswap indisponible',error)}
  if(central?.payload){
   const data=enrich({...central.payload,_snapshotCapturedAt:central.capturedAt,_snapshotLastError:central.last_error,_snapshotSource:central.source});
   render(data);return data;
  }
  const route='taoswap/v2/subnets/'+encodeURIComponent(id)+'/?omit=conviction,hyperparameters';
  const response=await fetch('/api/data?path='+encodeURIComponent(route),{headers:{Accept:'application/json'},cache:'no-store',signal:controller.signal});
  if(!response.ok)throw new Error('TaoSwap HTTP '+response.status);
  const payload=await response.json(),raw=payload.data&&typeof payload.data==='object'?payload.data:payload;
  if(!raw||typeof raw!=='object')throw new Error('Réponse TaoSwap invalide');
  const ageHeaderRaw=response.headers.get('age'),ageHeader=ageHeaderRaw===null?NaN:Number(ageHeaderRaw),dateHeader=Date.parse(response.headers.get('date')||'');
  const responseAgeMs=Number.isFinite(ageHeader)&&ageHeader>=0?ageHeader*1000:Number.isFinite(dateHeader)?Math.max(0,Date.now()-dateHeader):NaN;
  const data=enrich({...raw,_snapshotFallback:true,_snapshotCapturedAt:Number.isFinite(responseAgeMs)?Date.now()-responseAgeMs:null});render(data);
  const x=all.find(s=>s.netuid===id),p=pools.find(p=>normPool(p)===id)||{},r=reserve(p),lp=Number(pick(p,['price_tao','alpha_price_tao','price'])),hc=Number.isFinite(lp)&&x?.price>0?(lp/x.price-1)*100:null,em=emissionFields(emissionData(id));
  $('flowgrid').innerHTML='<div class="detail"><span class="klabel">Émission TAO</span><strong>'+fmt(em.tao,5)+'</strong></div><div class="detail"><span class="klabel">Part émission réseau</span><strong>'+(em.share===null?'—':fmt(em.share*100,3)+'%')+'</strong></div>'+(em.share===null?'':progressBar(em.share,'Part émission réseau'))+progressBar(firstValue([data],['miner_burn','miner_burn_percent','miner_burn_percentage']),'Miner burn')+progressBar(firstValue([data],['root_proportion','root_emission_proportion','root_percentage']),'Root proportion');
  return data;
 }catch(error){
  const chainOnly=enrich({_sourceUnavailable:true});
  if(chainOnly._chainEmissionWeights||chainOnly._chainDynamicInfo){
   render(chainOnly);
   if(selected===id&&social)social.innerHTML+='<div class="small">Les informations complémentaires du fournisseur sont indisponibles ; les données d’identité et d’émissions on-chain restent affichées.</div>';
   return chainOnly;
  }
  if(selected===id){subnetSocialLinks(id,{});if(social)social.innerHTML+='<div class="small">Complément indisponible : '+esc(error.message)+'. Les liens issus des métadonnées publiques restent affichés.</div>';if(split)renderTaoswapEmissionSplit({_sourceUnavailable:true})}
  return null;
 }finally{clearTimeout(timer)}
}

async function openDetail(id){id=Number(id);if(!Number.isInteger(id)||id<0)return;selected=id;window.__tzSelectedSubnet=id;const detailRequestId=(window.__tzDetailRequestId||0)+1;window.__tzDetailRequestId=detailRequestId;const x=all.find(s=>Number(s.netuid)===id);if(!x){const modal=$('modal');if(modal){modal.classList.add('open');$('detailtitle').textContent='SN '+id;$('detaildesc').textContent='Données du subnet momentanément indisponibles';$('detailgrid').innerHTML='<div class="notice">Ce subnet ne figure pas dans le dernier relevé. Actualisez les données puis réessayez.</div>';}return}const p=pools.find(p=>normPool(p)===id)||{},r=reserve(p),lp=Number(pick(p,['price_tao','alpha_price_tao','price'])),hc=Number.isFinite(lp)&&x.price>0?(lp/x.price-1)*100:null,v=volumeData(id),em=emissionFields(emissionData(id));$('modal').classList.add('open');$('detailtitle').textContent='SN '+id+' · '+x.name;window.dispatchEvent(new Event('tz-subnet-selected'));setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadSubnetHealth(id)},100);setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadMarketActivity(id,'24h')},220);if($('socialarea'))$('socialarea').innerHTML='<div class="bubble-empty">Chargement des liens publics…</div>';if($('emissionsplit'))$('emissionsplit').innerHTML='<div class="bubble-empty">Chargement de la répartition…</div>';setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadTaoswapSubnet(id)},350);$('detaildesc').textContent='Symbole '+x.symbol+' · Prix Alpha '+window.tzFormatAlphaPrice(x.price,6);if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><div><strong>GitHub</strong><div class="small">Chargement…</div></div></div>';if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML='<div class="detail"><span class="klabel">Commits · 7 jours</span><strong>…</strong></div><div class="detail"><span class="klabel">Commits · 30 jours</span><strong>…</strong></div><div class="detail"><span class="klabel">Big Commit (5 derniers)</span><strong>…</strong></div><div class="detail"><span class="klabel">Avg Lines (5 derniers)</span><strong>…</strong></div><div class="detail"><span class="klabel">Lines / Day (5 derniers)</span><strong>…</strong></div>';$('flowgrid').innerHTML='<div class="detail"><span class="klabel">Émission TAO</span><strong>'+fmt(em.tao,5)+'</strong></div><div class="detail"><span class="klabel">Part émission</span><strong>'+(em.share===null?'—':fmt(em.share*100,3)+'%')+'</strong></div>';$('econarea').innerHTML='<div class="small">Chargement des données économiques publiques…</div>';setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadEconomics(id)},480);$('detailgrid').innerHTML='<div class="detail"><span class="klabel">Prix Alpha</span><strong>'+fmt(x.price,6)+' τ</strong></div><div class="detail"><span class="klabel">Variation 24h</span><strong>'+signed(x.change24)+'%</strong></div><div class="detail"><span class="klabel">Liq. Price</span><strong>'+fmt(lp,6)+' τ</strong></div><div class="detail"><span class="klabel">Réserve TAO</span><strong>'+(r===null?'—':window.tzFormatTao(r,2))+'</strong></div><div class="detail"><span class="klabel">Haircut indicatif</span><strong>'+(hc===null?'—':fmt(hc,2)+'%')+'</strong></div><div class="detail"><span class="klabel">Variation 7j / 30j</span><strong>'+signed(x.change7)+'% / '+signed(x.change30)+'%</strong></div>';void (async()=>{if(x.repo){
 const gh=readSubnetHealth(id).github?.value||{};
 try{
  let stats={d7:numericValue(gh.commits_7d),d30:numericValue(gh.commits_30d)};
  if(stats.d7===null||stats.d30===null)stats=await commitWindowStats(x.repo);
  let detailStats=null;try{detailStats=await commitStats(x.repo)}catch(_){}
  if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML='<div class="detail"><span class="klabel">Commits · 7 jours</span><strong>'+fmt(stats.d7,0)+'</strong></div><div class="detail"><span class="klabel">Commits · 30 jours</span><strong>'+fmt(stats.d30,0)+'</strong></div><div class="detail"><span class="klabel">Big Commit (5 derniers)</span><strong>'+(detailStats?fmt(detailStats.big,0)+' lignes':'—')+'</strong></div><div class="detail"><span class="klabel">Avg Lines (5 derniers)</span><strong>'+(detailStats?fmt(detailStats.avg,0)+' lignes':'—')+'</strong></div><div class="detail"><span class="klabel">Lines / Day (5 derniers)</span><strong>'+(detailStats?fmt(detailStats.perDay,0):'—')+'</strong></div>';
 }catch(error){
  if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML='<div class="detail"><span class="klabel">Activité GitHub</span><strong>Indisponible</strong><div class="small">'+esc(error.message||'Erreur de lecture')+'</div></div>';
 }
 const g=await ghRepo(x.repo);
 if(g&&!g.error){if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><div><a href="'+esc(g.url)+'" target="_blank" rel="noopener">'+esc(g.full)+'</a><div class="small">'+esc(g.description||'Dépôt GitHub')+' · '+(g.stars||0)+' stars · '+(g.forks||0)+' forks · '+esc(g.language||'langage non précisé')+'</div></div></div>'}
 else{if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><strong>Dépôt GitHub non vérifié</strong><div class="small">'+esc(g?.error||'Métadonnées indisponibles')+'</div></div>'}
}else{if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><strong>Aucun dépôt GitHub associé dans la source.</strong></div>';if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML='<div class="detail"><span class="klabel">Analyse GitHub</span><strong>Non disponible</strong></div>'}})().catch(error=>console.warn('Chargement GitHub du subnet interrompu',error));setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)void Promise.allSettled([loadChainDetail(id)])},650);}

let chainCache={},chainState={},chainCacheAt={};
const shortAddr=v=>v?String(v).slice(0,8)+'…'+String(v).slice(-6):'—';
const tmcMemory=new Map(),tmcMeta=new Map();
async function tmcGet(path,ttl=300000){
  const key=path,now=Date.now(),cached=tmcMemory.get(key);
  if(cached&&now-cached.at<ttl){tmcMeta.set(key,{...(cached.meta||{}),servedFromMemory:true});return cached.data}
  try{
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
    const response=await fetch('/api/data?path='+encodeURIComponent('taomarketcap'+path),{headers:{accept:'application/json'},signal:controller.signal,cache:'no-store'});
    clearTimeout(timer);
    if(!response.ok)throw new Error('TaoMarketCap proxy '+response.status);
    const ageHeaderRaw=response.headers.get('age'),ageHeader=ageHeaderRaw===null?NaN:Number(ageHeaderRaw),dateHeader=Date.parse(response.headers.get('date')||'');
    const ageMs=Number.isFinite(ageHeader)&&ageHeader>=0?ageHeader*1000:Number.isFinite(dateHeader)?Math.max(0,Date.now()-dateHeader):0;
    const meta={ageMs,cacheStatus:(response.headers.get('x-vercel-cache')||'').toUpperCase(),fetchedAt:Date.now(),fallback:false};
    const data=await response.json();tmcMemory.set(key,{data,at:now,meta});tmcMeta.set(key,meta);return data;
  }catch(error){
    if(cached){const meta={...(cached.meta||{}),fallback:true,error:String(error.message||error),fetchedAt:cached.meta?.fetchedAt||cached.at};tmcMeta.set(key,meta);return cached.data}
    throw error
  }
}
function chainRows(obj,keys){
  if(!obj)return [];
  const sources=[obj,obj.data,obj._embedded,obj.data?._embedded];
  for(const source of sources){if(!source)continue;for(const k of [...keys,'results']){if(Array.isArray(source[k]))return source[k]}}
  for(const source of sources){if(source)for(const v of Object.values(source)){if(Array.isArray(v))return v}}
  if(Array.isArray(obj.data))return obj.data;
  return [];
}

let ownerNetworkRows=[],ownerNetworkFilter='all';
async function loadOwnerNetwork(force=false){
 const box=$('owner-network-content'),count=$('owner-network-count');if(!box)return;
 box.innerHTML='<div class="notice">Lecture des coldkeys owners vérifiées…</div>';
 const byOwner=new Map(),add=(owner,netuid,name,symbol)=>{const key=String(owner||'').trim(),id=Number(netuid);if(!key||!Number.isInteger(id)||id<0)return;const item={netuid:id,name:String(name||all.find(x=>x.netuid===id)?.name||('Subnet '+id)),symbol:String(symbol||'α')};if(!byOwner.has(key))byOwner.set(key,[]);if(!byOwner.get(key).some(x=>x.netuid===id))byOwner.get(key).push(item)};
 let tmcCount=0,healthCount=0,tmcError=null;
 try{const raw=await tmcGet('/subnets/table/',force?0:900000),rows=Array.isArray(raw)?raw:chainRows(raw,['subnets','items']);for(const r of rows){const owner=r.subnet_owner||r.owner||r.owner_coldkey,netuid=r.subnet??r.netuid??r.id;if(owner&&netuid!==undefined){add(owner,netuid,r.name||r.subnet_name,r.symbol||r.token_symbol);tmcCount++}}}catch(e){tmcError=e.message}
 try{let healthItems=[...sharedHealth.entries()];if(!healthItems.length){const response=await fetch('/api/health',{headers:{accept:'application/json'},cache:'no-store'});if(response.ok){const payload=await response.json(),next=new Map(),statusMap={red:'bad',yellow:'warn',green:'good',unknown:'unknown'};for(const row of payload.data||[]){const id=Number(row.netuid);if(!Number.isInteger(id))continue;const items=next.get(id)||{};items[row.indicator]={status:statusMap[row.status]||'unknown',detail:row.value?.detail||'',at:Date.parse(row.verified_at||row.updated_at||row.observed_at||'')||Date.now(),source:row.source||'',value:row.value||null};next.set(id,items)}sharedHealth.clear();for(const [id,items] of next)sharedHealth.set(id,items);healthItems=[...next.entries()]}}for(const [id,items] of healthItems){const owner=items.owner?.value?.owner_coldkey;if(owner){add(owner,id,all.find(x=>x.netuid===Number(id))?.name);healthCount++}}}catch(e){}
 ownerNetworkRows=[...byOwner.entries()].map(([owner,subnets])=>({owner,subnets:subnets.sort((a,b)=>a.netuid-b.netuid)})).sort((a,b)=>b.subnets.length-a.subnets.length||a.owner.localeCompare(b.owner));
 if(!ownerNetworkRows.length){count.textContent='Aucune donnée';box.innerHTML='<div class="chain-empty">Aucune coldkey owner vérifiée disponible pour le moment. Les fiches subnet restent consultables.</div>';return}
 renderOwnerNetwork();const sourceNote=document.querySelector('.owner-network-note');if(sourceNote)sourceNote.textContent='Sources : TaoMarketCap ('+tmcCount+' lignes) et registre santé TaoZoom ('+healthCount+' coldkeys owner). Les adresses sont regroupées par coldkey publiée ; le nombre de subnets ne mesure ni les achats, ni les ventes, ni le revenu de l’owner.'+(tmcError?' Registre TaoMarketCap indisponible : '+tmcError+'.':'');
}function renderOwnerNetwork(){const box=$('owner-network-content'),count=$('owner-network-count');if(!box)return;const q=($('owner-network-search')?.value||'').toLowerCase();const rows=ownerNetworkRows.filter(x=>(ownerNetworkFilter!=='multi'||x.subnets.length>1)&&((x.owner+' '+x.subnets.map(s=>s.netuid+' '+s.name+' '+s.symbol).join(' ')).toLowerCase().includes(q)));const multi=ownerNetworkRows.filter(x=>x.subnets.length>1).length;count.textContent=ownerNetworkRows.length+' owners · '+multi+' multi-subnets';if(!rows.length){box.innerHTML='<div class="chain-empty">Aucun owner ne correspond à ce filtre. Les adresses non publiées ne sont pas incluses.</div>';return}box.innerHTML='<table><thead><tr><th>Coldkey owner</th><th>Subnets rattachés</th><th>Nombre</th><th>Activité</th></tr></thead><tbody>'+rows.map(x=>{const idx=ownerNetworkRows.indexOf(x);return '<tr><td><code title="'+esc(x.owner)+'">'+esc(x.owner.slice(0,10)+'…'+x.owner.slice(-8))+'</code></td><td><div class="owner-network-subnets">'+x.subnets.map(s=>'<span>SN'+s.netuid+' · '+esc(s.name)+'</span>').join('')+'</div></td><td class="owner-network-count">'+x.subnets.length+'</td><td><button class="btn" data-owner-activity="'+idx+'">Voir les mouvements</button></td></tr>'}).join('')+'</tbody></table>'}function initOwnerNetwork(){const refresh=$('owner-network-refresh'),search=$('owner-network-search');if(refresh)refresh.onclick=()=>loadOwnerNetwork(true);if(search)search.oninput=renderOwnerNetwork;const box=$('owner-network-content');if(box)box.addEventListener('click',e=>{const b=e.target.closest('[data-owner-activity]');if(b)loadNetworkOwnerActivity(Number(b.dataset.ownerActivity),'30d')});document.querySelectorAll('[data-owner-network-filter]').forEach(b=>b.onclick=()=>{ownerNetworkFilter=b.dataset.ownerNetworkFilter;document.querySelectorAll('[data-owner-network-filter]').forEach(x=>x.classList.toggle('active',x===b));renderOwnerNetwork()});loadOwnerNetwork()}

const ownerNetworkActivityCache=new Map();let ownerNetworkActivityPeriod='30d';

let ownerRankingPeriod='1d';
const ownerGlobalRankingCache=new Map();
let ownerGlobalRankingBusy=false;
let ownerGlobalEventFilter='all',ownerGlobalEventSearch='';
function ownerRankingDates(period){
 const today=new Date().toISOString().slice(0,10),end=new Date(today+'T00:00:00Z'),days=period==='1d'?1:period==='7d'?7:30,start=new Date(end.getTime()-days*86400000);
 return {from:start.toISOString().slice(0,10),to:today,days};
}
function renderOwnerRanking(period=ownerRankingPeriod){
 ownerRankingPeriod=period;document.querySelectorAll('[data-owner-rank-period]').forEach(b=>b.classList.toggle('active',b.dataset.ownerRankPeriod===period));
 const target=$('owner-ranking-content'),status=$('owner-ranking-status');if(!target)return;const data=ownerGlobalRankingCache.get(period);
 if(!data){target.innerHTML='<div class="bubble-empty">Aucun scan disponible pour cette période. Cliquez sur « Scanner le réseau ».</div>';if(status&&!ownerGlobalRankingBusy)status.textContent='Période sélectionnée : '+(period==='1d'?'dernier jour UTC complet':period==='7d'?'7 derniers jours UTC complets':'30 derniers jours UTC complets')+'.';return}
 const complete=data.entries.filter(x=>!x.truncated&&!x.unknown),positives=complete.filter(x=>x.accumulation>0).sort((a,b)=>b.accumulation-a.accumulation),negatives=complete.filter(x=>x.distribution>0).sort((a,b)=>b.distribution-a.distribution);
 const row=(x,i,positive)=>{const n=positive?x.topNetuid:x.topDistNetuid,name=positive?x.topName:x.topDistName;return '<div class="owner-ranking-row"><span>#'+(i+1)+'</span><div><code title="'+esc(x.owner.owner)+'">'+esc(x.owner.owner.slice(0,9)+'…'+x.owner.owner.slice(-6))+'</code><div class="owner-activity-status">'+x.owner.subnets.length+' subnet(s) détenu(s) · '+x.tradedSubnets+' subnet(s) tradé(s) · '+x.count+' opérations · '+esc(n===null?'':'SN'+n+' '+name)+'</div></div><strong class="'+(positive?'pos':'neg')+'">'+fmt(positive?x.accumulation:x.distribution,3)+' τ</strong></div>'};
 const box=(title,arr,positive)=>'<div class="owner-ranking-box"><h4>'+title+'</h4>'+(arr.length?arr.slice(0,5).map((x,i)=>row(x,i,positive)).join(''):'<div class="bubble-empty">Aucun flux net confirmé sur la période.</div>')+'</div>';
 const label=data.period==='1d'?'dernier jour UTC complet':data.period==='7d'?'7 jours UTC complets':'30 jours UTC complets';
 const ev=(data.events||[]).filter(e=>(ownerGlobalEventFilter==='all'||e.side===ownerGlobalEventFilter)&&((e.owner+' SN'+e.netuid+' '+e.name+' '+(e.counterparty||'')).toLowerCase().includes(ownerGlobalEventSearch)));const totalBuy=ev.filter(e=>e.side==='buy'||e.side==='stake').reduce((s,e)=>s+(e.tao||e.alphaTao||0),0),totalSell=ev.filter(e=>e.side==='sell'||e.side==='unstake').reduce((s,e)=>s+(e.tao||e.alphaTao||0),0),activeOwners=new Set(ev.map(e=>e.owner)).size,activeSubnets=new Set(ev.map(e=>e.netuid)).size,transferCount=ev.filter(e=>e.side==='transfer').length,stakeCount=ev.filter(e=>e.side==='stake'||e.side==='unstake').length;const flowVolume=e=>Number(e.tao??e.alphaTao??0)||0,transferEvents=ev.filter(e=>e.side==='transfer'),stakeEvents=ev.filter(e=>e.side==='stake'||e.side==='unstake'),transferVolume=transferEvents.reduce((s,e)=>s+flowVolume(e),0),stakeVolume=stakeEvents.reduce((s,e)=>s+flowVolume(e),0);const summary='<div class="owner-global-stats"><div class="owner-activity-stat"><span>Achats cumulés</span><strong>'+fmt(totalBuy,3)+' τ</strong></div><div class="owner-activity-stat"><span>Ventes cumulées</span><strong>'+fmt(totalSell,3)+' τ</strong></div><div class="owner-activity-stat"><span>Solde achats − ventes</span><strong class="'+(totalBuy-totalSell>=0?'pos':'neg')+'">'+(totalBuy-totalSell>=0?'+':'')+fmt(totalBuy-totalSell,3)+' τ</strong></div><div class="owner-activity-stat"><span>Transferts · volume TAO équiv.</span><strong>'+transferEvents.length+' · '+fmt(transferVolume,3)+' τ</strong></div><div class="owner-activity-stat"><span>Stake / Unstake · volume TAO équiv.</span><strong>'+stakeEvents.length+' · '+fmt(stakeVolume,3)+' τ</strong></div><div class="owner-activity-stat"><span>Owners / subnets actifs</span><strong>'+activeOwners+' / '+activeSubnets+'</strong></div></div>';const magnitude=e=>Math.max(0,Number(e.tao||e.alphaTao||0));const max=Math.max(1,...ev.map(magnitude));const bubbles=ev.slice(0,100).map(e=>{const size=36+Math.round(34*Math.sqrt(magnitude(e)/max)),label=({buy:'ACHAT',sell:'VENTE',transfer:'TRANSFERT',stake:'STAKE',unstake:'UNSTAKE'})[e.side]||String(e.side).toUpperCase(),amount=e.tao!==null&&e.tao!==undefined?fmt(e.tao,4)+' τ':e.alpha!==null&&e.alpha!==undefined?fmt(e.alpha,3)+' α'+(e.alphaTao!==null&&e.alphaTao!==undefined?' · '+fmt(e.alphaTao,4)+' τ eq.':''):'Montant non publié';return '<div class="owner-bubble '+(e.side==='buy'?'buy':e.side==='sell'?'sell':'')+'" style="min-height:'+size+'px"><div class="bubble-type">'+label+' · SN'+e.netuid+'</div><strong>'+amount+'</strong><div class="bubble-meta">'+esc(e.name)+'<br><code>'+esc(e.owner.slice(0,8)+'…'+e.owner.slice(-6))+'</code>'+(e.counterparty?'<br>Vers : '+esc(e.counterparty.slice(0,10))+'…':'')+'<br>'+e.time.toLocaleString('fr-FR')+(e.tx?'<br>'+esc(String(e.tx).slice(0,20)):'')+'</div></div>'}).join('');
 target.innerHTML=box('ACCUMULATION · nets positifs par subnet',positives,true)+box('DISTRIBUTION · nets négatifs par subnet',negatives,false)+'<div class="owner-global-flow"><div class="owner-activity-head"><strong>FLUX GLOBAL DES OWNERS · '+(data.eventsTotal||0)+' opérations datées</strong><span class="owner-activity-status">'+ev.length+' événements après filtre · '+(data.eventsTotal>5000?'5 000 événements maximum conservés':'historique disponible')+' · '+(data.movementRows||0)+' mouvements on-chain</span></div><div class="owner-global-tools"><input id="owner-global-search" placeholder="Rechercher une coldkey ou un subnet…" value="'+esc(ownerGlobalEventSearch)+'"><select id="owner-global-filter"><option value="all" '+(ownerGlobalEventFilter==='all'?'selected':'')+'>Tous les mouvements</option><option value="buy" '+(ownerGlobalEventFilter==='buy'?'selected':'')+'>Achats uniquement</option><option value="sell" '+(ownerGlobalEventFilter==='sell'?'selected':'')+'>Ventes uniquement</option><option value="transfer" '+(ownerGlobalEventFilter==='transfer'?'selected':'')+'>Transferts</option><option value="stake" '+(ownerGlobalEventFilter==='stake'?'selected':'')+'>Stakes</option><option value="unstake" '+(ownerGlobalEventFilter==='unstake'?'selected':'')+'>Unstakes</option></select></div>'+summary+'<div class="owner-bubbles">'+(bubbles||'<div class="bubble-empty">Aucune transaction datée correspondant aux filtres.</div>')+'</div><div class="owner-ranking-foot">Achats/ventes issus de TAOSwap + transferts coldkey et mouvements stake/unstake issus du flux canonique TAO Public API, uniquement pour les subnets détenus et publiés. Les événements sont attribués à l’owner lorsque la coldkey source correspond exactement. Alpha reste affiché en Alpha avec son équivalent TAO lorsqu’il est calculable. Jusqu’à 100 pastilles visibles ; filtre par coldkey/subnet/type. La couverture dépend des subnets publiés et des réponses indexées. Maximum 10 subnets consultés par owner ; les échecs de lecture sont comptés et les transferts entrants ne sont pas attribués à un owner source.</div></div><div class="owner-ranking-foot">'+data.ok+'/'+data.total+' owners lus · '+data.partial+' historiques partiels exclus · '+data.failed+' échecs · '+data.withActivity+' owners avec activité. Période : '+label+' ('+data.from+' → '+data.to+' exclus). Classement = flux nets séparés par subnet. Les historiques tronqués ou aux montants incomplets sont exclus. Achats de paniers séparés non inclus.</div>';
 const search=$('owner-global-search'),filter=$('owner-global-filter');if(search)search.oninput=()=>{ownerGlobalEventSearch=search.value;renderOwnerRanking(period)};if(filter)filter.onchange=()=>{ownerGlobalEventFilter=filter.value;renderOwnerRanking(period)};
 if(status)status.textContent='Scan terminé · '+data.ok+'/'+data.total+' owners analysés · '+data.from+' → '+data.to+' UTC.';
}
async function scanOwnerNetwork(period=ownerRankingPeriod){
 if(ownerGlobalRankingBusy)return;
 if(!ownerNetworkRows.length){const s=$('owner-ranking-status');if(s)s.textContent='Registre des owners en cours de chargement…';return}
 const dates=ownerRankingDates(period),cached=ownerGlobalRankingCache.get(period);if(cached&&Date.now()-cached.at<120000){renderOwnerRanking(period);return}
 ownerGlobalRankingBusy=true;const button=$('owner-ranking-scan'),status=$('owner-ranking-status'),target=$('owner-ranking-content');if(button){button.disabled=true;button.textContent='Scan en cours…'}
 const owners=ownerNetworkRows.slice(),entries=[],errors=[],globalEvents=[];let cursor=0,done=0,ok=0,partial=0,failed=0,withActivity=0;
 const startIso=dates.from+'T00:00:00.000Z',endIso=new Date(new Date(dates.to+'T00:00:00.000Z').getTime()-1).toISOString();
 if(status)status.textContent='Analyse on-chain de 0/'+owners.length+' owners · stakes, unstakes et transferts…';if(target)target.innerHTML='<div class="bubble-empty">Scan on-chain du réseau en cours. Gardez cette page ouverte…</div>';
 async function worker(){while(cursor<owners.length){const owner=owners[cursor++];let movementErrors=0,movementRows=0,movementPages=0,movementHasMore=0,unknown=0,count=0,buyCount=0,sellCount=0;const bySubnet=new Map(),ownedSubnets=owner.subnets.slice(0,10);let subCursor=0;
  async function subnetWorker(){while(subCursor<ownedSubnets.length){const subnet=ownedSubnets[subCursor++];try{
   const base=new URLSearchParams({wallet:owner.owner,start:startIso,end:endIso,limit:'100'});let pageCursor=null,pages=0;
   do{
    const params=new URLSearchParams(base);if(pageCursor)params.set('cursor',pageCursor);
    const raw=await get('/bittensor/subnets/'+subnet.netuid+'/trades?'+params.toString());
    const rows=chainRows(raw,['trades','events','items']);movementPages++;pages++;
    for(const e of rows){
     const wallet=chainVal(e,['wallet','coldkey','source_coldkey']);if(!wallet||String(wallet).toLowerCase()!==owner.owner.toLowerCase())continue;
     let side=String(chainVal(e,['action','type','direction','event_type'])||'').toLowerCase().replace(/[ -]/g,'_');
     if(side.includes('stakeadded')||side==='stake_added'||side==='stake_add')side='stake';
     if(side.includes('stakeremoved')||side==='stake_removed'||side==='stake_remove')side='unstake';
     if(!['stake','unstake','transfer'].includes(side))continue;
     const amounts=ownerActivityAmounts(e),alpha=amounts.alpha,spot=Number((all||[]).find(x=>Number(x.netuid)===Number(subnet.netuid))?.price);
     const alphaTao=alpha!==null&&Number.isFinite(spot)&&spot>0?alpha*spot:null,tao=amounts.tao??alphaTao;
     if(tao===null&&alpha===null){unknown++;continue}
     const time=chartDate(chainVal(e,['timestamp','time','created_at','block_timestamp']));if(!time)continue;
     let bucket=bySubnet.get(Number(subnet.netuid));if(!bucket){bucket={buy:0,sell:0,count:0};bySubnet.set(Number(subnet.netuid),bucket)}
     if(side==='stake'){if(tao!==null)bucket.buy+=tao;buyCount++}else if(side==='unstake'){if(tao!==null)bucket.sell+=tao;sellCount++}
     bucket.count++;count++;movementRows++;
     const counterparty=chainVal(e,['counterparty','counterparty_coldkey','destination_coldkey','to_coldkey']);
     globalEvents.push({owner:owner.owner,netuid:Number(subnet.netuid),name:subnet.name||('Subnet '+subnet.netuid),side,tao,alpha,alphaTao,time,tx:chainVal(e,['hash','extrinsic_hash','extrinsic_id','extrinsic','event_id','block_number']),counterparty:counterparty?String(counterparty):null});
    }
    const href=raw?._links?.next?.href||raw?._links?.next;
    const match=typeof href==='string'?href.match(/[?&]cursor=([^&]+)/):null;
    pageCursor=match?decodeURIComponent(match[1]):(raw?.meta?.page?.next_cursor||raw?.pagination?.next_cursor||null);
   }while(pageCursor&&pages<3);
   if(pageCursor)movementHasMore++;
  }catch(e){movementErrors++}}}
  await Promise.all(Array.from({length:Math.min(2,ownedSubnets.length)},()=>subnetWorker()));
  let accumulation=0,distribution=0,topNetuid=null,topRao=0,topName='',topDistNetuid=null,topDistRao=0,topDistName='';
  for(const [netuid,v] of bySubnet){const net=v.buy-v.sell,name=all.find(x=>Number(x.netuid)===netuid)?.name||owner.subnets.find(x=>x.netuid===netuid)?.name||('Sous-réseau '+netuid);if(net>0){accumulation+=net;if(net>topRao){topRao=net;topNetuid=netuid;topName=name}}else if(net<0){distribution+=-net;if(-net>topDistRao){topDistRao=-net;topDistNetuid=netuid;topDistName=name}}}
  const truncated=movementHasMore>0,entry={owner,accumulation,distribution,buy:accumulation,sell:distribution,count,buyCount,sellCount,tradedSubnets:bySubnet.size,topNetuid,topName,topDistNetuid,topDistName,truncated,unknown,movementErrors,movementRows,movementPages,movementHasMore};entries.push(entry);
  if(truncated||unknown||movementErrors)partial++;else{ok++;if(count)withActivity++}
  done++;if(status)status.textContent='Analyse de '+done+'/'+owners.length+' owners · '+ok+' complets · '+partial+' partiels · '+failed+' erreurs…';
 }}
 await Promise.all(Array.from({length:Math.min(2,owners.length)},()=>worker()));
 const data={at:Date.now(),period,from:dates.from,to:dates.to,total:owners.length,ok,partial,failed,withActivity,entries,events:globalEvents.sort((a,b)=>b.time-a.time).slice(0,5000),eventsTotal:globalEvents.length,movementRows:entries.reduce((n,x)=>n+x.movementRows,0),movementPages:entries.reduce((n,x)=>n+x.movementPages,0),movementHasMore:entries.reduce((n,x)=>n+x.movementHasMore,0),movementErrors:entries.reduce((n,x)=>n+x.movementErrors,0),errors};
 ownerGlobalRankingCache.set(period,data);ownerGlobalRankingBusy=false;if(button){button.disabled=false;button.textContent='Scanner le réseau'}renderOwnerRanking(period);
}document.querySelectorAll('[data-owner-rank-period]').forEach(b=>b.onclick=()=>renderOwnerRanking(b.dataset.ownerRankPeriod));
const ownerRankingScanButton=$('owner-ranking-scan');if(ownerRankingScanButton)ownerRankingScanButton.onclick=()=>scanOwnerNetwork(ownerRankingPeriod);

function ownerPeriodRange(period){const end=new Date(),start=new Date(end);start.setTime(end.getTime()-(period==='24h'?86400000:period==='7d'?7*86400000:30*86400000));return {start,end}}
function ownerActivityAmounts(e){const tao=chainNum(e,['amount_tao','tao_amount','value_tao','gross_tao'],1)??chainNum(e,['amount_tao_rao','tao_rao'],1e9);const alpha=alphaAmount(e,['amount_alpha','alpha_amount','amount_alpha_rao','alpha_amount_rao','token_amount_alpha','amount_in_alpha']);return {tao,alpha}}
async function loadNetworkOwnerActivity(index,period=ownerNetworkActivityPeriod){
 const owner=ownerNetworkRows[index],panel=$('owner-network-activity');if(!owner||!panel)return;ownerNetworkActivityPeriod=period;panel.hidden=false;
 const cacheKey=owner.owner.toLowerCase()+'|'+period,cached=ownerNetworkActivityCache.get(cacheKey);if(cached&&Date.now()-cached.at<120000){renderNetworkOwnerActivity(owner,cached,period);return}
 panel.innerHTML='<div class="owner-activity-head"><strong>Mouvements de l’owner · '+esc(owner.owner.slice(0,12))+'…</strong><span class="owner-activity-status">Lecture des pages d’événements…</span></div>';
 const {start,end}=ownerPeriodRange(period),subnets=owner.subnets.slice(0,10),results=[],errors=[];let cursor=0;
 async function worker(){while(cursor<subnets.length){const subnet=subnets[cursor++];try{const base=new URLSearchParams({wallet:owner.owner,start:start.toISOString(),end:end.toISOString(),limit:'100'});let pageCursor=null,pages=0;const events=[];do{const params=new URLSearchParams(base);if(pageCursor)params.set('cursor',pageCursor);const response=await get('/bittensor/subnets/'+subnet.netuid+'/trades?'+params.toString());const rows=chainRows(response,['trades','events','items']);for(const e of rows){const wallet=chainVal(e,['wallet','coldkey','source_coldkey']);if(!wallet||String(wallet).toLowerCase()!==owner.owner.toLowerCase())continue;let direction=String(chainVal(e,['direction','action','type','event_type'])||'').toLowerCase();if(direction.includes('stakeadded')||direction==='stake_added')direction='stake';if(direction.includes('stakeremoved')||direction==='stake_removed')direction='unstake';if(!['buy','sell','stake','unstake'].includes(direction))continue;const time=chartDate(chainVal(e,['timestamp','time','created_at','block_timestamp']));if(!time)continue;const amounts=ownerActivityAmounts(e),price=Number((all||[]).find(s=>Number(s.netuid)===Number(subnet.netuid))?.price),alphaTao=amounts.alpha!==null&&Number.isFinite(price)&&price>0?amounts.alpha*price:null;events.push({netuid:subnet.netuid,name:subnet.name,direction,time,tao:amounts.tao,alpha:amounts.alpha,alphaTao,block:chainVal(e,['block_number','block','height']),tx:chainVal(e,['extrinsic_hash','extrinsic_id','extrinsic','extrinsic_index'])})}pages++;pageCursor=chainVal(response?.pagination,['next_cursor'])??chainVal(response?.meta?.page,['next_cursor'])??null}while(pageCursor&&pages<2);results.push({netuid:subnet.netuid,name:subnet.name,status:'ok',events,pages,hasMore:!!pageCursor})}catch(err){errors.push('SN'+subnet.netuid+': '+String(err.message||err));results.push({netuid:subnet.netuid,name:subnet.name,status:'error',events:[],pages:0,hasMore:false})}}}
 await Promise.all(Array.from({length:Math.min(2,subnets.length)},()=>worker()));const events=results.flatMap(x=>x.events).sort((a,b)=>b.time-a.time);const data={at:Date.now(),events,results,errors,checked:subnets.length,total:owner.subnets.length,limited:owner.subnets.length>10,maxPages:2,hasMore:results.some(x=>x.hasMore)};ownerNetworkActivityCache.set(cacheKey,data);renderNetworkOwnerActivity(owner,data,period);renderOwnerRanking(ownerRankingPeriod)
}
function renderNetworkOwnerActivity(owner,data,period){
 const panel=$('owner-network-activity');if(!panel)return;const events=data.events||[],ins=events.filter(e=>e.direction==='buy'||e.direction==='stake'),outs=events.filter(e=>e.direction==='sell'||e.direction==='unstake'),sum=(a,k)=>a.reduce((s,e)=>s+(Number.isFinite(e[k])?e[k]:0),0),buyTao=sum(ins,'tao'),sellTao=sum(outs,'tao'),buyAlphaTao=sum(ins,'alphaTao'),sellAlphaTao=sum(outs,'alphaTao');
 const buttons=['24h','7d','30d'].map(p=>'<button class="btn '+(p===period?'active':'')+'" data-owner-period="'+p+'">'+p.toUpperCase()+'</button>').join(''),stat=(label,value)=>'<div class="owner-activity-stat"><span>'+label+'</span><strong>'+value+'</strong></div>',ok=data.results.filter(x=>x.status==='ok').length;
 const magnitude=e=>Math.max(0,Number(e.tao||0),Number(e.alphaTao||0)),max=Math.max(1,...events.map(magnitude));
 const bubbles=events.slice(0,60).map(e=>{const amount=e.tao!==null&&e.tao!==undefined?fmt(e.tao,4)+' τ':e.alpha!==null&&e.alpha!==undefined?fmt(e.alpha,3)+' α'+(e.alphaTao!==null?' · '+fmt(e.alphaTao,5)+' τ eq.':''):'Unité non publiée';const size=34+Math.round(38*Math.sqrt(magnitude(e)/max)),cls=e.direction==='buy'||e.direction==='stake'?'buy':e.direction==='sell'||e.direction==='unstake'?'sell':'',label=({buy:'ACHAT',sell:'VENTE',stake:'STAKE',unstake:'UNSTAKE'})[e.direction]||e.direction.toUpperCase();return '<div class="owner-bubble '+cls+'" style="min-width:'+size+'px;min-height:'+size+'px"><div class="bubble-type">'+label+' · SN'+e.netuid+'</div><strong>'+amount+'</strong><div class="bubble-meta">'+esc(e.name)+'<br>'+e.time.toLocaleString('fr-FR')+'<br><code>'+esc(String(e.tx||e.block||'—').slice(0,20))+'</code></div></div>'}).join('');
 const rows=events.slice(0,60).map(e=>'<tr><td>SN'+e.netuid+' · '+esc(e.name)+'</td><td>'+e.direction.toUpperCase()+'</td><td>'+(e.tao!==null&&e.tao!==undefined?fmt(e.tao,5)+' τ':e.alpha!==null&&e.alpha!==undefined?fmt(e.alpha,4)+' α'+(e.alphaTao!==null?' · '+fmt(e.alphaTao,6)+' τ eq.':''):'Unité inconnue')+'</td><td>'+e.time.toLocaleString('fr-FR')+'</td><td><code>'+esc(String(e.tx||e.block||'—').slice(0,20))+'</code></td></tr>').join('');
 panel.innerHTML='<div class="owner-activity-head"><div><strong>Mouvements de l’owner · '+esc(owner.owner.slice(0,12))+'…</strong><div class="owner-activity-status">'+ok+'/'+data.checked+' subnets interrogés · '+data.results.reduce((n,r)=>n+(r.pages||0),0)+' pages lues · '+events.length+' événements exacts correspondants</div></div><div class="periods">'+buttons+'</div></div><div class="owner-activity-stats">'+stat('Achats / stakes TAO',fmt(buyTao,4)+' τ')+stat('Ventes / unstakes TAO',fmt(sellTao,4)+' τ')+stat('Alpha valorisé en TAO',fmt(buyAlphaTao+sellAlphaTao,4)+' τ')+stat('Opérations confirmées',String(events.length))+'</div><div class="owner-activity-status">Unités TAO et Alpha séparées : aucune somme de tokens Alpha de subnets différents. Les montants sans unité explicite ne sont pas convertis. '+(data.limited?'Limite : 10 subnets maximum par owner. ':'')+(data.hasMore?'Des pages supplémentaires restent à lire. ':'')+(data.errors.length?'Échecs : '+esc(data.errors.join(' · '))+' ':'')+'</div><div class="owner-bubbles">'+(bubbles||'<div class="bubble-empty">Aucune opération trouvée dans les événements consultés.</div>')+'</div><details class="owner-activity-events"><summary>Voir le tableau détaillé ('+events.length+')</summary>'+(rows?'<table><thead><tr><th>Subnet</th><th>Type</th><th>Montant</th><th>Date</th><th>Référence</th></tr></thead><tbody>'+rows+'</tbody></table>':'')+'</details>';
 panel.querySelectorAll('[data-owner-period]').forEach(b=>b.onclick=()=>loadNetworkOwnerActivity(ownerNetworkRows.indexOf(owner),b.dataset.ownerPeriod))
}

function alphaToTao(v,netuid=selected){const s=(all||[]).find(x=>Number(x.netuid)===Number(netuid));return s&&Number.isFinite(Number(s.price))&&Number(v)?Number(v)*Number(s.price):null}function alphaTaoLabel(v,netuid=selected){const t=alphaToTao(v,netuid);return t===null?'':' · '+fmt(t,6)+' τ'}
function emissionAlphaMetric(row,key){
  const direct=chainVal(row,[key]);
  if(direct!==null){const n=Number(direct);return Number.isFinite(n)?n:null}
  const raw=key==='daily_alpha'?chainVal(row,['daily_alpha_rao']):chainVal(row,['emission_alpha_rao']);
  if(raw===null)return null;const n=Number(raw);return Number.isFinite(n)?n/1e9:null;
}
function renderEmissionMix(rows,meta){
  const labels={miner:'Miners',validator:'Validators',owner:'Owner',unknown:'Rôle non classé'};
  const groups={miner:[],validator:[],owner:[],unknown:[]};
  for(const row of rows||[]){const role=String(row.role||'unknown').toLowerCase();(labels[role]?groups[role]:groups.unknown).push(row)}
  const metrics={};
  for(const [role,list] of Object.entries(groups)){
    let epoch=0,daily=0,epochKnown=0,dailyKnown=0,positive=0;
    for(const row of list){
      const e=emissionAlphaMetric(row,'emission_alpha'),d=emissionAlphaMetric(row,'daily_alpha');
      if(e!==null){epoch+=e;epochKnown++;if(e>0)positive++}
      if(d!==null){daily+=d;dailyKnown++}
    }
    metrics[role]={count:list.length,epoch,daily,epochKnown,dailyKnown,positive};
  }
  const total=Object.values(metrics).reduce((a,m)=>({count:a.count+m.count,epoch:a.epoch+m.epoch,daily:a.daily+m.daily,epochKnown:a.epochKnown+m.epochKnown,dailyKnown:a.dailyKnown+m.dailyKnown,positive:a.positive+m.positive}),{count:0,epoch:0,daily:0,epochKnown:0,dailyKnown:0,positive:0});
  const val=(v,n)=>n?fmt(v,1)+' α'+alphaTaoLabel(v):'—';
  const pct=(v)=>total.epochKnown&&total.epoch!==0?(v/total.epoch*100).toFixed(1)+'%':'—';
  const card=(label,m)=>'<div class="emission-role-card"><div class="emission-role-head"><b>'+label+'</b><span>'+fmt(m.count)+' UID</span></div><div class="emission-role-metrics"><div><label>Émission snapshot</label><strong>'+val(m.epoch,m.epochKnown)+'</strong></div><div><label>Part du total</label><strong>'+pct(m.epoch)+'</strong></div><div><label>Alpha / jour publié</label><strong>'+val(m.daily,m.dailyKnown)+'</strong></div></div><div class="small">'+(m.epochKnown?m.positive+' / '+m.epochKnown+' UID avec émission positive':'Émission non publiée')+'</div></div>';
  const cards=Object.entries(labels).map(([role,label])=>card(label,metrics[role])).join('');
  const totalCard='<div class="emission-role-card total"><div class="emission-role-head"><b>Total metagraph</b><span>'+fmt(total.count)+' UID</span></div><div class="emission-role-metrics"><div><label>Émission snapshot</label><strong>'+val(total.epoch,total.epochKnown)+'</strong></div><div><label>Alpha / jour publié</label><strong>'+val(total.daily,total.dailyKnown)+'</strong></div></div><div class="small">'+total.positive+' UID avec émission positive · '+(meta&&meta.as_of_block?'Bloc '+esc(meta.as_of_block):'Bloc non publié')+' · '+(meta&&meta.as_of_time?esc(new Date(meta.as_of_time).toLocaleString('fr-FR')):'horodatage non publié')+'</div></div>';
  const box=$('emissionmix');if(box)box.innerHTML=cards+totalCard+'<div class="small" style="grid-column:1/-1">Lecture du snapshot metagraph : emission_alpha et daily_alpha sont des quantités d’Alpha, pas des revenus commerciaux ni des TAO. Les mesures « Émissions · 30 jours » de tao.eco restent séparées et exprimées en TAO. Une ligne sans valeur publiée n’est pas comptée comme zéro.</div>';
}
function chainVal(o,keys){return pick(o,keys)}
function chainNum(o,keys,scale=1){const v=chainVal(o,keys);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?n/scale:null}
function chainName(n){return chainVal(n,['name','identity_name','display_name','validator_name'])||'—'}
function chainStakeAlpha(n){const direct=chainVal(n,['alpha_stake']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['stake_alpha_rao','stake_alpha','total_alpha_stake_rao','alpha_stake_rao','balance_alpha_rao','total_alpha_rao'],1e9)}
function chainStakeTao(n){const direct=chainVal(n,['root_stake','stake_spot_tao','stake_tao','tao_stake','total_stake_tao']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['stake_spot_tao_rao','stake_tao_rao'],1e9)}
function chainEmission(n){const direct=chainVal(n,['emission_alpha','daily_alpha']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['emission_alpha_rao','emission_rao','emission','daily_emission_rao','miner_emission_rao','miner_emission_alpha_rao'],1e9)}
function deepValue(obj,keys,depth=0){if(!obj||typeof obj!=='object'||depth>4)return null;const direct=pick(obj,keys);if(direct!==null)return direct;for(const v of Object.values(obj)){if(v&&typeof v==='object'){const found=deepValue(v,keys,depth+1);if(found!==null)return found}}return null}
function deepNumber(obj,keys,scale=1){const v=deepValue(obj,keys);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?n/scale:null}
function alphaAmount(obj,keys){
  for(const key of keys){
    const value=deepValue(obj,[key]);
    if(value!==null){const n=Number(value);if(Number.isFinite(n))return key.endsWith('_rao')?n/1e9:n}
  }
  return null;
}
function renderConviction(conv,econ){
  const locked=alphaAmount(conv,['locked_alpha_rao','total_locked_alpha_rao','locked_alpha','alpha_locked_rao','locked']);
  const unlocked=alphaAmount(conv,['unlocked_alpha_rao','total_unlocked_alpha_rao','unlocked_alpha','alpha_unlocked_rao','unlocked']);
  const total=alphaAmount(conv,['total_conviction_alpha_rao','total_conviction_rao','total_conviction_alpha','total_alpha_conviction','total_conviction']);
  const owner=alphaAmount(conv,['owner_conviction_alpha_rao','owner_conviction_rao','owner_conviction_alpha','owner_conviction']);
  const leader=deepNumber(conv,['leader_concentration','leader_concentration_pct','leader_share','leader_pct']);
  const econPoints=econ&&econ._embedded&&Array.isArray(econ._embedded.points)?econ._embedded.points:[];
  const econLatest=econPoints.length?econPoints[econPoints.length-1]:econ;
  const market=deepNumber(econLatest,['market_cap_usd','marketcap_usd','market_cap']);
  const taoPool=deepNumber(econLatest,['tao_in_pool_tao','tao_in_pool','tao_reserve','tao_in_tao','tao_pool']);
  const lockHealth=readSubnetHealth(selected).lock?.value||{};
  const lockAuto=typeof lockHealth.owner_cut_auto_lock_enabled==='boolean'?(lockHealth.owner_cut_auto_lock_enabled?'Activé':'Désactivé'):'Non vérifié';
  const lockMode=typeof lockHealth.owner_lock_decaying==='boolean'?(lockHealth.owner_lock_decaying?'Décroissant · sortie':'Perpétuel'):'Non vérifié';
  const lockRatio=Number.isFinite(Number(lockHealth.owner_locked_ratio_pct))?fmt(lockHealth.owner_locked_ratio_pct,1)+'%':'—';
  const lockAmount=Number.isFinite(Number(lockHealth.owner_locked_alpha))?fmt(lockHealth.owner_locked_alpha,4)+' α':'—';
  const ownerAmount=Number.isFinite(Number(lockHealth.owner_total_alpha))?fmt(lockHealth.owner_total_alpha,4)+' α':'—';
  const items=[['Alpha verrouillée',locked===null?'—':fmt(locked,1)+' α'+alphaTaoLabel(locked)],['Alpha déverrouillée',unlocked===null?'—':fmt(unlocked,1)+' α'+alphaTaoLabel(unlocked)],['Conviction totale',total===null?'—':fmt(total,1)+' α'+alphaTaoLabel(total)],['Conviction owner',owner===null?'—':fmt(owner,1)+' α'+alphaTaoLabel(owner)],['Auto-lock owner',lockAuto],['Mode du lock owner',lockMode],['Lock / Alpha owner',lockRatio],['Montant verrouillé owner',lockAmount],['Alpha totale owner',ownerAmount],['Concentration leader',leader===null?'—':fmt(leader,1)+'%'],['Market cap',market===null?'—':money(market)],['TAO dans le pool',taoPool===null?'—':fmt(taoPool,1)+' τ']];
  $('convictionstats').innerHTML=items.map(([k,v])=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+v+'</strong></div>').join('');
}
function ownerTradeCards(trades,ownerKey){
  const own=(trades||[]).filter(t=>{const w=chainVal(t,['wallet','coldkey','source_coldkey','actor_coldkey']);return ownerKey&&w&&String(w).toLowerCase()===String(ownerKey).toLowerCase()});
  const rows=own.slice(0,8);
  if(!rows.length){$('ownerbubbles').innerHTML='<div class="bubble-empty">Aucun achat ou vente de l’owner identifié dans les derniers événements indexés. Cela ne signifie pas qu’il n’a effectué aucun mouvement.</div>';return}
  $('ownerbubbles').innerHTML='<div class="owner-bubbles">'+rows.map(t=>{
    const dir=String(chainVal(t,['direction','type','action','operation'])||'').toLowerCase();
    const isBuy=['buy','stake','stakeadded'].some(x=>dir.includes(x)),isSell=['sell','unstake','stakeremoved'].some(x=>dir.includes(x));
    const cls=isBuy?'buy':isSell?'sell':'',label=isBuy?'ACHAT OWNER':isSell?'VENTE OWNER':'TRANSFERT OWNER';
    const amount=chainNum(t,['amount_tao','tao_amount'],1)??chainNum(t,['amount_rao','amount'],1e9);
    const stamp=chainVal(t,['timestamp','created_at','time'])||'Date non fournie';
    const block=chainVal(t,['block_number','block']),tx=chainVal(t,['extrinsic_id','extrinsic_hash','event_id']);
    return '<div class="owner-bubble '+cls+'"><div class="bubble-type">'+label+'</div><strong>'+(amount===null?'Montant indisponible':fmt(amount,4)+' τ')+'</strong><div class="bubble-meta">'+esc(stamp)+'<br>Bloc '+esc(block??'—')+(tx?'<br>'+esc(String(tx).slice(0,24)):'')+'</div></div>';
  }).join('')+'</div>';
}
function chainRatio(n,keys){const v=chainNum(n,keys);return v===null?null:v*100}
function holderAlphaBalance(n){
 const direct=chainVal(n,['balance','total_alpha','total_alpha_balance','balance_alpha_rao','alpha_balance_rao','amount_alpha_rao','stake_alpha_rao','total_alpha_rao']);
 if(direct===null)return null;
 const v=Number(direct);if(!Number.isFinite(v))return null;
 return ['balance','total_alpha','total_alpha_balance'].includes(['balance','total_alpha','total_alpha_balance','balance_alpha_rao','alpha_balance_rao','amount_alpha_rao','stake_alpha_rao','total_alpha_rao'].find(k=>chainVal(n,[k])!==null))?v:v/1e9;
}
function holderConcentration(rows,owner){
 const ranked=rows.map(n=>({n,b:holderAlphaBalance(n),cold:chainVal(n,['coldkey','owner_coldkey','cold_key','address','account'])})).filter(x=>x.b!==null&&x.b>=0).sort((a,b)=>b.b-a.b);
 const total=ranked.reduce((s,x)=>s+x.b,0);
 const ownerKey=chainVal(owner,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);
 const ownerIndex=ownerKey?ranked.findIndex(x=>x.cold&&String(x.cold).toLowerCase()===String(ownerKey).toLowerCase()):-1;
 const alphaPrice=Number((all||[]).find(s=>Number(s.netuid)===Number(selected))?.price),toTao=v=>Number.isFinite(alphaPrice)&&alphaPrice>0?fmt(v*alphaPrice,6)+' τ':'TAO indisponible';const shares=[5,10,20].map(n=>{const sum=ranked.slice(0,n).reduce((s,x)=>s+x.b,0);return ['Top '+n,total>0?fmt(sum/total*100,2)+'%':'—',fmt(sum,2)+' α · '+toTao(sum)]});
 return '<div class="holder-concentration"><div class="sectionhead"><h3>Concentration des détenteurs</h3><span class="tag">Échantillon public · max. 30</span></div><div class="holder-concentration-grid">'+shares.map(([k,p,v])=>'<div class="detail"><span class="klabel">'+k+' dans les détenteurs chargés</span><strong>'+p+'</strong><div class="small">'+v+'</div></div>').join('')+'</div><div class="holder-concentration-foot">Base de calcul : '+ranked.length+' détenteur(s) avec solde Alpha exploitable, total '+fmt(total,2)+' α · '+toTao(total)+'. Ces pourcentages décrivent uniquement l’échantillon retourné, pas toute l’offre Alpha.</div><div class="holder-owner-position"><span class="klabel">Position de l’owner dans cet échantillon</span><strong>'+(ownerKey?(ownerIndex>=0?'Rang '+(ownerIndex+1)+' · '+fmt(ranked[ownerIndex].b,2)+' α · '+toTao(ranked[ownerIndex].b):'Non présent dans les '+ranked.length+' détenteurs chargés'):'Coldkey owner non publiée')+'</strong></div></div>';
}
function sharedOwnerConcentration(id){
 const item=readSubnetHealth(id).owner,v=item&&item.value;
 if(!v||!Number.isFinite(Number(v.owner_pct)))return '';
 const pct=x=>Number.isFinite(Number(x))?fmt(x,2)+'%':'—';
 const count=Number(v.holders_count)||0,rank=Number(v.owner_rank)||0;
 return '<div class="holder-concentration"><div class="sectionhead"><h3>Concentration des détenteurs</h3><span class="tag">TMC · '+fmt(count,0)+' détenteurs</span></div><div class="holder-concentration-grid">'+
 [['Owner',pct(v.owner_pct),'Rang '+(rank?fmt(rank,0):'—')+' / '+fmt(count,0)],['Top 5',pct(v.top5_pct),''],['Top 10',pct(v.top10_pct),''],['Top 20',pct(v.top20_pct),'']].map(([k,p,sub])=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+p+'</strong><div class="small">'+sub+'</div></div>').join('')+
 '</div><div class="holder-concentration-foot">Parts Alpha déclarées par TaoMarketCap, calculées sur la distribution des détenteurs. Source : '+esc(item.source||'TaoMarketCap')+' · dernière vérification : '+new Date(item.at||Date.now()).toLocaleString('fr-FR')+'.</div><div class="holder-owner-position"><span class="klabel">Coldkey owner vérifiée</span><strong class="address" title="'+esc(v.owner_coldkey||'')+'">'+esc(v.owner_coldkey?shortAddr(v.owner_coldkey):'Non publiée')+'</strong></div><div class="notice">Le pourcentage est affiché comme fourni par la source. Le code couleur de risque n’est pas encore défini : la pastille owner reste neutre.</div></div>';
}
function chainTable(rows,type){
  if(!rows.length)return '<div class="chain-empty">Aucune ligne publiée pour cette catégorie sur la source consultée.</div>';
  const validators=type==='validators',holders=type==='holders';
  const cols=holders?['Rang','Détenteur / coldkey','Solde Alpha','Valeur spot TAO','Type de compte','Bloc']:validators?['Rang','Validator / identité','Stake Alpha','Équiv. TAO','Nominators','APY 30j','Permit','Hotkey']:['UID','Miner / identité','Stake α','Stake TAO','Émission epoch','Alpha / jour','TAO / jour','Incentive','Actif','Hotkey','Coldkey'];
  const body=rows.slice().sort((a,b)=>holders?(holderAlphaBalance(b)??-1)-(holderAlphaBalance(a)??-1):(chainStakeTao(b)??chainStakeAlpha(b)??-1)-(chainStakeTao(a)??chainStakeAlpha(a)??-1)).slice(0,30).map((n,i)=>{
    const hot=chainVal(n,['hotkey','hot_key','validator_hotkey']),cold=chainVal(n,['coldkey','owner_coldkey','cold_key','address','account']);
    const uid=chainVal(n,['uid','netuid'])??'—',name=chainName(n);
    const sa=chainStakeAlpha(n),st=chainStakeTao(n),em=chainEmission(n);
    const inc=chainRatio(n,['incentive_ratio','incentive','incentive_ratio_percent']);
    const div=chainRatio(n,['dividends_ratio','dividends','dividends_ratio_percent']);
    const trust=chainRatio(n,['validator_trust_ratio','validator_trust','trust']);
    const active=chainVal(n,['active','is_active']);
    if(holders){const bal=holderAlphaBalance(n),spot=bal===null?null:alphaToTao(bal),kind=chainVal(n,['account_label','account_kind','type'])||'—',block=chainVal(n,['block_number','as_of_block']);return '<tr><td>'+(i+1)+'</td><td class="addr" title="'+esc(cold||hot||'')+'">'+esc(name!=='—'?name:shortAddr(cold||hot))+'</td><td>'+(bal===null?'—':fmt(bal,3)+' α')+'</td><td>'+(spot===null?'—':fmt(spot,6)+' τ')+'</td><td>'+esc(kind)+'</td><td>'+esc(block??'—')+'</td></tr>'}
    const identityUrl=chainVal(n,['url','identity_url']);const displayName=identityUrl?'<a href="'+esc(identityUrl)+'" target="_blank" rel="noopener">'+esc(name)+'</a>':esc(name);const spotAlpha=sa===null?null:alphaToTao(sa),nominators=chainVal(n,['nominator_count']),apy=chainVal(n,['apy_30d_percent','apy_percent']),permit=chainVal(n,['validator_permit']);return '<tr><td>'+esc(validators?(chainVal(n,['subnet_stake_rank'])??i+1):uid)+'</td><td>'+displayName+'</td><td>'+(sa===null?'—':fmt(sa,3)+' α')+'</td><td>'+(validators?(spotAlpha===null?'—':fmt(spotAlpha,6)+' τ'):(st===null?'—':fmt(st,3)+' τ'))+'</td>'+
      (validators?'<td>'+(nominators===null?'—':fmt(nominators,0))+'</td><td>'+(apy===null?'—':fmt(apy,2)+'%')+'</td><td>'+(permit===null?(active===null?'—':active?'Oui':'Non'):permit?'Oui':'Non')+'</td><td class="addr" title="'+esc(hot||'')+'">'+esc(shortAddr(hot))+'</td>':
      '<td>'+(em===null?'—':fmt(em,5)+' α')+'</td><td>'+(emissionAlphaMetric(n,'daily_alpha')===null?'—':fmt(emissionAlphaMetric(n,'daily_alpha'),4)+' α')+'</td><td>'+(emissionAlphaMetric(n,'daily_alpha')===null||alphaToTao(emissionAlphaMetric(n,'daily_alpha'),selected)===null?'—':fmt(alphaToTao(emissionAlphaMetric(n,'daily_alpha'),selected),6)+' τ')+'</td><td>'+(inc===null?'—':fmt(inc,3)+'%')+'</td><td>'+(active===null?'—':active?'Oui':'Non')+'</td><td class="addr" title="'+esc(hot||'')+'">'+esc(shortAddr(hot))+'</td><td class="addr" title="'+esc(cold||'')+'">'+esc(shortAddr(cold))+'</td>')+'</tr>';
  }).join('');
  return '<div class="small">Top '+Math.min(rows.length,30)+' / '+rows.length+' lignes, triées par stake disponible. Stake Alpha et valeur spot en TAO sont séparés.</div><div class="chain-table-wrap"><table class="chain-table"><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
}
function renderOwnerQuick(id,s){const box=$('ownerquick');if(!box)return;const o=s?.owner||{},cold=chainVal(o,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']),hot=chainVal(o,['owner_hotkey','subnet_owner_hotkey','hotkey']),name=chainVal(o,['name','identity_name'])||'Owner du subnet';const epoch=emissionAlphaMetric(o,'emission_alpha'),daily=emissionAlphaMetric(o,'daily_alpha'),spot=epoch===null?null:alphaToTao(epoch,id),dailySpot=daily===null?null:alphaToTao(daily,id),alpha=chainStakeAlpha(o),root=chainStakeTao(o);const item=(k,v)=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+esc(v===null||v===undefined?'Non publié':String(v))+'</strong></div>';box.innerHTML='<div class="sectionhead"><h3>Owner identifié · '+esc(name)+'</h3><span class="tag">Metagraph on-chain</span></div><div class="owner-quick-grid">'+item('Coldkey',cold?shortAddr(cold):null)+item('Hotkey',hot?shortAddr(hot):null)+item('Émission / epoch',epoch===null?null:fmt(epoch,4)+' α · '+(spot===null?'TAO indisponible':fmt(spot,6)+' τ'))+item('Émission / jour',daily===null?null:fmt(daily,4)+' α · '+(dailySpot===null?'TAO indisponible':fmt(dailySpot,6)+' τ'))+item('Stake Alpha',alpha===null?null:fmt(alpha,2)+' α')+item('Stake Root',root===null?null:fmt(root,2)+' τ')+'</div><div class="small">Source : rôle owner du metagraph. Les équivalents TAO sont des conversions au prix spot, pas des revenus encaissés.</div>'}function showChainTab(id,tab){
  const s=chainState[id];if(!s)return;
  document.querySelectorAll('[data-chain-tab]').forEach(b=>b.classList.toggle('active',b.dataset.chainTab===tab));
  const owner=s.owner||{},holders=s.holders||[];
  renderOwnerQuick(id,s);
  if(tab==='miners')$('chainpanel').innerHTML=chainTable(s.miners,'miners');
  else if(tab==='validators')$('chainpanel').innerHTML=chainTable(s.validators,'validators');
  else if(tab==='owners'){
    const ownerRows=[];
    const ownerEpoch=emissionAlphaMetric(owner||{},'emission_alpha'),ownerDaily=emissionAlphaMetric(owner||{},'daily_alpha'),ownerSpot=ownerEpoch===null?null:alphaToTao(ownerEpoch,id),ownerDailySpot=ownerDaily===null?null:alphaToTao(ownerDaily,id),ownerStake=chainStakeAlpha(owner||{}),ownerRoot=chainStakeTao(owner||{});const fields=[['Owner coldkey',chainVal(owner,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey'])],['Owner hotkey',chainVal(owner,['owner_hotkey','subnet_owner_hotkey','hotkey'])],['Nom / identité',chainVal(owner,['name','identity_name'])],['Émission Alpha · epoch',ownerEpoch===null?null:fmt(ownerEpoch,5)+' α'],['Émission Alpha / jour',ownerDaily===null?null:fmt(ownerDaily,4)+' α'],['Valeur spot émission epoch',ownerSpot===null?null:fmt(ownerSpot,6)+' τ'],['Valeur spot émission / jour',ownerDailySpot===null?null:fmt(ownerDailySpot,6)+' τ'],['Stake Alpha owner',ownerStake===null?null:fmt(ownerStake,3)+' α'],['Stake Root',ownerRoot===null?null:fmt(ownerRoot,3)+' τ']];
    $('chainpanel').innerHTML='<div class="chain-owner">'+fields.map(([k,v])=>'<div class="detail"><span class="klabel">'+k+'</span><strong class="'+(String(k).includes('key')?'address':'')+'" title="'+esc(v||'')+'">'+esc(v?(String(k).includes('key')?shortAddr(v):v):'Non publié par cette source')+'</strong></div>').join('')+'</div>'+
      (sharedOwnerConcentration(id)||holderConcentration(holders,owner))+'<div class="sectionhead"><h3>Principaux détenteurs Alpha · extrait</h3></div>'+chainTable(holders,'holders')+
      '<div class="notice">Le détenteur principal n’est pas automatiquement l’owner du subnet. L’owner n’est affiché comme tel que si l’API fournit son adresse ou un indicateur explicite.</div>';
  } else {
    const trades=s.trades||[];
    if(!trades.length)$('chainpanel').innerHTML='<div class="chain-empty">Historique récent indisponible pour cette source.</div>';
    else $('chainpanel').innerHTML='<div class="small">Événements indexés et finalisés : stake (entrée), unstake (sortie) et transfert intra-subnet. Wallet = coldkey source ; le destinataire est distinct pour un transfert.</div><div class="chain-table-wrap"><table class="chain-table"><thead><tr><th>Opération</th><th>Wallet source</th><th>Destinataire</th><th>Montant TAO</th><th>Bloc</th><th>Extrinsic / event</th><th>Date UTC</th></tr></thead><tbody>'+trades.slice(0,20).map(t=>{const wallet=chainVal(t,['wallet','coldkey','source_coldkey']),to=chainVal(t,['counterparty','destination_coldkey','to_wallet','destination_wallet']),action=chainVal(t,['direction','type','action','operation'])||'—',amount=chainNum(t,['amount_tao','tao_amount'],1)??chainNum(t,['amount_rao','amount'],1e9),stamp=chainVal(t,['timestamp','created_at','time']);return '<tr><td>'+esc(action)+'</td><td class="addr" title="'+esc(wallet||'')+'">'+esc(shortAddr(wallet))+'</td><td class="addr" title="'+esc(to||'')+'">'+esc(shortAddr(to))+'</td><td>'+fmt(amount,4)+'</td><td>'+esc(chainVal(t,['block_number','block'])??'—')+'</td><td>'+esc(chainVal(t,['extrinsic_index','event_index'])??'—')+'</td><td>'+esc(stamp||'—')+'</td></tr>'}).join('')+'</tbody></table></div>';
  }
}
async function loadChainDetail(id){
  $('chainstamp').textContent='Connexion TaoMarketCap…';
  $('chainpanel').innerHTML='<div class="notice">Chargement des données publiques TaoMarketCap…</div>';
  const cached=chainCache[id];
  if(cached&&Date.now()-(chainCacheAt[id]||0)<300000){chainState[id]=cached;$('chainstamp').textContent=cached.stamp||'Snapshot API';$('chainstats').innerHTML=cached.stats;renderConviction(cached.conviction||{},cached.economics||{});const cachedOwner=chainVal(cached.owner||{},['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);ownerTradeCards(cached.trades||[],cachedOwner);showChainTab(id,'miners');return}
  const q=encodeURIComponent(id);
  // Chargement initial limité pour éviter les appels redondants et lourds sur mobile.
  const tmcRequests=await Promise.allSettled([
    tmcGet('/subnets/neurons/'+q+'/',300000),
    tmcGet('/accounts/subnet-holders/'+q+'/?limit=100&order_by=rank&sort=desc')
  ]);
  const extraRequests=await Promise.allSettled([
    get('/bittensor/subnets/'+q+'/conviction'),
    get('/bittensor/subnets/'+q+'/economics?start='+encodeURIComponent(new Date(Date.now()-30*86400000).toISOString())+'&end='+encodeURIComponent(new Date().toISOString())),
    get('/subnets/'+q+'/metagraph'),
    get('/bittensor/subnets/'+q+'/trades?limit=20')
  ]);
  if(selected!==id)return;
  const tv=i=>tmcRequests[i].status==='fulfilled'?tmcRequests[i].value:null;
  const neuronRaw=tv(0),holderRaw=tv(1);
  let neurons=chainRows(neuronRaw,['neurons','items']);
  let holders=chainRows(holderRaw,['holders','accounts','items']);
  // TaoMarketCap owner is not a protocol-owner proof; never substitute a holder.
  const metagraphData=extraRequests[2].status==='fulfilled'?extraRequests[2].value:null;
  const metagraphRows=chainRows(metagraphData,['neurons','metagraph','items']);
  const tmcByHotkey=new Map(neurons.map(n=>[String(chainVal(n,['hotkey','hot_key'])||'').toLowerCase(),n]).filter(x=>x[0]));
  const mergedMetagraph=metagraphRows.map(n=>{
    const identity=tmcByHotkey.get(String(chainVal(n,['hotkey','hot_key'])||'').toLowerCase())||{};
    return {...identity,...n,name:chainVal(n,['name','identity_name'])||chainVal(identity,['name','identity_name'])||null};
  });
  let miners=mergedMetagraph.length?mergedMetagraph.filter(n=>n.role==='miner'||(!n.role&&n.is_miner===true)):neurons.filter(n=>n.is_miner===true||n.is_miner===1);
  let validatorRows=mergedMetagraph.length?mergedMetagraph.filter(n=>n.validator_permit===true||n.validator_permit===1||n.role==='validator'):neurons.filter(n=>n.is_validator===true||n.is_validator===1);
  const officialValidators=[],officialHolders=[];
  if(officialValidators.length)validatorRows=officialValidators;
  if(officialHolders.length)holders=officialHolders;
  if(mergedMetagraph.length)neurons=mergedMetagraph;
  let trades=extraRequests[3].status==='fulfilled'?chainRows(extraRequests[3].value,['trades','items','events','data']):[];
  const ownerMeta=mergedMetagraph.find(n=>String(n.role||'').toLowerCase()==='owner')||null;
  let owner=ownerMeta?{owner_coldkey:chainVal(ownerMeta,['coldkey','owner_coldkey']),owner_hotkey:chainVal(ownerMeta,['hotkey','owner_hotkey']),name:chainVal(ownerMeta,['name','identity_name']),emission_alpha:chainVal(ownerMeta,['emission_alpha']),daily_alpha:chainVal(ownerMeta,['daily_alpha']),alpha_stake:chainVal(ownerMeta,['alpha_stake']),root_stake:chainVal(ownerMeta,['root_stake']),uid:chainVal(ownerMeta,['uid'])}:null,summary={};
  let fallbackMeta=null,fallbackVal=null,fallbackHolder=null;
  if(!metagraphRows.length||!validatorRows.length||!holders.length){
    const fallback=await Promise.allSettled([
      !metagraphRows.length?get('/subnets/'+id+'/metagraph'):Promise.resolve(null),
      !validatorRows.length?get('/subnets/'+id+'/validators/latest'):Promise.resolve(null),
      !holders.length?get('/subnets/'+id+'/holders/top'):Promise.resolve(null)
    ]);
    const fv=i=>fallback[i].status==='fulfilled'?fallback[i].value:null;
    fallbackMeta=fv(0);fallbackVal=fv(1);fallbackHolder=fv(2);
    const md=fallbackMeta?.data||fallbackMeta||{};summary=md.summary||fallbackMeta?.summary||{};
    const oldNeurons=chainRows(md,['neurons','metagraph','items']).length?chainRows(md,['neurons','metagraph','items']):chainRows(fallbackMeta,['neurons','metagraph','items']);
    if(!neurons.length)neurons=oldNeurons;
    if(!miners.length)miners=neurons.filter(n=>n.role==='miner'||n.is_miner===true||n.is_miner===1||(!n.role&&!(n.validator_permit===true||n.validator_permit===1||n.is_validator===true)));
    if(!validatorRows.length)validatorRows=chainRows(fallbackVal,['validators','items','data']).length?chainRows(fallbackVal,['validators','items','data']):neurons.filter(n=>n.role==='validator'||n.validator_permit===true||n.validator_permit===1||n.is_validator===true);
    if(!holders.length)holders=chainRows(fallbackHolder,['holders','items','accounts','data']);
    const oldOwner=md.owner||md.subnet_owner||summary.owner;
    if(!owner&&oldOwner)owner=oldOwner;
  }
  if(!owner)owner={};
  const alphaTotal=neurons.reduce((sum,n)=>sum+(chainStakeAlpha(n)||0),0);
  const minerEmissionValues=miners.map(n=>{const direct=chainVal(n,['emission_alpha']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['emission_alpha_rao','miner_emission_alpha_rao','miner_emission_rao','emission_rao'],1e9)}).filter(v=>v!==null);
  const rewardedMiners=minerEmissionValues.filter(v=>v>0).length;
  const minerPct=minerEmissionValues.length?rewardedMiners/minerEmissionValues.length*100:null;setSubnetHealth(id,'miners',minerPct===null?'unknown':rewardedMiners===0?'bad':minerPct<50?'warn':'good',minerPct===null?'Émission Alpha mineur non publiée':rewardedMiners+' / '+minerEmissionValues.length+' mineurs avec émission Alpha positive au dernier epoch ('+fmt(minerPct,1)+'%)');
  const convictionData=extraRequests[0].status==='fulfilled'?extraRequests[0].value:null;
  const economicsData=extraRequests[1].status==='fulfilled'?extraRequests[1].value:null;
  const convObj=convictionData?.data||convictionData||{};
  const ownerConviction=alphaAmount(convObj,['owner_conviction_alpha_rao','owner_conviction_rao','owner_conviction_alpha','owner_conviction']);setSubnetHealth(id,'lock',ownerConviction===null?'unknown':ownerConviction>0?'good':'bad',ownerConviction===null?'Conviction owner non publiée':ownerConviction>0?fmt(ownerConviction,1)+' α de conviction owner':'Aucune conviction owner détectée');
  const econObj=economicsData?.data||economicsData||{};
  const ownerKey=chainVal(owner,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);
  selectedOwnerKey=ownerKey?String(ownerKey):null;
  // L'historique owner est chargé en arrière-plan : il ne doit jamais retarder la fiche.
  let chainTrades=[];
  ownerTradeCards(chainTrades,ownerKey);
  if(ownerKey){
    get('/bittensor/subnets/'+q+'/trades?wallet='+encodeURIComponent(ownerKey)+'&limit=100')
      .then(ownerFeed=>{
        if(selected!==id)return;
        chainTrades=chainRows(ownerFeed,['trades','events','items']);
        const current=chainCache[id];
        if(current){current.trades=chainTrades;chainState[id]=current;}
        ownerTradeCards(chainTrades,ownerKey);
      })
      .catch(()=>{});
  }
  renderConviction(convObj,econObj);
  const rankedValidators=validatorRows.map(n=>chainStakeAlpha(n)??chainStakeTao(n)).filter(v=>v!==null).sort((a,b)=>b-a);
  const validatorStakeTotal=rankedValidators.reduce((a,b)=>a+b,0);
  const concentration=count=>validatorStakeTotal>0?rankedValidators.slice(0,count).reduce((a,b)=>a+b,0)/validatorStakeTotal*100:null;
  const stats='<div class="detail"><span class="klabel">UID récupérés</span><strong>'+fmt(neurons.length)+'</strong></div><div class="detail"><span class="klabel">Miners enregistrés</span><strong>'+fmt(miners.length)+'</strong></div><div class="detail"><span class="klabel">Miners rémunérés</span><strong>'+fmt(rewardedMiners)+'</strong><div class="small">Émission Alpha positive au dernier epoch · uniquement les lignes avec émission publiée</div></div><div class="detail"><span class="klabel">Validators</span><strong>'+fmt(validatorRows.length)+'</strong></div><div class="detail"><span class="klabel">Détenteurs listés</span><strong>'+fmt(holders.length)+'</strong></div><div class="detail"><span class="klabel">Stake Alpha observé</span><strong>'+(alphaTotal?fmt(alphaTotal,1)+' α'+alphaTaoLabel(alphaTotal):'—')+'</strong></div><div class="detail"><span class="klabel">Stake validators Top 5</span><strong>'+(concentration(5)===null?'—':fmt(concentration(5),1)+'%')+'</strong></div><div class="detail"><span class="klabel">Stake validators Top 10</span><strong>'+(concentration(10)===null?'—':fmt(concentration(10),1)+'%')+'</strong></div>';
  const tmcPaths=['/subnets/neurons/'+q+'/','/accounts/subnet-holders/'+q+'/?limit=100&order_by=rank&sort=desc'];
  const tmcStates=tmcPaths.map(path=>tmcMeta.get(path)).filter(Boolean);
  const tmcAgeSeconds=tmcStates.length?Math.max(...tmcStates.map(meta=>Math.max(0,(Number(meta.ageMs)||0)+(Date.now()-(meta.fetchedAt||Date.now())))/1000)):null;
  const tmcStale=tmcStates.some(meta=>meta.fallback||meta.cacheStatus==='STALE')||(tmcAgeSeconds!==null&&tmcAgeSeconds>300);
  const tmcSuccessCount=tmcRequests.filter(result=>result.status==='fulfilled').length;
  const stamp='TaoMarketCap via TaoZoom · '+new Date().toLocaleString('fr-FR')+(tmcSuccessCount===0?' · source secondaire utilisée':tmcStale?' · cache ancien / repli':tmcSuccessCount<2?' · source partielle':' · données récentes');

  const state={miners,validators:validatorRows,holders,trades:chainTrades,owner,stamp,stats,source:'TAO Public API + TaoMarketCap',conviction:convObj,economics:econObj};
  chainState[id]=state;chainCache[id]=state;chainCacheAt[id]=Date.now();renderOwnerQuick(id,state);
  $('chainstats').innerHTML=stats;$('chainstamp').textContent=stamp;
  renderEmissionMix(neurons,metagraphData||fallbackMeta);
  if(!neurons.length&&!miners.length&&!holders.length&&!validatorRows.length){
    const errors=tmcRequests.map((r,i)=>r.status==='rejected'?['Neurons','Holders','Subnet owner'][i]+': '+r.reason.message:null).filter(Boolean);
    $('chainpanel').innerHTML='<div class="chain-empty">TaoMarketCap et la source secondaire sont indisponibles. '+esc(errors.join(' · '))+'</div>';return;
  }
  showChainTab(id,'miners');
}
document.querySelectorAll('[data-chain-tab]').forEach(b=>b.addEventListener('click',()=>showChainTab(selected,b.dataset.chainTab)));

function chartDate(v){if(v===null||v===undefined||v==='')return null;const s=String(v).trim();if(typeof v==='number'||/^[0-9]+$/.test(s)){let n=Number(s);if(!Number.isFinite(n))return null;if(n<1e12)n*=1000;const d=new Date(n);return Number.isNaN(d.getTime())?null:d}const d=new Date(s);return Number.isNaN(d.getTime())?null:d}
async function loadOwnerChartEvents(period,pts){
 const netuid=Number(selected),requestId=Number(window.__tzDetailRequestId)||0,isCurrent=()=>Number(window.__tzSelectedSubnet)===netuid&&Number(window.__tzDetailRequestId)===requestId&&!!document.getElementById('modal')?.classList.contains('open'),dates=pts.map(p=>chartDate(p.x??p.time)).filter(Boolean).sort((a,b)=>a-b);if(!dates.length)throw new Error('Dates des chandeliers invalides');const start=dates[0].toISOString(),end=dates[dates.length-1].toISOString();
 const cachePrefix=netuid+'|'+period+'|';
 for(const [key,value] of ownerEventsCache.entries()){
  if(key.startsWith(cachePrefix)&&Date.now()-value.time<45000){
   selectedOwnerKey=value.owner||key.slice(cachePrefix.length);
   if(isCurrent())renderOwnerEventCards(value.rows,value.truncated);
   return value.rows;
  }
 }
 const storedKey='taozoom:owner-events:v1:'+netuid+':'+period;
 try{
  const saved=JSON.parse(localStorage.getItem(storedKey)||'null');
  if(saved&&saved.owner&&Array.isArray(saved.rows)&&Date.now()-Number(saved.time||0)<45000){
   const rows=saved.rows.map(e=>({...e,time:chartDate(e.time)})).filter(e=>e.time);
   selectedOwnerKey=saved.owner;
   ownerEventsCache.set(netuid+'|'+period+'|'+String(saved.owner).toLowerCase(),{time:Number(saved.time),rows,truncated:!!saved.truncated,owner:saved.owner});
   if(isCurrent())renderOwnerEventCards(rows,!!saved.truncated);
   return rows;
  }
 }catch(e){}
 const endpoint='https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-owner-events';
 const publicKey='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
 $('ownerbubbles').innerHTML='<div class="bubble-empty">Vérification de l’owner protocolaire et chargement des opérations…</div>';
 try{
  let cursor=null,page=0,all=[],canonicalOwner=null,hasMore=false;
  do{
   if(!isCurrent())return[];
   const u=new URL(endpoint);u.searchParams.set('netuid',String(netuid));u.searchParams.set('limit','100');u.searchParams.set('start',start);u.searchParams.set('end',end);if(cursor)u.searchParams.set('cursor',cursor);
   const response=await fetch(u.toString(),{headers:{apikey:publicKey,Accept:'application/json'},signal:AbortSignal.timeout(20000)});
   let payload={};try{payload=await response.json()}catch(e){}
   if(!isCurrent())return[];
   if(!response.ok){const msg=payload.message||(payload.status==='owner_source_unavailable'?'Source de l’owner protocolaire indisponible.':'Source des opérations indisponible.');throw new Error(msg)}
   if(payload.status==='owner_not_captured'||!payload.owner){selectedOwnerKey=null;if(isCurrent())$('ownerbubbles').innerHTML='<div class="bubble-empty">Owner protocolaire non identifié pour SN '+netuid+'. Aucun détenteur Alpha ne sera utilisé à sa place.</div>';return[]}
   if(canonicalOwner&&canonicalOwner!==payload.owner)throw new Error('L’identité de l’owner a changé pendant la pagination. Rechargez le graphique.');
   canonicalOwner=payload.owner;selectedOwnerKey=canonicalOwner;
   if(page===0&&isCurrent()){
    const history=Array.isArray(payload.ownerHistory)?payload.ownerHistory:[];
    const quality=payload.ownerDataQuality==='verified_with_history'?'Identité vérifiée · historique disponible':'Identité vérifiée · historique incomplet';
    const confirmed=payload.ownerConfirmedAt?new Date(payload.ownerConfirmedAt).toLocaleString('fr-FR'):'date non disponible';
    const shortKey=v=>v?String(v).slice(0,10)+'…'+String(v).slice(-8):'non renseigné';
    const events=history.filter(h=>h.event_type==='owner_changed'||h.event_type==='first_seen');
    const historyHtml=events.length?events.map(h=>{
      const changed=h.event_type==='owner_changed';
      const date=h.observed_at?new Date(h.observed_at).toLocaleString('fr-FR'):'date inconnue';
      return '<div class="owner-history-item '+(changed?'changed':'')+'"><span class="owner-history-dot"></span><div><strong>'+(changed?'Changement d’owner détecté':'Première identité observée')+'</strong><small>'+(changed?'Ancien : '+esc(shortKey(h.previous_owner_coldkey))+' → Nouveau : ':'Owner : ')+esc(shortKey(h.owner_coldkey))+' · '+esc(date)+'</small></div></div>';
    }).join(''):'<div class="owner-history-empty">Aucun changement d’owner enregistré depuis le début du suivi. Le point de référence initial est conservé.</div>';
    const panel=$('ownerhistory');
    if(panel) panel.innerHTML='<div class="owner-history-head"><span class="owner-history-title">IDENTITÉ & CHANGEMENTS OWNER</span><span class="owner-history-quality">'+quality+'</span></div><div class="owner-history-current">Owner protocolaire actuel : <strong>'+esc(shortKey(payload.owner))+'</strong><br>Identité observée depuis : '+esc(confirmed)+'<br>Source : chaîne Bittensor (Subtensor)</div><div class="owner-history-list">'+historyHtml+'</div>';
   }
   if(!['measured','collecting'].includes(payload.status)||!Array.isArray(payload.events))throw new Error(payload.message||'Flux owner non mesuré.');
   if(payload.status==='collecting'&&page===0){
    const coverage=payload.coverageFrom?new Date(payload.coverageFrom).toLocaleString('fr-FR'):'date non disponible';
    const panel=$('ownerhistory');
    if(panel)panel.innerHTML+='<div class="owner-history-empty">Historique partiel depuis '+esc(coverage)+'. Les opérations affichées ne couvrent pas encore toute la période demandée.</div>';
    if(!payload.events.length){$('ownerbubbles').innerHTML='<div class="bubble-empty">Historique on-chain en cours de constitution. Aucune conclusion de zéro activité ne peut encore être tirée.</div>';return[]}
   }
   all.push(...payload.events);cursor=payload.nextCursor||null;hasMore=!!payload.hasMore;page++;
  }while(cursor&&page<3&&isCurrent());
  const truncated=!!cursor||hasMore,byId=new Map();
  for(const e of all){
   const action=String(e.action||e.category||'').toLowerCase();let direction='';
   if(action==='buy'||action==='stake')direction='buy';else if(action==='sell'||action==='unstake')direction='sell';else if(action==='transfer')direction=e.direction==='incoming'?'transfer_in':e.direction==='outgoing'?'transfer_out':'';
   if(!direction)continue;const time=chartDate(e.timestamp);if(!time)continue;
   const taoRao=e.tao_amount_rao,alphaRao=e.alpha_amount_rao;
   const amountTao=taoRao===null||taoRao===undefined?null:Number(taoRao)/1e9;
   const amountAlpha=alphaRao===null||alphaRao===undefined?null:Number(alphaRao)/1e9;
   const rawValue=e.value_tao,valueTao=rawValue===null||rawValue===undefined?null:Number(rawValue);
   const id=String(e.event_id||[e.block_number,e.extrinsic_index,e.event_index].join(':'));
   byId.set(id,{id,direction,time,amountTao,amountAlpha,valueTao,block:e.block_number,extrinsic:e.hash||e.extrinsic_index,eventIndex:e.event_index});
  }
  const events=[...byId.values()].sort((a,b)=>a.time-b.time);
  const savedAt=Date.now(),cacheKey=netuid+'|'+period+'|'+canonicalOwner.toLowerCase();
  ownerEventsCache.set(cacheKey,{time:savedAt,rows:events,truncated,owner:canonicalOwner});
  try{localStorage.setItem('taozoom:owner-events:v1:'+netuid+':'+period,JSON.stringify({time:savedAt,owner:canonicalOwner,rows:events,truncated}))}catch(e){}
  if(isCurrent())renderOwnerEventCards(events,truncated);return events;
 }catch(error){if(isCurrent())$('ownerbubbles').innerHTML='<div class="bubble-empty">Flux owner indisponible : '+esc(error&&error.message?error.message:'erreur source')+'. Les autres données du subnet restent consultables.</div>';return[]}
}
function renderOwnerEventCards(events,truncated=false){
 if(!events.length){$('ownerbubbles').innerHTML='<div class="bubble-empty">Aucune opération owner trouvée dans la période et la couverture indexée. Cela ne prouve pas une absence d’activité hors période ou hors couverture.</div>';return}
 const buys=events.filter(e=>e.direction==='buy'),sells=events.filter(e=>e.direction==='sell'),ins=events.filter(e=>e.direction==='transfer_in'),outs=events.filter(e=>e.direction==='transfer_out');
 const total=(rows,key)=>rows.reduce((n,e)=>n+(Number.isFinite(e[key])?e[key]:0),0),buyTotal=total(buys,'amountTao'),sellTotal=total(sells,'amountTao'),net=buyTotal-sellTotal;
 const stats='<div class="owner-flow-stats"><div class="owner-flow-stat buy"><span>Achats / stakes</span><strong>'+fmt(buyTotal,4)+' τ</strong><small>'+buys.length+' opération(s)</small></div><div class="owner-flow-stat sell"><span>Ventes / unstakes</span><strong>'+fmt(sellTotal,4)+' τ</strong><small>'+sells.length+' opération(s)</small></div><div class="owner-flow-stat"><span>Transferts entrants</span><strong>'+ins.length+'</strong><small>'+fmt(total(ins,'amountAlpha'),4)+' α</small></div><div class="owner-flow-stat"><span>Transferts sortants</span><strong>'+outs.length+'</strong><small>'+fmt(total(outs,'amountAlpha'),4)+' α</small></div><div class="owner-flow-stat"><span>Net achats − ventes</span><strong class="'+(net>=0?'pos':'neg')+'">'+(net>0?'+':'')+fmt(net,4)+' τ</strong><small>Hors transferts</small></div></div>';
 const label=e=>e.direction==='buy'?'ACHAT / STAKE':e.direction==='sell'?'VENTE / UNSTAKE':e.direction==='transfer_in'?'TRANSFERT ENTRANT':'TRANSFERT SORTANT';
 const color=e=>e.direction==='buy'?'#55d6a0':e.direction==='sell'?'#ff7185':e.direction==='transfer_in'?'#65a8ff':'#c49bff';
 const rows=events.slice().sort((x,y)=>y.time-x.time).slice(0,1000).map(e=>{
  const transfer=e.direction.startsWith('transfer'),amount=transfer?(e.amountAlpha===null?'—':fmt(e.amountAlpha,5)+' α'):(e.amountTao===null?'—':fmt(e.amountTao,5)+' τ');
  const valuation=transfer&&e.valueTao!==null?' · ≈ '+fmt(e.valueTao,5)+' τ':'',tx=e.extrinsic||e.eventIndex||e.id||'—';
  return '<div class="owner-event-row"><span class="owner-event-kind" style="color:'+color(e)+';border-color:'+color(e)+'">'+label(e)+'</span><strong class="owner-event-amount" style="color:'+color(e)+'">'+amount+valuation+'</strong><span class="owner-event-date">'+esc(e.time.toLocaleString('fr-FR'))+'</span><span class="owner-event-block">Bloc '+esc(e.block??'—')+'</span><span class="owner-event-id" title="'+esc(String(tx))+'">'+esc(String(tx))+'</span></div>';
 }).join('');
 $('ownerbubbles').innerHTML=stats+(truncated?'<div class="bubble-empty">Historique partiel : limite de 1 000 événements atteinte. Les totaux portent sur les opérations récupérées.</div>':'')+'<div class="owner-event-list">'+rows+'</div><div class="bubble-empty">Achats et ventes exprimés en TAO source. Transferts exprimés en Alpha ; leur équivalent TAO est une valorisation indicative, pas un montant TAO transféré.</div>';
}
let __tzChartJsPromise=null;
window.ensureChartJs=window.ensureChartJs||function(){
 if(window.Chart)return Promise.resolve(window.Chart);
 if(__tzChartJsPromise)return __tzChartJsPromise;
 __tzChartJsPromise=new Promise((resolve,reject)=>{
  const existing=document.querySelector('script[data-tz-chartjs]');
  if(existing){existing.addEventListener('load',()=>window.Chart?resolve(window.Chart):reject(new Error('Chart.js indisponible')),{once:true});existing.addEventListener('error',()=>reject(new Error('Chargement de Chart.js impossible')),{once:true});return}
  const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js';script.async=true;script.dataset.tzChartjs='1';
  script.onload=()=>window.Chart?resolve(window.Chart):reject(new Error('Chart.js indisponible'));
  script.onerror=()=>reject(new Error('Chargement de Chart.js impossible'));
  document.head.appendChild(script);
 }).catch(error=>{__tzChartJsPromise=null;throw error});
 return __tzChartJsPromise;
};
async function drawChart(period){try{await window.ensureChartJs()}catch(e){$('chartnote').textContent='Bibliothèque graphique indisponible : '+e.message;return}document.querySelectorAll('[data-chart]').forEach(b=>b.classList.toggle('active',b.dataset.chart===period));$('chartnote').textContent='Chargement des prix et volumes…';$('chartstats').innerHTML='<div class="chartstat"><span>Dernier prix</span><strong>—</strong></div><div class="chartstat"><span>Variation période</span><strong>—</strong></div><div class="chartstat"><span>Plus haut / bas</span><strong>—</strong></div><div class="chartstat"><span>Volume cumulé</span><strong>—</strong></div>';try{const interval=period==='24h'?'5m':period==='7d'?'1h':'1d',limit=period==='24h'?288:period==='7d'?168:30,raw=await get('/bittensor/subnets/'+selected+'/prices?interval='+interval+'&currency=tao&limit='+limit),data=embedded(raw),pts=data.map(p=>{const dt=chartDate(pick(p,['time','timestamp','created_at','date']));const y=Number(pick(p,['close_tao','close_usd','close','price_tao','price','value']));const v=Number(pick(p,['volume_tao','volume_usd','volume']));return {x:dt,y,volume:Number.isFinite(v)&&v>=0?v:null}}).filter(p=>p.x&&Number.isFinite(p.y)).sort((a,b)=>a.x-b.x);if(!pts.length)throw Error('Aucun point historique renvoyé.');loadOwnerChartEvents(period,pts).catch(()=>{});if(chart)chart.destroy();const labels=pts.map(p=>p.x.toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:period==='30d'?undefined:'2-digit',minute:period==='30d'?undefined:'2-digit'}));const first=pts[0].y,last=pts[pts.length-1].y,low=Math.min(...pts.map(p=>p.y)),high=Math.max(...pts.map(p=>p.y)),vols=pts.map(p=>p.volume),hasVolume=vols.some(v=>v!==null),totalVol=hasVolume?vols.reduce((a,v)=>a+(v||0),0):null;const change=first!==0?(last/first-1)*100:null;$('chartstats').innerHTML='<div class="chartstat"><span>Dernier prix · TAO</span><strong>'+fmt(last,6)+'</strong></div><div class="chartstat"><span>Variation période</span><strong style="color:'+(change>=0?'#55d6a0':'#ff7185')+'">'+signed(change,2)+'%</strong></div><div class="chartstat"><span>Plus haut / bas · TAO</span><strong>'+fmt(high,5)+' / '+fmt(low,5)+'</strong></div><div class="chartstat"><span>Volume cumulé · TAO</span><strong>'+(totalVol===null?'—':fmt(totalVol,2))+'</strong></div>';const datasets=[{type:'line',label:'Prix Alpha (TAO)',data:pts.map(p=>p.y),yAxisID:'y',borderColor:'#55d6a0',backgroundColor:'#55d6a022',fill:true,tension:.22,pointRadius:0,borderWidth:2,order:1}];if(hasVolume)datasets.push({type:'bar',label:'Volume (TAO)',data:vols.map(v=>v||0),yAxisID:'y1',backgroundColor:'#5c83ad55',borderColor:'#5c83ad88',borderWidth:0,barPercentage:.9,categoryPercentage:.95,order:2});chart=new Chart($('pricechart').getContext('2d'),{type:'bar',data:{labels,datasets},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:true,labels:{color:'#91a2b9',boxWidth:10,font:{size:10}}},tooltip:{callbacks:{label:c=>{if(c.dataset.ownerEventsByIndex){const evs=c.dataset.ownerEventsByIndex[c.dataIndex]||[];return evs.slice(0,5).map(e=>(e.direction==='buy'||e.direction==='stake'?'ACHAT':'VENTE')+' · '+(e.amount===null?'—':fmt(e.amount,4)+' τ')+' · bloc '+(e.block??'—')+(e.extrinsic?' · '+String(e.extrinsic).slice(0,16):''))}return c.dataset.yAxisID==='y1'?'Volume : '+fmt(c.parsed.y,4)+' TAO':'Prix : '+fmt(c.parsed.y,7)+' TAO'}}}},scales:{x:{ticks:{color:'#91a2b9',maxTicksLimit:8},grid:{color:'#223248'}},y:{position:'left',ticks:{color:'#91a2b9'},grid:{color:'#223248'},title:{display:true,text:'Prix Alpha · TAO',color:'#91a2b9'}},y1:{position:'right',display:hasVolume,grid:{drawOnChartArea:false},ticks:{display:false},title:{display:false}}}}});$('chartnote').textContent=pts.length+' points historiques · '+interval+' · prix et volumes exprimés en TAO'+(hasVolume?'':' · volume non fourni par la source')}catch(e){$('chartnote').textContent='Historique indisponible : '+e.message;if(chart){chart.destroy();chart=null}}}
document.querySelectorAll('[data-market-period]').forEach(b=>b.onclick=()=>loadMarketActivity(selected,b.dataset.marketPeriod));document.querySelectorAll('[data-chart]').forEach(b=>b.onclick=()=>drawChart(b.dataset.chart));const closeSubnetDetail=()=>{$('modal').classList.remove('open');window.__tzSelectedSubnet=null;window.__tzDetailRequestId=(window.__tzDetailRequestId||0)+1};$('close').onclick=closeSubnetDetail;$('modal').onclick=e=>{if(e.target===$('modal'))closeSubnetDetail()};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('modal').classList.contains('open'))closeSubnetDetail()});window.addEventListener('error',()=>{const s=document.querySelector('header .status');if(s){s.style.color='#e7b45b';s.firstChild.textContent='● AFFICHAGE PROTÉGÉ '}});window.addEventListener('unhandledrejection',()=>{const s=document.querySelector('header .status');if(s){s.style.color='#e7b45b';s.firstChild.textContent='● SOURCE EN RETARD '}});load();loadSharedHealth();setInterval(()=>{if(document.visibilityState==='visible'){load();loadSharedHealth()}},60000);window.addEventListener('online',()=>load());document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')load()});

async function runGlobalLookup(){
 const input=$('global-search'),box=$('global-lookup-results');if(!input||!box)return;
 const q=String(input.value||'').trim();if(!q){box.innerHTML='<div class="small muted">Saisissez un numéro, un nom ou une coldkey.</div>';return}
 box.innerHTML='<div class="small muted">Recherche en cours…</div>';
 const numeric=q.match(/^(?:sn\s*)?(\d{1,3})$/i);
 if(numeric){const id=Number(numeric[1]);let row=all.find(x=>Number(x.netuid)===id);if(!row){await load();row=all.find(x=>Number(x.netuid)===id)}if(row){box.innerHTML='<div class="small muted">SN '+id+' · '+esc(row.name||'Subnet')+' — chargement direct des informations owner…</div>';openDetail(id);return}box.innerHTML='<div class="notice">Aucun subnet trouvé pour le numéro '+id+'.</div>';return}
 const local=all.filter(x=>[x.name,x.symbol].some(v=>String(v||'').toLowerCase().includes(q.toLowerCase())));
 if(local.length){box.innerHTML=local.slice(0,15).map(x=>'<div class="global-lookup-result"><span><strong>SN '+x.netuid+' · '+esc(x.name)+'</strong><br><code>'+esc(x.symbol||'')+'</code></span><button class="btn" data-global-netuid="'+x.netuid+'">Ouvrir la fiche</button></div>').join('');return}
 if(q.length<8){box.innerHTML='<div class="notice">Aucun nom trouvé. Pour rechercher une coldkey, saisissez au moins 8 caractères de son adresse.</div>';return}
 try{const raw=await tmcGet('/subnets/table/',0),rows=Array.isArray(raw)?raw:chainRows(raw,['subnets','items']);const needle=q.toLowerCase();const matches=rows.filter(x=>String(x.subnet_owner||x.owner||x.owner_coldkey||x.ownerColdkey||x.subnet_data?.owner_coldkey||'').toLowerCase().includes(needle)).map(x=>({id:Number(x.subnet??x.netuid??x.id),name:String(x.name||x.subnet_name||('Subnet '+(x.subnet??x.netuid??x.id))),owner:String(x.subnet_owner||x.owner||x.owner_coldkey||x.ownerColdkey||x.subnet_data?.owner_coldkey||'')})).filter(x=>Number.isInteger(x.id)&&x.id>=0);const unique=[...new Map(matches.map(x=>[x.id,x])).values()];if(!unique.length){box.innerHTML='<div class="notice">Aucun subnet associé à cette coldkey dans le registre consulté. Cela ne prouve pas que cette adresse ne détient aucun actif.</div>';return}box.innerHTML='<div class="small muted">'+unique.length+' résultat(s) · adresses affichées uniquement pour cette recherche.</div>'+unique.map(x=>'<div class="global-lookup-result"><span><strong>SN '+x.id+' · '+esc(x.name)+'</strong><br><code>'+esc(x.owner)+'</code></span><button class="btn" data-global-netuid="'+x.id+'">Ouvrir la fiche</button></div>').join('')}catch(e){box.innerHTML='<div class="notice">Recherche de coldkey indisponible : '+esc(String(e.message||e))+'</div>'}
}
function initGlobalLookup(){const form=$('global-lookup-form'),box=$('global-lookup-results');if(form)form.addEventListener('submit',e=>{e.preventDefault();runGlobalLookup()});if(box)box.addEventListener('click',e=>{const b=e.target.closest('[data-global-netuid]');if(b)openDetail(Number(b.dataset.globalNetuid))})}

function loadGlobalOwnerFlow(){const box=$('ownerflowstats');if(box)box.innerHTML='<div class="bubble-empty">Le flux canonique public est consultable subnet par subnet. Le tableau global des 128 owners nécessite une collecte agrégée dédiée ; aucune transaction globale n’est affichée ici tant que cette source n’est pas disponible.'}

loadGlobalOwnerFlow();initGlobalLookup();
function updateCurrencyButtons(){document.querySelectorAll('[data-tz-currency]').forEach(b=>{const active=b.dataset.tzCurrency===window.__tzCurrencyMode;b.classList.toggle('active',active);b.setAttribute('aria-pressed',active?'true':'false')})}
function setCurrencyMode(mode){if(!['tao','usd'].includes(mode))return;window.__tzCurrencyMode=mode;try{localStorage.setItem('taozoom:currency',mode)}catch(_){}updateCurrencyButtons();if(typeof render==='function'&&all.length)render();if(selected!==null&&$('modal')?.classList.contains('open'))openDetail(selected);window.dispatchEvent(new CustomEvent('tz-currency-changed',{detail:{mode,taoUsd:window.__tzTaoUsd}}))}
document.querySelectorAll('[data-tz-currency]').forEach(b=>b.addEventListener('click',()=>setCurrencyMode(b.dataset.tzCurrency)));updateCurrencyButtons();window.tzSetCurrencyMode=setCurrencyMode;

+(n*rate).toLocaleString('fr-FR',{maximumFractionDigits:Math.min(4,Math.max(2,decimals))})}return n.toLocaleString('fr-FR',{maximumFractionDigits:decimals})+' τ'};
window.tzFormatAlphaPrice=(value,decimals=6)=>window.tzFormatTao(value,decimals);
const fmt=(v,d=3)=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';const signed=(v,d=2)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':(Number(v)>0?'+':'')+fmt(v,d);const money=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?'$'+Number(v).toLocaleString('en-US',{maximumFractionDigits:2}):'—';const rao=v=>v===null||v===undefined?null:Number(v)/1e9;
const pick=(o,keys)=>{for(const k of keys){if(o&&o[k]!==undefined&&o[k]!==null)return o[k]}return null};
const embedded=x=>{if(Array.isArray(x))return x;if(x&&x._embedded){for(const v of Object.values(x._embedded))if(Array.isArray(v))return v}if(x&&Array.isArray(x.data))return x.data;return []};
const apiMemory=new Map();let apiStaleCount=0,apiStaleAgeMs=0,apiLoading=false,lastSuccessfulLoad=0;
const CACHEABLE=['/subnets/latest','/subnet-pools/latest','/tao/price/latest','/subnet-emissions/latest'];
const CENTRAL_SNAPSHOT_DATASETS={
  '/subnets/latest':'subnet_metrics',
  '/subnet-pools/latest':'subnet_pools',
  '/tao/price/latest':'tao_price',
  '/subnet-emissions/latest':'subnet_emissions'
};
const CENTRAL_SNAPSHOT_TTL_MS={
  '/tao/price/latest':30*60*1000,
  '/subnets/latest':5*60*60*1000,
  '/subnet-pools/latest':5*60*60*1000,
  '/subnet-emissions/latest':5*60*60*1000
};
const CENTRAL_SNAPSHOT_URL='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_market_snapshots';
const CENTRAL_SNAPSHOT_KEY='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
async function readCentralSnapshot(path){
  const dataset=CENTRAL_SNAPSHOT_DATASETS[path];if(!dataset)return null;
  const query=new URLSearchParams({select:'payload,captured_at',dataset:'eq.'+dataset,order:'snapshot_slot.desc',limit:'1'});
  const response=await fetch(CENTRAL_SNAPSHOT_URL+'?'+query.toString(),{
    headers:{apikey:CENTRAL_SNAPSHOT_KEY,Authorization:'Bearer '+CENTRAL_SNAPSHOT_KEY,Accept:'application/json'},
    cache:'no-store',signal:AbortSignal.timeout(6000)
  });
  if(!response.ok)throw Error('Central snapshot HTTP '+response.status);
  const rows=await response.json(),row=Array.isArray(rows)?rows[0]:null;
  if(!row||!row.payload)throw Error('Aucun snapshot central disponible');
  const at=Date.parse(row.captured_at);
  return {data:row.payload,at:Number.isFinite(at)?at:Date.now()};
}
function saveCentralSnapshot(path,snapshot){
  if(!snapshot?.data)return;
  apiMemory.set(path,{data:snapshot.data,at:snapshot.at});
  try{localStorage.setItem('taozoom:v1:'+path,JSON.stringify({data:snapshot.data,at:snapshot.at}))}catch(e){}
}
const CHAIN_SNAPSHOT_URL='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_chain_snapshots';
let chainSnapshotCache=null,chainSnapshotReadAt=0,chainSnapshotPromise=null;
const CHAIN_SNAPSHOT_STORAGE_KEY='taozoom:chain-snapshot:v1';
function readPersistedChainSnapshot(){
 try{
  const saved=JSON.parse(localStorage.getItem(CHAIN_SNAPSHOT_STORAGE_KEY)||'null');
  if(!saved||!saved.result||Date.now()-Number(saved.savedAt||0)>7*86400000)return null;
  const value=saved.result;
  return {...value,priceMap:new Map(value.priceMap||[]),dynamic:new Map(value.dynamic||[]),emissions:new Map(value.emissions||[]),readAt:Number(saved.savedAt)||0};
 }catch(e){return null}
}
function persistChainSnapshot(value){
 try{
  const result={...value,priceMap:[...value.priceMap.entries()],dynamic:[...value.dynamic.entries()],emissions:[...value.emissions.entries()]};
  localStorage.setItem(CHAIN_SNAPSHOT_STORAGE_KEY,JSON.stringify({savedAt:Date.now(),result}));
 }catch(e){console.warn('TaoZoom local chain cache unavailable',e)}
}
async function readChainSnapshotData(force=false){
 if(!chainSnapshotCache){chainSnapshotCache=readPersistedChainSnapshot();chainSnapshotReadAt=chainSnapshotCache?.readAt||0}
 if(!force&&chainSnapshotCache&&Date.now()-chainSnapshotReadAt<120000)return chainSnapshotCache;
 if(chainSnapshotPromise)return chainSnapshotPromise;
 chainSnapshotPromise=(async()=>{
  const headers={apikey:CENTRAL_SNAPSHOT_KEY,Authorization:'Bearer '+CENTRAL_SNAPSHOT_KEY,Accept:'application/json'};
  const fetchRows=async(params)=>{
   const q=new URLSearchParams(params);
   const response=await fetch(CHAIN_SNAPSHOT_URL+'?'+q.toString(),{headers,cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error('Chain snapshot HTTP '+response.status);
   return response.json();
  };
  const [prices,dynamic,weights]=await Promise.all([
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.alpha_prices',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
   fetchRows({select:'netuid,payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.dynamic_info',order:'netuid.asc',limit:'200'}),
   fetchRows({select:'netuid,payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.emission_weights',order:'captured_at.desc',limit:'200'})
  ]);
  const [blockEmission,rootBasket,rootBasketFlows,taoUsd]=await Promise.all([
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.block_emission',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.root_baskets',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.root_basket_flows',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
   fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.tao_usd_price',netuid:'eq.-1',order:'block_number.desc',limit:'1'})
  ]);
  const priceRow=Array.isArray(prices)?prices.find(x=>Number(x.provider_count)>=2):null;
  const priceMap=new Map((priceRow?.payload?.prices||[]).map(x=>[Number(x.netuid),Number(x.price_rao)/1e9]).filter(x=>Number.isInteger(x[0])&&Number.isFinite(x[1])&&x[1]>0));
  const latestByNetuid=(rows)=>{
   const out=new Map();
   for(const row of Array.isArray(rows)?rows:[]){
    const id=Number(row.netuid);
    if(!Number.isInteger(id)||Number(row.provider_count)<2||out.has(id)||!row.payload)continue;
    out.set(id,{payload:row.payload,block_number:Number(row.block_number),block_hash:row.block_hash,captured_at:row.captured_at,provider_count:Number(row.provider_count)});
   }
   return out;
  };
  const result={
   priceMap,priceBlock:priceRow?Number(priceRow.block_number):null,
   priceAt:priceRow?.captured_at||null,
   dynamic:latestByNetuid(dynamic),emissions:latestByNetuid(weights),
   blockEmission:Array.isArray(blockEmission)&&blockEmission[0]?.provider_count>=2?blockEmission[0]:null,
   rootBasket:Array.isArray(rootBasket)&&rootBasket[0]?.provider_count>=2?rootBasket[0]:null,
   rootBasketFlows:Array.isArray(rootBasketFlows)&&rootBasketFlows[0]?.provider_count>=2?rootBasketFlows[0]:null,
   taoUsd:Array.isArray(taoUsd)&&taoUsd[0]?.provider_count>=2?taoUsd[0]:null,
   readAt:Date.now()
  };
  chainSnapshotCache=result;chainSnapshotReadAt=Date.now();persistChainSnapshot(result);return result;
 })();
 try{return await chainSnapshotPromise}
 catch(error){
  const fallback=chainSnapshotCache||readPersistedChainSnapshot();
  if(fallback){chainSnapshotCache=fallback;console.warn('Using last verified TaoZoom chain snapshot after upstream failure',error);return fallback}
  throw error;
 }finally{chainSnapshotPromise=null}
}
function chainSubnetRows(chain){
 return [...chain.dynamic.entries()].map(([netuid,row])=>{
  const p=row.payload||{},identity=p.subnet_identity||{};
  const xMatch=String(identity.additional||'').match(/(?:^|\s)X:\s*(https?:\/\/[^\s|]+)/i);
  return {netuid,name:identity.subnet_name||p.subnet_name||('Sous-réseau '+netuid),symbol:p.token_symbol||'α',price_tao:chain.priceMap.get(netuid)||null,github_repo:identity.github_repo||null,logo_url:identity.logo_url||null,subnet_url:identity.subnet_url||null,website:identity.subnet_url||null,x_url:xMatch?.[1]||null,additional:identity.additional||null,description:identity.description||null,owner_hotkey:p.owner_hotkey||null,owner_coldkey:p.owner_coldkey||null};
 }).filter(x=>Number.isInteger(x.netuid));
}
function chainPoolRows(chain){
 return [...chain.dynamic.entries()].map(([netuid,row])=>{
  const p=row.payload||{};
  return {netuid,tao_in_tao:Number(p.tao_in_rao)/1e9,alpha_in_tao:Number(p.alpha_in_rao)/1e9,price_tao:chain.priceMap.get(netuid)||null,chain_block:row.block_number,chain_captured_at:row.captured_at};
 }).filter(x=>Number.isInteger(x.netuid)&&Number.isFinite(x.tao_in_tao)&&Number.isFinite(x.alpha_in_tao));
}
function readSaved(path){try{const raw=localStorage.getItem('taozoom:v1:'+path);return raw?JSON.parse(raw):null}catch(e){return null}}
function saveGood(path,data){apiMemory.set(path,{data,at:Date.now()});if(CACHEABLE.includes(path)){try{localStorage.setItem('taozoom:v1:'+path,JSON.stringify({data,at:Date.now()}))}catch(e){}}}
async function get(path){
  const mem=apiMemory.get(path),saved=mem||readSaved(path);
  const controllerTimeout=8000;
  let lastError;
  let centralSnapshot=null;
  if(CENTRAL_SNAPSHOT_DATASETS[path]){
    try{
      centralSnapshot=await readCentralSnapshot(path);
      const age=centralSnapshot?Math.max(0,Date.now()-centralSnapshot.at):Infinity;
      const ttl=CENTRAL_SNAPSHOT_TTL_MS[path]||0;
      if(centralSnapshot?.data&&age<=ttl&&(!saved?.data||centralSnapshot.at>=(saved.at||0))){
        saveCentralSnapshot(path,centralSnapshot);
        apiStaleCount++;
        apiStaleAgeMs=Math.max(apiStaleAgeMs,age);
        return centralSnapshot.data;
      }
    }catch(error){lastError=error}
  }
  for(let attempt=0;attempt<2;attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),controllerTimeout);
    try{
      const response=await fetch(API+'?path='+encodeURIComponent(path),{headers:{accept:'application/hal+json, application/json'},signal:controller.signal,cache:'no-store'});
      clearTimeout(timer);
      if(!response.ok){
        const err=new Error('API '+response.status);err.status=response.status;lastError=err;
        if(response.status===429||response.status===503||response.status>=500){
          const retry=Number(response.headers.get('Retry-After'));
          if(attempt<2){await new Promise(resolve=>setTimeout(resolve,Math.min(2000,Number.isFinite(retry)&&retry>0?retry*1000:700*(attempt+1))));continue}
        }
        throw err;
      }
      const data=await response.json();saveGood(path,data);return data;
    }catch(error){
      clearTimeout(timer);lastError=error;
      if(attempt<2){await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));continue}
    }
  }
  if(path==='/subnets/latest'||path==='/subnet-pools/latest'){
    try{
      const chain=chainSnapshotCache||readPersistedChainSnapshot();
       if(!chain)throw new Error('Snapshot blockchain encore en cours de chargement');
      const dynamicRows=chainSubnetRows(chain),poolRows=chainPoolRows(chain);
      const sourceRows=path==='/subnets/latest'?dynamicRows:poolRows;
      if(sourceRows.length&&(path!=='/subnets/latest'||sourceRows.length>=100)){
        const stamps=[...chain.dynamic.values()].map(x=>Date.parse(x.captured_at)).filter(Number.isFinite);
        const at=stamps.length?Math.min(...stamps):Date.now();
        apiStaleCount++;apiStaleAgeMs=Math.max(apiStaleAgeMs,Date.now()-at);
        return path==='/subnets/latest'?{_embedded:{subnets:dynamicRows}}:{_embedded:{subnet_pools:poolRows}};
      }
    }catch(error){lastError=lastError||error}
  }
  if(CACHEABLE.includes(path)){
    try{
      const central=centralSnapshot||await readCentralSnapshot(path);
      if(central&&central.data&&(!saved?.data||central.at>=(saved.at||0))){
        const age=Math.max(0,Date.now()-central.at);
        apiStaleCount++;apiStaleAgeMs=Math.max(apiStaleAgeMs,age);
        saveCentralSnapshot(path,central);
        return central.data;
      }
    }catch(error){lastError=lastError||error}
  }
  if(saved&&saved.data){apiStaleCount++;apiStaleAgeMs=Math.max(apiStaleAgeMs,Date.now()-(saved.at||Date.now()));return saved.data}
  throw lastError||new Error('Source indisponible');
}
function subnetLogoUrl(s){const candidates=[s?.logo_url,s?.logo,s?.image_url,s?.icon_url,s?.meta?.logo_url,s?.meta?.logo_url_cached,s?.meta?.chain_logo?.url,s?.chain_logo?.url,s?.identity?.logo_url,s?.profile?.logo_url];for(const value of candidates){if(typeof value!=='string'||!value.trim())continue;try{const u=new URL(value.trim());if(u.protocol==='https:')return u.href}catch(e){}}return null}
function normSub(s){return {raw:s,netuid:Number(pick(s,['netuid','subnet_id','id'])),name:pick(s,['name','subnet_name','description'])||'Sous-réseau '+pick(s,['netuid','subnet_id','id']),symbol:pick(s,['symbol','token_symbol'])||'α',logoUrl:subnetLogoUrl(s),price:Number(pick(s,['price_tao','alpha_price_tao','price','price_in_tao'])),change24:null,change7:null,change30:null,repo:pick(s,['repo_url','github_repo','github_url']),repoSource:pick(s,['repo_source'])}}
function normPool(p){return Number(pick(p,['netuid','subnet_id']))}
function reserve(p){const v=pick(p,['tao_in_tao','tao_reserve','tao_in_pool','tao_in_rao']);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?(p.tao_in_tao!==undefined||p.tao_reserve!==undefined||p.tao_in_pool!==undefined?n:n/1e9):null}
function alphaReserve(p){const v=pick(p,['alpha_in_tao','alpha_reserve','alpha_in_pool','alpha_in_rao']);if(v===null)return null;const n=Number(v);return Number.isFinite(n)&&n>0?(p.alpha_in_tao!==undefined||p.alpha_reserve!==undefined||p.alpha_in_pool!==undefined?n:n/1e9):null}
function ownerSellImpactPercent(p,ownerAlpha){const tao=reserve(p),alpha=alphaReserve(p),q=Number(ownerAlpha);if(!(tao>0)||!(alpha>0)||!(q>0)||!Number.isFinite(q))return null;const remainingRatio=alpha/(alpha+q);return Math.max(0,Math.min(100,(1-remainingRatio*remainingRatio)*100))}
const ownerHaircutCache=new Map(),ownerHaircutQueue=[];let ownerHaircutActive=0;
function cachedOwnerAlpha(id){try{const x=JSON.parse(localStorage.getItem('taozoom:owner-alpha:'+id)||'null');if(x&&Date.now()-x.at<4*3600000&&Number(x.alpha)>0)return Number(x.alpha)}catch(e){}return null}
function observeOwnerHaircuts(){const cells=[...document.querySelectorAll('[data-owner-haircut]')];if(!cells.length)return;if(!('IntersectionObserver'in window)){cells.slice(0,12).forEach(el=>queueOwnerHaircut(Number(el.dataset.ownerHaircut)));return}if(!window.ownerHaircutObserver)window.ownerHaircutObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){const id=Number(entry.target.dataset.ownerHaircut);window.ownerHaircutObserver.unobserve(entry.target);queueOwnerHaircut(id)}},{root:document.querySelector('.scroll'),rootMargin:'180px'});cells.forEach(el=>window.ownerHaircutObserver.observe(el))}
function queueOwnerHaircut(id){if(!Number.isInteger(id)||ownerHaircutCache.has(id))return;const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(!el)return;const saved=cachedOwnerAlpha(id);if(saved!==null){ownerHaircutCache.set(id,saved);renderOwnerHaircutCell(id,saved);return}ownerHaircutCache.set(id,'loading');ownerHaircutQueue.push(id);drainOwnerHaircutQueue()}
function renderOwnerHaircutCell(id,alpha){const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(!el)return;const p=pools.find(row=>normPool(row)===id)||{},impact=ownerSellImpactPercent(p,alpha);el.textContent=impact===null?'—':fmt(impact,2)+'%';el.className=impact===null?'muted':'neg';el.title=impact===null?'Réserves ou solde du propriétaire indisponibles':'Vente théorique de la totalité des '+fmt(alpha,4)+' α détenus par le propriétaire · impact spot estimé'}
async function drainOwnerHaircutQueue(){while(ownerHaircutActive<3&&ownerHaircutQueue.length){const id=ownerHaircutQueue.shift();ownerHaircutActive++;(async()=>{try{const data=await get('/subnets/'+encodeURIComponent(id)+'/metagraph');const rows=chainRows(data,['neurons','metagraph','items']);const owner=rows.find(n=>String(n.role||n.type||'').toLowerCase()==='owner'||n.is_owner===true);const alpha=owner?chainStakeAlpha(owner):null;if(alpha!==null&&alpha>0){try{localStorage.setItem('taozoom:owner-alpha:'+id,JSON.stringify({alpha,at:Date.now()}))}catch(e){}ownerHaircutCache.set(id,alpha);renderOwnerHaircutCell(id,alpha)}else{ownerHaircutCache.delete(id);const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(el){el.textContent='—';el.title='Solde Alpha du propriétaire non publié par le métagraphe'}}}catch(e){ownerHaircutCache.delete(id);const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(el){el.textContent='—';el.title='Lecture du solde du propriétaire indisponible'}}finally{ownerHaircutActive--;drainOwnerHaircutQueue()}})()}}
function repoParts(url){try{const u=new URL(url);if(u.hostname.toLowerCase()!=='github.com')return null;const p=u.pathname.split('/').filter(Boolean);if(p.length<2)return null;return {owner:p[0],name:p[1].replace(/\.git$/,'')}}catch{return null}}
function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function metric(obj,keys,scale=1){const v=pick(obj,keys);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?n/scale:null}
async function ghRepo(repo){if(repoCache[repo])return repoCache[repo];const p=repoParts(repo);if(!p)return null;repoCache[repo]=fetch('https://api.github.com/repos/'+encodeURIComponent(p.owner)+'/'+encodeURIComponent(p.name),{headers:{accept:'application/vnd.github+json'}}).then(async r=>{if(!r.ok)throw Error('GitHub '+r.status);const j=await r.json();return {full:j.full_name,url:j.html_url,stars:j.stargazers_count,forks:j.forks_count,language:j.language,pushed:j.pushed_at,description:j.description}}).catch(e=>({error:e.message}));return repoCache[repo]}
async function githubCommitCount(repo,days){
 const p=repoParts(repo);if(!p)throw Error('Dépôt GitHub invalide');
 const key=repo+'|commits|'+days;if(analysisCache[key])return analysisCache[key];
 analysisCache[key]=(async()=>{
  const until=new Date(),since=new Date(until.getTime()-days*86400000);
  const base='https://api.github.com/repos/'+encodeURIComponent(p.owner)+'/'+encodeURIComponent(p.name);
  const url=base+'/commits?since='+encodeURIComponent(since.toISOString())+'&until='+encodeURIComponent(until.toISOString())+'&per_page=1';
  const r=await fetch(url,{headers:{accept:'application/vnd.github+json'}});
  if(!r.ok)throw Error('GitHub commits '+r.status);
  const rows=await r.json();if(!Array.isArray(rows))throw Error('Réponse GitHub invalide');
  if(!rows.length)return 0;
  const link=r.headers.get('Link')||'';
  const last=link.match(/<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="last"/i);
  if(last)return Number(last[1]);
  const next=link.match(/<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="next"/i);
  if(next)return Number(next[1])-1;
  return rows.length;
 })().catch(e=>{delete analysisCache[key];throw e});
 return analysisCache[key];
}
async function commitWindowStats(repo){
 const [d7,d30]=await Promise.all([githubCommitCount(repo,7),githubCommitCount(repo,30)]);
 return {d7,d30};
}
async function commitStats(repo){if(analysisCache[repo])return analysisCache[repo];const p=repoParts(repo);if(!p)throw Error('URL GitHub invalide');analysisCache[repo]=(async()=>{const base='https://api.github.com/repos/'+encodeURIComponent(p.owner)+'/'+encodeURIComponent(p.name),h={accept:'application/vnd.github+json'};const r=await fetch(base+'/commits?per_page=5',{headers:h});if(!r.ok)throw Error('GitHub commits '+r.status);const cs=await r.json();if(!Array.isArray(cs)||!cs.length)throw Error('Aucun commit public');const ds=await Promise.all(cs.map(async c=>{const x=await fetch(base+'/commits/'+c.sha,{headers:h});if(!x.ok)throw Error('Détail commit '+x.status);const j=await x.json();return {date:j.commit?.author?.date||j.commit?.committer?.date,lines:Number(j.stats?.additions||0)+Number(j.stats?.deletions||0)}}));const a=ds.filter(x=>x.date).sort((x,y)=>new Date(y.date)-new Date(x.date)),sum=a.reduce((n,x)=>n+x.lines,0),days=a.length>1?Math.max(1,(new Date(a[0].date)-new Date(a[a.length-1].date))/86400000):1;return {big:Math.max(...a.map(x=>x.lines)),avg:sum/a.length,perDay:sum/days,count:a.length}})();return analysisCache[repo]}
async function load(){
  if(apiLoading)return;apiLoading=true;apiStaleCount=0;apiStaleAgeMs=0;
  // Afficher immédiatement le dernier snapshot local pendant que les sources distantes se mettent à jour.
  if(!all.length&&!window.__tzHomeCacheBootRendered){
    window.__tzHomeCacheBootRendered=true;
    try{
      const cachedChain=chainSnapshotCache||readPersistedChainSnapshot();
      const savedSubnets=readSaved('/subnets/latest');
      const savedPools=readSaved('/subnet-pools/latest');
      const savedEmissions=readSaved('/subnet-emissions/latest');
      if(savedSubnets?.data){
        all=embedded(savedSubnets.data).map(normSub).filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1);
        if(savedPools?.data)pools=embedded(savedPools.data);
        if(savedEmissions?.data)emissions=embedded(savedEmissions.data);
      }
      if(!all.length&&cachedChain?.dynamic?.size>=100){
        all=chainSubnetRows(cachedChain).map(normSub).filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1);
        pools=chainPoolRows(cachedChain);
        cachedChain.priceMap?.forEach((price,id)=>{const row=all.find(x=>x.netuid===id);if(row&&Number.isFinite(price))row.price=price});
      }
      if(all.length){
        $('subcount').textContent=all.length;
        loadVolumes();
        render();
        if($('count'))$('count').textContent='Affichage du dernier cache · actualisation en cours…';
        const status=document.querySelector('header .status');
        if(status){status.style.color='#e7b45b';status.firstChild.textContent='● CACHE LOCAL · ACTUALISATION ';}
      }
    }catch(error){console.warn('Cache local de démarrage indisponible',error)}
  }
  if($('count'))$('count').textContent='Mise à jour…';
  const previousCount=all.length;
  try{
    let chain=chainSnapshotCache||readPersistedChainSnapshot();const chainRefresh=readChainSnapshotData().catch(error=>{console.warn('Direct Subtensor snapshots unavailable',error);return null});if(!chain)chain=await Promise.race([chainRefresh,new Promise(resolve=>setTimeout(()=>resolve(null),2500))]);
    const ageMs=value=>{const time=Date.parse(value||'');return Number.isFinite(time)?Math.max(0,Date.now()-time):Infinity};
    const markChainStale=age=>{apiStaleCount++;if(Number.isFinite(age))apiStaleAgeMs=Math.max(apiStaleAgeMs,age)};
    if(chain){
      const priceAge=ageMs(chain.priceAt);if(priceAge>30*60000)markChainStale(priceAge);
      const dynamicAges=[...chain.dynamic.values()].map(x=>ageMs(x.captured_at));
      if(chain.dynamic.size<100||!dynamicAges.length||Math.max(...dynamicAges)>2*3600000)markChainStale(dynamicAges.length?Math.max(...dynamicAges):Infinity);
      const rootAge=ageMs(chain.rootBasket?.captured_at);if(rootAge>45*60000)markChainStale(rootAge);
    }
    const chainUsdPayload=chain?.taoUsd?.payload||null,chainUsd=Number(chainUsdPayload?.accepted_price_usd),chainUsdSnapshotAge=ageMs(chain?.taoUsd?.captured_at);
    const chainUsdFresh=!!chainUsdPayload?.fresh&&chainUsdSnapshotAge<30*60000&&Number.isFinite(chainUsd)&&chainUsd>0;
    const results=await Promise.allSettled([get('/subnets/latest'),get('/subnet-pools/latest'),chainUsdFresh?Promise.resolve(null):get('/tao/price/latest'),get('/subnet-emissions/latest')]);
    if(!chain)chain=await Promise.race([chainRefresh,new Promise(resolve=>setTimeout(()=>resolve(null),250))]);
    const val=i=>results[i].status==='fulfilled'?results[i].value:null;
    const sr=val(0),pr=val(1),tr=val(2),er=val(3);
    if(sr){const next=embedded(sr).map(normSub).filter(x=>Number.isFinite(x.netuid));if(next.length)all=next.filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1)}
    if(pr){const next=embedded(pr);if(next.length)pools=next}
    if(er)emissions=embedded(er);
    try{
      if(chain?.priceMap?.size){
        const chainDirectory=chainSubnetRows(chain),byNetuid=new Map(chainDirectory.map(x=>[x.netuid,x]));
        all.forEach(x=>{
          const direct=chain.priceMap.get(x.netuid),onchain=byNetuid.get(x.netuid);
          if(Number.isFinite(direct)&&direct>0)x.price=direct;
          if(onchain){x.name=onchain.name||x.name;x.symbol=onchain.symbol||x.symbol;x.github_repo=onchain.github_repo||x.github_repo;x.repo_url=onchain.github_repo||x.repo_url;x.logo_url=onchain.logo_url||x.logo_url;x.website=onchain.website||x.website;x.subnet_url=onchain.subnet_url||x.subnet_url;x.x_url=onchain.x_url||x.x_url;x.owner_hotkey=onchain.owner_hotkey||x.owner_hotkey;x.owner_coldkey=onchain.owner_coldkey||x.owner_coldkey;}
        });
      }
      const directPools=chain?chainPoolRows(chain):[];
      if(directPools.length){
        const merged=new Map(pools.map(p=>[normPool(p),p]));
        directPools.forEach(p=>merged.set(p.netuid,{...(merged.get(p.netuid)||{}),...p}));
        pools=[...merged.values()];
      }
      if(!all.length&&chain?.dynamic?.size>=100)all=chainSubnetRows(chain).map(normSub).filter(x=>x.netuid>=1);
    }catch(error){console.warn('Direct Subtensor snapshots unavailable',error)}
    if(!all.length)throw new Error('Données réseau non disponibles');
    const externalUsd=tr?Number(pick(tr,['price_usd','price','usd_price'])):null;
    if(chainUsdFresh){
      $('taoprice').textContent=money(chainUsd);
      $('taoprice').title='Prix oracle TAO/USD lu sur la blockchain · bloc '+(chainUsdPayload.fed_at_block??'—');
    }else if(Number.isFinite(externalUsd)&&externalUsd>0){
      $('taoprice').textContent=money(externalUsd);
      $('taoprice').title='Prix externe de secours ; oracle blockchain périmé ou indisponible';
    }else if(chainUsd>0&&Number.isFinite(chainUsd)){
      $('taoprice').textContent=money(chainUsd)+'*';
      $('taoprice').title='Dernier prix oracle blockchain conservé · bloc '+(chainUsdPayload.fed_at_block??'—')+' · âge snapshot '+Math.round(chainUsdSnapshotAge/60000)+' min';
    }
    const pm=new Map(pools.map(p=>[normPool(p),p]));
    all.forEach(x=>{const p=pm.get(x.netuid)||{};for(const [k,keys] of [['change24',['price_change_percent_24h']],['change7',['price_change_percent_1w']],['change30',['price_change_percent_30d']]]){const z=pick(p,keys);if(z!==null)x[k]=Number(z)}});
    $('subcount').textContent=all.length||'—';await loadVolumes();render();lastSuccessfulLoad=Date.now();
    const failed=results.filter(x=>x.status==='rejected').length;
    const stale=apiStaleCount>0||failed>0||!sr||!pr||(!tr&&!chainUsdFresh);
    const ageLabel=apiStaleAgeMs<3600000?Math.max(1,Math.round(apiStaleAgeMs/60000))+' min':Math.round(apiStaleAgeMs/3600000)+' h';$('updated').textContent=(stale?' · CACHE '+ageLabel:' · '+new Date().toLocaleTimeString('fr-FR'));
    const status=document.querySelector('header .status');if(status){status.style.color=stale?'#e7b45b':'var(--green)';status.firstChild.textContent=stale?'● MODE SECOURS ':'● LIVE DATA '}
    if(failed&&previousCount===0)$('count').textContent='Données partielles · nouvelle tentative automatique';
  }catch(e){
    $('count').textContent=all.length?'Source indisponible · affichage des dernières données':'Connexion en attente · nouvelle tentative automatique';
    if(all.length){await loadVolumes();render()}
    const status=document.querySelector('header .status');if(status){status.style.color='#e7b45b';status.firstChild.textContent='● MODE SECOURS '}
  }finally{apiLoading=false}
}
async function loadVolumes(){volumes=new Map();let total=0,net=0,has=0;for(const x of all){const v={buy_volume_24h_tao:pick(x.raw,['buy_volume_24h_tao']),sell_volume_24h_tao:pick(x.raw,['sell_volume_24h_tao'])};volumes.set(x.netuid,v);const buy=metric(v,['buy_volume_24h_tao']),sell=metric(v,['sell_volume_24h_tao']);if(buy!==null&&sell!==null){total+=buy+sell;net+=buy-sell;has++}}$('volume24').textContent=has?fmt(total,1)+' τ':'—';$('netflow24').textContent=has?(net>0?'+':'')+fmt(net,1)+' τ':'—';$('netflow24').className='kvalue '+(net>0?'pos':net<0?'neg':'')}
function volumeData(id){const v=volumes.get(id);if(!v)return {buy:null,sell:null,total:null,net:null};const b=metric(v,['buy_volume_24h_tao']),s=metric(v,['sell_volume_24h_tao']);return {buy:b,sell:s,total:b!==null&&s!==null?b+s:null,net:b!==null&&s!==null?b-s:null,raw:v}}
function emissionData(id){return emissions.find(e=>Number(pick(e,['netuid','subnet_id']))===id)||null}
function emissionFields(e){
 if(!e)return {tao:null,share:null};
 const tao=metric(e,['emissions_per_day_tao']);
 const raw=numericValue(e.emission_percent);
 let share=raw===null?null:(raw>1?raw/100:raw);
 if(share===null&&tao!==null){
  const total=emissions.reduce((sum,row)=>sum+(numericValue(row?.emissions_per_day_tao)||0),0);
  if(total>0)share=tao/total;
 }
 return {tao,share};
}
function updateBreadth(){const up=all.filter(x=>x.change24>0).length,down=all.filter(x=>x.change24<0).length,positive=all.filter(x=>volumeData(x.netuid).net>0).length,negative=all.filter(x=>volumeData(x.netuid).net<0).length;$('breadthup').textContent=up;$('breadthdown').textContent=down;$('breadthin').textContent=positive;$('breadthout').textContent=negative;}
const subnetHealth=new Map();
const sharedHealth=new Map();let sharedHealthLoading=false;
function healthFreshness(row){
 const explicit=String(row?.freshness||"").toLowerCase();
 if(["fresh","aging","stale","unverified"].includes(explicit))return explicit;
 const stamp=Date.parse(row?.verified_at||row?.observed_at||"");
 if(!Number.isFinite(stamp))return "unverified";
 const age=Date.now()-stamp;
 return age<=36*3600000?"fresh":age<=7*86400000?"aging":"stale";
}
function normalizeConfirmedMissingLinksRow(row){
 if(!row||!row.value||typeof row.value!=="object")return row;
 const detail=String(row.value.detail||"").toLowerCase();
 const missingGithub=row.indicator==="github"&&(detail.includes("dépôt github officiel non identifié")||detail.includes("aucun dépôt github officiel communiqué"));
 const missingX=row.indicator==="x"&&(detail.includes("aucun compte x officiel attribuable")||detail.includes("aucun compte x officiel communiqué")||detail.includes("compte ou flux x non attribuable"));
 const missingApi=row.indicator==="api"&&(detail.includes("aucune interface publique suivie par le registre")||detail.includes("aucune interface publique vérifiée dans le registre"));
 if(!missingGithub&&!missingX&&!missingApi)return row;
 const confirmedDetail=missingGithub?"Aucun dépôt GitHub officiel trouvé dans les répertoires publics contrôlés":missingX?"Aucun compte X officiel trouvé dans les répertoires publics contrôlés":"Aucune interface publique déclarée et suivie dans le registre contrôlé";
 return {...row,status:"red",verified_at:row.verified_at||row.updated_at||row.observed_at||null,value:{...row.value,absence_confirmed:true,detail:confirmedDetail}};
}
function normalizeOwnerLockRow(row){
 if(row?.indicator!=="lock"||!row.value||typeof row.value!=="object")return row;
 const source=String(row.source||"").toLowerCase();
 if(source.includes("hotkeylock + decayinghotkeylock + totalhotkeyalpha"))return row;
 return {...row,status:"unknown",verified_at:null,value:{...row.value,detail:"Ancienne mesure owner lock non alignée sur le TotalHotkeyAlpha du hotkey owner (owner + nominators) · nouvelle vérification en attente",revalidation_required:true}};
}
function normalizeOwnerEconomicsRow(row){
 if(row?.indicator!=="owner_economics"||!row.value||typeof row.value!=="object")return row;
 const points=Array.isArray(row.value.points)?row.value.points:[];
 const source=String(row.source||"").toLowerCase();
 const compact=typeof row.value.health_has_measured_owner_amount==="boolean";
 const extraAlpha=compact?Number(row.value.owner_extra_emission_alpha_30d||0):points.reduce((sum,p)=>{const n=Number(p?.owner_uid_alpha??0);return sum+(Number.isFinite(n)&&n>0?n:0)},0);
 const extraShare=compact?Number(row.value.owner_extra_emission_share_sum_30d||0):points.reduce((sum,p)=>{const n=Number(p?.owner_attributed_share??0);return sum+(Number.isFinite(n)&&n>0?n:0)},0);
 if(row.value.owner_extra_emission_detected===true||extraAlpha>1e-12||extraShare>1e-12)return {...row,status:"red",value:{...row.value,owner_extra_emission_detected:true,owner_extra_emission_alpha_30d:extraAlpha,owner_extra_emission_share_sum_30d:extraShare,detail:"ALERTE : émission supplémentaire attribuée à des UID détenus par l'owner, en plus de son cut protocolaire"}};
 const hasMeasuredOwnerAmount=compact?row.value.health_has_measured_owner_amount===true:points.some(p=>["owner_uid_alpha","owner_attributed_share","owner_cut_alpha","owner_validator_dividends_alpha"].some(key=>{const n=Number(p?.[key]);return Number.isFinite(n)&&n>0}));
 if(source.includes("metagraphed")&&!hasMeasuredOwnerAmount)return {...row,status:"unknown",verified_at:null,value:{...row.value,revalidation_required:true,detail:"Ancienne source Metagraphed : aucun montant owner positif confirmé sur la fenêtre · mesure économique en attente"}};
 return row;
}
function normalizeLegacyEmissionSplitRow(row){
 if(row?.indicator!=="emission_split"||!row.value||typeof row.value!=="object")return row;
 if(!String(row.source||"").toLowerCase().includes("metagraphed"))return row;
 const points=Array.isArray(row.value.points)?row.value.points:[];
 const measuredFields=["total_tao","uid_alpha","gamma_alpha","miner_alpha","owner_alpha","validator_alpha","burned_alpha","removed_alpha"];
 const hasPositiveAmount=typeof row.value.health_has_positive_emission_amount==="boolean"?row.value.health_has_positive_emission_amount:points.some(p=>measuredFields.some(key=>{const n=Number(p?.[key]);return Number.isFinite(n)&&n>0}));
 if(hasPositiveAmount)return row;
 return {...row,status:"unknown",verified_at:null,value:{...row.value,revalidation_required:true,detail:"Ancienne source Metagraphed : aucun montant d'émission positif confirmé sur la fenêtre · mesure en attente"}};
}
async function loadSharedHealth(){
 if(sharedHealthLoading)return;sharedHealthLoading=true;
 try{
  const response=await fetch('/api/health',{headers:{accept:'application/json'},cache:'no-store'});
  if(!response.ok)throw new Error('shared health unavailable');
  const payload=await response.json();const next=new Map();
  const snapshotMonitor=$('tz-snapshot-status');
  if(snapshotMonitor&&payload.market_snapshots){
   const marketDatasets=Array.isArray(payload.market_snapshots.datasets)?payload.market_snapshots.datasets:[];
   const chainDatasets=Array.isArray(payload.chain_snapshots?.datasets)?payload.chain_snapshots.datasets:[];
   const subnetDetailDataset=payload.subnet_details?[payload.subnet_details]:[];
   const names={tao_price:'Prix TAO',subnet_metrics:'Métriques des subnets',subnet_pools:'Pools des subnets',subnet_emissions:'Émissions des subnets',taoswap_network_metrics:'Métriques réseau Taoswap',taoswap_network_history_30d:'Historique réseau 30 jours',alpha_prices:'Prix Alpha on-chain',block_emission:'Émissions bloc',dynamic_info:'Métadonnées des subnets',emission_weights:'Poids d’émission',root_baskets:'Root Basket',root_basket_flows:'Flux Root Basket',root_basket_history:'Historique Root Basket',rpc_health:'Santé RPC',tao_usd_price:'Prix TAO on-chain',chain_events:'Événements blockchain',chain_activity:'Activité blockchain',taoswap_subnet_details:'Fiches Taoswap des subnets'};
   const describe=item=>{
    const age=item.age_seconds===null?'jamais':item.age_seconds<3600?Math.max(1,Math.round(item.age_seconds/60))+' min':Math.round(item.age_seconds/3600)+' h';
    return (names[item.dataset]||item.dataset)+': '+item.freshness+' · '+age+(item.last_error?' · dernière tentative en erreur':'');
   };
   const detail=[...marketDatasets,...chainDatasets,...subnetDetailDataset].map(describe);
   const status=payload.data_pipeline?.status||payload.market_snapshots.status;
   snapshotMonitor.textContent=status==='fresh'?' · Collectes centrales à jour':status==='degraded'?' · Collectes centrales dégradées':status==='aging'?' · Certaines données à actualiser':' · Collectes centrales indisponibles';
   snapshotMonitor.title=detail.join(' | ')||'Aucun état de collecte disponible';
  }
  const statusMap={red:'bad',yellow:'warn',green:'good',unknown:'unknown'};
  for(const rawRow of (payload.data||[])){
   const row=normalizeLegacyEmissionSplitRow(normalizeOwnerLockRow(normalizeOwnerEconomicsRow(normalizeConfirmedMissingLinksRow(rawRow))));
   const id=Number(row.netuid);if(!Number.isInteger(id))continue;
   const items=next.get(id)||{};
   const at=Date.parse(row.verified_at||row.updated_at||row.observed_at||'')||Date.now();
   const detail=row.value?.detail||row.value?.label||row.value?.summary||('Statut '+row.status);
   items[row.indicator]={status:statusMap[row.status]||'unknown',detail,at,source:row.source||'',value:row.value||null,freshness:healthFreshness(row),age_seconds:row.age_seconds??null};
   next.set(id,items);
  }
  for(const logo of (payload.logos||[])){
   const id=Number(logo.netuid);if(!Number.isInteger(id)||typeof logo.logo_url!=='string')continue;
   const items=next.get(id)||{};items.logo={status:'unknown',detail:'Logo officiel enregistré dans les métadonnées du subnet',value:{logo_url:logo.logo_url,name:logo.name||null,symbol:logo.symbol||null},source:'Métadonnées publiques du subnet'};next.set(id,items);
  }
  sharedHealth.clear();for(const [id,items] of next){const merged={...readSubnetHealth(id),...items};sharedHealth.set(id,merged);saveSubnetHealth(id,merged);}
  if(next.size)render();
 }catch(e){}finally{sharedHealthLoading=false}
}
async function loadSubnetHealth(id){const current=sharedHealth.get(Number(id))||{};if(current.github?.value&&Number.isFinite(Number(current.github.value.commits_30d)))return current.github;try{const response=await fetch('/api/health?netuid='+encodeURIComponent(id),{headers:{accept:'application/json'},cache:'no-store'});if(!response.ok)throw new Error('Health API '+response.status);const payload=await response.json(),items={...current},statusMap={red:'bad',yellow:'warn',green:'good',unknown:'unknown'};for(const rawRow of payload.data||[]){const row=normalizeLegacyEmissionSplitRow(normalizeOwnerLockRow(normalizeOwnerEconomicsRow(normalizeConfirmedMissingLinksRow(rawRow))));if(Number(row.netuid)!==Number(id))continue;const at=Date.parse(row.verified_at||row.updated_at||row.observed_at||'')||Date.now();items[row.indicator]={status:statusMap[row.status]||'unknown',detail:row.value?.detail||'',at,source:row.source||'',value:row.value||null,freshness:healthFreshness(row),age_seconds:row.age_seconds??null}}sharedHealth.set(Number(id),items);return items.github||null}catch(error){console.warn('Subnet health unavailable for SN'+id,error.message);return current.github||null}}
function readSubnetHealth(id){
 let local={};
 try{const x=JSON.parse(localStorage.getItem('taozoom:health:'+id)||'null');if(x&&Date.now()-x.savedAt<=7*86400000)local=x.items||{}}catch(e){}
 return {...local,...(sharedHealth.get(Number(id))||{})};
}
function saveSubnetHealth(id,items){
 try{localStorage.setItem('taozoom:health:'+id,JSON.stringify({savedAt:Date.now(),items}))}catch(e){}
}
function setSubnetHealth(id,key,status,detail){
 const items=readSubnetHealth(id);items[key]={status,detail:detail||'',at:Date.now()};saveSubnetHealth(id,items);
 const el=document.querySelector('[data-health="'+id+'-'+key+'"]');
 if(el){el.className='health-dot '+status;el.title=healthTitle(key,items[key]);}
}
function healthTitle(key,item){
 const labels={github:'GitHub',x:'X',api:'Disponibilité des interfaces publiques',owner:'Concentration de l’owner',lock:'Conviction owner',miners:'Mineurs rémunérés',burn:'Burns / buybacks',owner_economics:'Économie owner'};
 if(!item)return labels[key]+': non vérifié · aucune donnée exploitable';
 const when=new Date(item.at||Date.now()).toLocaleString('fr-FR');
 const states={green:'VERT · signal confirmé / seuil atteint',good:'VERT · signal confirmé / seuil atteint',yellow:'JAUNE · signal intermédiaire',warn:'JAUNE · signal intermédiaire',red:'ROUGE · signal défavorable confirmé',bad:'ROUGE · signal défavorable confirmé',unknown:'BLEU · donnée non vérifiée'};
 const raw=String(item.status||'unknown');
 const freshness={fresh:'donnée fraîche',aging:'donnée à actualiser',stale:'donnée périmée',unverified:'fraîcheur non vérifiée'}[item.freshness||'unverified'];
 const age=Number.isFinite(Number(item.age_seconds))&&item.age_seconds!==null?' · âge '+(item.age_seconds<3600?Math.round(item.age_seconds/60)+' min':Math.round(item.age_seconds/3600)+' h'):'';
 const notes={github:" · vert = dépôt officiel identifié avec au moins un commit sur 30 jours",x:" · vert = compte ou publication officielle attribuable",api:" · vert = au moins une interface fonctionnelle et aucune interface en échec",owner:" · vert = identité owner et part de supply mesurées ; la concentration reste à interpréter",lock:" · vert = auto-lock actif ou au moins 50 % de l’Alpha du hotkey owner verrouillée",miners:" · vert = au moins 20 coldkeys avec incentive mineur positif",burn:" · vert = couverture complète et burn ou achat owner mesuré"};const note=notes[key]||"";
 const source=item.source?' · source : '+item.source:'';
 const refreshError=item.value&&item.value.last_refresh_error?' · dernier échec de mise à jour : '+item.value.last_refresh_error:'';
 const coverageMissing=key==='owner_economics'?item.value?.coverage_complete_30d!==true:key==='emission_split'?!(Array.isArray(item.value?.complete_windows)?[1,7,30].every(day=>item.value.complete_windows.includes(day)):Array.isArray(item.value?.windows)&&[1,7,30].every(day=>item.value.windows.some(w=>w&&w.window_days===day&&w.validated_complete===true))):false;
 const isGreen=raw==='green'||raw==='good';
 const neutralized=(item.freshness==='stale'||item.freshness==='unverified')?' · couleur neutralisée : mesure trop ancienne ou non vérifiée':isGreen&&coverageMissing?' · vert neutralisé : couverture 30 jours non démontrée':'';
 return labels[key]+': '+(isGreen&&coverageMissing?'NON VÉRIFIÉ':(states[raw]||states.unknown))+' · '+(item.detail||'Détail non publié')+note+' · '+freshness+age+' · mesure du '+when+source+refreshError+neutralized;
}
const HEALTH_GLYPHS={"github":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M12 .9a11.1 11.1 0 0 0-3.5 21.6c.5.1.7-.2.7-.5v-2.1c-3.1.7-3.8-1.3-3.8-1.3-.5-1.3-1.2-1.6-1.2-1.6-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 1.7 2.6 1.2 3.2.9.1-.7.4-1.2.7-1.5-2.5-.3-5.1-1.2-5.1-5.5 0-1.2.4-2.2 1.2-3-.2-.3-.5-1.4.1-3 0 0 .9-.3 3.1 1.2a10.6 10.6 0 0 1 5.5 0c2.1-1.5 3-1.2 3-1.2.6 1.6.3 2.7.1 3 .7.8 1.2 1.8 1.2 3 0 4.3-2.6 5.2-5.1 5.5.4.4.8 1 .8 2.1V22c0 .3.2.6.8.5A11.1 11.1 0 0 0 12 .9Z\"/></svg>","x":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 14.7 5.6 22H2.5l7.2-8.3L1.8 2h6.4l4.4 6.8L18.9 2Zm-1.1 17.9h1.7L7.3 4H5.4l12.4 15.9Z\"/></svg>","api":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M4 3h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 10h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Zm2-7v2h2V6H6Zm0 10v2h2v-2H6Zm5-10v2h7V6h-7Zm0 10v2h7v-2h-7Z\"/></svg>","owner":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"m3 6 5.1 4.1L12 3l3.9 7.1L21 6l-1.7 12H4.7L3 6Zm2.2 14h13.6v2H5.2v-2Z\"/></svg>","lock":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M7 10V7a5 5 0 0 1 10 0v3h1.5A1.5 1.5 0 0 1 20 11.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20.5v-9A1.5 1.5 0 0 1 5.5 10H7Zm2 0h6V7a3 3 0 0 0-6 0v3Z\"/></svg>","miners":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M14.2 2.2a1 1 0 0 1 1.4 0l2.2 2.2a1 1 0 0 1 0 1.4l-1.3 1.3 2.7 2.7-2.1 2.1-2.7-2.7-5.7 5.7 2.7 2.7-2.1 2.1-2.7-2.7-1.3 1.3a1 1 0 0 1-1.4 0l-2.2-2.2a1 1 0 0 1 0-1.4L14.2 2.2ZM3 20h8v2H3v-2Z\"/></svg>","burn":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M13.2 2.2c.7 4.1-2.1 5.4-2.1 8.1 0 1.1.7 1.9 1.7 2.2-.1-2.3 1.5-3.8 2.9-5.1 2 2.2 3.3 4.5 3.3 7.2A7 7 0 0 1 5 14.7c0-2.4 1.2-4.6 3.7-7.1-.1 2.5.3 3.5 1.2 4.2.2-3.6 3.8-5.2 3.3-9.6Z\"/></svg>"};
function healthDisplayStatus(key,item,raw){
 const value=item?.value&&typeof item.value==="object"?item.value:{};
 const detail=String(value.detail||item?.detail||"");
 const freshness=item?.freshness||"unverified";
 if(freshness==="stale"||freshness==="unverified")return "unknown";
 if(raw==="red"||raw==="bad")return "bad";
 if(key==="github"){
  const commits=Number(value.commits_30d);
  if(value.repository&&Number.isFinite(commits))return commits>0?"good":"bad";
 }
 if(key==="x"){
  const account=String(value.handle||value.username||value.account||value.account_handle||"");
  if(value.absence_confirmed===true)return "bad";
  if(account||/@[A-Za-z0-9_]{2,}/.test(detail))return "good";
 }
 if(key==="api"){
  const total=Number(value.surfaces_total),ok=Number(value.surfaces_ok),failed=Number(value.surfaces_failed),verified=Number(value.surfaces_verified);
  if(Number.isFinite(total)&&total>0&&verified>0){
   if(failed>=total)return "bad";
   if(failed===0&&ok>0)return "good";
   return "warn";
  }
 }
 if(key==="burn"){
  const fields=value.field_coverage&&typeof value.field_coverage==="object"?Object.values(value.field_coverage):[];
  const complete=value.coverage==="complete"&&fields.length>=5&&fields.every(Boolean)&&(!Array.isArray(value.missing_fields)||value.missing_fields.length===0)&&value.stale!==true;
  const burn=Number(value.alpha_burn_30d),buyback=Number(value.buyback_tao_30d),ownerBuy=Number(value.owner_pool_buys_tao_30d);
  if(complete&&[burn,buyback,ownerBuy].some(n=>Number.isFinite(n)&&n>0))return "good";
 }
 if(key==="lock"){
  const ratio=Number(value.owner_locked_ratio_pct);
  const auto=value.owner_cut_auto_lock_enabled===true||value.owner_auto_lock_enabled===true;
  const decaying=value.owner_lock_decaying===true;
  if(decaying||(Number.isFinite(ratio)&&ratio<10))return "bad";
  if(auto||(Number.isFinite(ratio)&&ratio>=50))return "good";
  if(Number.isFinite(ratio))return "warn";
 }
 if(key==="miners"){
  const count=Number(value.rewarded_miners??value.miner_count??value.coldkeys_with_positive_incentive);
  const parsed=detail.match(/(\\d+) coldkey\\(s\\) distincte\\(s\\) avec incentive mineur positif/i);
  const measured=Number.isFinite(count)?count:parsed?Number(parsed[1]):null;
  if(measured!==null)return measured>=20?"good":measured>0?"warn":"bad";
 }
 if(key==="owner"){
  const pct=detail.match(/Owner\\s+([0-9]+(?:[.,][0-9]+)?)% de la supply/i);
  if(value.owner_coldkey&&pct)return "good";
 }
 const completeWindows=Array.isArray(value.complete_windows)?value.complete_windows:Array.isArray(value.windows)?value.windows.filter(w=>w&&w.validated_complete===true).map(w=>Number(w.window_days)):[];
 const coverageVerified=key==="owner_economics"?value.coverage_complete_30d===true:key==="emission_split"?[1,7,30].every(day=>completeWindows.includes(day)):true;
 const isGreen=raw==="green"||raw==="good";
 if(isGreen&&!coverageVerified)return "unknown";
 return ({green:"good",yellow:"warn",red:"bad",good:"good",warn:"warn",bad:"bad",unknown:"warn"})[raw]||"unknown";
}
function healthDot(id,key,glyph){
 const item=readSubnetHealth(id)[key],raw=item&&item.status?item.status:"unknown";
 const freshness=item?.freshness||"unverified";
 const status=healthDisplayStatus(key,item,raw);
 return '<span class="health-dot '+status+'" data-health="'+id+'-'+key+'" data-freshness="'+freshness+'" title="'+esc(healthTitle(key,item))+'">'+(HEALTH_GLYPHS[key]||glyph)+'</span>';
}
function healthCell(id){return '<div class="health-icons">'+healthDot(id,"github","GH")+healthDot(id,"x","𝕏")+healthDot(id,"api","API")+healthDot(id,"owner","👑")+healthDot(id,"lock","🔒")+healthDot(id,"miners","⛏")+healthDot(id,"burn","💣")+healthDot(id,"owner_economics","$")+'</div>';}
function subnetMark(x){const label=String(x.symbol||x.name||'α').replace(/[^A-Za-z0-9]/g,'').slice(0,2).toUpperCase()||'α';const hue=(Math.abs(Number(x.netuid)||0)*47+193)%360;const fallback='<span class="subnet-mark-fallback">'+esc(label)+'</span>';const logo=x.logoUrl||readSubnetHealth(x.netuid).logo?.value?.logo_url||subnetLogoUrl(x.raw);return '<span class="subnet-mark" style="--subnet-hue:'+hue+'" aria-label="Logo du subnet '+x.netuid+'" title="SN '+x.netuid+'">'+(logo?'<img class="subnet-logo-img" src="'+esc(logo)+'" alt="Logo SN '+x.netuid+'" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">':'')+fallback+'</span>'}
function render(){all.forEach(x=>{const repo=readSubnetHealth(x.netuid).github?.value?.repository;if(repo)x.repo=repo});updateBreadth();const q=$('search').value.toLowerCase(),f=$('filter').value;let list=all.filter(x=>{const v=volumeData(x.netuid);return (String(x.netuid).includes(q)||x.name.toLowerCase().includes(q)||x.symbol.toLowerCase().includes(q))&&(f==='all'||(f==='up'?x.change24>0:f==='down'?x.change24<0:f==='inflow'?v.net>0:f==='outflow'?v.net<0:!!repoParts(x.repo)))});const order=$('sort')?.value||'netuid';list.sort((a,b)=>{if(order==='volume')return (volumeData(b.netuid).total??-Infinity)-(volumeData(a.netuid).total??-Infinity);if(order==='inflow')return (volumeData(b.netuid).net??-Infinity)-(volumeData(a.netuid).net??-Infinity);if(order==='outflow')return (volumeData(a.netuid).net??Infinity)-(volumeData(b.netuid).net??Infinity);if(order==='emission')return (emissionFields(emissionData(b.netuid)).tao??-Infinity)-(emissionFields(emissionData(a.netuid)).tao??-Infinity);if(order==='change')return (b.change24??-Infinity)-(a.change24??-Infinity);return a.netuid-b.netuid});$('count').textContent=list.length+' / '+all.length+' subnets';$('rows').innerHTML=list.map(x=>{const p=pools.find(p=>normPool(p)===x.netuid)||{},r=reserve(p),lp=numericValue(pick(p,['price_tao','alpha_price_tao','price'])),ownerHaircut=ownerHaircutCache.get(x.netuid),v=volumeData(x.netuid),em=emissionFields(emissionData(x.netuid)),gh=repoParts(x.repo)?'<a href="'+esc(x.repo)+'" target="_blank" rel="noopener" onclick="event.stopPropagation()">GitHub ↗</a>':'<span class="muted">—</span>';return '<tr data-id="'+x.netuid+'"><td><div class="subnet-identity">'+subnetMark(x)+'<span class="subnet-identity-copy"><span class="name">SN '+x.netuid+'</span><span class="ticker">'+esc(x.name)+' · '+esc(x.symbol)+'</span></span></div></td><td>'+healthCell(x.netuid)+'</td><td>'+window.tzFormatAlphaPrice(x.price,6)+'</td><td class="'+(x.change24>0?'pos':x.change24<0?'neg':'muted')+'">'+signed(x.change24)+'%</td><td class="'+(x.change7>0?'pos':x.change7<0?'neg':'muted')+'">'+signed(x.change7)+'%</td><td class="'+(x.change30>0?'pos':x.change30<0?'neg':'muted')+'">'+signed(x.change30)+'%</td><td>'+window.tzFormatTao(v.total,2)+'</td><td class="pos">'+window.tzFormatTao(v.buy,2)+'</td><td class="neg">'+window.tzFormatTao(v.sell,2)+'</td><td class="'+(v.net>0?'pos':v.net<0?'neg':'muted')+'">'+(window.__tzCurrencyMode==='usd'&&window.__tzTaoUsd>0?window.tzFormatTao(v.net,2):signed(v.net,2))+'</td><td>'+window.tzFormatTao(em.tao,4)+'</td><td>'+ (em.share===null?'—':fmt(em.share*100,3)+'%')+'</td><td>'+window.tzFormatAlphaPrice(lp,6)+'</td><td class="muted" data-owner-haircut="'+x.netuid+'">'+(typeof ownerHaircut==='number'?fmt(ownerSellImpactPercent(p,ownerHaircut),2)+'%':ownerHaircut==='loading'?'Calcul…':'—')+'</td><td>'+(r!==null?window.tzFormatTao(r,2):'—')+'</td></tr>'}).join('')||'<tr><td colspan="15" class="muted">Aucun résultat.</td></tr>';document.querySelectorAll('tbody tr[data-id]').forEach(tr=>tr.addEventListener('click',()=>openDetail(Number(tr.dataset.id))));observeOwnerHaircuts()}
$('search').addEventListener('input',render);$('filter').addEventListener('change',render);$('sort').addEventListener('change',render);$('refresh').onclick=load;
async function loadEconomics(id){
 const box=$('econarea');if(!box)return;box.innerHTML='<div class="small">Chargement des snapshots économiques on-chain…</div>';
 try{
  const response=await fetch('/api/economics?netuid='+encodeURIComponent(id),{cache:'no-store'});
  if(!response.ok)throw new Error('Source indisponible ('+response.status+')');
  const d=await response.json();if(selected!==id)return;
  // Les champs burn/buyback ne sont affichés que lorsqu'une mesure exploitable est disponible ; les parts d'émission sont lues directement sur la blockchain.
  const card=(label,value,note='')=>'<div class="detail"><span class="klabel">'+label+'</span><strong>'+value+'</strong>'+(note?'<div class="small">'+note+'</div>':'')+'</div>';
  // Les quantités Alpha (dTAO) sont aussi valorisées en TAO au prix spot du subnet.
  // Les montants TAO sont réciproquement exprimés en équivalent Alpha lorsque le prix est disponible.
  const subnetPrice=Number((all||[]).find(x=>Number(x.netuid)===Number(id))?.price);
  const pairedMetric=(value,unit)=>{
   if(value===null||value===undefined||value===''||!Number.isFinite(Number(value)))return 'Non publié';
   const n=Number(value),primary=fmt(n,4)+unit;
   if(!(subnetPrice>0))return primary+' · équivalent indisponible';
   if(unit.includes('α'))return primary+' · ≈ '+fmt(n*subnetPrice,6)+' τ';
   if(unit.includes('τ'))return primary+' · ≈ '+fmt(n/subnetPrice,4)+' α (dTAO)';
   return primary;
  };
  const chainBurnRow=readSubnetHealth(id).burn||null;
  const chainBurn=chainBurnRow?.value||{};
  const chainMetric=(value,unit)=>pairedMetric(value,unit);
  const chainCoverage=({complete:'Complète',partial:'Partielle',stale:'Dernière mesure conservée · source actuellement indisponible',none:'Aucune donnée exploitable',unavailable:'Sources indisponibles'})[chainBurn.coverage]||'Non documentée';
  const chainVerified=chainBurnRow?.at?new Date(chainBurnRow.at).toLocaleString('fr-FR'):'Horodatage non disponible';
  const chainMissing=Array.isArray(chainBurn.missing_fields)&&chainBurn.missing_fields.length?' · Champs absents : '+chainBurn.missing_fields.join(', '):'';
  const chainFallback=chainBurn.fallback_metrics||null;
  const chainFallbackNote=chainFallback?'<div class="small" style="margin-top:7px">Mesure complémentaire non reconstruite par l’indexeur autonome : burn '+(chainFallback.alpha_burn_30d===null||chainFallback.alpha_burn_30d===undefined?'non publié':fmt(chainFallback.alpha_burn_30d,4)+' α')+' · buybacks '+(chainFallback.buybacks_30d===null||chainFallback.buybacks_30d===undefined?'non publiés':fmt(chainFallback.buybacks_30d,4)+' τ')+'. Ces chiffres ne remplacent pas les champs on-chain détaillés.</div>':'';
  const chainSource='Mesure complémentaire ; burn et buyback ne sont pas encore reconstruits par l’indexeur autonome';
  const chainBurnCards=card('Burn réseau · Alpha détruits',chainMetric(chainBurn.alpha_burn_30d,' α'),'Burn Alpha 30 jours, hors buyback owner')+
   card('Buyback owner · TAO',chainMetric(chainBurn.buybacks_30d,' τ'),'Montant TAO déclaré par le champ owner_buyback_burn')+
   card('Buyback owner · Alpha',chainMetric(chainBurn.buyback_alpha_30d,' α'),'Alpha associés au buyback owner brûlé')+
   card('Achats bruts du pool · TAO',chainMetric(chainBurn.owner_pool_buys_tao_30d,' τ'),'Achats owner dans le pool : ne signifient pas à eux seuls un burn')+
   card('Achats bruts du pool · Alpha',chainMetric(chainBurn.owner_pool_buys_alpha_30d,' α'),'Alpha achetés dans le pool, affichés séparément du burn');
  const chainBurnSection='<section style="margin-bottom:16px"><h4 style="margin:0 0 8px;color:var(--green)">Mesures complémentaires · 30 jours</h4><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px">'+chainBurnCards+'</div><div class="small" style="margin-top:7px">Couverture : '+esc(chainCoverage)+' · Dernière vérification : '+esc(chainVerified)+' · Source : '+esc(chainSource)+esc(chainMissing)+'. Une valeur à 0 est une mesure nulle ; « Non publié » signifie que le champ est absent.</div>'+chainFallbackNote+'</section>';

  const alpha=d.alphaBurn30d?(d.alphaBurn30d.value!=null?pairedMetric(d.alphaBurn30d.value,' α'):d.alphaBurn30d.display+' α · équivalent TAO non calculé'):'—',buy=d.buybacks30d?(d.buybacks30d.value!=null?pairedMetric(d.buybacks30d.value,' τ'):d.buybacks30d.display+' τ · équivalent dTAO non calculé'):'—',buyNote=d.buybacksUsd30d?d.buybacksUsd30d.display+' · agrégat tao.eco, distinct des champs on-chain détaillés ci-dessus':'Donnée non publiée',em=d.emissions30d?d.emissions30d.display+' τ':'—',coverage=d.coveragePct===null?'—':fmt(d.coveragePct,2)+'%',ownerShare=d.ownerBuybackSharePct===null?'Non publié':fmt(d.ownerBuybackSharePct,2)+'%',ownerNote=d.ownerBuyCount===null?'Part owner non publiée':d.ownerBuyCount+' opération(s) · données complémentaires';
  const revenues=(d.revenues||[]).map(x=>card('Revenu externe · '+x.status.toUpperCase(),esc(x.display),'Revenu externe déclaré')).join('');
  const oe=d.ownerEconomics||null,es=d.emissionSplit||null,ol=oe&&(oe.latest||(oe.points||[])[0]),sp=es&&(es.points||[])[0];
  const pct=v=>v===null||v===undefined||v===''?'—':Number.isFinite(Number(v))?fmt(Number(v)*100,2)+'%':'—',num=(v,suffix='')=>v===null||v===undefined||v===''?'—':Number.isFinite(Number(v))?fmt(Number(v),2)+suffix:'—';
  const ownerCards=ol?card('Cut protocole owner',pct(ol.owner_cut_share),'Part reconstruite du budget d’émission')+card('Cut owner estimé',(ol.owner_cut_alpha==null?'—':pairedMetric(ol.owner_cut_alpha,' α')+' /j'),'Montant reconstruit, pas un revenu net')+card('Émission vers UID attribué',(ol.owner_uid_alpha==null?'—':pairedMetric(ol.owner_uid_alpha,' α')+' /j'),'Mesure neuron_daily · ne prouve pas la propriété économique')+card('Part attribuée au hotkey',pct(ol.owner_attributed_share),'Part reconstruite; attribution parfois non résolue')+card('UID owner observés',String(ol.owner_uid_count??'—'),'Nombre de positions identifiées'):card('Économie owner','Non disponible','Aucune mesure enregistrée pour ce subnet');
  const ownerSection='<section style="margin-top:16px"><h4 style="margin:0 0 8px;color:var(--green)">Économie owner · L1 / L2</h4><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px">'+ownerCards+'</div><div class="small" style="margin-top:7px">'+esc(oe?.interpretation||'Données owner non disponibles ou attribution incomplète')+' · '+esc(oe?.point_count??0)+' point(s) historique(s) · '+esc(oe?.updated_at||'horodatage non communiqué')+'</div></section>';
  const splitCards=sp?card('Part owner',pct(sp.owner_share),'Reconstituée')+card('Part validateurs',pct(sp.validator_share),'Répartition mesurée / reconstruite selon la source')+card('Part mineurs',pct(sp.miner_share),'Répartition mesurée / reconstruite selon la source')+card('Mineur médian',num(es?.miner_earnings?.p50_usd_day,' $/j'),'Estimation reconstruite')+card('Top mineur',num(es?.miner_earnings?.top_usd_day,' $/j'),'Estimation reconstruite'):card('Répartition des émissions','Non disponible','Aucune mesure enregistrée pour ce subnet');
  const splitSection='<section style="margin-top:16px"><h4 style="margin:0 0 8px;color:var(--green)">Répartition des émissions</h4><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px">'+splitCards+'</div><div class="small" style="margin-top:7px">'+esc(es?.detail||'Données de répartition non disponibles')+' · '+esc(es?.point_count??0)+' point(s) sur la fenêtre demandée · '+esc(es?.updated_at||'horodatage non communiqué')+'</div></section>';
  
  const missing=(d.alphaBurn30d||d.buybacks30d||d.emissions30d)?'':'<div class="small">Aucune mesure exploitable détectée pour ce subnet. Une donnée absente ne signifie pas zéro.</div>';
  box.innerHTML=chainBurnSection+'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px">'+card('Alpha brûlé · 30 jours',alpha,'Mesure complémentaire · voir la section on-chain ci-dessus')+card('Buybacks agrégés',buy,buyNote)+card('Émissions · 30 jours',em,'Subvention réseau en TAO')+card('Couverture buybacks',coverage,'Buybacks ÷ émissions')+card('Part owner des buybacks',ownerShare,ownerNote)+revenues+'</div>'+ownerSection+splitSection+missing+'<div class="small" style="margin-top:10px">Snapshots blockchain · '+esc(d.updated||'Horodatage non communiqué')+'. Les revenus « reported » sont déclarés/publiés ; les « estimates » sont des estimations externes. La part owner est le pourcentage des buybacks signé par la coldkey owner, lorsqu’une mesure est disponible. Horodatage du classement owner : '+esc(d.ownerSourceUpdated||'non communiqué')+'.</div><div style="margin-top:10px;display:flex;gap:12px;flex-wrap:wrap"></div>';
 }catch(error){if(selected!==id)return;box.innerHTML='<div class="small">Les snapshots économiques on-chain sont temporairement indisponibles. Aucun chiffre n’est remplacé par zéro.</div><div style="margin-top:10px"></div>'}
}

const marketActivityCache=new Map();
function activityValue(obj,keys){
 const raw=deepValue(obj,keys);
 if(raw===null)return null;
 const v=raw&&typeof raw==='object'?pick(raw,['current_value','current','total','value','amount','sum','volume']):raw;
 if(v===null)return null;
 const n=Number(v);if(!Number.isFinite(n))return null;
 const key=keys.find(k=>deepValue(obj,[k])!==null)||'';
 return key.endsWith('_rao')?n/1e9:n;
}
function marketActivityFallback(id,period){
 const subnet=all.find(s=>s.netuid===id),raw=subnet?.raw||{},v=volumeData(id);
 if(period==='24h'){
  const buy=v.buy??activityValue(raw,['buy_volume_24h_tao_rao','buy_volume_24h_tao']);
  const sell=v.sell??activityValue(raw,['sell_volume_24h_tao_rao','sell_volume_24h_tao']);
  return {buy,sell,total:buy!==null&&sell!==null?buy+sell:(v.total??activityValue(raw,['volume_24h_tao_rao','volume_24h_tao'])),buys:null,sells:null,buyers:null,sellers:null,traders:null};
 }
 const suffix=period==='30d'?'30d':'7d';
 const buy=activityValue(raw,['buy_volume_'+suffix+'_tao_rao','buy_volume_'+suffix+'_tao']);
 const sell=activityValue(raw,['sell_volume_'+suffix+'_tao_rao','sell_volume_'+suffix+'_tao']);
 return {buy,sell,total:buy!==null&&sell!==null?buy+sell:activityValue(raw,['volume_'+suffix+'_tao_rao','volume_'+suffix+'_tao','volume_'+suffix]),buys:null,sells:null,buyers:null,sellers:null,traders:null};
}
async function loadMarketActivity(id,period){
 const box=$('marketactivity');if(!box)return;
 document.querySelectorAll('[data-market-period]').forEach(b=>b.classList.toggle('active',b.dataset.marketPeriod===period));
 const key=id+'|'+period,cached=marketActivityCache.get(key);
 if(cached&&Date.now()-cached.at<120000){renderMarketActivity(cached.data,period);return}
 box.innerHTML='<div class="bubble-empty">Chargement des volumes…</div>';
 const end=new Date(),days=period==='24h'?1:period==='30d'?30:7,start=new Date(end.getTime()-days*86400000);
 // L’API accepte uniquement les résolutions 1h et 1d (pas 6h).
 const resolution=period==='24h'?'1h':'1d';
 const params=new URLSearchParams({start:start.toISOString(),end:end.toISOString(),resolution});
 try{
  const raw=await get('/bittensor/subnets/'+id+'/trading-volume?'+params.toString());
  const data={
   buy:activityValue(raw,['buy_volume_tao_rao','buy_volume_rao','buy_volume_tao','tao_buy_volume','buy_volume','buy_tao','buy_amount_tao','buy_amount_rao','buy_volume_24h_tao_rao']),
   sell:activityValue(raw,['sell_volume_tao_rao','sell_volume_rao','sell_volume_tao','tao_sell_volume','sell_volume','sell_tao','sell_amount_tao','sell_amount_rao','sell_volume_24h_tao_rao']),
   total:activityValue(raw,['volume_tao_rao','total_volume_tao_rao','volume_rao','total_volume_rao','volume_tao','total_volume','volume']),
   buys:activityValue(raw,['buy_count','buy_trades_count','buys_count','number_of_buys','buy_trades','buys']),
   sells:activityValue(raw,['sell_count','sell_trades_count','sells_count','number_of_sells','sell_trades','sells']),
   buyers:activityValue(raw,['unique_buyers','unique_buyers_count','buyers_count','buyer_count','distinct_buyers']),
   sellers:activityValue(raw,['unique_sellers','unique_sellers_count','sellers_count','seller_count','distinct_sellers']),
   traders:activityValue(raw,['unique_traders','unique_traders_count','traders_count','distinct_traders'])
  };
  if(data.total===null&&data.buy!==null&&data.sell!==null)data.total=data.buy+data.sell;
  const fallback=marketActivityFallback(id,period);
  for(const field of ['buy','sell','total','buys','sells','buyers','sellers','traders'])if(data[field]===null)data[field]=fallback[field];
  marketActivityCache.set(key,{at:Date.now(),data});renderMarketActivity(data,period);
 }catch(e){
  const fallback=marketActivityFallback(id,period);
  if(fallback.buy!==null||fallback.sell!==null||fallback.total!==null){marketActivityCache.set(key,{at:Date.now(),data:fallback});renderMarketActivity(fallback,period)}
  else box.innerHTML='<div class="bubble-empty">Volume non communiqué pour cette période. Les données ne sont pas estimées ni remplacées par zéro.</div>';
 }
}
function renderMarketActivity(data,period){
 const d=data||{},buy=numericValue(d.buy),sell=numericValue(d.sell),total=numericValue(d.total)??(buy!==null&&sell!==null?buy+sell:null);
 const buys=numericValue(d.buys),sells=numericValue(d.sells),buyers=numericValue(d.buyers),sellers=numericValue(d.sellers),traders=numericValue(d.traders);
 let bars='';
 if(buy!==null&&sell!==null){
  bars=comparisonBar(buy,sell,['Achats','Ventes'],[fmt(buy,1)+' τ',fmt(sell,1)+' τ']);
 }else if(total!==null){
  const width=total>0?100:0;
  bars='<div class="comparison-bar-block"><div class="comparison-bar-labels"><span><b>Volume total</b><strong>'+fmt(total,1)+' τ</strong></span></div><div class="comparison-bar-track" role="img" aria-label="Volume total '+fmt(total,1)+' TAO"><span class="comparison-bar-buy" style="width:'+width+'%"></span></div></div>';
 }
 const cards=[];
 if(total!==null)cards.push(['Volume total',fmt(total,1)+' τ']);
 if(buys!==null)cards.push(['Nombre d’achats',fmt(buys,0)]);
 if(sells!==null)cards.push(['Nombre de ventes',fmt(sells,0)]);
 if(buyers!==null)cards.push(['Acheteurs uniques',fmt(buyers,0)]);
 if(sellers!==null)cards.push(['Vendeurs uniques',fmt(sellers,0)]);
 if(traders!==null)cards.push(['Traders uniques',fmt(traders,0)]);
 const periodLabel=period==='24h'?'24 dernières heures':period==='30d'?'30 derniers jours':'7 derniers jours';
 if(!bars&&!cards.length){$('marketactivity').innerHTML='<div class="bubble-empty">Volume non communiqué pour cette période. Les données ne sont pas estimées ni remplacées par zéro.</div>';return}
 $('marketactivity').innerHTML=(bars?'<div class="market-comparisons">'+bars+'</div>':'')+(cards.length?'<div class="market-activity-grid">'+cards.map(([k,v])=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+v+'</strong></div>').join('')+'</div>':'')+'<div class="small market-source">'+periodLabel+' · Achats et ventes séparés uniquement lorsque les deux mesures sont disponibles.</div>';
}

function comparisonBar(buy,sell,labels=['Achats','Ventes'],values=null){
 const a=numericValue(buy),b=numericValue(sell),sum=(a??0)+(b??0),valid=a!==null&&b!==null&&sum>0;
 const left=valid?a/sum*100:0,right=valid?b/sum*100:0;
 const shown=values||[a===null?'—':fmt(a,2),b===null?'—':fmt(b,2)];
 return '<div class="comparison-bar-block"><div class="comparison-bar-labels"><span><b>'+esc(labels[0])+'</b><strong>'+(valid?shown[0]:'—')+'</strong></span><span><b>'+esc(labels[1])+'</b><strong>'+(valid?shown[1]:'—')+'</strong></span></div><div class="comparison-bar-track" role="img" aria-label="'+esc(labels[0]+' '+shown[0]+' ; '+labels[1]+' '+shown[1])+'">'+(valid?'<span class="comparison-bar-buy" style="width:'+left+'%"></span><span class="comparison-bar-sell" style="width:'+right+'%"></span>':'<span class="comparison-bar-unknown"></span>')+'</div></div>';
}
function progressBar(value,label){
 const n=numericValue(value);if(n===null)return '';
 const pct=Math.max(0,Math.min(100,n>1?n:n*100));
 return '<div class="percentage-progress"><div><span>'+esc(label)+'</span><strong>'+fmt(pct,2)+'%</strong></div><div class="percentage-progress-track"><span style="width:'+pct+'%"></span></div></div>';
}

const taoswapSubnetCache=new Map(),taoswapSubnetCacheAt=new Map();
function numericValue(value){if(value===null||value===undefined||value===''||typeof value==='boolean')return null;const n=Number(value);return Number.isFinite(n)?n:null}
function firstValue(objects,keys){for(const obj of objects){const v=pick(obj,keys);if(v!==null&&v!==undefined&&v!=='')return v}return null}
function externalHttpUrl(value){
 if(value&&typeof value==='object')value=value.url||value.href||value.value;
 if(typeof value!=='string')return null;
 let raw=value.trim();if(!raw)return null;
 if(!/^https?:\/\//i.test(raw)){if(!/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}(?:[/:?#].*)?$/i.test(raw))return null;raw='https://'+raw}
 try{const u=new URL(raw);if(!['http:','https:'].includes(u.protocol))return null;return u.toString()}catch{return null}
}
function subnetSocialLinks(id,taoData){
 const x=all.find(s=>s.netuid===id),raw=x?.raw||{},identities=[taoData?.identity,taoData?.subnet_identity,raw.identity,raw.subnet_identity,raw.subnetIdentity].filter(v=>v&&typeof v==='object'),sources=[taoData||{},raw,...identities];
 const github=externalHttpUrl(firstValue(sources,['repo_url','github_repo','github_url','github']));
 let xValue=firstValue(sources,['x_url','twitter_url','twitter','x','twitter_handle','x_handle','x_id']);
 let xUrl=externalHttpUrl(xValue);
 if(!xUrl&&typeof xValue==='string'){const handle=xValue.trim().replace(/^@/,'');if(/^[A-Za-z0-9_]{1,15}$/.test(handle))xUrl='https://x.com/'+encodeURIComponent(handle)}
 const website=externalHttpUrl(firstValue(sources,['website_url','website','subnet_url','homepage','web','external_url','url']));
 const link=(label,url,detail)=>'<a class="subnet-social-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer"><b>'+label+' ↗</b><span>'+esc(detail||url.replace(/^https?:\/\//,''))+'</span></a>';
 const missing=label=>'<div class="subnet-social-link unavailable"><b>'+label+'</b><span>Non publié par les sources consultées</span></div>';
 const box=$('socialarea');if(!box)return;
 box.innerHTML='<div class="subnet-social-grid">'+(github?link('GitHub',github,'Dépôt public'):missing('GitHub'))+(xUrl?link('X',xUrl,'Compte officiel'):missing('X'))+(website?link('Site officiel',website,'Site du subnet'):missing('Site officiel'))+'</div>';
}
function emissionDailyTao(neuron,fallbackPrice=null){
 const direct=numericValue(neuron?.daily_rewards);
 if(direct!==null)return direct;
 const alpha=numericValue(neuron?.daily_rewards_alpha),price=numericValue(neuron?.token_price)??numericValue(fallbackPrice);
 return alpha!==null&&price!==null?alpha*price:null;
}
function renderTaoswapEmissionSplit(data){
 const box=$('emissionsplit');if(!box)return;
 const d=data||{},weights=d.emission_weights||{},chainWeights=d._chainEmissionWeights||null;
 // TaoSwap renvoie selon les subnets des parts en fraction (0.41) ou en pourcentage (41).
 const fraction=(v)=>{const n=numericValue(v);if(n===null||n<0)return null;const pct=n<=1?n*100:n;return pct<=100.5?Math.min(100,pct):null};
 const chainPercent=(v)=>{const n=numericValue(v);return n!==null&&n>=0&&n<=100.5?Math.min(100,n):null};
 const neurons=Array.isArray(d.neurons)?d.neurons:[];
 const tokenPrice=numericValue(d.token_price);
 const roleAmount=(role)=>{
  const stored=numericValue(d.role_amounts_tao?.[role]);
  if(stored!==null)return stored;
  let sum=0,count=0;
  for(const neuron of neurons){
   const kind=String(neuron.type||neuron.role||'').toLowerCase();
   const isOwner=neuron.is_owner===true||neuron.owner===true||kind==='owner';
   const isValidator=kind==='validator'||neuron.is_validator===true||neuron.validator_permit===true;
   const isMiner=kind==='miner'||(neuron.validator_permit===false&&neuron.is_validator!==true);
   if(role==='owner'?!isOwner:isOwner)continue;
   if(role==='validator'&&!isValidator)continue;
   if(role==='miner'&&!isMiner)continue;
   const amount=emissionDailyTao(neuron,tokenPrice);
   if(amount!==null){sum+=amount;count++}
  }
  return count?sum:null;
 };
 const ownerDailyTao=numericValue(d.owner_emission_per_day_tao??d.owner_daily_rewards_tao);
 const ownerNeuronTao=roleAmount('owner');
 const ownerAlphaDay=numericValue(d.owner_emission_per_day);
 const ownerAlphaTao=ownerAlphaDay!==null&&tokenPrice!==null?ownerAlphaDay*tokenPrice:null;
 let validatorShare=chainWeights?chainPercent(chainWeights.validator):fraction(weights.validator??d.validator_emission);
 let minerShare=chainWeights?chainPercent(chainWeights.miner):fraction(weights.miner??d.miner_emission);
 let ownerShare=chainWeights?chainPercent(chainWeights.owner):fraction(weights.owner??d.owner_emission);
 let protocolFallback=false;
 // Si TaoSwap omet une ou plusieurs parts, reconstruire d'abord la part manquante
 // à partir des deux autres. Si les trois champs sont absents, appliquer la
 // répartition protocolaire Bittensor 41/41/18, explicitement signalée.
 if(!chainWeights){
  if(ownerShare===null)ownerShare=validatorShare!==null&&minerShare!==null&&validatorShare+minerShare<=100.5?Math.max(0,100-validatorShare-minerShare):18;
  if(validatorShare===null&&minerShare!==null&&minerShare+ownerShare<=100.5)validatorShare=Math.max(0,100-minerShare-ownerShare);
  if(minerShare===null&&validatorShare!==null&&validatorShare+ownerShare<=100.5)minerShare=Math.max(0,100-validatorShare-ownerShare);
  if(validatorShare===null&&minerShare===null){validatorShare=(100-ownerShare)/2;minerShare=(100-ownerShare)/2;protocolFallback=true;}
  if(ownerShare===18&&(weights.owner===undefined&&d.owner_emission===undefined))protocolFallback=true;
 }
 // Ne jamais masquer la barre si TaoSwap renvoie des parts presentes mais incoherentes.
 // Dans ce cas, afficher explicitement la repartition protocolaire indicative 41/41/18.
 const reportedTotal=(validatorShare??0)+(minerShare??0)+(ownerShare??0);
 if(!chainWeights&&(![validatorShare,minerShare,ownerShare].every(v=>v!==null)||reportedTotal<99.5||reportedTotal>100.5)){
  validatorShare=41;minerShare=41;ownerShare=18;protocolFallback=true;
 }
 const subnetDailyTao=typeof selected==='number'?emissionFields(emissionData(selected)).tao:null;
 const ownerShareEstimate=subnetDailyTao!==null&&ownerShare!==null?subnetDailyTao*ownerShare/100:null;
 const ownerTaoDay=ownerDailyTao!==null?ownerDailyTao:(ownerNeuronTao!==null?ownerNeuronTao:(ownerAlphaTao!==null?ownerAlphaTao:ownerShareEstimate));
 const ownerAmountEstimated=ownerDailyTao===null&&ownerNeuronTao===null&&ownerAlphaTao===null&&ownerShareEstimate!==null;
 const main=[
  {key:'validator',label:'Validators',pct:validatorShare,tao:roleAmount('validator'),cls:'validator'},
  {key:'miner',label:'Miners',pct:minerShare,tao:roleAmount('miner'),cls:'miner'},
  {key:'owner',label:'Owner',pct:ownerShare,tao:ownerTaoDay,cls:'owner'}
 ];
 const chainUnallocated=chainWeights?(chainPercent(chainWeights.unallocated_percent)||0):0;
 const gamma=Array.isArray(d.gamma_emission_shares)?d.gamma_emission_shares:[];
 const gammaEntries=gamma.map((g,i)=>({key:'gamma-'+i,label:'Gamma · SN'+(g.netuid??'?'),pct:fraction(g.share),tao:numericValue(g.tao_per_day),cls:'gamma'}));
 const pctSum=main.reduce((s,e)=>s+(e.pct??0),0),pctComplete=main.every(e=>e.pct!==null),barValid=pctComplete&&(chainWeights?Math.abs(pctSum+chainUnallocated-100)<=0.5:pctSum>=99.5&&pctSum<=100.5);
 const fmtTao=v=>v===null?'—':fmt(v,6)+' τ / jour';
 const fmtPct=v=>v===null?'—':fmt(v,2)+' %';
 const segment=e=>'<span class="emission-split-segment '+e.cls+'" style="width:'+Math.max(0,Math.min(100,e.pct||0))+'%" title="'+esc(e.label)+' · '+fmtPct(e.pct)+'"></span>';
 const mainRows=main.map(e=>'<div class="emission-split-row"><span class="emission-split-name"><i class="'+e.cls+'"></i>'+esc(e.label)+'</span><strong>'+fmtPct(e.pct)+'</strong><span class="emission-split-tao">'+fmtTao(e.tao)+'</span></div>').join('')+(chainWeights&&chainUnallocated>0?'<div class="emission-split-row"><span class="emission-split-name"><i class="unallocated"></i>Non attribué</span><strong>'+fmtPct(chainUnallocated)+'</strong><span class="emission-split-tao">—</span></div>':'');
 const gammaSum=gammaEntries.reduce((s,e)=>s+(e.pct??0),0);
 const gammaRows=gammaEntries.map(e=>'<div class="emission-split-row"><span class="emission-split-name"><i class="gamma"></i>'+esc(e.label)+'</span><strong>'+fmtPct(e.pct)+'</strong><span class="emission-split-tao">'+fmtTao(e.tao)+'</span></div>').join('');
 const mainTaoKnown=main.every(e=>e.tao!==null),mainTao=mainTaoKnown?main.reduce((s,e)=>s+e.tao,0):null;
 const gammaTaoKnown=gammaEntries.length>0&&gammaEntries.every(e=>e.tao!==null),gammaTao=gammaTaoKnown?gammaEntries.reduce((s,e)=>s+e.tao,0):null;
 const notes=[];
 if(d._sourceUnavailable&&!chainWeights)notes.push('La source détaillée ne répond pas pour ce subnet. La barre affiche uniquement la répartition protocolaire indicative 41 % / 41 % / 18 % ; les montants individuels non publiés restent indisponibles.');
 if(d._sourceUnavailable&&chainWeights)notes.push('La source complémentaire TaoSwap ne répond pas. La répartition ci-dessus reste lue directement sur la blockchain.');
 if(chainWeights)notes.push('Parts lues directement dans le runtime Subtensor au bloc '+(chainWeights.block_number??d.as_of_block??'—')+', avec accord de '+(chainWeights.provider_count??2)+' nœuds. La part non attribuée est conservée séparément ; aucun pourcentage n’est artificiellement redistribué.');
 if(!pctComplete)notes.push('Répartition principale incomplète : certaines parts ne sont pas publiées.');
 if(pctComplete&&!barValid)notes.push('Les parts Owner, Validators et Miners ne totalisent pas 100 % ; la barre proportionnelle est masquée.');
 if(!mainTaoKnown)notes.push('Montants TAO/jour partiels : une ou plusieurs récompenses de rôle ne sont pas disponibles.');
 if(ownerAmountEstimated)notes.push('Montant Owner/jour estimé à partir de l’émission quotidienne du subnet et de sa part Owner ; ce n’est pas une récompense individuelle observée.');
 if(protocolFallback)notes.push('Répartition protocolaire indicative affichée (41 % validateurs / 41 % mineurs / 18 % owner), car les parts TaoSwap sont absentes ou incohérentes ; ce graphique ne représente pas une mesure individuelle vérifiée du subnet.');
 if(gammaEntries.length)notes.push('Gamma est présenté séparément : ses parts sont des allocations sur l’émission Alpha et ne sont pas ajoutées une seconde fois à la barre principale.');
 box.innerHTML='<div class="emission-split-top"><div><span class="klabel">Émission quotidienne · répartition principale</span><strong>'+(mainTao===null?'—':fmt(mainTao,6)+' τ / jour')+'</strong></div><span class="tag">Bloc '+esc(d.as_of_block??'—')+'</span></div>'+(barValid?'<div class="emission-split-bar emission-split-bar-large" role="img" aria-label="Répartition des émissions : '+main.map(e=>e.label+' '+fmtPct(e.pct)).join(', ')+(chainWeights&&chainUnallocated>0?', non attribué '+fmtPct(chainUnallocated):'')+'">'+main.map(segment).join('')+(chainWeights&&chainUnallocated>0?segment({cls:'unallocated',label:'Non attribué',pct:chainUnallocated}):'')+'</div>':'<div class="bubble-empty">Graphique principal indisponible : parts incomplètes ou incohérentes.</div>')+'<div class="emission-split-columns"><span>Acteur</span><span>Part des émissions</span><span>Montant quotidien</span></div><div class="emission-split-legend emission-split-legend-large">'+mainRows+'</div>'+(gammaEntries.length?'<div class="emission-gamma-block"><div class="emission-gamma-heading"><strong>Allocations Gamma</strong><span>'+(gammaTao===null?'—':fmt(gammaTao,6)+' τ / jour')+'</span></div>'+(gammaEntries.every(e=>e.pct!==null)&&gammaSum<=100.5?'<div class="emission-split-bar emission-split-bar-large emission-gamma-bar">'+gammaEntries.filter(e=>e.pct>0).map(segment).join('')+'</div>':'<div class="small">Barre Gamma indisponible : parts non publiées ou incohérentes.</div>')+'<div class="emission-split-columns"><span>Allocation</span><span>Part</span><span>Montant quotidien</span></div><div class="emission-split-legend emission-split-legend-large">'+gammaRows+'</div></div>':'<div class="small emission-no-gamma">Aucune allocation Gamma publiée pour ce subnet.</div>')+'<div class="small emission-split-note">'+notes.map(esc).join(' ')+'</div>';
}
async function readCentralTaoswapSubnetDetail(id){
 const endpoint='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_subnet_details';
 const query=new URLSearchParams({select:'payload,captured_at,last_attempt_at,last_success_at,last_error,source',netuid:'eq.'+id,limit:'1'});
 const response=await fetch(endpoint+'?'+query.toString(),{
  headers:{apikey:CENTRAL_SNAPSHOT_KEY,Authorization:'Bearer '+CENTRAL_SNAPSHOT_KEY,Accept:'application/json'},
  cache:'no-store',signal:AbortSignal.timeout(6000)
 });
 if(!response.ok)throw Error('Snapshot Taoswap HTTP '+response.status);
 const rows=await response.json(),row=Array.isArray(rows)?rows[0]:null;
 if(!row||!row.payload||typeof row.payload!=='object')return null;
 const capturedAt=Date.parse(row.captured_at||row.last_success_at||'');
 return {...row,capturedAt:Number.isFinite(capturedAt)?capturedAt:null};
}
async function loadTaoswapSubnet(id){
 const social=$('socialarea'),split=$('emissionsplit');
 if(social)social.innerHTML='<div class="bubble-empty">Lecture des liens GitHub, X et site officiel…</div>';
 if(split)split.innerHTML='<div class="bubble-empty">Lecture de la répartition des émissions…</div>';
 let chain=null;
 try{chain=await readChainSnapshotData()}catch(error){console.warn('Direct subnet chain snapshot unavailable',error)}
 const enrich=(source)=>{
  const data={...(source||{})},dynamic=chain?.dynamic.get(id),emission=chain?.emissions.get(id);
  if(dynamic){
   const p=dynamic.payload||{},identity=p.subnet_identity||{};
   data._chainDynamicInfo={...p,block_number:dynamic.block_number,captured_at:dynamic.captured_at,provider_count:dynamic.provider_count};
   data.owner_hotkey=p.owner_hotkey||data.owner_hotkey;
   data.owner_coldkey=p.owner_coldkey||data.owner_coldkey;
   data.name=identity.subnet_name||p.subnet_name||data.name;
   data.github_repo=identity.github_repo||data.github_repo;
   data.subnet_url=identity.subnet_url||data.subnet_url;
   data.discord=identity.discord||data.discord;
   const xMatch=String(identity.additional||'').match(/(?:^|\s)X:\s*(https?:\/\/[^\s|]+)/i);if(xMatch)data.x_url=xMatch[1];
   data.description=identity.description||data.description;
   data.logo_url=identity.logo_url||data.logo_url;
   data.additional=identity.additional||data.additional;
  }
  if(emission){
   const p=emission.payload||{},shares=p.shares_percent||{};
   data.emission_weights={...(data.emission_weights||{}),burn:shares.burn,recycle:shares.recycle,owner:shares.owner,validator:shares.validator,miner:shares.miner};
   data._chainEmissionWeights={...shares,unallocated_percent:p.unallocated_percent,reported_total_percent:p.reported_total_percent,provider_count:emission.provider_count,block_number:emission.block_number,block_hash:emission.block_hash};
   data.as_of_block=emission.block_number;
  }
  return data;
 };
 const render=(data)=>{
  taoswapSubnetCache.set(id,data);taoswapSubnetCacheAt.set(id,Date.now());
  if(selected!==id)return;
  subnetSocialLinks(id,data);renderTaoswapEmissionSplit(data);
  if(social&&data._snapshotCapturedAt){
   const age=Math.max(0,Date.now()-Number(data._snapshotCapturedAt));
   const ageLabel=age<3600000?Math.max(1,Math.round(age/60000))+' min':Math.round(age/3600000)+' h';
   const note='Snapshot central Taoswap · '+ageLabel+(data._snapshotLastError?' · dernière actualisation en échec':'');
   social.insertAdjacentHTML('beforeend','<div class="small" style="margin-top:8px">'+esc(note)+'</div>');
  }else if(social&&data._snapshotFallback){
   social.insertAdjacentHTML('beforeend','<div class="small" style="margin-top:8px">Repli temporaire du fournisseur · date du dernier relevé non confirmée.</div>');
  }
 };
 if(taoswapSubnetCache.has(id)&&Date.now()-(taoswapSubnetCacheAt.get(id)||0)<300000){
  const cached=enrich(taoswapSubnetCache.get(id));render(cached);return cached;
 }
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  let central=null;
  try{central=await readCentralTaoswapSubnetDetail(id)}catch(error){console.warn('Snapshot central Taoswap indisponible',error)}
  if(central?.payload){
   const data=enrich({...central.payload,_snapshotCapturedAt:central.capturedAt,_snapshotLastError:central.last_error,_snapshotSource:central.source});
   render(data);return data;
  }
  const route='taoswap/v2/subnets/'+encodeURIComponent(id)+'/?omit=conviction,hyperparameters';
  const response=await fetch('/api/data?path='+encodeURIComponent(route),{headers:{Accept:'application/json'},cache:'no-store',signal:controller.signal});
  if(!response.ok)throw new Error('TaoSwap HTTP '+response.status);
  const payload=await response.json(),raw=payload.data&&typeof payload.data==='object'?payload.data:payload;
  if(!raw||typeof raw!=='object')throw new Error('Réponse TaoSwap invalide');
  const ageHeaderRaw=response.headers.get('age'),ageHeader=ageHeaderRaw===null?NaN:Number(ageHeaderRaw),dateHeader=Date.parse(response.headers.get('date')||'');
  const responseAgeMs=Number.isFinite(ageHeader)&&ageHeader>=0?ageHeader*1000:Number.isFinite(dateHeader)?Math.max(0,Date.now()-dateHeader):NaN;
  const data=enrich({...raw,_snapshotFallback:true,_snapshotCapturedAt:Number.isFinite(responseAgeMs)?Date.now()-responseAgeMs:null});render(data);
  const x=all.find(s=>s.netuid===id),p=pools.find(p=>normPool(p)===id)||{},r=reserve(p),lp=Number(pick(p,['price_tao','alpha_price_tao','price'])),hc=Number.isFinite(lp)&&x?.price>0?(lp/x.price-1)*100:null,em=emissionFields(emissionData(id));
  $('flowgrid').innerHTML='<div class="detail"><span class="klabel">Émission TAO</span><strong>'+fmt(em.tao,5)+'</strong></div><div class="detail"><span class="klabel">Part émission réseau</span><strong>'+(em.share===null?'—':fmt(em.share*100,3)+'%')+'</strong></div>'+(em.share===null?'':progressBar(em.share,'Part émission réseau'))+progressBar(firstValue([data],['miner_burn','miner_burn_percent','miner_burn_percentage']),'Miner burn')+progressBar(firstValue([data],['root_proportion','root_emission_proportion','root_percentage']),'Root proportion');
  return data;
 }catch(error){
  const chainOnly=enrich({_sourceUnavailable:true});
  if(chainOnly._chainEmissionWeights||chainOnly._chainDynamicInfo){
   render(chainOnly);
   if(selected===id&&social)social.innerHTML+='<div class="small">Les informations complémentaires du fournisseur sont indisponibles ; les données d’identité et d’émissions on-chain restent affichées.</div>';
   return chainOnly;
  }
  if(selected===id){subnetSocialLinks(id,{});if(social)social.innerHTML+='<div class="small">Complément indisponible : '+esc(error.message)+'. Les liens issus des métadonnées publiques restent affichés.</div>';if(split)renderTaoswapEmissionSplit({_sourceUnavailable:true})}
  return null;
 }finally{clearTimeout(timer)}
}

async function openDetail(id){id=Number(id);if(!Number.isInteger(id)||id<0)return;selected=id;window.__tzSelectedSubnet=id;const detailRequestId=(window.__tzDetailRequestId||0)+1;window.__tzDetailRequestId=detailRequestId;const x=all.find(s=>Number(s.netuid)===id);if(!x){const modal=$('modal');if(modal){modal.classList.add('open');$('detailtitle').textContent='SN '+id;$('detaildesc').textContent='Données du subnet momentanément indisponibles';$('detailgrid').innerHTML='<div class="notice">Ce subnet ne figure pas dans le dernier relevé. Actualisez les données puis réessayez.</div>';}return}const p=pools.find(p=>normPool(p)===id)||{},r=reserve(p),lp=Number(pick(p,['price_tao','alpha_price_tao','price'])),hc=Number.isFinite(lp)&&x.price>0?(lp/x.price-1)*100:null,v=volumeData(id),em=emissionFields(emissionData(id));$('modal').classList.add('open');$('detailtitle').textContent='SN '+id+' · '+x.name;window.dispatchEvent(new Event('tz-subnet-selected'));setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadSubnetHealth(id)},100);setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadMarketActivity(id,'24h')},220);if($('socialarea'))$('socialarea').innerHTML='<div class="bubble-empty">Chargement des liens publics…</div>';if($('emissionsplit'))$('emissionsplit').innerHTML='<div class="bubble-empty">Chargement de la répartition…</div>';setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadTaoswapSubnet(id)},350);$('detaildesc').textContent='Symbole '+x.symbol+' · Prix Alpha '+window.tzFormatAlphaPrice(x.price,6);if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><div><strong>GitHub</strong><div class="small">Chargement…</div></div></div>';if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML='<div class="detail"><span class="klabel">Commits · 7 jours</span><strong>…</strong></div><div class="detail"><span class="klabel">Commits · 30 jours</span><strong>…</strong></div><div class="detail"><span class="klabel">Big Commit (5 derniers)</span><strong>…</strong></div><div class="detail"><span class="klabel">Avg Lines (5 derniers)</span><strong>…</strong></div><div class="detail"><span class="klabel">Lines / Day (5 derniers)</span><strong>…</strong></div>';$('flowgrid').innerHTML='<div class="detail"><span class="klabel">Émission TAO</span><strong>'+fmt(em.tao,5)+'</strong></div><div class="detail"><span class="klabel">Part émission</span><strong>'+(em.share===null?'—':fmt(em.share*100,3)+'%')+'</strong></div>';$('econarea').innerHTML='<div class="small">Chargement des données économiques publiques…</div>';setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadEconomics(id)},480);$('detailgrid').innerHTML='<div class="detail"><span class="klabel">Prix Alpha</span><strong>'+fmt(x.price,6)+' τ</strong></div><div class="detail"><span class="klabel">Variation 24h</span><strong>'+signed(x.change24)+'%</strong></div><div class="detail"><span class="klabel">Liq. Price</span><strong>'+fmt(lp,6)+' τ</strong></div><div class="detail"><span class="klabel">Réserve TAO</span><strong>'+(r===null?'—':window.tzFormatTao(r,2))+'</strong></div><div class="detail"><span class="klabel">Haircut indicatif</span><strong>'+(hc===null?'—':fmt(hc,2)+'%')+'</strong></div><div class="detail"><span class="klabel">Variation 7j / 30j</span><strong>'+signed(x.change7)+'% / '+signed(x.change30)+'%</strong></div>';void (async()=>{if(x.repo){
 const gh=readSubnetHealth(id).github?.value||{};
 try{
  let stats={d7:numericValue(gh.commits_7d),d30:numericValue(gh.commits_30d)};
  if(stats.d7===null||stats.d30===null)stats=await commitWindowStats(x.repo);
  let detailStats=null;try{detailStats=await commitStats(x.repo)}catch(_){}
  if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML='<div class="detail"><span class="klabel">Commits · 7 jours</span><strong>'+fmt(stats.d7,0)+'</strong></div><div class="detail"><span class="klabel">Commits · 30 jours</span><strong>'+fmt(stats.d30,0)+'</strong></div><div class="detail"><span class="klabel">Big Commit (5 derniers)</span><strong>'+(detailStats?fmt(detailStats.big,0)+' lignes':'—')+'</strong></div><div class="detail"><span class="klabel">Avg Lines (5 derniers)</span><strong>'+(detailStats?fmt(detailStats.avg,0)+' lignes':'—')+'</strong></div><div class="detail"><span class="klabel">Lines / Day (5 derniers)</span><strong>'+(detailStats?fmt(detailStats.perDay,0):'—')+'</strong></div>';
 }catch(error){
  if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML='<div class="detail"><span class="klabel">Activité GitHub</span><strong>Indisponible</strong><div class="small">'+esc(error.message||'Erreur de lecture')+'</div></div>';
 }
 const g=await ghRepo(x.repo);
 if(g&&!g.error){if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><div><a href="'+esc(g.url)+'" target="_blank" rel="noopener">'+esc(g.full)+'</a><div class="small">'+esc(g.description||'Dépôt GitHub')+' · '+(g.stars||0)+' stars · '+(g.forks||0)+' forks · '+esc(g.language||'langage non précisé')+'</div></div></div>'}
 else{if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><strong>Dépôt GitHub non vérifié</strong><div class="small">'+esc(g?.error||'Métadonnées indisponibles')+'</div></div>'}
}else{if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><strong>Aucun dépôt GitHub associé dans la source.</strong></div>';if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML='<div class="detail"><span class="klabel">Analyse GitHub</span><strong>Non disponible</strong></div>'}})().catch(error=>console.warn('Chargement GitHub du subnet interrompu',error));setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)void Promise.allSettled([loadChainDetail(id)])},650);}

let chainCache={},chainState={},chainCacheAt={};
const shortAddr=v=>v?String(v).slice(0,8)+'…'+String(v).slice(-6):'—';
const tmcMemory=new Map(),tmcMeta=new Map();
async function tmcGet(path,ttl=300000){
  const key=path,now=Date.now(),cached=tmcMemory.get(key);
  if(cached&&now-cached.at<ttl){tmcMeta.set(key,{...(cached.meta||{}),servedFromMemory:true});return cached.data}
  try{
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
    const response=await fetch('/api/data?path='+encodeURIComponent('taomarketcap'+path),{headers:{accept:'application/json'},signal:controller.signal,cache:'no-store'});
    clearTimeout(timer);
    if(!response.ok)throw new Error('TaoMarketCap proxy '+response.status);
    const ageHeaderRaw=response.headers.get('age'),ageHeader=ageHeaderRaw===null?NaN:Number(ageHeaderRaw),dateHeader=Date.parse(response.headers.get('date')||'');
    const ageMs=Number.isFinite(ageHeader)&&ageHeader>=0?ageHeader*1000:Number.isFinite(dateHeader)?Math.max(0,Date.now()-dateHeader):0;
    const meta={ageMs,cacheStatus:(response.headers.get('x-vercel-cache')||'').toUpperCase(),fetchedAt:Date.now(),fallback:false};
    const data=await response.json();tmcMemory.set(key,{data,at:now,meta});tmcMeta.set(key,meta);return data;
  }catch(error){
    if(cached){const meta={...(cached.meta||{}),fallback:true,error:String(error.message||error),fetchedAt:cached.meta?.fetchedAt||cached.at};tmcMeta.set(key,meta);return cached.data}
    throw error
  }
}
function chainRows(obj,keys){
  if(!obj)return [];
  const sources=[obj,obj.data,obj._embedded,obj.data?._embedded];
  for(const source of sources){if(!source)continue;for(const k of [...keys,'results']){if(Array.isArray(source[k]))return source[k]}}
  for(const source of sources){if(source)for(const v of Object.values(source)){if(Array.isArray(v))return v}}
  if(Array.isArray(obj.data))return obj.data;
  return [];
}

let ownerNetworkRows=[],ownerNetworkFilter='all';
async function loadOwnerNetwork(force=false){
 const box=$('owner-network-content'),count=$('owner-network-count');if(!box)return;
 box.innerHTML='<div class="notice">Lecture des coldkeys owners vérifiées…</div>';
 const byOwner=new Map(),add=(owner,netuid,name,symbol)=>{const key=String(owner||'').trim(),id=Number(netuid);if(!key||!Number.isInteger(id)||id<0)return;const item={netuid:id,name:String(name||all.find(x=>x.netuid===id)?.name||('Subnet '+id)),symbol:String(symbol||'α')};if(!byOwner.has(key))byOwner.set(key,[]);if(!byOwner.get(key).some(x=>x.netuid===id))byOwner.get(key).push(item)};
 let tmcCount=0,healthCount=0,tmcError=null;
 try{const raw=await tmcGet('/subnets/table/',force?0:900000),rows=Array.isArray(raw)?raw:chainRows(raw,['subnets','items']);for(const r of rows){const owner=r.subnet_owner||r.owner||r.owner_coldkey,netuid=r.subnet??r.netuid??r.id;if(owner&&netuid!==undefined){add(owner,netuid,r.name||r.subnet_name,r.symbol||r.token_symbol);tmcCount++}}}catch(e){tmcError=e.message}
 try{let healthItems=[...sharedHealth.entries()];if(!healthItems.length){const response=await fetch('/api/health',{headers:{accept:'application/json'},cache:'no-store'});if(response.ok){const payload=await response.json(),next=new Map(),statusMap={red:'bad',yellow:'warn',green:'good',unknown:'unknown'};for(const row of payload.data||[]){const id=Number(row.netuid);if(!Number.isInteger(id))continue;const items=next.get(id)||{};items[row.indicator]={status:statusMap[row.status]||'unknown',detail:row.value?.detail||'',at:Date.parse(row.verified_at||row.updated_at||row.observed_at||'')||Date.now(),source:row.source||'',value:row.value||null};next.set(id,items)}sharedHealth.clear();for(const [id,items] of next)sharedHealth.set(id,items);healthItems=[...next.entries()]}}for(const [id,items] of healthItems){const owner=items.owner?.value?.owner_coldkey;if(owner){add(owner,id,all.find(x=>x.netuid===Number(id))?.name);healthCount++}}}catch(e){}
 ownerNetworkRows=[...byOwner.entries()].map(([owner,subnets])=>({owner,subnets:subnets.sort((a,b)=>a.netuid-b.netuid)})).sort((a,b)=>b.subnets.length-a.subnets.length||a.owner.localeCompare(b.owner));
 if(!ownerNetworkRows.length){count.textContent='Aucune donnée';box.innerHTML='<div class="chain-empty">Aucune coldkey owner vérifiée disponible pour le moment. Les fiches subnet restent consultables.</div>';return}
 renderOwnerNetwork();const sourceNote=document.querySelector('.owner-network-note');if(sourceNote)sourceNote.textContent='Sources : TaoMarketCap ('+tmcCount+' lignes) et registre santé TaoZoom ('+healthCount+' coldkeys owner). Les adresses sont regroupées par coldkey publiée ; le nombre de subnets ne mesure ni les achats, ni les ventes, ni le revenu de l’owner.'+(tmcError?' Registre TaoMarketCap indisponible : '+tmcError+'.':'');
}function renderOwnerNetwork(){const box=$('owner-network-content'),count=$('owner-network-count');if(!box)return;const q=($('owner-network-search')?.value||'').toLowerCase();const rows=ownerNetworkRows.filter(x=>(ownerNetworkFilter!=='multi'||x.subnets.length>1)&&((x.owner+' '+x.subnets.map(s=>s.netuid+' '+s.name+' '+s.symbol).join(' ')).toLowerCase().includes(q)));const multi=ownerNetworkRows.filter(x=>x.subnets.length>1).length;count.textContent=ownerNetworkRows.length+' owners · '+multi+' multi-subnets';if(!rows.length){box.innerHTML='<div class="chain-empty">Aucun owner ne correspond à ce filtre. Les adresses non publiées ne sont pas incluses.</div>';return}box.innerHTML='<table><thead><tr><th>Coldkey owner</th><th>Subnets rattachés</th><th>Nombre</th><th>Activité</th></tr></thead><tbody>'+rows.map(x=>{const idx=ownerNetworkRows.indexOf(x);return '<tr><td><code title="'+esc(x.owner)+'">'+esc(x.owner.slice(0,10)+'…'+x.owner.slice(-8))+'</code></td><td><div class="owner-network-subnets">'+x.subnets.map(s=>'<span>SN'+s.netuid+' · '+esc(s.name)+'</span>').join('')+'</div></td><td class="owner-network-count">'+x.subnets.length+'</td><td><button class="btn" data-owner-activity="'+idx+'">Voir les mouvements</button></td></tr>'}).join('')+'</tbody></table>'}function initOwnerNetwork(){const refresh=$('owner-network-refresh'),search=$('owner-network-search');if(refresh)refresh.onclick=()=>loadOwnerNetwork(true);if(search)search.oninput=renderOwnerNetwork;const box=$('owner-network-content');if(box)box.addEventListener('click',e=>{const b=e.target.closest('[data-owner-activity]');if(b)loadNetworkOwnerActivity(Number(b.dataset.ownerActivity),'30d')});document.querySelectorAll('[data-owner-network-filter]').forEach(b=>b.onclick=()=>{ownerNetworkFilter=b.dataset.ownerNetworkFilter;document.querySelectorAll('[data-owner-network-filter]').forEach(x=>x.classList.toggle('active',x===b));renderOwnerNetwork()});loadOwnerNetwork()}

const ownerNetworkActivityCache=new Map();let ownerNetworkActivityPeriod='30d';

let ownerRankingPeriod='1d';
const ownerGlobalRankingCache=new Map();
let ownerGlobalRankingBusy=false;
let ownerGlobalEventFilter='all',ownerGlobalEventSearch='';
function ownerRankingDates(period){
 const today=new Date().toISOString().slice(0,10),end=new Date(today+'T00:00:00Z'),days=period==='1d'?1:period==='7d'?7:30,start=new Date(end.getTime()-days*86400000);
 return {from:start.toISOString().slice(0,10),to:today,days};
}
function renderOwnerRanking(period=ownerRankingPeriod){
 ownerRankingPeriod=period;document.querySelectorAll('[data-owner-rank-period]').forEach(b=>b.classList.toggle('active',b.dataset.ownerRankPeriod===period));
 const target=$('owner-ranking-content'),status=$('owner-ranking-status');if(!target)return;const data=ownerGlobalRankingCache.get(period);
 if(!data){target.innerHTML='<div class="bubble-empty">Aucun scan disponible pour cette période. Cliquez sur « Scanner le réseau ».</div>';if(status&&!ownerGlobalRankingBusy)status.textContent='Période sélectionnée : '+(period==='1d'?'dernier jour UTC complet':period==='7d'?'7 derniers jours UTC complets':'30 derniers jours UTC complets')+'.';return}
 const complete=data.entries.filter(x=>!x.truncated&&!x.unknown),positives=complete.filter(x=>x.accumulation>0).sort((a,b)=>b.accumulation-a.accumulation),negatives=complete.filter(x=>x.distribution>0).sort((a,b)=>b.distribution-a.distribution);
 const row=(x,i,positive)=>{const n=positive?x.topNetuid:x.topDistNetuid,name=positive?x.topName:x.topDistName;return '<div class="owner-ranking-row"><span>#'+(i+1)+'</span><div><code title="'+esc(x.owner.owner)+'">'+esc(x.owner.owner.slice(0,9)+'…'+x.owner.owner.slice(-6))+'</code><div class="owner-activity-status">'+x.owner.subnets.length+' subnet(s) détenu(s) · '+x.tradedSubnets+' subnet(s) tradé(s) · '+x.count+' opérations · '+esc(n===null?'':'SN'+n+' '+name)+'</div></div><strong class="'+(positive?'pos':'neg')+'">'+fmt(positive?x.accumulation:x.distribution,3)+' τ</strong></div>'};
 const box=(title,arr,positive)=>'<div class="owner-ranking-box"><h4>'+title+'</h4>'+(arr.length?arr.slice(0,5).map((x,i)=>row(x,i,positive)).join(''):'<div class="bubble-empty">Aucun flux net confirmé sur la période.</div>')+'</div>';
 const label=data.period==='1d'?'dernier jour UTC complet':data.period==='7d'?'7 jours UTC complets':'30 jours UTC complets';
 const ev=(data.events||[]).filter(e=>(ownerGlobalEventFilter==='all'||e.side===ownerGlobalEventFilter)&&((e.owner+' SN'+e.netuid+' '+e.name+' '+(e.counterparty||'')).toLowerCase().includes(ownerGlobalEventSearch)));const totalBuy=ev.filter(e=>e.side==='buy'||e.side==='stake').reduce((s,e)=>s+(e.tao||e.alphaTao||0),0),totalSell=ev.filter(e=>e.side==='sell'||e.side==='unstake').reduce((s,e)=>s+(e.tao||e.alphaTao||0),0),activeOwners=new Set(ev.map(e=>e.owner)).size,activeSubnets=new Set(ev.map(e=>e.netuid)).size,transferCount=ev.filter(e=>e.side==='transfer').length,stakeCount=ev.filter(e=>e.side==='stake'||e.side==='unstake').length;const flowVolume=e=>Number(e.tao??e.alphaTao??0)||0,transferEvents=ev.filter(e=>e.side==='transfer'),stakeEvents=ev.filter(e=>e.side==='stake'||e.side==='unstake'),transferVolume=transferEvents.reduce((s,e)=>s+flowVolume(e),0),stakeVolume=stakeEvents.reduce((s,e)=>s+flowVolume(e),0);const summary='<div class="owner-global-stats"><div class="owner-activity-stat"><span>Achats cumulés</span><strong>'+fmt(totalBuy,3)+' τ</strong></div><div class="owner-activity-stat"><span>Ventes cumulées</span><strong>'+fmt(totalSell,3)+' τ</strong></div><div class="owner-activity-stat"><span>Solde achats − ventes</span><strong class="'+(totalBuy-totalSell>=0?'pos':'neg')+'">'+(totalBuy-totalSell>=0?'+':'')+fmt(totalBuy-totalSell,3)+' τ</strong></div><div class="owner-activity-stat"><span>Transferts · volume TAO équiv.</span><strong>'+transferEvents.length+' · '+fmt(transferVolume,3)+' τ</strong></div><div class="owner-activity-stat"><span>Stake / Unstake · volume TAO équiv.</span><strong>'+stakeEvents.length+' · '+fmt(stakeVolume,3)+' τ</strong></div><div class="owner-activity-stat"><span>Owners / subnets actifs</span><strong>'+activeOwners+' / '+activeSubnets+'</strong></div></div>';const magnitude=e=>Math.max(0,Number(e.tao||e.alphaTao||0));const max=Math.max(1,...ev.map(magnitude));const bubbles=ev.slice(0,100).map(e=>{const size=36+Math.round(34*Math.sqrt(magnitude(e)/max)),label=({buy:'ACHAT',sell:'VENTE',transfer:'TRANSFERT',stake:'STAKE',unstake:'UNSTAKE'})[e.side]||String(e.side).toUpperCase(),amount=e.tao!==null&&e.tao!==undefined?fmt(e.tao,4)+' τ':e.alpha!==null&&e.alpha!==undefined?fmt(e.alpha,3)+' α'+(e.alphaTao!==null&&e.alphaTao!==undefined?' · '+fmt(e.alphaTao,4)+' τ eq.':''):'Montant non publié';return '<div class="owner-bubble '+(e.side==='buy'?'buy':e.side==='sell'?'sell':'')+'" style="min-height:'+size+'px"><div class="bubble-type">'+label+' · SN'+e.netuid+'</div><strong>'+amount+'</strong><div class="bubble-meta">'+esc(e.name)+'<br><code>'+esc(e.owner.slice(0,8)+'…'+e.owner.slice(-6))+'</code>'+(e.counterparty?'<br>Vers : '+esc(e.counterparty.slice(0,10))+'…':'')+'<br>'+e.time.toLocaleString('fr-FR')+(e.tx?'<br>'+esc(String(e.tx).slice(0,20)):'')+'</div></div>'}).join('');
 target.innerHTML=box('ACCUMULATION · nets positifs par subnet',positives,true)+box('DISTRIBUTION · nets négatifs par subnet',negatives,false)+'<div class="owner-global-flow"><div class="owner-activity-head"><strong>FLUX GLOBAL DES OWNERS · '+(data.eventsTotal||0)+' opérations datées</strong><span class="owner-activity-status">'+ev.length+' événements après filtre · '+(data.eventsTotal>5000?'5 000 événements maximum conservés':'historique disponible')+' · '+(data.movementRows||0)+' mouvements on-chain</span></div><div class="owner-global-tools"><input id="owner-global-search" placeholder="Rechercher une coldkey ou un subnet…" value="'+esc(ownerGlobalEventSearch)+'"><select id="owner-global-filter"><option value="all" '+(ownerGlobalEventFilter==='all'?'selected':'')+'>Tous les mouvements</option><option value="buy" '+(ownerGlobalEventFilter==='buy'?'selected':'')+'>Achats uniquement</option><option value="sell" '+(ownerGlobalEventFilter==='sell'?'selected':'')+'>Ventes uniquement</option><option value="transfer" '+(ownerGlobalEventFilter==='transfer'?'selected':'')+'>Transferts</option><option value="stake" '+(ownerGlobalEventFilter==='stake'?'selected':'')+'>Stakes</option><option value="unstake" '+(ownerGlobalEventFilter==='unstake'?'selected':'')+'>Unstakes</option></select></div>'+summary+'<div class="owner-bubbles">'+(bubbles||'<div class="bubble-empty">Aucune transaction datée correspondant aux filtres.</div>')+'</div><div class="owner-ranking-foot">Achats/ventes issus de TAOSwap + transferts coldkey et mouvements stake/unstake issus du flux canonique TAO Public API, uniquement pour les subnets détenus et publiés. Les événements sont attribués à l’owner lorsque la coldkey source correspond exactement. Alpha reste affiché en Alpha avec son équivalent TAO lorsqu’il est calculable. Jusqu’à 100 pastilles visibles ; filtre par coldkey/subnet/type. La couverture dépend des subnets publiés et des réponses indexées. Maximum 10 subnets consultés par owner ; les échecs de lecture sont comptés et les transferts entrants ne sont pas attribués à un owner source.</div></div><div class="owner-ranking-foot">'+data.ok+'/'+data.total+' owners lus · '+data.partial+' historiques partiels exclus · '+data.failed+' échecs · '+data.withActivity+' owners avec activité. Période : '+label+' ('+data.from+' → '+data.to+' exclus). Classement = flux nets séparés par subnet. Les historiques tronqués ou aux montants incomplets sont exclus. Achats de paniers séparés non inclus.</div>';
 const search=$('owner-global-search'),filter=$('owner-global-filter');if(search)search.oninput=()=>{ownerGlobalEventSearch=search.value;renderOwnerRanking(period)};if(filter)filter.onchange=()=>{ownerGlobalEventFilter=filter.value;renderOwnerRanking(period)};
 if(status)status.textContent='Scan terminé · '+data.ok+'/'+data.total+' owners analysés · '+data.from+' → '+data.to+' UTC.';
}
async function scanOwnerNetwork(period=ownerRankingPeriod){
 if(ownerGlobalRankingBusy)return;
 if(!ownerNetworkRows.length){const s=$('owner-ranking-status');if(s)s.textContent='Registre des owners en cours de chargement…';return}
 const dates=ownerRankingDates(period),cached=ownerGlobalRankingCache.get(period);if(cached&&Date.now()-cached.at<120000){renderOwnerRanking(period);return}
 ownerGlobalRankingBusy=true;const button=$('owner-ranking-scan'),status=$('owner-ranking-status'),target=$('owner-ranking-content');if(button){button.disabled=true;button.textContent='Scan en cours…'}
 const owners=ownerNetworkRows.slice(),entries=[],errors=[],globalEvents=[];let cursor=0,done=0,ok=0,partial=0,failed=0,withActivity=0;
 const startIso=dates.from+'T00:00:00.000Z',endIso=new Date(new Date(dates.to+'T00:00:00.000Z').getTime()-1).toISOString();
 if(status)status.textContent='Analyse on-chain de 0/'+owners.length+' owners · stakes, unstakes et transferts…';if(target)target.innerHTML='<div class="bubble-empty">Scan on-chain du réseau en cours. Gardez cette page ouverte…</div>';
 async function worker(){while(cursor<owners.length){const owner=owners[cursor++];let movementErrors=0,movementRows=0,movementPages=0,movementHasMore=0,unknown=0,count=0,buyCount=0,sellCount=0;const bySubnet=new Map(),ownedSubnets=owner.subnets.slice(0,10);let subCursor=0;
  async function subnetWorker(){while(subCursor<ownedSubnets.length){const subnet=ownedSubnets[subCursor++];try{
   const base=new URLSearchParams({wallet:owner.owner,start:startIso,end:endIso,limit:'100'});let pageCursor=null,pages=0;
   do{
    const params=new URLSearchParams(base);if(pageCursor)params.set('cursor',pageCursor);
    const raw=await get('/bittensor/subnets/'+subnet.netuid+'/trades?'+params.toString());
    const rows=chainRows(raw,['trades','events','items']);movementPages++;pages++;
    for(const e of rows){
     const wallet=chainVal(e,['wallet','coldkey','source_coldkey']);if(!wallet||String(wallet).toLowerCase()!==owner.owner.toLowerCase())continue;
     let side=String(chainVal(e,['action','type','direction','event_type'])||'').toLowerCase().replace(/[ -]/g,'_');
     if(side.includes('stakeadded')||side==='stake_added'||side==='stake_add')side='stake';
     if(side.includes('stakeremoved')||side==='stake_removed'||side==='stake_remove')side='unstake';
     if(!['stake','unstake','transfer'].includes(side))continue;
     const amounts=ownerActivityAmounts(e),alpha=amounts.alpha,spot=Number((all||[]).find(x=>Number(x.netuid)===Number(subnet.netuid))?.price);
     const alphaTao=alpha!==null&&Number.isFinite(spot)&&spot>0?alpha*spot:null,tao=amounts.tao??alphaTao;
     if(tao===null&&alpha===null){unknown++;continue}
     const time=chartDate(chainVal(e,['timestamp','time','created_at','block_timestamp']));if(!time)continue;
     let bucket=bySubnet.get(Number(subnet.netuid));if(!bucket){bucket={buy:0,sell:0,count:0};bySubnet.set(Number(subnet.netuid),bucket)}
     if(side==='stake'){if(tao!==null)bucket.buy+=tao;buyCount++}else if(side==='unstake'){if(tao!==null)bucket.sell+=tao;sellCount++}
     bucket.count++;count++;movementRows++;
     const counterparty=chainVal(e,['counterparty','counterparty_coldkey','destination_coldkey','to_coldkey']);
     globalEvents.push({owner:owner.owner,netuid:Number(subnet.netuid),name:subnet.name||('Subnet '+subnet.netuid),side,tao,alpha,alphaTao,time,tx:chainVal(e,['hash','extrinsic_hash','extrinsic_id','extrinsic','event_id','block_number']),counterparty:counterparty?String(counterparty):null});
    }
    const href=raw?._links?.next?.href||raw?._links?.next;
    const match=typeof href==='string'?href.match(/[?&]cursor=([^&]+)/):null;
    pageCursor=match?decodeURIComponent(match[1]):(raw?.meta?.page?.next_cursor||raw?.pagination?.next_cursor||null);
   }while(pageCursor&&pages<3);
   if(pageCursor)movementHasMore++;
  }catch(e){movementErrors++}}}
  await Promise.all(Array.from({length:Math.min(2,ownedSubnets.length)},()=>subnetWorker()));
  let accumulation=0,distribution=0,topNetuid=null,topRao=0,topName='',topDistNetuid=null,topDistRao=0,topDistName='';
  for(const [netuid,v] of bySubnet){const net=v.buy-v.sell,name=all.find(x=>Number(x.netuid)===netuid)?.name||owner.subnets.find(x=>x.netuid===netuid)?.name||('Sous-réseau '+netuid);if(net>0){accumulation+=net;if(net>topRao){topRao=net;topNetuid=netuid;topName=name}}else if(net<0){distribution+=-net;if(-net>topDistRao){topDistRao=-net;topDistNetuid=netuid;topDistName=name}}}
  const truncated=movementHasMore>0,entry={owner,accumulation,distribution,buy:accumulation,sell:distribution,count,buyCount,sellCount,tradedSubnets:bySubnet.size,topNetuid,topName,topDistNetuid,topDistName,truncated,unknown,movementErrors,movementRows,movementPages,movementHasMore};entries.push(entry);
  if(truncated||unknown||movementErrors)partial++;else{ok++;if(count)withActivity++}
  done++;if(status)status.textContent='Analyse de '+done+'/'+owners.length+' owners · '+ok+' complets · '+partial+' partiels · '+failed+' erreurs…';
 }}
 await Promise.all(Array.from({length:Math.min(2,owners.length)},()=>worker()));
 const data={at:Date.now(),period,from:dates.from,to:dates.to,total:owners.length,ok,partial,failed,withActivity,entries,events:globalEvents.sort((a,b)=>b.time-a.time).slice(0,5000),eventsTotal:globalEvents.length,movementRows:entries.reduce((n,x)=>n+x.movementRows,0),movementPages:entries.reduce((n,x)=>n+x.movementPages,0),movementHasMore:entries.reduce((n,x)=>n+x.movementHasMore,0),movementErrors:entries.reduce((n,x)=>n+x.movementErrors,0),errors};
 ownerGlobalRankingCache.set(period,data);ownerGlobalRankingBusy=false;if(button){button.disabled=false;button.textContent='Scanner le réseau'}renderOwnerRanking(period);
}document.querySelectorAll('[data-owner-rank-period]').forEach(b=>b.onclick=()=>renderOwnerRanking(b.dataset.ownerRankPeriod));
const ownerRankingScanButton=$('owner-ranking-scan');if(ownerRankingScanButton)ownerRankingScanButton.onclick=()=>scanOwnerNetwork(ownerRankingPeriod);

function ownerPeriodRange(period){const end=new Date(),start=new Date(end);start.setTime(end.getTime()-(period==='24h'?86400000:period==='7d'?7*86400000:30*86400000));return {start,end}}
function ownerActivityAmounts(e){const tao=chainNum(e,['amount_tao','tao_amount','value_tao','gross_tao'],1)??chainNum(e,['amount_tao_rao','tao_rao'],1e9);const alpha=alphaAmount(e,['amount_alpha','alpha_amount','amount_alpha_rao','alpha_amount_rao','token_amount_alpha','amount_in_alpha']);return {tao,alpha}}
async function loadNetworkOwnerActivity(index,period=ownerNetworkActivityPeriod){
 const owner=ownerNetworkRows[index],panel=$('owner-network-activity');if(!owner||!panel)return;ownerNetworkActivityPeriod=period;panel.hidden=false;
 const cacheKey=owner.owner.toLowerCase()+'|'+period,cached=ownerNetworkActivityCache.get(cacheKey);if(cached&&Date.now()-cached.at<120000){renderNetworkOwnerActivity(owner,cached,period);return}
 panel.innerHTML='<div class="owner-activity-head"><strong>Mouvements de l’owner · '+esc(owner.owner.slice(0,12))+'…</strong><span class="owner-activity-status">Lecture des pages d’événements…</span></div>';
 const {start,end}=ownerPeriodRange(period),subnets=owner.subnets.slice(0,10),results=[],errors=[];let cursor=0;
 async function worker(){while(cursor<subnets.length){const subnet=subnets[cursor++];try{const base=new URLSearchParams({wallet:owner.owner,start:start.toISOString(),end:end.toISOString(),limit:'100'});let pageCursor=null,pages=0;const events=[];do{const params=new URLSearchParams(base);if(pageCursor)params.set('cursor',pageCursor);const response=await get('/bittensor/subnets/'+subnet.netuid+'/trades?'+params.toString());const rows=chainRows(response,['trades','events','items']);for(const e of rows){const wallet=chainVal(e,['wallet','coldkey','source_coldkey']);if(!wallet||String(wallet).toLowerCase()!==owner.owner.toLowerCase())continue;let direction=String(chainVal(e,['direction','action','type','event_type'])||'').toLowerCase();if(direction.includes('stakeadded')||direction==='stake_added')direction='stake';if(direction.includes('stakeremoved')||direction==='stake_removed')direction='unstake';if(!['buy','sell','stake','unstake'].includes(direction))continue;const time=chartDate(chainVal(e,['timestamp','time','created_at','block_timestamp']));if(!time)continue;const amounts=ownerActivityAmounts(e),price=Number((all||[]).find(s=>Number(s.netuid)===Number(subnet.netuid))?.price),alphaTao=amounts.alpha!==null&&Number.isFinite(price)&&price>0?amounts.alpha*price:null;events.push({netuid:subnet.netuid,name:subnet.name,direction,time,tao:amounts.tao,alpha:amounts.alpha,alphaTao,block:chainVal(e,['block_number','block','height']),tx:chainVal(e,['extrinsic_hash','extrinsic_id','extrinsic','extrinsic_index'])})}pages++;pageCursor=chainVal(response?.pagination,['next_cursor'])??chainVal(response?.meta?.page,['next_cursor'])??null}while(pageCursor&&pages<2);results.push({netuid:subnet.netuid,name:subnet.name,status:'ok',events,pages,hasMore:!!pageCursor})}catch(err){errors.push('SN'+subnet.netuid+': '+String(err.message||err));results.push({netuid:subnet.netuid,name:subnet.name,status:'error',events:[],pages:0,hasMore:false})}}}
 await Promise.all(Array.from({length:Math.min(2,subnets.length)},()=>worker()));const events=results.flatMap(x=>x.events).sort((a,b)=>b.time-a.time);const data={at:Date.now(),events,results,errors,checked:subnets.length,total:owner.subnets.length,limited:owner.subnets.length>10,maxPages:2,hasMore:results.some(x=>x.hasMore)};ownerNetworkActivityCache.set(cacheKey,data);renderNetworkOwnerActivity(owner,data,period);renderOwnerRanking(ownerRankingPeriod)
}
function renderNetworkOwnerActivity(owner,data,period){
 const panel=$('owner-network-activity');if(!panel)return;const events=data.events||[],ins=events.filter(e=>e.direction==='buy'||e.direction==='stake'),outs=events.filter(e=>e.direction==='sell'||e.direction==='unstake'),sum=(a,k)=>a.reduce((s,e)=>s+(Number.isFinite(e[k])?e[k]:0),0),buyTao=sum(ins,'tao'),sellTao=sum(outs,'tao'),buyAlphaTao=sum(ins,'alphaTao'),sellAlphaTao=sum(outs,'alphaTao');
 const buttons=['24h','7d','30d'].map(p=>'<button class="btn '+(p===period?'active':'')+'" data-owner-period="'+p+'">'+p.toUpperCase()+'</button>').join(''),stat=(label,value)=>'<div class="owner-activity-stat"><span>'+label+'</span><strong>'+value+'</strong></div>',ok=data.results.filter(x=>x.status==='ok').length;
 const magnitude=e=>Math.max(0,Number(e.tao||0),Number(e.alphaTao||0)),max=Math.max(1,...events.map(magnitude));
 const bubbles=events.slice(0,60).map(e=>{const amount=e.tao!==null&&e.tao!==undefined?fmt(e.tao,4)+' τ':e.alpha!==null&&e.alpha!==undefined?fmt(e.alpha,3)+' α'+(e.alphaTao!==null?' · '+fmt(e.alphaTao,5)+' τ eq.':''):'Unité non publiée';const size=34+Math.round(38*Math.sqrt(magnitude(e)/max)),cls=e.direction==='buy'||e.direction==='stake'?'buy':e.direction==='sell'||e.direction==='unstake'?'sell':'',label=({buy:'ACHAT',sell:'VENTE',stake:'STAKE',unstake:'UNSTAKE'})[e.direction]||e.direction.toUpperCase();return '<div class="owner-bubble '+cls+'" style="min-width:'+size+'px;min-height:'+size+'px"><div class="bubble-type">'+label+' · SN'+e.netuid+'</div><strong>'+amount+'</strong><div class="bubble-meta">'+esc(e.name)+'<br>'+e.time.toLocaleString('fr-FR')+'<br><code>'+esc(String(e.tx||e.block||'—').slice(0,20))+'</code></div></div>'}).join('');
 const rows=events.slice(0,60).map(e=>'<tr><td>SN'+e.netuid+' · '+esc(e.name)+'</td><td>'+e.direction.toUpperCase()+'</td><td>'+(e.tao!==null&&e.tao!==undefined?fmt(e.tao,5)+' τ':e.alpha!==null&&e.alpha!==undefined?fmt(e.alpha,4)+' α'+(e.alphaTao!==null?' · '+fmt(e.alphaTao,6)+' τ eq.':''):'Unité inconnue')+'</td><td>'+e.time.toLocaleString('fr-FR')+'</td><td><code>'+esc(String(e.tx||e.block||'—').slice(0,20))+'</code></td></tr>').join('');
 panel.innerHTML='<div class="owner-activity-head"><div><strong>Mouvements de l’owner · '+esc(owner.owner.slice(0,12))+'…</strong><div class="owner-activity-status">'+ok+'/'+data.checked+' subnets interrogés · '+data.results.reduce((n,r)=>n+(r.pages||0),0)+' pages lues · '+events.length+' événements exacts correspondants</div></div><div class="periods">'+buttons+'</div></div><div class="owner-activity-stats">'+stat('Achats / stakes TAO',fmt(buyTao,4)+' τ')+stat('Ventes / unstakes TAO',fmt(sellTao,4)+' τ')+stat('Alpha valorisé en TAO',fmt(buyAlphaTao+sellAlphaTao,4)+' τ')+stat('Opérations confirmées',String(events.length))+'</div><div class="owner-activity-status">Unités TAO et Alpha séparées : aucune somme de tokens Alpha de subnets différents. Les montants sans unité explicite ne sont pas convertis. '+(data.limited?'Limite : 10 subnets maximum par owner. ':'')+(data.hasMore?'Des pages supplémentaires restent à lire. ':'')+(data.errors.length?'Échecs : '+esc(data.errors.join(' · '))+' ':'')+'</div><div class="owner-bubbles">'+(bubbles||'<div class="bubble-empty">Aucune opération trouvée dans les événements consultés.</div>')+'</div><details class="owner-activity-events"><summary>Voir le tableau détaillé ('+events.length+')</summary>'+(rows?'<table><thead><tr><th>Subnet</th><th>Type</th><th>Montant</th><th>Date</th><th>Référence</th></tr></thead><tbody>'+rows+'</tbody></table>':'')+'</details>';
 panel.querySelectorAll('[data-owner-period]').forEach(b=>b.onclick=()=>loadNetworkOwnerActivity(ownerNetworkRows.indexOf(owner),b.dataset.ownerPeriod))
}

function alphaToTao(v,netuid=selected){const s=(all||[]).find(x=>Number(x.netuid)===Number(netuid));return s&&Number.isFinite(Number(s.price))&&Number(v)?Number(v)*Number(s.price):null}function alphaTaoLabel(v,netuid=selected){const t=alphaToTao(v,netuid);return t===null?'':' · '+fmt(t,6)+' τ'}
function emissionAlphaMetric(row,key){
  const direct=chainVal(row,[key]);
  if(direct!==null){const n=Number(direct);return Number.isFinite(n)?n:null}
  const raw=key==='daily_alpha'?chainVal(row,['daily_alpha_rao']):chainVal(row,['emission_alpha_rao']);
  if(raw===null)return null;const n=Number(raw);return Number.isFinite(n)?n/1e9:null;
}
function renderEmissionMix(rows,meta){
  const labels={miner:'Miners',validator:'Validators',owner:'Owner',unknown:'Rôle non classé'};
  const groups={miner:[],validator:[],owner:[],unknown:[]};
  for(const row of rows||[]){const role=String(row.role||'unknown').toLowerCase();(labels[role]?groups[role]:groups.unknown).push(row)}
  const metrics={};
  for(const [role,list] of Object.entries(groups)){
    let epoch=0,daily=0,epochKnown=0,dailyKnown=0,positive=0;
    for(const row of list){
      const e=emissionAlphaMetric(row,'emission_alpha'),d=emissionAlphaMetric(row,'daily_alpha');
      if(e!==null){epoch+=e;epochKnown++;if(e>0)positive++}
      if(d!==null){daily+=d;dailyKnown++}
    }
    metrics[role]={count:list.length,epoch,daily,epochKnown,dailyKnown,positive};
  }
  const total=Object.values(metrics).reduce((a,m)=>({count:a.count+m.count,epoch:a.epoch+m.epoch,daily:a.daily+m.daily,epochKnown:a.epochKnown+m.epochKnown,dailyKnown:a.dailyKnown+m.dailyKnown,positive:a.positive+m.positive}),{count:0,epoch:0,daily:0,epochKnown:0,dailyKnown:0,positive:0});
  const val=(v,n)=>n?fmt(v,1)+' α'+alphaTaoLabel(v):'—';
  const pct=(v)=>total.epochKnown&&total.epoch!==0?(v/total.epoch*100).toFixed(1)+'%':'—';
  const card=(label,m)=>'<div class="emission-role-card"><div class="emission-role-head"><b>'+label+'</b><span>'+fmt(m.count)+' UID</span></div><div class="emission-role-metrics"><div><label>Émission snapshot</label><strong>'+val(m.epoch,m.epochKnown)+'</strong></div><div><label>Part du total</label><strong>'+pct(m.epoch)+'</strong></div><div><label>Alpha / jour publié</label><strong>'+val(m.daily,m.dailyKnown)+'</strong></div></div><div class="small">'+(m.epochKnown?m.positive+' / '+m.epochKnown+' UID avec émission positive':'Émission non publiée')+'</div></div>';
  const cards=Object.entries(labels).map(([role,label])=>card(label,metrics[role])).join('');
  const totalCard='<div class="emission-role-card total"><div class="emission-role-head"><b>Total metagraph</b><span>'+fmt(total.count)+' UID</span></div><div class="emission-role-metrics"><div><label>Émission snapshot</label><strong>'+val(total.epoch,total.epochKnown)+'</strong></div><div><label>Alpha / jour publié</label><strong>'+val(total.daily,total.dailyKnown)+'</strong></div></div><div class="small">'+total.positive+' UID avec émission positive · '+(meta&&meta.as_of_block?'Bloc '+esc(meta.as_of_block):'Bloc non publié')+' · '+(meta&&meta.as_of_time?esc(new Date(meta.as_of_time).toLocaleString('fr-FR')):'horodatage non publié')+'</div></div>';
  const box=$('emissionmix');if(box)box.innerHTML=cards+totalCard+'<div class="small" style="grid-column:1/-1">Lecture du snapshot metagraph : emission_alpha et daily_alpha sont des quantités d’Alpha, pas des revenus commerciaux ni des TAO. Les mesures « Émissions · 30 jours » de tao.eco restent séparées et exprimées en TAO. Une ligne sans valeur publiée n’est pas comptée comme zéro.</div>';
}
function chainVal(o,keys){return pick(o,keys)}
function chainNum(o,keys,scale=1){const v=chainVal(o,keys);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?n/scale:null}
function chainName(n){return chainVal(n,['name','identity_name','display_name','validator_name'])||'—'}
function chainStakeAlpha(n){const direct=chainVal(n,['alpha_stake']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['stake_alpha_rao','stake_alpha','total_alpha_stake_rao','alpha_stake_rao','balance_alpha_rao','total_alpha_rao'],1e9)}
function chainStakeTao(n){const direct=chainVal(n,['root_stake','stake_spot_tao','stake_tao','tao_stake','total_stake_tao']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['stake_spot_tao_rao','stake_tao_rao'],1e9)}
function chainEmission(n){const direct=chainVal(n,['emission_alpha','daily_alpha']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['emission_alpha_rao','emission_rao','emission','daily_emission_rao','miner_emission_rao','miner_emission_alpha_rao'],1e9)}
function deepValue(obj,keys,depth=0){if(!obj||typeof obj!=='object'||depth>4)return null;const direct=pick(obj,keys);if(direct!==null)return direct;for(const v of Object.values(obj)){if(v&&typeof v==='object'){const found=deepValue(v,keys,depth+1);if(found!==null)return found}}return null}
function deepNumber(obj,keys,scale=1){const v=deepValue(obj,keys);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?n/scale:null}
function alphaAmount(obj,keys){
  for(const key of keys){
    const value=deepValue(obj,[key]);
    if(value!==null){const n=Number(value);if(Number.isFinite(n))return key.endsWith('_rao')?n/1e9:n}
  }
  return null;
}
function renderConviction(conv,econ){
  const locked=alphaAmount(conv,['locked_alpha_rao','total_locked_alpha_rao','locked_alpha','alpha_locked_rao','locked']);
  const unlocked=alphaAmount(conv,['unlocked_alpha_rao','total_unlocked_alpha_rao','unlocked_alpha','alpha_unlocked_rao','unlocked']);
  const total=alphaAmount(conv,['total_conviction_alpha_rao','total_conviction_rao','total_conviction_alpha','total_alpha_conviction','total_conviction']);
  const owner=alphaAmount(conv,['owner_conviction_alpha_rao','owner_conviction_rao','owner_conviction_alpha','owner_conviction']);
  const leader=deepNumber(conv,['leader_concentration','leader_concentration_pct','leader_share','leader_pct']);
  const econPoints=econ&&econ._embedded&&Array.isArray(econ._embedded.points)?econ._embedded.points:[];
  const econLatest=econPoints.length?econPoints[econPoints.length-1]:econ;
  const market=deepNumber(econLatest,['market_cap_usd','marketcap_usd','market_cap']);
  const taoPool=deepNumber(econLatest,['tao_in_pool_tao','tao_in_pool','tao_reserve','tao_in_tao','tao_pool']);
  const lockHealth=readSubnetHealth(selected).lock?.value||{};
  const lockAuto=typeof lockHealth.owner_cut_auto_lock_enabled==='boolean'?(lockHealth.owner_cut_auto_lock_enabled?'Activé':'Désactivé'):'Non vérifié';
  const lockMode=typeof lockHealth.owner_lock_decaying==='boolean'?(lockHealth.owner_lock_decaying?'Décroissant · sortie':'Perpétuel'):'Non vérifié';
  const lockRatio=Number.isFinite(Number(lockHealth.owner_locked_ratio_pct))?fmt(lockHealth.owner_locked_ratio_pct,1)+'%':'—';
  const lockAmount=Number.isFinite(Number(lockHealth.owner_locked_alpha))?fmt(lockHealth.owner_locked_alpha,4)+' α':'—';
  const ownerAmount=Number.isFinite(Number(lockHealth.owner_total_alpha))?fmt(lockHealth.owner_total_alpha,4)+' α':'—';
  const items=[['Alpha verrouillée',locked===null?'—':fmt(locked,1)+' α'+alphaTaoLabel(locked)],['Alpha déverrouillée',unlocked===null?'—':fmt(unlocked,1)+' α'+alphaTaoLabel(unlocked)],['Conviction totale',total===null?'—':fmt(total,1)+' α'+alphaTaoLabel(total)],['Conviction owner',owner===null?'—':fmt(owner,1)+' α'+alphaTaoLabel(owner)],['Auto-lock owner',lockAuto],['Mode du lock owner',lockMode],['Lock / Alpha owner',lockRatio],['Montant verrouillé owner',lockAmount],['Alpha totale owner',ownerAmount],['Concentration leader',leader===null?'—':fmt(leader,1)+'%'],['Market cap',market===null?'—':money(market)],['TAO dans le pool',taoPool===null?'—':fmt(taoPool,1)+' τ']];
  $('convictionstats').innerHTML=items.map(([k,v])=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+v+'</strong></div>').join('');
}
function ownerTradeCards(trades,ownerKey){
  const own=(trades||[]).filter(t=>{const w=chainVal(t,['wallet','coldkey','source_coldkey','actor_coldkey']);return ownerKey&&w&&String(w).toLowerCase()===String(ownerKey).toLowerCase()});
  const rows=own.slice(0,8);
  if(!rows.length){$('ownerbubbles').innerHTML='<div class="bubble-empty">Aucun achat ou vente de l’owner identifié dans les derniers événements indexés. Cela ne signifie pas qu’il n’a effectué aucun mouvement.</div>';return}
  $('ownerbubbles').innerHTML='<div class="owner-bubbles">'+rows.map(t=>{
    const dir=String(chainVal(t,['direction','type','action','operation'])||'').toLowerCase();
    const isBuy=['buy','stake','stakeadded'].some(x=>dir.includes(x)),isSell=['sell','unstake','stakeremoved'].some(x=>dir.includes(x));
    const cls=isBuy?'buy':isSell?'sell':'',label=isBuy?'ACHAT OWNER':isSell?'VENTE OWNER':'TRANSFERT OWNER';
    const amount=chainNum(t,['amount_tao','tao_amount'],1)??chainNum(t,['amount_rao','amount'],1e9);
    const stamp=chainVal(t,['timestamp','created_at','time'])||'Date non fournie';
    const block=chainVal(t,['block_number','block']),tx=chainVal(t,['extrinsic_id','extrinsic_hash','event_id']);
    return '<div class="owner-bubble '+cls+'"><div class="bubble-type">'+label+'</div><strong>'+(amount===null?'Montant indisponible':fmt(amount,4)+' τ')+'</strong><div class="bubble-meta">'+esc(stamp)+'<br>Bloc '+esc(block??'—')+(tx?'<br>'+esc(String(tx).slice(0,24)):'')+'</div></div>';
  }).join('')+'</div>';
}
function chainRatio(n,keys){const v=chainNum(n,keys);return v===null?null:v*100}
function holderAlphaBalance(n){
 const direct=chainVal(n,['balance','total_alpha','total_alpha_balance','balance_alpha_rao','alpha_balance_rao','amount_alpha_rao','stake_alpha_rao','total_alpha_rao']);
 if(direct===null)return null;
 const v=Number(direct);if(!Number.isFinite(v))return null;
 return ['balance','total_alpha','total_alpha_balance'].includes(['balance','total_alpha','total_alpha_balance','balance_alpha_rao','alpha_balance_rao','amount_alpha_rao','stake_alpha_rao','total_alpha_rao'].find(k=>chainVal(n,[k])!==null))?v:v/1e9;
}
function holderConcentration(rows,owner){
 const ranked=rows.map(n=>({n,b:holderAlphaBalance(n),cold:chainVal(n,['coldkey','owner_coldkey','cold_key','address','account'])})).filter(x=>x.b!==null&&x.b>=0).sort((a,b)=>b.b-a.b);
 const total=ranked.reduce((s,x)=>s+x.b,0);
 const ownerKey=chainVal(owner,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);
 const ownerIndex=ownerKey?ranked.findIndex(x=>x.cold&&String(x.cold).toLowerCase()===String(ownerKey).toLowerCase()):-1;
 const alphaPrice=Number((all||[]).find(s=>Number(s.netuid)===Number(selected))?.price),toTao=v=>Number.isFinite(alphaPrice)&&alphaPrice>0?fmt(v*alphaPrice,6)+' τ':'TAO indisponible';const shares=[5,10,20].map(n=>{const sum=ranked.slice(0,n).reduce((s,x)=>s+x.b,0);return ['Top '+n,total>0?fmt(sum/total*100,2)+'%':'—',fmt(sum,2)+' α · '+toTao(sum)]});
 return '<div class="holder-concentration"><div class="sectionhead"><h3>Concentration des détenteurs</h3><span class="tag">Échantillon public · max. 30</span></div><div class="holder-concentration-grid">'+shares.map(([k,p,v])=>'<div class="detail"><span class="klabel">'+k+' dans les détenteurs chargés</span><strong>'+p+'</strong><div class="small">'+v+'</div></div>').join('')+'</div><div class="holder-concentration-foot">Base de calcul : '+ranked.length+' détenteur(s) avec solde Alpha exploitable, total '+fmt(total,2)+' α · '+toTao(total)+'. Ces pourcentages décrivent uniquement l’échantillon retourné, pas toute l’offre Alpha.</div><div class="holder-owner-position"><span class="klabel">Position de l’owner dans cet échantillon</span><strong>'+(ownerKey?(ownerIndex>=0?'Rang '+(ownerIndex+1)+' · '+fmt(ranked[ownerIndex].b,2)+' α · '+toTao(ranked[ownerIndex].b):'Non présent dans les '+ranked.length+' détenteurs chargés'):'Coldkey owner non publiée')+'</strong></div></div>';
}
function sharedOwnerConcentration(id){
 const item=readSubnetHealth(id).owner,v=item&&item.value;
 if(!v||!Number.isFinite(Number(v.owner_pct)))return '';
 const pct=x=>Number.isFinite(Number(x))?fmt(x,2)+'%':'—';
 const count=Number(v.holders_count)||0,rank=Number(v.owner_rank)||0;
 return '<div class="holder-concentration"><div class="sectionhead"><h3>Concentration des détenteurs</h3><span class="tag">TMC · '+fmt(count,0)+' détenteurs</span></div><div class="holder-concentration-grid">'+
 [['Owner',pct(v.owner_pct),'Rang '+(rank?fmt(rank,0):'—')+' / '+fmt(count,0)],['Top 5',pct(v.top5_pct),''],['Top 10',pct(v.top10_pct),''],['Top 20',pct(v.top20_pct),'']].map(([k,p,sub])=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+p+'</strong><div class="small">'+sub+'</div></div>').join('')+
 '</div><div class="holder-concentration-foot">Parts Alpha déclarées par TaoMarketCap, calculées sur la distribution des détenteurs. Source : '+esc(item.source||'TaoMarketCap')+' · dernière vérification : '+new Date(item.at||Date.now()).toLocaleString('fr-FR')+'.</div><div class="holder-owner-position"><span class="klabel">Coldkey owner vérifiée</span><strong class="address" title="'+esc(v.owner_coldkey||'')+'">'+esc(v.owner_coldkey?shortAddr(v.owner_coldkey):'Non publiée')+'</strong></div><div class="notice">Le pourcentage est affiché comme fourni par la source. Le code couleur de risque n’est pas encore défini : la pastille owner reste neutre.</div></div>';
}
function chainTable(rows,type){
  if(!rows.length)return '<div class="chain-empty">Aucune ligne publiée pour cette catégorie sur la source consultée.</div>';
  const validators=type==='validators',holders=type==='holders';
  const cols=holders?['Rang','Détenteur / coldkey','Solde Alpha','Valeur spot TAO','Type de compte','Bloc']:validators?['Rang','Validator / identité','Stake Alpha','Équiv. TAO','Nominators','APY 30j','Permit','Hotkey']:['UID','Miner / identité','Stake α','Stake TAO','Émission epoch','Alpha / jour','TAO / jour','Incentive','Actif','Hotkey','Coldkey'];
  const body=rows.slice().sort((a,b)=>holders?(holderAlphaBalance(b)??-1)-(holderAlphaBalance(a)??-1):(chainStakeTao(b)??chainStakeAlpha(b)??-1)-(chainStakeTao(a)??chainStakeAlpha(a)??-1)).slice(0,30).map((n,i)=>{
    const hot=chainVal(n,['hotkey','hot_key','validator_hotkey']),cold=chainVal(n,['coldkey','owner_coldkey','cold_key','address','account']);
    const uid=chainVal(n,['uid','netuid'])??'—',name=chainName(n);
    const sa=chainStakeAlpha(n),st=chainStakeTao(n),em=chainEmission(n);
    const inc=chainRatio(n,['incentive_ratio','incentive','incentive_ratio_percent']);
    const div=chainRatio(n,['dividends_ratio','dividends','dividends_ratio_percent']);
    const trust=chainRatio(n,['validator_trust_ratio','validator_trust','trust']);
    const active=chainVal(n,['active','is_active']);
    if(holders){const bal=holderAlphaBalance(n),spot=bal===null?null:alphaToTao(bal),kind=chainVal(n,['account_label','account_kind','type'])||'—',block=chainVal(n,['block_number','as_of_block']);return '<tr><td>'+(i+1)+'</td><td class="addr" title="'+esc(cold||hot||'')+'">'+esc(name!=='—'?name:shortAddr(cold||hot))+'</td><td>'+(bal===null?'—':fmt(bal,3)+' α')+'</td><td>'+(spot===null?'—':fmt(spot,6)+' τ')+'</td><td>'+esc(kind)+'</td><td>'+esc(block??'—')+'</td></tr>'}
    const identityUrl=chainVal(n,['url','identity_url']);const displayName=identityUrl?'<a href="'+esc(identityUrl)+'" target="_blank" rel="noopener">'+esc(name)+'</a>':esc(name);const spotAlpha=sa===null?null:alphaToTao(sa),nominators=chainVal(n,['nominator_count']),apy=chainVal(n,['apy_30d_percent','apy_percent']),permit=chainVal(n,['validator_permit']);return '<tr><td>'+esc(validators?(chainVal(n,['subnet_stake_rank'])??i+1):uid)+'</td><td>'+displayName+'</td><td>'+(sa===null?'—':fmt(sa,3)+' α')+'</td><td>'+(validators?(spotAlpha===null?'—':fmt(spotAlpha,6)+' τ'):(st===null?'—':fmt(st,3)+' τ'))+'</td>'+
      (validators?'<td>'+(nominators===null?'—':fmt(nominators,0))+'</td><td>'+(apy===null?'—':fmt(apy,2)+'%')+'</td><td>'+(permit===null?(active===null?'—':active?'Oui':'Non'):permit?'Oui':'Non')+'</td><td class="addr" title="'+esc(hot||'')+'">'+esc(shortAddr(hot))+'</td>':
      '<td>'+(em===null?'—':fmt(em,5)+' α')+'</td><td>'+(emissionAlphaMetric(n,'daily_alpha')===null?'—':fmt(emissionAlphaMetric(n,'daily_alpha'),4)+' α')+'</td><td>'+(emissionAlphaMetric(n,'daily_alpha')===null||alphaToTao(emissionAlphaMetric(n,'daily_alpha'),selected)===null?'—':fmt(alphaToTao(emissionAlphaMetric(n,'daily_alpha'),selected),6)+' τ')+'</td><td>'+(inc===null?'—':fmt(inc,3)+'%')+'</td><td>'+(active===null?'—':active?'Oui':'Non')+'</td><td class="addr" title="'+esc(hot||'')+'">'+esc(shortAddr(hot))+'</td><td class="addr" title="'+esc(cold||'')+'">'+esc(shortAddr(cold))+'</td>')+'</tr>';
  }).join('');
  return '<div class="small">Top '+Math.min(rows.length,30)+' / '+rows.length+' lignes, triées par stake disponible. Stake Alpha et valeur spot en TAO sont séparés.</div><div class="chain-table-wrap"><table class="chain-table"><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
}
function renderOwnerQuick(id,s){const box=$('ownerquick');if(!box)return;const o=s?.owner||{},cold=chainVal(o,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']),hot=chainVal(o,['owner_hotkey','subnet_owner_hotkey','hotkey']),name=chainVal(o,['name','identity_name'])||'Owner du subnet';const epoch=emissionAlphaMetric(o,'emission_alpha'),daily=emissionAlphaMetric(o,'daily_alpha'),spot=epoch===null?null:alphaToTao(epoch,id),dailySpot=daily===null?null:alphaToTao(daily,id),alpha=chainStakeAlpha(o),root=chainStakeTao(o);const item=(k,v)=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+esc(v===null||v===undefined?'Non publié':String(v))+'</strong></div>';box.innerHTML='<div class="sectionhead"><h3>Owner identifié · '+esc(name)+'</h3><span class="tag">Metagraph on-chain</span></div><div class="owner-quick-grid">'+item('Coldkey',cold?shortAddr(cold):null)+item('Hotkey',hot?shortAddr(hot):null)+item('Émission / epoch',epoch===null?null:fmt(epoch,4)+' α · '+(spot===null?'TAO indisponible':fmt(spot,6)+' τ'))+item('Émission / jour',daily===null?null:fmt(daily,4)+' α · '+(dailySpot===null?'TAO indisponible':fmt(dailySpot,6)+' τ'))+item('Stake Alpha',alpha===null?null:fmt(alpha,2)+' α')+item('Stake Root',root===null?null:fmt(root,2)+' τ')+'</div><div class="small">Source : rôle owner du metagraph. Les équivalents TAO sont des conversions au prix spot, pas des revenus encaissés.</div>'}function showChainTab(id,tab){
  const s=chainState[id];if(!s)return;
  document.querySelectorAll('[data-chain-tab]').forEach(b=>b.classList.toggle('active',b.dataset.chainTab===tab));
  const owner=s.owner||{},holders=s.holders||[];
  renderOwnerQuick(id,s);
  if(tab==='miners')$('chainpanel').innerHTML=chainTable(s.miners,'miners');
  else if(tab==='validators')$('chainpanel').innerHTML=chainTable(s.validators,'validators');
  else if(tab==='owners'){
    const ownerRows=[];
    const ownerEpoch=emissionAlphaMetric(owner||{},'emission_alpha'),ownerDaily=emissionAlphaMetric(owner||{},'daily_alpha'),ownerSpot=ownerEpoch===null?null:alphaToTao(ownerEpoch,id),ownerDailySpot=ownerDaily===null?null:alphaToTao(ownerDaily,id),ownerStake=chainStakeAlpha(owner||{}),ownerRoot=chainStakeTao(owner||{});const fields=[['Owner coldkey',chainVal(owner,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey'])],['Owner hotkey',chainVal(owner,['owner_hotkey','subnet_owner_hotkey','hotkey'])],['Nom / identité',chainVal(owner,['name','identity_name'])],['Émission Alpha · epoch',ownerEpoch===null?null:fmt(ownerEpoch,5)+' α'],['Émission Alpha / jour',ownerDaily===null?null:fmt(ownerDaily,4)+' α'],['Valeur spot émission epoch',ownerSpot===null?null:fmt(ownerSpot,6)+' τ'],['Valeur spot émission / jour',ownerDailySpot===null?null:fmt(ownerDailySpot,6)+' τ'],['Stake Alpha owner',ownerStake===null?null:fmt(ownerStake,3)+' α'],['Stake Root',ownerRoot===null?null:fmt(ownerRoot,3)+' τ']];
    $('chainpanel').innerHTML='<div class="chain-owner">'+fields.map(([k,v])=>'<div class="detail"><span class="klabel">'+k+'</span><strong class="'+(String(k).includes('key')?'address':'')+'" title="'+esc(v||'')+'">'+esc(v?(String(k).includes('key')?shortAddr(v):v):'Non publié par cette source')+'</strong></div>').join('')+'</div>'+
      (sharedOwnerConcentration(id)||holderConcentration(holders,owner))+'<div class="sectionhead"><h3>Principaux détenteurs Alpha · extrait</h3></div>'+chainTable(holders,'holders')+
      '<div class="notice">Le détenteur principal n’est pas automatiquement l’owner du subnet. L’owner n’est affiché comme tel que si l’API fournit son adresse ou un indicateur explicite.</div>';
  } else {
    const trades=s.trades||[];
    if(!trades.length)$('chainpanel').innerHTML='<div class="chain-empty">Historique récent indisponible pour cette source.</div>';
    else $('chainpanel').innerHTML='<div class="small">Événements indexés et finalisés : stake (entrée), unstake (sortie) et transfert intra-subnet. Wallet = coldkey source ; le destinataire est distinct pour un transfert.</div><div class="chain-table-wrap"><table class="chain-table"><thead><tr><th>Opération</th><th>Wallet source</th><th>Destinataire</th><th>Montant TAO</th><th>Bloc</th><th>Extrinsic / event</th><th>Date UTC</th></tr></thead><tbody>'+trades.slice(0,20).map(t=>{const wallet=chainVal(t,['wallet','coldkey','source_coldkey']),to=chainVal(t,['counterparty','destination_coldkey','to_wallet','destination_wallet']),action=chainVal(t,['direction','type','action','operation'])||'—',amount=chainNum(t,['amount_tao','tao_amount'],1)??chainNum(t,['amount_rao','amount'],1e9),stamp=chainVal(t,['timestamp','created_at','time']);return '<tr><td>'+esc(action)+'</td><td class="addr" title="'+esc(wallet||'')+'">'+esc(shortAddr(wallet))+'</td><td class="addr" title="'+esc(to||'')+'">'+esc(shortAddr(to))+'</td><td>'+fmt(amount,4)+'</td><td>'+esc(chainVal(t,['block_number','block'])??'—')+'</td><td>'+esc(chainVal(t,['extrinsic_index','event_index'])??'—')+'</td><td>'+esc(stamp||'—')+'</td></tr>'}).join('')+'</tbody></table></div>';
  }
}
async function loadChainDetail(id){
  $('chainstamp').textContent='Connexion TaoMarketCap…';
  $('chainpanel').innerHTML='<div class="notice">Chargement des données publiques TaoMarketCap…</div>';
  const cached=chainCache[id];
  if(cached&&Date.now()-(chainCacheAt[id]||0)<300000){chainState[id]=cached;$('chainstamp').textContent=cached.stamp||'Snapshot API';$('chainstats').innerHTML=cached.stats;renderConviction(cached.conviction||{},cached.economics||{});const cachedOwner=chainVal(cached.owner||{},['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);ownerTradeCards(cached.trades||[],cachedOwner);showChainTab(id,'miners');return}
  const q=encodeURIComponent(id);
  // Chargement initial limité pour éviter les appels redondants et lourds sur mobile.
  const tmcRequests=await Promise.allSettled([
    tmcGet('/subnets/neurons/'+q+'/',300000),
    tmcGet('/accounts/subnet-holders/'+q+'/?limit=100&order_by=rank&sort=desc')
  ]);
  const extraRequests=await Promise.allSettled([
    get('/bittensor/subnets/'+q+'/conviction'),
    get('/bittensor/subnets/'+q+'/economics?start='+encodeURIComponent(new Date(Date.now()-30*86400000).toISOString())+'&end='+encodeURIComponent(new Date().toISOString())),
    get('/subnets/'+q+'/metagraph'),
    get('/bittensor/subnets/'+q+'/trades?limit=20')
  ]);
  if(selected!==id)return;
  const tv=i=>tmcRequests[i].status==='fulfilled'?tmcRequests[i].value:null;
  const neuronRaw=tv(0),holderRaw=tv(1);
  let neurons=chainRows(neuronRaw,['neurons','items']);
  let holders=chainRows(holderRaw,['holders','accounts','items']);
  // TaoMarketCap owner is not a protocol-owner proof; never substitute a holder.
  const metagraphData=extraRequests[2].status==='fulfilled'?extraRequests[2].value:null;
  const metagraphRows=chainRows(metagraphData,['neurons','metagraph','items']);
  const tmcByHotkey=new Map(neurons.map(n=>[String(chainVal(n,['hotkey','hot_key'])||'').toLowerCase(),n]).filter(x=>x[0]));
  const mergedMetagraph=metagraphRows.map(n=>{
    const identity=tmcByHotkey.get(String(chainVal(n,['hotkey','hot_key'])||'').toLowerCase())||{};
    return {...identity,...n,name:chainVal(n,['name','identity_name'])||chainVal(identity,['name','identity_name'])||null};
  });
  let miners=mergedMetagraph.length?mergedMetagraph.filter(n=>n.role==='miner'||(!n.role&&n.is_miner===true)):neurons.filter(n=>n.is_miner===true||n.is_miner===1);
  let validatorRows=mergedMetagraph.length?mergedMetagraph.filter(n=>n.validator_permit===true||n.validator_permit===1||n.role==='validator'):neurons.filter(n=>n.is_validator===true||n.is_validator===1);
  const officialValidators=[],officialHolders=[];
  if(officialValidators.length)validatorRows=officialValidators;
  if(officialHolders.length)holders=officialHolders;
  if(mergedMetagraph.length)neurons=mergedMetagraph;
  let trades=extraRequests[3].status==='fulfilled'?chainRows(extraRequests[3].value,['trades','items','events','data']):[];
  const ownerMeta=mergedMetagraph.find(n=>String(n.role||'').toLowerCase()==='owner')||null;
  let owner=ownerMeta?{owner_coldkey:chainVal(ownerMeta,['coldkey','owner_coldkey']),owner_hotkey:chainVal(ownerMeta,['hotkey','owner_hotkey']),name:chainVal(ownerMeta,['name','identity_name']),emission_alpha:chainVal(ownerMeta,['emission_alpha']),daily_alpha:chainVal(ownerMeta,['daily_alpha']),alpha_stake:chainVal(ownerMeta,['alpha_stake']),root_stake:chainVal(ownerMeta,['root_stake']),uid:chainVal(ownerMeta,['uid'])}:null,summary={};
  let fallbackMeta=null,fallbackVal=null,fallbackHolder=null;
  if(!metagraphRows.length||!validatorRows.length||!holders.length){
    const fallback=await Promise.allSettled([
      !metagraphRows.length?get('/subnets/'+id+'/metagraph'):Promise.resolve(null),
      !validatorRows.length?get('/subnets/'+id+'/validators/latest'):Promise.resolve(null),
      !holders.length?get('/subnets/'+id+'/holders/top'):Promise.resolve(null)
    ]);
    const fv=i=>fallback[i].status==='fulfilled'?fallback[i].value:null;
    fallbackMeta=fv(0);fallbackVal=fv(1);fallbackHolder=fv(2);
    const md=fallbackMeta?.data||fallbackMeta||{};summary=md.summary||fallbackMeta?.summary||{};
    const oldNeurons=chainRows(md,['neurons','metagraph','items']).length?chainRows(md,['neurons','metagraph','items']):chainRows(fallbackMeta,['neurons','metagraph','items']);
    if(!neurons.length)neurons=oldNeurons;
    if(!miners.length)miners=neurons.filter(n=>n.role==='miner'||n.is_miner===true||n.is_miner===1||(!n.role&&!(n.validator_permit===true||n.validator_permit===1||n.is_validator===true)));
    if(!validatorRows.length)validatorRows=chainRows(fallbackVal,['validators','items','data']).length?chainRows(fallbackVal,['validators','items','data']):neurons.filter(n=>n.role==='validator'||n.validator_permit===true||n.validator_permit===1||n.is_validator===true);
    if(!holders.length)holders=chainRows(fallbackHolder,['holders','items','accounts','data']);
    const oldOwner=md.owner||md.subnet_owner||summary.owner;
    if(!owner&&oldOwner)owner=oldOwner;
  }
  if(!owner)owner={};
  const alphaTotal=neurons.reduce((sum,n)=>sum+(chainStakeAlpha(n)||0),0);
  const minerEmissionValues=miners.map(n=>{const direct=chainVal(n,['emission_alpha']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['emission_alpha_rao','miner_emission_alpha_rao','miner_emission_rao','emission_rao'],1e9)}).filter(v=>v!==null);
  const rewardedMiners=minerEmissionValues.filter(v=>v>0).length;
  const minerPct=minerEmissionValues.length?rewardedMiners/minerEmissionValues.length*100:null;setSubnetHealth(id,'miners',minerPct===null?'unknown':rewardedMiners===0?'bad':minerPct<50?'warn':'good',minerPct===null?'Émission Alpha mineur non publiée':rewardedMiners+' / '+minerEmissionValues.length+' mineurs avec émission Alpha positive au dernier epoch ('+fmt(minerPct,1)+'%)');
  const convictionData=extraRequests[0].status==='fulfilled'?extraRequests[0].value:null;
  const economicsData=extraRequests[1].status==='fulfilled'?extraRequests[1].value:null;
  const convObj=convictionData?.data||convictionData||{};
  const ownerConviction=alphaAmount(convObj,['owner_conviction_alpha_rao','owner_conviction_rao','owner_conviction_alpha','owner_conviction']);setSubnetHealth(id,'lock',ownerConviction===null?'unknown':ownerConviction>0?'good':'bad',ownerConviction===null?'Conviction owner non publiée':ownerConviction>0?fmt(ownerConviction,1)+' α de conviction owner':'Aucune conviction owner détectée');
  const econObj=economicsData?.data||economicsData||{};
  const ownerKey=chainVal(owner,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);
  selectedOwnerKey=ownerKey?String(ownerKey):null;
  // L'historique owner est chargé en arrière-plan : il ne doit jamais retarder la fiche.
  let chainTrades=[];
  ownerTradeCards(chainTrades,ownerKey);
  if(ownerKey){
    get('/bittensor/subnets/'+q+'/trades?wallet='+encodeURIComponent(ownerKey)+'&limit=100')
      .then(ownerFeed=>{
        if(selected!==id)return;
        chainTrades=chainRows(ownerFeed,['trades','events','items']);
        const current=chainCache[id];
        if(current){current.trades=chainTrades;chainState[id]=current;}
        ownerTradeCards(chainTrades,ownerKey);
      })
      .catch(()=>{});
  }
  renderConviction(convObj,econObj);
  const rankedValidators=validatorRows.map(n=>chainStakeAlpha(n)??chainStakeTao(n)).filter(v=>v!==null).sort((a,b)=>b-a);
  const validatorStakeTotal=rankedValidators.reduce((a,b)=>a+b,0);
  const concentration=count=>validatorStakeTotal>0?rankedValidators.slice(0,count).reduce((a,b)=>a+b,0)/validatorStakeTotal*100:null;
  const stats='<div class="detail"><span class="klabel">UID récupérés</span><strong>'+fmt(neurons.length)+'</strong></div><div class="detail"><span class="klabel">Miners enregistrés</span><strong>'+fmt(miners.length)+'</strong></div><div class="detail"><span class="klabel">Miners rémunérés</span><strong>'+fmt(rewardedMiners)+'</strong><div class="small">Émission Alpha positive au dernier epoch · uniquement les lignes avec émission publiée</div></div><div class="detail"><span class="klabel">Validators</span><strong>'+fmt(validatorRows.length)+'</strong></div><div class="detail"><span class="klabel">Détenteurs listés</span><strong>'+fmt(holders.length)+'</strong></div><div class="detail"><span class="klabel">Stake Alpha observé</span><strong>'+(alphaTotal?fmt(alphaTotal,1)+' α'+alphaTaoLabel(alphaTotal):'—')+'</strong></div><div class="detail"><span class="klabel">Stake validators Top 5</span><strong>'+(concentration(5)===null?'—':fmt(concentration(5),1)+'%')+'</strong></div><div class="detail"><span class="klabel">Stake validators Top 10</span><strong>'+(concentration(10)===null?'—':fmt(concentration(10),1)+'%')+'</strong></div>';
  const tmcPaths=['/subnets/neurons/'+q+'/','/accounts/subnet-holders/'+q+'/?limit=100&order_by=rank&sort=desc'];
  const tmcStates=tmcPaths.map(path=>tmcMeta.get(path)).filter(Boolean);
  const tmcAgeSeconds=tmcStates.length?Math.max(...tmcStates.map(meta=>Math.max(0,(Number(meta.ageMs)||0)+(Date.now()-(meta.fetchedAt||Date.now())))/1000)):null;
  const tmcStale=tmcStates.some(meta=>meta.fallback||meta.cacheStatus==='STALE')||(tmcAgeSeconds!==null&&tmcAgeSeconds>300);
  const tmcSuccessCount=tmcRequests.filter(result=>result.status==='fulfilled').length;
  const stamp='TaoMarketCap via TaoZoom · '+new Date().toLocaleString('fr-FR')+(tmcSuccessCount===0?' · source secondaire utilisée':tmcStale?' · cache ancien / repli':tmcSuccessCount<2?' · source partielle':' · données récentes');

  const state={miners,validators:validatorRows,holders,trades:chainTrades,owner,stamp,stats,source:'TAO Public API + TaoMarketCap',conviction:convObj,economics:econObj};
  chainState[id]=state;chainCache[id]=state;chainCacheAt[id]=Date.now();renderOwnerQuick(id,state);
  $('chainstats').innerHTML=stats;$('chainstamp').textContent=stamp;
  renderEmissionMix(neurons,metagraphData||fallbackMeta);
  if(!neurons.length&&!miners.length&&!holders.length&&!validatorRows.length){
    const errors=tmcRequests.map((r,i)=>r.status==='rejected'?['Neurons','Holders','Subnet owner'][i]+': '+r.reason.message:null).filter(Boolean);
    $('chainpanel').innerHTML='<div class="chain-empty">TaoMarketCap et la source secondaire sont indisponibles. '+esc(errors.join(' · '))+'</div>';return;
  }
  showChainTab(id,'miners');
}
document.querySelectorAll('[data-chain-tab]').forEach(b=>b.addEventListener('click',()=>showChainTab(selected,b.dataset.chainTab)));

function chartDate(v){if(v===null||v===undefined||v==='')return null;const s=String(v).trim();if(typeof v==='number'||/^[0-9]+$/.test(s)){let n=Number(s);if(!Number.isFinite(n))return null;if(n<1e12)n*=1000;const d=new Date(n);return Number.isNaN(d.getTime())?null:d}const d=new Date(s);return Number.isNaN(d.getTime())?null:d}
async function loadOwnerChartEvents(period,pts){
 const netuid=Number(selected),requestId=Number(window.__tzDetailRequestId)||0,isCurrent=()=>Number(window.__tzSelectedSubnet)===netuid&&Number(window.__tzDetailRequestId)===requestId&&!!document.getElementById('modal')?.classList.contains('open'),dates=pts.map(p=>chartDate(p.x??p.time)).filter(Boolean).sort((a,b)=>a-b);if(!dates.length)throw new Error('Dates des chandeliers invalides');const start=dates[0].toISOString(),end=dates[dates.length-1].toISOString();
 const cachePrefix=netuid+'|'+period+'|';
 for(const [key,value] of ownerEventsCache.entries()){
  if(key.startsWith(cachePrefix)&&Date.now()-value.time<45000){
   selectedOwnerKey=value.owner||key.slice(cachePrefix.length);
   if(isCurrent())renderOwnerEventCards(value.rows,value.truncated);
   return value.rows;
  }
 }
 const storedKey='taozoom:owner-events:v1:'+netuid+':'+period;
 try{
  const saved=JSON.parse(localStorage.getItem(storedKey)||'null');
  if(saved&&saved.owner&&Array.isArray(saved.rows)&&Date.now()-Number(saved.time||0)<45000){
   const rows=saved.rows.map(e=>({...e,time:chartDate(e.time)})).filter(e=>e.time);
   selectedOwnerKey=saved.owner;
   ownerEventsCache.set(netuid+'|'+period+'|'+String(saved.owner).toLowerCase(),{time:Number(saved.time),rows,truncated:!!saved.truncated,owner:saved.owner});
   if(isCurrent())renderOwnerEventCards(rows,!!saved.truncated);
   return rows;
  }
 }catch(e){}
 const endpoint='https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-owner-events';
 const publicKey='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
 $('ownerbubbles').innerHTML='<div class="bubble-empty">Vérification de l’owner protocolaire et chargement des opérations…</div>';
 try{
  let cursor=null,page=0,all=[],canonicalOwner=null,hasMore=false;
  do{
   if(!isCurrent())return[];
   const u=new URL(endpoint);u.searchParams.set('netuid',String(netuid));u.searchParams.set('limit','100');u.searchParams.set('start',start);u.searchParams.set('end',end);if(cursor)u.searchParams.set('cursor',cursor);
   const response=await fetch(u.toString(),{headers:{apikey:publicKey,Accept:'application/json'},signal:AbortSignal.timeout(20000)});
   let payload={};try{payload=await response.json()}catch(e){}
   if(!isCurrent())return[];
   if(!response.ok){const msg=payload.message||(payload.status==='owner_source_unavailable'?'Source de l’owner protocolaire indisponible.':'Source des opérations indisponible.');throw new Error(msg)}
   if(payload.status==='owner_not_captured'||!payload.owner){selectedOwnerKey=null;if(isCurrent())$('ownerbubbles').innerHTML='<div class="bubble-empty">Owner protocolaire non identifié pour SN '+netuid+'. Aucun détenteur Alpha ne sera utilisé à sa place.</div>';return[]}
   if(canonicalOwner&&canonicalOwner!==payload.owner)throw new Error('L’identité de l’owner a changé pendant la pagination. Rechargez le graphique.');
   canonicalOwner=payload.owner;selectedOwnerKey=canonicalOwner;
   if(page===0&&isCurrent()){
    const history=Array.isArray(payload.ownerHistory)?payload.ownerHistory:[];
    const quality=payload.ownerDataQuality==='verified_with_history'?'Identité vérifiée · historique disponible':'Identité vérifiée · historique incomplet';
    const confirmed=payload.ownerConfirmedAt?new Date(payload.ownerConfirmedAt).toLocaleString('fr-FR'):'date non disponible';
    const shortKey=v=>v?String(v).slice(0,10)+'…'+String(v).slice(-8):'non renseigné';
    const events=history.filter(h=>h.event_type==='owner_changed'||h.event_type==='first_seen');
    const historyHtml=events.length?events.map(h=>{
      const changed=h.event_type==='owner_changed';
      const date=h.observed_at?new Date(h.observed_at).toLocaleString('fr-FR'):'date inconnue';
      return '<div class="owner-history-item '+(changed?'changed':'')+'"><span class="owner-history-dot"></span><div><strong>'+(changed?'Changement d’owner détecté':'Première identité observée')+'</strong><small>'+(changed?'Ancien : '+esc(shortKey(h.previous_owner_coldkey))+' → Nouveau : ':'Owner : ')+esc(shortKey(h.owner_coldkey))+' · '+esc(date)+'</small></div></div>';
    }).join(''):'<div class="owner-history-empty">Aucun changement d’owner enregistré depuis le début du suivi. Le point de référence initial est conservé.</div>';
    const panel=$('ownerhistory');
    if(panel) panel.innerHTML='<div class="owner-history-head"><span class="owner-history-title">IDENTITÉ & CHANGEMENTS OWNER</span><span class="owner-history-quality">'+quality+'</span></div><div class="owner-history-current">Owner protocolaire actuel : <strong>'+esc(shortKey(payload.owner))+'</strong><br>Identité observée depuis : '+esc(confirmed)+'<br>Source : chaîne Bittensor (Subtensor)</div><div class="owner-history-list">'+historyHtml+'</div>';
   }
   if(!['measured','collecting'].includes(payload.status)||!Array.isArray(payload.events))throw new Error(payload.message||'Flux owner non mesuré.');
   if(payload.status==='collecting'&&page===0){
    const coverage=payload.coverageFrom?new Date(payload.coverageFrom).toLocaleString('fr-FR'):'date non disponible';
    const panel=$('ownerhistory');
    if(panel)panel.innerHTML+='<div class="owner-history-empty">Historique partiel depuis '+esc(coverage)+'. Les opérations affichées ne couvrent pas encore toute la période demandée.</div>';
    if(!payload.events.length){$('ownerbubbles').innerHTML='<div class="bubble-empty">Historique on-chain en cours de constitution. Aucune conclusion de zéro activité ne peut encore être tirée.</div>';return[]}
   }
   all.push(...payload.events);cursor=payload.nextCursor||null;hasMore=!!payload.hasMore;page++;
  }while(cursor&&page<3&&isCurrent());
  const truncated=!!cursor||hasMore,byId=new Map();
  for(const e of all){
   const action=String(e.action||e.category||'').toLowerCase();let direction='';
   if(action==='buy'||action==='stake')direction='buy';else if(action==='sell'||action==='unstake')direction='sell';else if(action==='transfer')direction=e.direction==='incoming'?'transfer_in':e.direction==='outgoing'?'transfer_out':'';
   if(!direction)continue;const time=chartDate(e.timestamp);if(!time)continue;
   const taoRao=e.tao_amount_rao,alphaRao=e.alpha_amount_rao;
   const amountTao=taoRao===null||taoRao===undefined?null:Number(taoRao)/1e9;
   const amountAlpha=alphaRao===null||alphaRao===undefined?null:Number(alphaRao)/1e9;
   const rawValue=e.value_tao,valueTao=rawValue===null||rawValue===undefined?null:Number(rawValue);
   const id=String(e.event_id||[e.block_number,e.extrinsic_index,e.event_index].join(':'));
   byId.set(id,{id,direction,time,amountTao,amountAlpha,valueTao,block:e.block_number,extrinsic:e.hash||e.extrinsic_index,eventIndex:e.event_index});
  }
  const events=[...byId.values()].sort((a,b)=>a.time-b.time);
  const savedAt=Date.now(),cacheKey=netuid+'|'+period+'|'+canonicalOwner.toLowerCase();
  ownerEventsCache.set(cacheKey,{time:savedAt,rows:events,truncated,owner:canonicalOwner});
  try{localStorage.setItem('taozoom:owner-events:v1:'+netuid+':'+period,JSON.stringify({time:savedAt,owner:canonicalOwner,rows:events,truncated}))}catch(e){}
  if(isCurrent())renderOwnerEventCards(events,truncated);return events;
 }catch(error){if(isCurrent())$('ownerbubbles').innerHTML='<div class="bubble-empty">Flux owner indisponible : '+esc(error&&error.message?error.message:'erreur source')+'. Les autres données du subnet restent consultables.</div>';return[]}
}
function renderOwnerEventCards(events,truncated=false){
 if(!events.length){$('ownerbubbles').innerHTML='<div class="bubble-empty">Aucune opération owner trouvée dans la période et la couverture indexée. Cela ne prouve pas une absence d’activité hors période ou hors couverture.</div>';return}
 const buys=events.filter(e=>e.direction==='buy'),sells=events.filter(e=>e.direction==='sell'),ins=events.filter(e=>e.direction==='transfer_in'),outs=events.filter(e=>e.direction==='transfer_out');
 const total=(rows,key)=>rows.reduce((n,e)=>n+(Number.isFinite(e[key])?e[key]:0),0),buyTotal=total(buys,'amountTao'),sellTotal=total(sells,'amountTao'),net=buyTotal-sellTotal;
 const stats='<div class="owner-flow-stats"><div class="owner-flow-stat buy"><span>Achats / stakes</span><strong>'+fmt(buyTotal,4)+' τ</strong><small>'+buys.length+' opération(s)</small></div><div class="owner-flow-stat sell"><span>Ventes / unstakes</span><strong>'+fmt(sellTotal,4)+' τ</strong><small>'+sells.length+' opération(s)</small></div><div class="owner-flow-stat"><span>Transferts entrants</span><strong>'+ins.length+'</strong><small>'+fmt(total(ins,'amountAlpha'),4)+' α</small></div><div class="owner-flow-stat"><span>Transferts sortants</span><strong>'+outs.length+'</strong><small>'+fmt(total(outs,'amountAlpha'),4)+' α</small></div><div class="owner-flow-stat"><span>Net achats − ventes</span><strong class="'+(net>=0?'pos':'neg')+'">'+(net>0?'+':'')+fmt(net,4)+' τ</strong><small>Hors transferts</small></div></div>';
 const label=e=>e.direction==='buy'?'ACHAT / STAKE':e.direction==='sell'?'VENTE / UNSTAKE':e.direction==='transfer_in'?'TRANSFERT ENTRANT':'TRANSFERT SORTANT';
 const color=e=>e.direction==='buy'?'#55d6a0':e.direction==='sell'?'#ff7185':e.direction==='transfer_in'?'#65a8ff':'#c49bff';
 const rows=events.slice().sort((x,y)=>y.time-x.time).slice(0,1000).map(e=>{
  const transfer=e.direction.startsWith('transfer'),amount=transfer?(e.amountAlpha===null?'—':fmt(e.amountAlpha,5)+' α'):(e.amountTao===null?'—':fmt(e.amountTao,5)+' τ');
  const valuation=transfer&&e.valueTao!==null?' · ≈ '+fmt(e.valueTao,5)+' τ':'',tx=e.extrinsic||e.eventIndex||e.id||'—';
  return '<div class="owner-event-row"><span class="owner-event-kind" style="color:'+color(e)+';border-color:'+color(e)+'">'+label(e)+'</span><strong class="owner-event-amount" style="color:'+color(e)+'">'+amount+valuation+'</strong><span class="owner-event-date">'+esc(e.time.toLocaleString('fr-FR'))+'</span><span class="owner-event-block">Bloc '+esc(e.block??'—')+'</span><span class="owner-event-id" title="'+esc(String(tx))+'">'+esc(String(tx))+'</span></div>';
 }).join('');
 $('ownerbubbles').innerHTML=stats+(truncated?'<div class="bubble-empty">Historique partiel : limite de 1 000 événements atteinte. Les totaux portent sur les opérations récupérées.</div>':'')+'<div class="owner-event-list">'+rows+'</div><div class="bubble-empty">Achats et ventes exprimés en TAO source. Transferts exprimés en Alpha ; leur équivalent TAO est une valorisation indicative, pas un montant TAO transféré.</div>';
}
let __tzChartJsPromise=null;
window.ensureChartJs=window.ensureChartJs||function(){
 if(window.Chart)return Promise.resolve(window.Chart);
 if(__tzChartJsPromise)return __tzChartJsPromise;
 __tzChartJsPromise=new Promise((resolve,reject)=>{
  const existing=document.querySelector('script[data-tz-chartjs]');
  if(existing){existing.addEventListener('load',()=>window.Chart?resolve(window.Chart):reject(new Error('Chart.js indisponible')),{once:true});existing.addEventListener('error',()=>reject(new Error('Chargement de Chart.js impossible')),{once:true});return}
  const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js';script.async=true;script.dataset.tzChartjs='1';
  script.onload=()=>window.Chart?resolve(window.Chart):reject(new Error('Chart.js indisponible'));
  script.onerror=()=>reject(new Error('Chargement de Chart.js impossible'));
  document.head.appendChild(script);
 }).catch(error=>{__tzChartJsPromise=null;throw error});
 return __tzChartJsPromise;
};
async function drawChart(period){try{await window.ensureChartJs()}catch(e){$('chartnote').textContent='Bibliothèque graphique indisponible : '+e.message;return}document.querySelectorAll('[data-chart]').forEach(b=>b.classList.toggle('active',b.dataset.chart===period));$('chartnote').textContent='Chargement des prix et volumes…';$('chartstats').innerHTML='<div class="chartstat"><span>Dernier prix</span><strong>—</strong></div><div class="chartstat"><span>Variation période</span><strong>—</strong></div><div class="chartstat"><span>Plus haut / bas</span><strong>—</strong></div><div class="chartstat"><span>Volume cumulé</span><strong>—</strong></div>';try{const interval=period==='24h'?'5m':period==='7d'?'1h':'1d',limit=period==='24h'?288:period==='7d'?168:30,raw=await get('/bittensor/subnets/'+selected+'/prices?interval='+interval+'&currency=tao&limit='+limit),data=embedded(raw),pts=data.map(p=>{const dt=chartDate(pick(p,['time','timestamp','created_at','date']));const y=Number(pick(p,['close_tao','close_usd','close','price_tao','price','value']));const v=Number(pick(p,['volume_tao','volume_usd','volume']));return {x:dt,y,volume:Number.isFinite(v)&&v>=0?v:null}}).filter(p=>p.x&&Number.isFinite(p.y)).sort((a,b)=>a.x-b.x);if(!pts.length)throw Error('Aucun point historique renvoyé.');loadOwnerChartEvents(period,pts).catch(()=>{});if(chart)chart.destroy();const labels=pts.map(p=>p.x.toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:period==='30d'?undefined:'2-digit',minute:period==='30d'?undefined:'2-digit'}));const first=pts[0].y,last=pts[pts.length-1].y,low=Math.min(...pts.map(p=>p.y)),high=Math.max(...pts.map(p=>p.y)),vols=pts.map(p=>p.volume),hasVolume=vols.some(v=>v!==null),totalVol=hasVolume?vols.reduce((a,v)=>a+(v||0),0):null;const change=first!==0?(last/first-1)*100:null;$('chartstats').innerHTML='<div class="chartstat"><span>Dernier prix · TAO</span><strong>'+fmt(last,6)+'</strong></div><div class="chartstat"><span>Variation période</span><strong style="color:'+(change>=0?'#55d6a0':'#ff7185')+'">'+signed(change,2)+'%</strong></div><div class="chartstat"><span>Plus haut / bas · TAO</span><strong>'+fmt(high,5)+' / '+fmt(low,5)+'</strong></div><div class="chartstat"><span>Volume cumulé · TAO</span><strong>'+(totalVol===null?'—':fmt(totalVol,2))+'</strong></div>';const datasets=[{type:'line',label:'Prix Alpha (TAO)',data:pts.map(p=>p.y),yAxisID:'y',borderColor:'#55d6a0',backgroundColor:'#55d6a022',fill:true,tension:.22,pointRadius:0,borderWidth:2,order:1}];if(hasVolume)datasets.push({type:'bar',label:'Volume (TAO)',data:vols.map(v=>v||0),yAxisID:'y1',backgroundColor:'#5c83ad55',borderColor:'#5c83ad88',borderWidth:0,barPercentage:.9,categoryPercentage:.95,order:2});chart=new Chart($('pricechart').getContext('2d'),{type:'bar',data:{labels,datasets},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:true,labels:{color:'#91a2b9',boxWidth:10,font:{size:10}}},tooltip:{callbacks:{label:c=>{if(c.dataset.ownerEventsByIndex){const evs=c.dataset.ownerEventsByIndex[c.dataIndex]||[];return evs.slice(0,5).map(e=>(e.direction==='buy'||e.direction==='stake'?'ACHAT':'VENTE')+' · '+(e.amount===null?'—':fmt(e.amount,4)+' τ')+' · bloc '+(e.block??'—')+(e.extrinsic?' · '+String(e.extrinsic).slice(0,16):''))}return c.dataset.yAxisID==='y1'?'Volume : '+fmt(c.parsed.y,4)+' TAO':'Prix : '+fmt(c.parsed.y,7)+' TAO'}}}},scales:{x:{ticks:{color:'#91a2b9',maxTicksLimit:8},grid:{color:'#223248'}},y:{position:'left',ticks:{color:'#91a2b9'},grid:{color:'#223248'},title:{display:true,text:'Prix Alpha · TAO',color:'#91a2b9'}},y1:{position:'right',display:hasVolume,grid:{drawOnChartArea:false},ticks:{display:false},title:{display:false}}}}});$('chartnote').textContent=pts.length+' points historiques · '+interval+' · prix et volumes exprimés en TAO'+(hasVolume?'':' · volume non fourni par la source')}catch(e){$('chartnote').textContent='Historique indisponible : '+e.message;if(chart){chart.destroy();chart=null}}}
document.querySelectorAll('[data-market-period]').forEach(b=>b.onclick=()=>loadMarketActivity(selected,b.dataset.marketPeriod));document.querySelectorAll('[data-chart]').forEach(b=>b.onclick=()=>drawChart(b.dataset.chart));const closeSubnetDetail=()=>{$('modal').classList.remove('open');window.__tzSelectedSubnet=null;window.__tzDetailRequestId=(window.__tzDetailRequestId||0)+1};$('close').onclick=closeSubnetDetail;$('modal').onclick=e=>{if(e.target===$('modal'))closeSubnetDetail()};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('modal').classList.contains('open'))closeSubnetDetail()});window.addEventListener('error',()=>{const s=document.querySelector('header .status');if(s){s.style.color='#e7b45b';s.firstChild.textContent='● AFFICHAGE PROTÉGÉ '}});window.addEventListener('unhandledrejection',()=>{const s=document.querySelector('header .status');if(s){s.style.color='#e7b45b';s.firstChild.textContent='● SOURCE EN RETARD '}});load();loadSharedHealth();setInterval(()=>{if(document.visibilityState==='visible'){load();loadSharedHealth()}},60000);window.addEventListener('online',()=>load());document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')load()});

async function runGlobalLookup(){
 const input=$('global-search'),box=$('global-lookup-results');if(!input||!box)return;
 const q=String(input.value||'').trim();if(!q){box.innerHTML='<div class="small muted">Saisissez un numéro, un nom ou une coldkey.</div>';return}
 box.innerHTML='<div class="small muted">Recherche en cours…</div>';
 const numeric=q.match(/^(?:sn\s*)?(\d{1,3})$/i);
 if(numeric){const id=Number(numeric[1]);let row=all.find(x=>Number(x.netuid)===id);if(!row){await load();row=all.find(x=>Number(x.netuid)===id)}if(row){box.innerHTML='<div class="small muted">SN '+id+' · '+esc(row.name||'Subnet')+' — chargement direct des informations owner…</div>';openDetail(id);return}box.innerHTML='<div class="notice">Aucun subnet trouvé pour le numéro '+id+'.</div>';return}
 const local=all.filter(x=>[x.name,x.symbol].some(v=>String(v||'').toLowerCase().includes(q.toLowerCase())));
 if(local.length){box.innerHTML=local.slice(0,15).map(x=>'<div class="global-lookup-result"><span><strong>SN '+x.netuid+' · '+esc(x.name)+'</strong><br><code>'+esc(x.symbol||'')+'</code></span><button class="btn" data-global-netuid="'+x.netuid+'">Ouvrir la fiche</button></div>').join('');return}
 if(q.length<8){box.innerHTML='<div class="notice">Aucun nom trouvé. Pour rechercher une coldkey, saisissez au moins 8 caractères de son adresse.</div>';return}
 try{const raw=await tmcGet('/subnets/table/',0),rows=Array.isArray(raw)?raw:chainRows(raw,['subnets','items']);const needle=q.toLowerCase();const matches=rows.filter(x=>String(x.subnet_owner||x.owner||x.owner_coldkey||x.ownerColdkey||x.subnet_data?.owner_coldkey||'').toLowerCase().includes(needle)).map(x=>({id:Number(x.subnet??x.netuid??x.id),name:String(x.name||x.subnet_name||('Subnet '+(x.subnet??x.netuid??x.id))),owner:String(x.subnet_owner||x.owner||x.owner_coldkey||x.ownerColdkey||x.subnet_data?.owner_coldkey||'')})).filter(x=>Number.isInteger(x.id)&&x.id>=0);const unique=[...new Map(matches.map(x=>[x.id,x])).values()];if(!unique.length){box.innerHTML='<div class="notice">Aucun subnet associé à cette coldkey dans le registre consulté. Cela ne prouve pas que cette adresse ne détient aucun actif.</div>';return}box.innerHTML='<div class="small muted">'+unique.length+' résultat(s) · adresses affichées uniquement pour cette recherche.</div>'+unique.map(x=>'<div class="global-lookup-result"><span><strong>SN '+x.id+' · '+esc(x.name)+'</strong><br><code>'+esc(x.owner)+'</code></span><button class="btn" data-global-netuid="'+x.id+'">Ouvrir la fiche</button></div>').join('')}catch(e){box.innerHTML='<div class="notice">Recherche de coldkey indisponible : '+esc(String(e.message||e))+'</div>'}
}
function initGlobalLookup(){const form=$('global-lookup-form'),box=$('global-lookup-results');if(form)form.addEventListener('submit',e=>{e.preventDefault();runGlobalLookup()});if(box)box.addEventListener('click',e=>{const b=e.target.closest('[data-global-netuid]');if(b)openDetail(Number(b.dataset.globalNetuid))})}

function loadGlobalOwnerFlow(){const box=$('ownerflowstats');if(box)box.innerHTML='<div class="bubble-empty">Le flux canonique public est consultable subnet par subnet. Le tableau global des 128 owners nécessite une collecte agrégée dédiée ; aucune transaction globale n’est affichée ici tant que cette source n’est pas disponible.'}

loadGlobalOwnerFlow();initGlobalLookup();

