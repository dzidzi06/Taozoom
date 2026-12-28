
const API='/api/data';let liquidityByNetuid=new Map(),liquidityLoadPromise=null,liquidityLoadedAt=0,liquidityFetchedAt=0;const localHealthCache=new Map();const sharedHealth=new Map();let sharedHealthSnapshotLoaded=false,sharedHealthLoading=false,sharedHealthPromise=null,sharedHealthRetryTimer=null;let all=[],pools=[],emissions=[],volumes=new Map(),chart=null,selected=null,selectedOwnerKey=null,ownerEventsCache=new Map(),ownerEventsInFlight=new Map(),repoCache={},analysisCache={};
const $=id=>document.getElementById(id);
const currencyMode=(()=>{try{return localStorage.getItem('taozoom:currency')==='usd'?'usd':'tao'}catch(_){return 'tao'}})();
window.__tzCurrencyMode=currencyMode;window.__tzTaoUsd=null;
window.tzFormatTao=(value,decimals=2)=>{const n=Number(value);if(value===null||value===undefined||value===''||!Number.isFinite(n))return '—';const mode=window.__tzCurrencyMode||'tao',rate=Number(window.__tzTaoUsd);if(mode==='usd'){if(!(rate>0))return '—';return '$'+(n*rate).toLocaleString('fr-FR',{maximumFractionDigits:Math.max(0,decimals)})}return n.toLocaleString('fr-FR',{maximumFractionDigits:decimals})+' τ'};
window.tzFormatAlphaPrice=(value,decimals=6)=>window.tzFormatTao(value,decimals);
const fmt=(v,d=3)=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';const signed=(v,d=2)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':(Number(v)>0?'+':'')+fmt(v,d);const money=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?'$'+Number(v).toLocaleString('en-US',{maximumFractionDigits:2}):'—';const rao=v=>v===null||v===undefined?null:Number(v)/1e9;
const pick=(o,keys)=>{for(const k of keys){if(o&&o[k]!==undefined&&o[k]!==null)return o[k]}return null};
const embedded=x=>{if(Array.isArray(x))return x;if(!x||typeof x!=='object')return [];const containers=[x._embedded,x.data,x.result,x.payload,x];for(const container of containers){if(Array.isArray(container))return container;if(container&&typeof container==='object'){for(const key of ['subnets','items','results','records','subnet_pools','pools','emissions'])if(Array.isArray(container[key]))return container[key];for(const value of Object.values(container))if(Array.isArray(value))return value}}return []};
const apiMemory=new Map();let apiStaleCount=0,apiStaleAgeMs=0,apiLoading=false,apiReloadPending=false,lastSuccessfulLoad=0;
const CACHEABLE=['/subnets/latest','/subnet-pools/latest','/tao/price/latest','/subnet-emissions/latest'];
const CENTRAL_SNAPSHOT_DATASETS={
  '/subnets/latest':'subnet_metrics',
  '/subnet-pools/latest':'subnet_pools',
  '/tao/price/latest':'tao_price',
  '/subnet-emissions/latest':'subnet_emissions'
};
const CENTRAL_SNAPSHOT_TTL_MS={
  '/tao/price/latest':30*60*1000,
  '/subnets/latest':60*60*1000,
  '/subnet-pools/latest':60*60*1000,
  '/subnet-emissions/latest':60*60*1000
};
const CENTRAL_SNAPSHOT_KEY='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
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
function scheduleChainSnapshotPersistence(value){
 const persist=()=>persistChainSnapshot(value);
 if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(persist,{timeout:2500});
 else setTimeout(persist,1000);
}
async function readChainSnapshotData(force=false){
 if(!chainSnapshotCache){chainSnapshotCache=readPersistedChainSnapshot();chainSnapshotReadAt=chainSnapshotCache?.readAt||0}
 if(!force&&chainSnapshotCache&&Date.now()-chainSnapshotReadAt<300000)return chainSnapshotCache;
 if(chainSnapshotPromise)return chainSnapshotPromise;
 chainSnapshotPromise=(async()=>{
  let bundle;
  try {
   const response=await fetch('/api/chain-snapshot',{headers:{accept:'application/json'},signal:AbortSignal.timeout(12000)});
   if(!response.ok)throw Error('Shared chain snapshot HTTP '+response.status);
   bundle=await response.json();
   if(!bundle||!Array.isArray(bundle.prices)||!Array.isArray(bundle.dynamic)||!Array.isArray(bundle.weights))throw Error('Shared chain snapshot payload invalid');
  } catch(sharedError) {
   // Availability fallback: query Supabase directly only if the shared CDN route fails.
   console.warn('Shared chain snapshot unavailable; using direct Supabase fallback',sharedError);
   const fetchRows=async(params)=>{
    const q=new URLSearchParams(params);
    const response=await fetch(CHAIN_SNAPSHOT_URL+'?'+q.toString(),{headers:{apikey:CENTRAL_SNAPSHOT_KEY,Authorization:'Bearer '+CENTRAL_SNAPSHOT_KEY,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('Chain snapshot HTTP '+response.status);
    return response.json();
   };
   const [prices,dynamic,weights,blockEmission,taoUsd]=await Promise.all([
    fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.alpha_prices',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
    fetchRows({select:'netuid,payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.dynamic_info',order:'netuid.asc',limit:'200'}),
    fetchRows({select:'netuid,payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.emission_weights',order:'captured_at.desc',limit:'200'}),
    fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.block_emission',netuid:'eq.-1',order:'block_number.desc',limit:'1'}),
    fetchRows({select:'payload,captured_at,block_number,block_hash,provider_count',dataset:'eq.tao_usd_price',netuid:'eq.-1',order:'block_number.desc',limit:'1'})
   ]);
   bundle={prices,dynamic,weights,blockEmission,taoUsd};
  }
  const {prices,dynamic,weights,blockEmission,taoUsd}=bundle;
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
   taoUsd:Array.isArray(taoUsd)&&taoUsd[0]?.provider_count>=2?taoUsd[0]:null,
   readAt:Date.now()
  };
  chainSnapshotCache=result;chainSnapshotReadAt=Date.now();scheduleChainSnapshotPersistence(result);return result;
 })();
 try{return await chainSnapshotPromise}
 catch(error){
  const fallback=chainSnapshotCache||readPersistedChainSnapshot();
  if(fallback){chainSnapshotCache=fallback;console.warn('Using last verified TaoZoom chain snapshot after upstream failure',error);return fallback}
  throw error;
 }finally{chainSnapshotPromise=null}
}
let rootBasketSnapshotCache=null,rootBasketSnapshotReadAt=0,rootBasketSnapshotPromise=null;
async function readRootBasketSnapshotData(force=false){
 if(!force&&rootBasketSnapshotCache&&Date.now()-rootBasketSnapshotReadAt<300000)return rootBasketSnapshotCache;
 if(rootBasketSnapshotPromise)return rootBasketSnapshotPromise;
 rootBasketSnapshotPromise=(async()=>{
  const response=await fetch('/api/root-basket',{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Root Basket snapshot HTTP '+response.status);
  const bundle=await response.json();
  if(!bundle?.rootBasket?.payload||!Array.isArray(bundle.rootBasket.payload.validators))throw Error('Snapshot des validateurs Root invalide');
  // The Root score depends only on the validators snapshot. A missing flow-history payload must not discard it.
  const rootBasketFlows=bundle?.rootBasketFlows?.payload&&Array.isArray(bundle.rootBasketFlows.payload.alpha_positions)?bundle.rootBasketFlows:null;
  const result={rootBasket:bundle.rootBasket,rootBasketFlows,readAt:Date.now()};
  rootBasketSnapshotCache=result;rootBasketSnapshotReadAt=Date.now();window.dispatchEvent(new CustomEvent('tz-root-basket-snapshot-updated'));return result;
 })();
 try{return await rootBasketSnapshotPromise}finally{rootBasketSnapshotPromise=null}
}
window.tzReadRootBasketSnapshotData=readRootBasketSnapshotData;
function chainSubnetRows(chain){
 return [...chain.dynamic.entries()].map(([netuid,row])=>{
  const p=row.payload||{},identity=p.subnet_identity||{};
  return {netuid,name:identity.subnet_name||p.subnet_name||('Sous-réseau '+netuid),symbol:p.token_symbol||'α',price_tao:chain.priceMap.get(netuid)||null,github_repo:identity.github_repo||null,logo_url:identity.logo_url||null,subnet_url:identity.subnet_url||null,website:identity.subnet_url||null,additional:identity.additional||null,description:identity.description||null,owner_hotkey:p.owner_hotkey||null,owner_coldkey:p.owner_coldkey||null};
 }).filter(x=>Number.isInteger(x.netuid));
}
function chainPoolRows(chain){
 return [...chain.dynamic.entries()].map(([netuid,row])=>{
  const p=row.payload||{};
  return {netuid,tao_in_tao:Number(p.tao_in_rao)/1e9,alpha_in_tao:Number(p.alpha_in_rao)/1e9,price_tao:chain.priceMap.get(netuid)||null,chain_block:row.block_number,chain_captured_at:row.captured_at};
 }).filter(x=>Number.isInteger(x.netuid)&&Number.isFinite(x.tao_in_tao)&&Number.isFinite(x.alpha_in_tao));
}
function readSaved(path){try{const raw=localStorage.getItem('taozoom:v1:'+path);return raw?JSON.parse(raw):null}catch(e){return null}}
const subnetDescriptionPromises=new Map();
const SUBNET_DOCS_BASE='https://raw.githubusercontent.com/General-Tao-Ventures/subnet-docs/main/data/';
function subnetDescriptionText(value,max=3400){
 return String(value||'').replace(/<picture[\s\S]*?<\/picture>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;/gi,"'").replace(/\r/g,'').replace(/\n{3,}/g,'\n\n').replace(/[ \t]+/g,' ').trim().slice(0,max);
}
function compactSubnetDescription(value,max=1050,maxSentences=6){
 const clean=String(value||'').replace(/\s+/g,' ').trim();
 if(!clean)return '';
 const sentences=clean.match(/[^.!?]+[.!?]+(?:[”’"')\]]*)|[^.!?]+$/g)||[clean];
 const kept=[];let size=0;
 for(const raw of sentences){
  const sentence=raw.trim();if(!sentence)continue;
  if(kept.length>=maxSentences)break;
  if(size+sentence.length+(kept.length?1:0)>max)break;
  kept.push(sentence);size+=sentence.length+(kept.length>1?1:0);
 }
 if(kept.length)return kept.join(' ').trim();
 const first=sentences[0].trim();
 if(first.length<=max)return first;
 const words=first.split(/\s+/);let out='';
 for(const word of words){if((out+' '+word).trim().length>max-1)break;out=(out+' '+word).trim()}
 return out?out.replace(/[,:;\-]+$/,'').trim()+'…':'';
}
function subnetReadmeText(value){
 let text=String(value||'').replace(/<picture[\s\S]*?<\/picture>/gi,' ').replace(/<[^>]*>/g,' ').replace(/!\[[^\]]*\]\([^)]*\)/g,' ').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/!\[[^\]]*\]/g,' ').replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g,' ').replace(/\x60{3}[\s\S]*?\x60{3}/g,' ').replace(/\x60([^\x60]+)\x60/g,'$1').replace(/https?:\/\/[^\s)]+/g,' ').replace(/\r/g,'');
 const lines=text.split('\n').map(line=>line.replace(/^\s{0,3}#{1,6}\s*/,'').replace(/^\s*[-*+]\s+/,'').replace(/[*_]{1,3}/g,'').trim()).filter(line=>line.length>45&&!/^([|:=-]+|badge|license|table of contents)$/i.test(line)&&!/shields\.io|^https?:/i.test(line));
 return compactSubnetDescription(lines.slice(0,7).join(' '),850,5);
}
function subnetGithubRepo(value){
 try{const u=new URL(String(value||''));if(!/github\.com$/i.test(u.hostname))return null;const p=u.pathname.split('/').filter(Boolean);if(p.length<2)return null;return {owner:p[0],repo:p[1].replace(/\.git$/,'')}}catch(e){return null}
}
async function loadSubnetReadme(repoUrl){
 const repo=subnetGithubRepo(repoUrl);if(!repo)return '';
 for(const branchName of ['main','master']){
  try{const response=await fetch('https://raw.githubusercontent.com/'+repo.owner+'/'+repo.repo+'/'+branchName+'/README.md',{headers:{accept:'text/plain'},cache:'force-cache',signal:AbortSignal.timeout(4500)});if(!response.ok)continue;const body=subnetReadmeText(await response.text());if(body.length>140)return body;}catch(e){}
 }
 return '';
}
async function translateSubnetDescriptionToFrench(value){
 const source=subnetDescriptionText(value,1300);
 if(!source)return '';
 const frenchWords=(source.match(/\b(?:le|la|les|des|une|un|dans|pour|avec|est|sont|sur|qui|que|du|de|et|au|aux|par|plus|leur|notre|votre|projet|réseau|permet)\b/gi)||[]).length;
 if(frenchWords>=8)return source;
 const url='https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fr&dt=t&q='+encodeURIComponent(source);
 const response=await fetch(url,{headers:{accept:'application/json'},cache:'force-cache',signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('Traduction indisponible');
 const data=await response.json();
 const translated=Array.isArray(data?.[0])?data[0].map(part=>part?.[0]||'').join('').trim():'';
 if(!translated)throw Error('Traduction vide');
 return translated;
}
function simplifySubnetFrench(value){
 return String(value||'')
  .replace(/orchestration/gi,'coordination')
  .replace(/inférence/gi,'réponse générée par l’IA')
  .replace(/benchmarks?/gi,'test')
  .replace(/optimisation/gi,'amélioration')
  .replace(/implémentation/gi,'mise en place')
  .replace(/écosystème/gi,'réseau')
  .replace(/architecture/gi,'fonctionnement')
  .replace(/à grande échelle/gi,'pour beaucoup d’utilisateurs')
  .replace(/[ \t]+/g,' ').trim();
}
async function loadSubnetDescription(netuid,onChainDescription,onChainRepo){
 const id=Number(netuid),key='taozoom:subnet-description:v5:'+id,ttl=7*86400000;
 try{const saved=JSON.parse(localStorage.getItem(key)||'null');if(saved&&Date.now()-Number(saved.at||0)<ttl&&saved.text&&saved.language==='fr')return {text:saved.text,source:saved.source||'docs'};}catch(e){}
 if(subnetDescriptionPromises.has(id))return subnetDescriptionPromises.get(id);
 const task=(async()=>{
  let doc={},summary='',repoUrl=onChainRepo||'';
  try{const response=await fetch(SUBNET_DOCS_BASE+id+'/subnet.json',{headers:{accept:'application/json'},cache:'no-cache',signal:AbortSignal.timeout(7000)});if(response.ok)doc=await response.json();}catch(e){}
  summary=subnetDescriptionText(doc.description||doc.summary||onChainDescription||'',560);
  if(!repoUrl&&Array.isArray(doc.github))repoUrl=doc.github.find(x=>typeof x==='string'&&x.includes('github.com'))||'';
  let detail='';
  if(summary.length<420)detail=await loadSubnetReadme(repoUrl);
  let original=summary;
  if(detail&&!original.toLowerCase().includes(detail.slice(0,100).toLowerCase()))original=[original,detail].filter(Boolean).join(' ');
  original=subnetDescriptionText(original,1300);
  if(!original)return {text:'Présentation publique non disponible pour ce subnet.',source:'none'};
  try{
   const french=simplifySubnetFrench(await translateSubnetDescriptionToFrench(original));
   const result={text:compactSubnetDescription(french,1050,6),source:detail?'docs+github':'docs',language:'fr'};
   try{localStorage.setItem(key,JSON.stringify({...result,at:Date.now()}))}catch(e){}
   return result;
  }catch(e){return {text:'La présentation française est momentanément indisponible. Réessayez lors de votre prochaine consultation.',source:'translation-unavailable'};}
 })();
 subnetDescriptionPromises.set(id,task);
 try{return await task}finally{subnetDescriptionPromises.delete(id)}
}
function saveGood(path,data){apiMemory.set(path,{data,at:Date.now()});if(CACHEABLE.includes(path)){try{localStorage.setItem('taozoom:v1:'+path,JSON.stringify({data,at:Date.now()}))}catch(e){}}}
async function get(path){
  const mem=apiMemory.get(path),saved=mem||readSaved(path);
  const controllerTimeout=15000;
  let lastError;
  // Le cache local sert uniquement d'affichage immédiat au démarrage.
  // Chaque chargement doit ensuite interroger /api/data pour remplacer les
  // anciennes données du navigateur par le snapshot partagé le plus récent.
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
      if(sourceRows.length){
        const stamps=[...chain.dynamic.values()].map(x=>Date.parse(x.captured_at)).filter(Number.isFinite);
        const at=stamps.length?Math.min(...stamps):Date.now();
        apiStaleCount++;apiStaleAgeMs=Math.max(apiStaleAgeMs,Date.now()-at);
        return path==='/subnets/latest'?{_embedded:{subnets:dynamicRows}}:{_embedded:{subnet_pools:poolRows}};
      }
    }catch(error){lastError=lastError||error}
  }
  if(saved&&saved.data){apiStaleCount++;apiStaleAgeMs=Math.max(apiStaleAgeMs,Date.now()-(saved.at||Date.now()));return saved.data}
  throw lastError||new Error('Source indisponible');
}
function subnetLogoUrl(s){const candidates=[s?.logo_url,s?.logo,s?.image_url,s?.icon_url,s?.meta?.logo_url,s?.meta?.logo_url_cached,s?.meta?.chain_logo?.url,s?.chain_logo?.url,s?.identity?.logo_url,s?.profile?.logo_url];for(const value of candidates){if(typeof value!=='string'||!value.trim())continue;try{const u=new URL(value.trim());if(u.protocol==='https:')return u.href}catch(e){}}return null}
function normSub(s){return {raw:s,netuid:Number(pick(s,['netuid','subnet_id','id'])),name:pick(s,['name','subnet_name','description'])||'Sous-réseau '+pick(s,['netuid','subnet_id','id']),symbol:pick(s,['symbol','token_symbol'])||'α',logoUrl:subnetLogoUrl(s),registrationDate:pick(s,['registration_date','created_at','creation_date']),price:Number(pick(s,['price_tao','alpha_price_tao','price','price_in_tao'])),change24:null,change7:null,change30:null,repo:pick(s,['repo_url','github_repo','github_url']),repoSource:pick(s,['repo_source'])}}
function subnetAgeDaysFromRecord(x){const raw=x?.registrationDate??pick(x?.raw,['registration_date','created_at','creation_date']);const time=Date.parse(String(raw||''));return Number.isFinite(time)&&time>0?Math.max(0,Math.floor((Date.now()-time)/86400000)):null}
function subnetAgeCard(x){const days=subnetAgeDays(Number(x?.netuid))??subnetAgeDaysFromRecord(x),date=x?.registrationDate??pick(x?.raw,['registration_date','created_at','creation_date']);const value=days===null?'Non publié':days.toLocaleString('fr-FR')+' jours';const title=days===null?'Date d’enregistrement indisponible':('Âge calculé depuis la date d’enregistrement'+(date?' · enregistré le '+new Date(date).toLocaleDateString('fr-FR'):''));return '<div class="detail" title="'+esc(title)+'"><span class="klabel">Âge du subnet</span><strong>'+value+'</strong></div>'}
function normPool(p){return Number(pick(p,['netuid','subnet_id','id']))}
function reserve(p){const v=pick(p,['root_in_pool','tao_in_tao','tao_reserve','tao_in_pool','tao_in_rao']);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?(p.root_in_pool!==undefined||p.tao_in_tao!==undefined||p.tao_reserve!==undefined||p.tao_in_pool!==undefined?n:n/1e9):null}
function alphaReserve(p){const v=pick(p,['alpha_in_tao','alpha_reserve','alpha_in_pool','alpha_in_rao']);if(v===null)return null;const n=Number(v);return Number.isFinite(n)&&n>0?(p.alpha_in_tao!==undefined||p.alpha_reserve!==undefined||p.alpha_in_pool!==undefined?n:n/1e9):null}
function ownerSellImpactPercent(p,ownerAlpha){const tao=reserve(p),alpha=alphaReserve(p),q=Number(ownerAlpha);if(!(tao>0)||!(alpha>0)||!(q>=0)||!Number.isFinite(q))return null;if(q===0)return 0;const remainingRatio=alpha/(alpha+q);return Math.max(0,Math.min(100,(1-remainingRatio*remainingRatio)*100))}
const ownerHaircutCache=new Map(),ownerHaircutQueue=[];let ownerHaircutActive=0;
function cachedOwnerAlpha(id){try{const x=JSON.parse(localStorage.getItem('taozoom:owner-alpha:'+id)||'null');if(x&&Date.now()-x.at<4*3600000&&Number(x.alpha)>0)return Number(x.alpha)}catch(e){}return null}
function observeOwnerHaircuts(){const cells=[...document.querySelectorAll('[data-owner-haircut]')];if(!cells.length)return;if(!('IntersectionObserver'in window)){cells.slice(0,12).forEach(el=>queueOwnerHaircut(Number(el.dataset.ownerHaircut)));return}if(!window.ownerHaircutObserver)window.ownerHaircutObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){const id=Number(entry.target.dataset.ownerHaircut);window.ownerHaircutObserver.unobserve(entry.target);queueOwnerHaircut(id)}},{root:document.querySelector('.scroll'),rootMargin:'180px'});cells.forEach(el=>window.ownerHaircutObserver.observe(el))}
function queueOwnerHaircut(id){if(!Number.isInteger(id)||ownerHaircutCache.has(id))return;const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(!el)return;const saved=cachedOwnerAlpha(id);if(saved!==null){ownerHaircutCache.set(id,saved);renderOwnerHaircutCell(id,saved);return}ownerHaircutCache.set(id,'loading');ownerHaircutQueue.push(id);drainOwnerHaircutQueue()}
function renderOwnerHaircutCell(id,alpha){const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(!el)return;const p=pools.find(row=>normPool(row)===id)||{},impact=ownerSellImpactPercent(p,alpha);el.textContent=impact===null?'—':fmt(impact,2)+'%';el.className=impact===null?'muted':'neg';el.title=impact===null?'Réserves ou solde du propriétaire indisponibles':'Vente théorique de la totalité des '+fmt(alpha,0)+' α détenus par le propriétaire · impact spot estimé'}
async function drainOwnerHaircutQueue(){while(ownerHaircutActive<3&&ownerHaircutQueue.length){const id=ownerHaircutQueue.shift();ownerHaircutActive++;(async()=>{try{const data=await get('/subnets/'+encodeURIComponent(id)+'/metagraph');const rows=chainRows(data,['neurons','metagraph','items']);const owner=rows.find(n=>String(n.role||n.type||'').toLowerCase()==='owner'||n.is_owner===true);const alpha=owner?chainStakeAlpha(owner):null;if(alpha!==null&&alpha>0){try{localStorage.setItem('taozoom:owner-alpha:'+id,JSON.stringify({alpha,at:Date.now()}))}catch(e){}ownerHaircutCache.set(id,alpha);renderOwnerHaircutCell(id,alpha)}else{ownerHaircutCache.delete(id);const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(el){el.textContent='—';el.title='Solde Alpha du propriétaire non publié par le métagraphe'}}}catch(e){ownerHaircutCache.delete(id);const el=document.querySelector('[data-owner-haircut="'+id+'"]');if(el){el.textContent='—';el.title='Lecture du solde du propriétaire indisponible'}}finally{ownerHaircutActive--;drainOwnerHaircutQueue()}})()}}
function repoParts(url){try{const u=new URL(url);if(u.hostname.toLowerCase()!=='github.com')return null;const p=u.pathname.split('/').filter(Boolean);if(p.length<2)return null;return {owner:p[0],name:p[1].replace(/\.git$/,'')}}catch{return null}}
function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function metric(obj,keys,scale=1){const v=pick(obj,keys);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?n/scale:null}
// Core Explorer adapters restored: the table renderer depends on these three lookups.
function volumeData(id){const v=volumes.get(Number(id));if(!v)return {buy:null,sell:null,total:null,net:null};const buy=metric(v,['buy_volume_24h_tao']),sell=metric(v,['sell_volume_24h_tao']);return {buy,sell,total:buy!==null&&sell!==null?buy+sell:null,net:buy!==null&&sell!==null?buy-sell:null,raw:v}}
function emissionData(id){return emissions.find(e=>Number(pick(e,['netuid','subnet_id']))===Number(id))||null}
function emissionFields(e){if(!e)return {tao:null,share:null};return {tao:metric(e,['emissions_per_day_tao']),share:metric(e,['emission_percent'])}}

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
window.tzGetGithubCommitCount=(repo,days=30)=>githubCommitCount(repo,days);
async function commitWindowStats(repo){
 const [d7,d30]=await Promise.all([githubCommitCount(repo,7),githubCommitCount(repo,30)]);
 return {d7,d30};
}
async function commitStats(repo){if(analysisCache[repo])return analysisCache[repo];const p=repoParts(repo);if(!p)throw Error('URL GitHub invalide');analysisCache[repo]=(async()=>{const base='https://api.github.com/repos/'+encodeURIComponent(p.owner)+'/'+encodeURIComponent(p.name),h={accept:'application/vnd.github+json'};const r=await fetch(base+'/commits?per_page=5',{headers:h});if(!r.ok)throw Error('GitHub commits '+r.status);const cs=await r.json();if(!Array.isArray(cs)||!cs.length)throw Error('Aucun commit public');const ds=await Promise.all(cs.map(async c=>{const x=await fetch(base+'/commits/'+c.sha,{headers:h});if(!x.ok)throw Error('Détail commit '+x.status);const j=await x.json();return {date:j.commit?.author?.date||j.commit?.committer?.date,lines:Number(j.stats?.additions||0)+Number(j.stats?.deletions||0)}}));const a=ds.filter(x=>x.date).sort((x,y)=>new Date(y.date)-new Date(x.date)),sum=a.reduce((n,x)=>n+x.lines,0),days=a.length>1?Math.max(1,(new Date(a[0].date)-new Date(a[a.length-1].date))/86400000):1;return {big:Math.max(...a.map(x=>x.lines)),avg:sum/a.length,perDay:sum/days,count:a.length}})();return analysisCache[repo]}
async function load(){
  if(apiLoading){apiReloadPending=true;return;}apiLoading=true;apiStaleCount=0;apiStaleAgeMs=0;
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
        if($('subcount'))$('subcount').textContent=all.length;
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
    let chain=chainSnapshotCache||readPersistedChainSnapshot();
    const chainRefresh=readChainSnapshotData().catch(error=>{console.warn('Direct Subtensor snapshots unavailable',error);return null});
    const chainReady=chain?Promise.resolve(chain):Promise.race([chainRefresh,new Promise(resolve=>setTimeout(()=>resolve(null),2500))]);
    const ageMs=value=>{const time=Date.parse(value||'');return Number.isFinite(time)?Math.max(0,Date.now()-time):Infinity};
    const markChainStale=age=>{apiStaleCount++;if(Number.isFinite(age))apiStaleAgeMs=Math.max(apiStaleAgeMs,age)};
    if(chain){
      const priceAge=ageMs(chain.priceAt);if(priceAge>30*60000)markChainStale(priceAge);
      const dynamicAges=[...chain.dynamic.values()].map(x=>ageMs(x.captured_at));
      if(chain.dynamic.size<100||!dynamicAges.length||Math.max(...dynamicAges)>2*3600000)markChainStale(dynamicAges.length?Math.max(...dynamicAges):Infinity);
    }
    const chainUsdPayload=chain?.taoUsd?.payload||null,chainUsd=Number(chainUsdPayload?.accepted_price_usd),chainUsdSnapshotAge=ageMs(chain?.taoUsd?.captured_at);
    const chainUsdFresh=!!chainUsdPayload?.fresh&&chainUsdSnapshotAge<30*60000&&Number.isFinite(chainUsd)&&chainUsd>0;
    // Start market requests while the chain bundle is loading instead of
    // waiting for the chain timeout first. Both groups now progress in parallel.
    const subnetFast=get('/subnets/latest').then(data=>{
       // Afficher le répertoire dès que sa source principale répond.
       if(!all.length){
        const quick=embedded(data).map(normSub).filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1);
        if(quick.length){all=quick;if($('subcount'))$('subcount').textContent=all.length;loadVolumes();render();if($('count'))$('count').textContent='Subnets affichés · finalisation des indicateurs…'}
       }
       return data;
     });
     const [chainResult,results]=await Promise.all([
      chainReady,
      Promise.allSettled([subnetFast,get('/subnet-pools/latest'),chainUsdFresh?Promise.resolve(null):get('/tao/price/latest'),get('/subnet-emissions/latest')])
     ]);
    chain=chainResult||chainSnapshotCache||chain;
    const val=i=>results[i].status==='fulfilled'?results[i].value:null;
    let sr=val(0);const pr=val(1),tr=val(2),er=val(3);
    // Fallback indépendant : le répertoire TaoMarketCap permet de garder l’Explorateur utilisable
    // lorsque le snapshot central /subnets/latest ou son fournisseur principal est indisponible.
    if(!sr){
      try{
        const directory=await tmcGet('/subnets/table/',0);
        const rows=Array.isArray(directory)?directory:chainRows(directory,['subnets','items']);
        const fallbackRows=rows.map(row=>({
          ...row,
          netuid:Number(row.subnet??row.netuid??row.subnet_id??row.id),
          name:row.name||row.subnet_name||row.subnet_data?.name,
          symbol:row.symbol||row.token_symbol||row.subnet_data?.symbol,
          price_tao:row.price_tao??row.alpha_price_tao??row.price??row.subnet_data?.price_tao
        })).filter(row=>Number.isInteger(row.netuid)&&row.netuid>=1);
        if(fallbackRows.length){
          sr={_embedded:{subnets:fallbackRows}};
          apiStaleCount++;
          console.warn('Explorateur : répertoire de secours TaoMarketCap utilisé',fallbackRows.length);
        }
      }catch(fallbackError){console.warn('Explorateur : répertoire de secours indisponible',fallbackError)}
    }
    if(sr){const next=embedded(sr).map(normSub).filter(x=>Number.isFinite(x.netuid));if(next.length)all=next.filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1)}
    if(pr){const next=embedded(pr);if(next.length)pools=next}
    if(er)emissions=embedded(er);
    try{
      if(chain?.priceMap?.size){
        const chainDirectory=chainSubnetRows(chain),byNetuid=new Map(chainDirectory.map(x=>[x.netuid,x]));
        all.forEach(x=>{
          const direct=chain.priceMap.get(x.netuid),onchain=byNetuid.get(x.netuid);
          if(Number.isFinite(direct)&&direct>0)x.price=direct;
          if(onchain){x.name=onchain.name||x.name;x.symbol=onchain.symbol||x.symbol;x.github_repo=onchain.github_repo||x.github_repo;x.repo_url=onchain.github_repo||x.repo_url;x.logo_url=onchain.logo_url||x.logo_url;x.website=onchain.website||x.website;x.subnet_url=onchain.subnet_url||x.subnet_url;x.owner_hotkey=onchain.owner_hotkey||x.owner_hotkey;x.owner_coldkey=onchain.owner_coldkey||x.owner_coldkey;}
        });
      }
      const directPools=chain?chainPoolRows(chain):[];
      if(directPools.length){
        const merged=new Map(pools.map(p=>[normPool(p),p]));
        directPools.forEach(p=>merged.set(p.netuid,{...(merged.get(p.netuid)||{}),...p}));
        pools=[...merged.values()];
      }
      if(!all.length&&chain?.dynamic?.size>0)all=chainSubnetRows(chain).map(normSub).filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1);
    }catch(error){console.warn('Direct Subtensor snapshots unavailable',error)}
    if(!all.length)throw new Error('Données réseau non disponibles');
    const externalUsd=tr?Number(pick(tr,['price_usd','price','usd_price'])):null;window.__tzTaoUsd=chainUsdFresh?chainUsd:(Number.isFinite(externalUsd)&&externalUsd>0?externalUsd:(chainUsd>0?chainUsd:null));
    if(chainUsdFresh){
      if($('taoprice'))$('taoprice').textContent=money(chainUsd);
      if($('taoprice'))$('taoprice').title='Prix oracle TAO/USD lu sur la blockchain · bloc '+(chainUsdPayload.fed_at_block??'—');
    }else if(Number.isFinite(externalUsd)&&externalUsd>0){
      if($('taoprice'))$('taoprice').textContent=money(externalUsd);
      if($('taoprice'))$('taoprice').title='Prix externe de secours ; oracle blockchain périmé ou indisponible';
    }else if(chainUsd>0&&Number.isFinite(chainUsd)){
      if($('taoprice'))$('taoprice').textContent=money(chainUsd)+'*';
      if($('taoprice'))$('taoprice').title='Dernier prix oracle blockchain conservé · bloc '+(chainUsdPayload.fed_at_block??'—')+' · âge snapshot '+Math.round(chainUsdSnapshotAge/60000)+' min';
    }
    const pm=new Map(pools.map(p=>[normPool(p),p]));
    all.forEach(x=>{const p=pm.get(x.netuid)||{};for(const [k,keys] of [['change24',['price_change_percent_24h']],['change7',['price_change_percent_1w']],['change30',['price_change_percent_30d']]]){const z=pick(p,keys);if(z!==null)x[k]=Number(z)}});window.dispatchEvent(new Event('tz-subnet-prices-updated'));
    if($('subcount'))$('subcount').textContent=all.length||'—';await loadVolumes();render();loadLiquiditySnapshot();lastSuccessfulLoad=Date.now();
    const failed=results.filter(x=>x.status==='rejected').length;
    const stale=apiStaleCount>0||failed>0||!sr||!pr||(!tr&&!chainUsdFresh);
    const ageLabel=apiStaleAgeMs<3600000?Math.max(1,Math.round(apiStaleAgeMs/60000))+' min':Math.round(apiStaleAgeMs/3600000)+' h';$('updated').textContent=(stale?' · CACHE '+ageLabel:' · '+new Date().toLocaleTimeString('fr-FR'));
    const status=document.querySelector('header .status'),indicator=$('tz-live-indicator'),label=$('tz-live-label');if(status){const color=stale?'#e7b45b':'#55d6a0';status.style.color=color;if(indicator)indicator.style.color=color;if(label)label.textContent=stale?'DONNÉES DE SECOURS':'DONNÉES EN DIRECT'}
    if(failed&&previousCount===0)$('count').textContent='Données partielles · nouvelle tentative automatique';
  }catch(e){
    $('count').textContent=all.length?'Source indisponible · affichage des dernières données':'Connexion en attente · nouvelle tentative automatique';
    if(all.length){await loadVolumes();render()}
    const status=document.querySelector('header .status'),indicator=$('tz-live-indicator'),label=$('tz-live-label');if(status){const color=all.length?'#e7b45b':'#ff7185';status.style.color=color;if(indicator)indicator.style.color=color;if(label)label.textContent=all.length?'DONNÉES EN CACHE':'DONNÉES INDISPONIBLES'}
  }finally{apiLoading=false;if(apiReloadPending){apiReloadPending=false;setTimeout(()=>{if(document.visibilityState==='visible')load()},300)}}
}
let tzGlobalMarketPeriod='24h';
const tzGlobalMarketCache=new Map(),tzGlobalMarketInflight=new Map();
function globalPeriodValues(raw){
 // L’API trading-volume renvoie les agrégats dans raw.current (et non à la racine).
 // Lire ce bloc en priorité évite de considérer les 128 réponses comme vides.
 const current=raw?.current||raw?.data?.current||raw?.result?.current||raw;
 const buy=activityValue(current,['buy_volume_tao_rao','buy_volume_rao','buy_volume_tao','tao_buy_volume','buy_volume','buy_tao','buy_amount_tao','buy_amount_rao'])
  ??activityValue(raw,['buy_volume_tao_rao','buy_volume_rao','buy_volume_tao','tao_buy_volume','buy_volume','buy_tao','buy_amount_tao','buy_amount_rao']);
 const sell=activityValue(current,['sell_volume_tao_rao','sell_volume_rao','sell_volume_tao','tao_sell_volume','sell_volume','sell_tao','sell_amount_tao','sell_amount_rao'])
  ??activityValue(raw,['sell_volume_tao_rao','sell_volume_rao','sell_volume_tao','tao_sell_volume','sell_volume','sell_tao','sell_amount_tao','sell_amount_rao']);
 const total=activityValue(current,['total_volume_tao_rao','volume_tao_rao','total_volume_rao','volume_rao','total_volume_tao','volume_tao','total_volume','volume'])
  ??activityValue(raw,['total_volume_tao_rao','volume_tao_rao','total_volume_rao','volume_rao','total_volume_tao','volume_tao','total_volume','volume']);
 const buyers=activityValue(current,['unique_buyers','unique_buyers_count','buyers_count','buyer_count','distinct_buyers'])??activityValue(raw,['unique_buyers','unique_buyers_count','buyers_count','buyer_count','distinct_buyers']);
 const sellers=activityValue(current,['unique_sellers','unique_sellers_count','sellers_count','seller_count','distinct_sellers'])??activityValue(raw,['unique_sellers','unique_sellers_count','sellers_count','seller_count','distinct_sellers']);
 return {buy,sell,total:total??(buy!==null&&sell!==null?buy+sell:null),buyers,sellers};
}
function globalMarketTotals(rows,subnetCount){
 let buy=0,sell=0,total=0,inflow=0,outflow=0,covered=0,totalCovered=0;
 for(const values of rows){
  if(values.buy!==null&&values.sell!==null){
   buy+=values.buy;sell+=values.sell;total+=values.buy+values.sell;covered++;
   const net=values.buy-values.sell;
   if(net>0)inflow+=net;else if(net<0)outflow+=Math.abs(net);
  }else if(values.total!==null){total+=values.total;totalCovered++}
 }
 return {buy:covered?buy:null,sell:covered?sell:null,total:covered?total:(totalCovered?total:null),inflow:covered?inflow:null,outflow:covered?outflow:null,net:covered?inflow-outflow:null,covered,totalCovered,subnets:subnetCount};
}
function globalBarMarkup(labelA,valueA,labelB,valueB){
 const a=Number(valueA),b=Number(valueB),valid=Number.isFinite(a)&&Number.isFinite(b),sum=valid?a+b:0;
 const left=valid&&sum>0?a/sum*100:0,right=valid&&sum>0?b/sum*100:0;
 const shownA=valid?window.tzFormatTao(a,0):'—',shownB=valid?window.tzFormatTao(b,0):'—';
 return '<div class="tz-global-bar-block"><div class="tz-global-bar-labels"><span><b>'+labelA+'</b><strong>'+shownA+'</strong></span><span><b>'+labelB+'</b><strong>'+shownB+'</strong></span></div><div class="tz-global-bar-track" role="img" aria-label="'+labelA+' '+shownA+' ; '+labelB+' '+shownB+'"><span class="tz-global-bar-a" style="width:'+left+'%"></span><span class="tz-global-bar-b" style="width:'+right+'%"></span></div></div>';
}
async function fetchGlobalMarket(period){
 const subnets=all.slice().filter(x=>Number.isInteger(Number(x.netuid))).sort((a,b)=>Number(a.netuid)-Number(b.netuid));
 // Sur 24 h, les métriques buy/sell sont déjà présentes dans le snapshot réseau chargé au démarrage.
 // Les réutiliser évite 143 appels trading-volume supplémentaires sur l'accueil.
 if(period==='24h'){
  const cached=tzGlobalMarketCache.get('24h|'+subnets.map(x=>x.netuid).join(','));
  if(cached&&Date.now()-cached.at<4*3600000)return cached.data;
  const values=subnets.map(x=>marketActivityFallback(Number(x.netuid),'24h')||{buy:null,sell:null,total:null});
  const data=globalMarketTotals(values,subnets.length);
  tzGlobalMarketCache.set('24h|'+subnets.map(x=>x.netuid).join(','),{at:Date.now(),data});
  return data;
 }
 const signature=subnets.map(x=>x.netuid).join(',');
 const cacheKey=period+'|'+signature;
 const cached=tzGlobalMarketCache.get(cacheKey);
 if(cached&&Date.now()-cached.at<4*3600000)return cached.data;
 if(tzGlobalMarketInflight.has(cacheKey))return tzGlobalMarketInflight.get(cacheKey);
 const days=period==='24h'?1:period==='7d'?7:30,end=new Date(),start=new Date(end.getTime()-days*86400000);
 const params=new URLSearchParams({start:start.toISOString(),end:end.toISOString(),resolution:period==='24h'?'1h':'1d'});
 const results=new Array(subnets.length);let cursor=0;
 const worker=async()=>{while(true){const index=cursor++;if(index>=subnets.length)return;const subnet=subnets[index];try{
  const sharedEntry=period==='30d'?marketActivityCache.get(Number(subnet.netuid)+'|30d'):null;
  let values=sharedEntry&&Date.now()-sharedEntry.at<4*3600000?sharedEntry.data:null;
  if(!values){const raw=await get('/bittensor/subnets/'+subnet.netuid+'/trading-volume?'+params.toString());values=globalPeriodValues(raw);}
  results[index]=values;
  if(period==='30d'){
   marketActivityCache.set(Number(subnet.netuid)+'|30d',{at:Date.now(),data:values});
   const net=values.buy!==null&&values.sell!==null?values.buy-values.sell:null;
   const directional=net!==null;
   const complete=directional&&values.total!==null&&values.buyers!==null&&values.sellers!==null;
   const status=!complete?'unknown':net<=0?'bad':values.total>=10&&values.buyers>=5&&values.sellers>=5?'good':'warn';
   setSubnetHealth(subnet.netuid,'market',status,complete?'Flux net '+fmt(net,2)+' τ · volume brut '+fmt(values.total,2)+' τ · '+fmt(values.buyers,0)+' acheteurs / '+fmt(values.sellers,0)+' vendeurs distincts sur 30 jours':'Données de flux ou de participants incomplètes',values);
  }
 }catch(error){
  const fallback=period==='24h'?marketActivityFallback(subnet.netuid,'24h'):null;
  results[index]=fallback?{buy:fallback.buy,sell:fallback.sell,total:fallback.total,buyers:null,sellers:null}: {buy:null,sell:null,total:null,buyers:null,sellers:null};
  if(period==='30d')setSubnetHealth(subnet.netuid,'market','unknown','Flux du marché non vérifié · '+String(error?.message||error).slice(0,100));
 }}};
 const task=Promise.all(Array.from({length:Math.min(18,subnets.length)},worker)).then(()=>{
  const data=globalMarketTotals(results.filter(Boolean),subnets.length);
  tzGlobalMarketCache.set(cacheKey,{at:Date.now(),data});
  if(period==='30d')window.dispatchEvent(new Event('tz-home-data-updated'));
  return data;
 }).finally(()=>tzGlobalMarketInflight.delete(cacheKey));
 tzGlobalMarketInflight.set(cacheKey,task);
 return task;
}
function renderGlobalMarket(data,period){
 const flow=$('tz-global-flow-chart'),volume=$('tz-global-volume-chart');if(!flow||!volume)return;
 const label=period==='24h'?'24 dernières heures':period==='7d'?'7 derniers jours':'30 derniers jours';
 $('tz-global-volume-period').textContent=label;
 const netKpi=$('tz-home-net-flow'),netNote=$('tz-home-net-flow-note'),volumeKpi=$('tz-home-total-volume'),volumeNote=$('tz-home-total-volume-note');
 if(netKpi&&netNote){const netAvailable=data.buy!==null&&data.sell!==null&&Number.isFinite(Number(data.net));netKpi.textContent=netAvailable?(data.net>0?'+':'')+window.tzFormatTao(data.net,0):'N/D';netKpi.classList.toggle('positive',netAvailable&&data.net>=0);netKpi.classList.toggle('negative',netAvailable&&data.net<0);netNote.textContent=netAvailable?'Solde net · '+label:'Achats et ventes séparés indisponibles · '+label;}
 if(volumeKpi&&volumeNote){const volumeValue=data.net!==null&&Number.isFinite(Number(data.net))?Number(data.net):null;const volumeAvailable=volumeValue!==null&&Number.isFinite(Number(volumeValue));volumeKpi.textContent=volumeAvailable?(volumeValue>0?'+':'')+window.tzFormatTao(volumeValue,0):'N/D';volumeKpi.classList.toggle('positive',volumeAvailable&&volumeValue>=0);volumeKpi.classList.toggle('negative',volumeAvailable&&volumeValue<0);volumeNote.textContent=(volumeAvailable?'Solde net achats − ventes':'Solde net indisponible')+' · '+label;}
 if(data.buy!==null&&data.sell!==null){
  const net=data.net;
  flow.innerHTML=globalBarMarkup('Entrées nettes',data.inflow,'Sorties nettes',data.outflow)+'<div class="tz-global-market-meta">Solde net : <strong class="'+(net>=0?'positive':'negative')+'">'+(net>0?'+':'')+window.tzFormatTao(net,0)+'</strong> · '+data.covered+'/'+data.subnets+' subnets avec achats et ventes disponibles</div>';
  volume.innerHTML=globalBarMarkup('Achats',data.buy,'Ventes',data.sell)+'<div class="tz-global-market-meta">Solde net achats − ventes : <strong class="'+(data.net>=0?'positive':'negative')+'">'+(data.net>0?'+':'')+window.tzFormatTao(data.net,0)+'</strong> · '+data.covered+'/'+data.subnets+' subnets avec achats et ventes disponibles</div>';
 }else{
  flow.innerHTML='<div class="bubble-empty">Flux net non disponible pour cette période : achats et ventes séparés non disponibles.</div>';
  volume.innerHTML='<div class="bubble-empty">Solde net indisponible pour cette période : les achats et ventes séparés ne sont pas disponibles.</div>';
 }
}
let tzGlobalMarketRenderRequest=0;
async function loadGlobalMarket(period=tzGlobalMarketPeriod){
 const flow=$('tz-global-flow-chart'),volume=$('tz-global-volume-chart');if(!flow||!volume||!all.length)return;
 const requestId=++tzGlobalMarketRenderRequest;
 flow.innerHTML='<div class="bubble-empty">Agrégation des flux des '+all.length+' subnets…</div>';
 volume.innerHTML='<div class="bubble-empty">Agrégation des volumes des '+all.length+' subnets…</div>';
 try{
  const data=await fetchGlobalMarket(period);
  // Plusieurs chargements peuvent se chevaucher au démarrage (snapshot rapide,
  // snapshot complet, changement de période). Seule la demande la plus récente
  // a le droit de modifier l’interface.
  if(requestId!==tzGlobalMarketRenderRequest||period!==tzGlobalMarketPeriod)return;
  renderGlobalMarket(data,period);
 }catch(error){
  if(requestId!==tzGlobalMarketRenderRequest)return;
  flow.innerHTML='<div class="bubble-empty">Impossible de charger le flux global : '+esc(error.message)+'</div>';
  volume.innerHTML='<div class="bubble-empty">Impossible de charger le volume global.</div>';
 }
}
function loadVolumes(){
 volumes=new Map();
 for(const x of all){
  const raw=x.raw||{},v={buy_volume_24h_tao:activityValue(raw,['buy_volume_24h_tao_rao','buy_volume_24h_tao']),sell_volume_24h_tao:activityValue(raw,['sell_volume_24h_tao_rao','sell_volume_24h_tao'])};
  volumes.set(x.netuid,v);
 }
 loadGlobalMarket(tzGlobalMarketPeriod);
}
function updateBreadth(){loadGlobalMarket(tzGlobalMarketPeriod)}

function healthFreshness(row){
 const explicit=String(row?.freshness||"").toLowerCase();
 const status=String(row?.status||"").toLowerCase();
 // Une collecte récente peut être exploitable même si le vérificateur n'a pas
 // renseigné verified_at. On ne fait ce rattrapage que pour un statut mesuré.
 const canUseObservation=explicit==="unverified"&&["green","yellow","red"].includes(status);
 if(["fresh","aging","stale"].includes(explicit))return explicit;
 if(explicit==="unverified"&&!canUseObservation)return "unverified";
 const stamp=Date.parse(row?.verified_at||row?.observed_at||"");
 if(!Number.isFinite(stamp))return "unverified";
 const age=Math.max(0,Date.now()-stamp);
 const indicator=String(row?.indicator||"");
 const freshLimit=indicator==="api"?30*60*1000:indicator==="owner"?30*60*60*1000:8*60*60*1000;
 const agingLimit=indicator==="api"?2*60*60*1000:indicator==="owner"?48*60*60*1000:14*60*60*1000;
 return age<=freshLimit?"fresh":age<=agingLimit?"aging":"stale";
}
function healthAgeSeconds(row){
 const value=Number(row?.age_seconds);
 if(row?.age_seconds!==null&&row?.age_seconds!==undefined&&Number.isFinite(value))return value;
 const stamp=Date.parse(row?.verified_at||row?.observed_at||"");
 return Number.isFinite(stamp)?Math.max(0,Math.floor((Date.now()-stamp)/1000)):null;
}
function normalizeConfirmedMissingLinksRow(row){
 if(!row||!row.value||typeof row.value!=="object")return row;
 // A confirmed absence after day 31 is a real negative signal, not missing coverage.
 // Apply the rule consistently to any criterion carrying the collector's explicit proof.
 const ageDays=Number(row.value.subnet_age_days),registryChecks=Number(row.value.identity_registry_checks);
 const explicitAbsenceConfirmed=row.value.absence_confirmed===true&&Number.isFinite(ageDays)&&ageDays>=31&&Number.isFinite(registryChecks)&&registryChecks>=3;
 if(explicitAbsenceConfirmed)return {...row,status:"red",verified_at:row.verified_at||row.updated_at||row.observed_at||null,value:{...row.value,absence_confirmed:true}};
 const detail=String(row.value.detail||"").toLowerCase();
 const missingGithub=row.indicator==="github"&&(detail.includes("dépôt github officiel non identifié")||detail.includes("aucun dépôt github officiel communiqué")||detail.includes("aucun dépôt github officiel trouvé")||detail.includes("aucun dépôt github officiel identifié"));
 const missingApi=row.indicator==="api"&&(detail.includes("aucune interface publique suivie par le registre")||detail.includes("aucune interface publique déclarée et suivie dans le registre contrôlé")||detail.includes("aucune interface publique vérifiée dans le registre")||detail.includes("site officiel")||detail.includes("api/interface publique"));
 if(!missingGithub&&!missingApi)return row;
 // Never turn a missing-link message into red before day 31 or while identity registries are incomplete.
 const absenceConfirmed=row.value.absence_confirmed===true&&Number.isFinite(ageDays)&&ageDays>=31&&Number.isFinite(registryChecks)&&registryChecks>=3;
 if(!absenceConfirmed)return {...row,status:"unknown",verified_at:null,value:{...row.value,absence_confirmed:false,detail:String(row.value.detail||"Lien officiel non communiqué")+" · absence non confirmée (31 jours et trois registres requis)"}};
 const confirmedDetail=missingGithub?"Aucun dépôt GitHub officiel communiqué après 31 jours":"Site officiel ou API/interface publique absent après 31 jours";
 return {...row,status:"red",verified_at:row.verified_at||row.updated_at||row.observed_at||null,value:{...row.value,absence_confirmed:true,detail:confirmedDetail}};
}
function normalizeOwnerLockRow(row){
 if(row?.indicator!=="lock"||!row.value||typeof row.value!=="object")return row;
 const value=row.value;
 // Une seule règle de validation pour TaoSwap et Bittensor.ai :
 // ratio du coldkey owner, bloc de référence et base de calcul explicite.
 const locked=value.owner_locked_alpha===null||value.owner_locked_alpha===undefined||value.owner_locked_alpha===""?NaN:Number(value.owner_locked_alpha);
 const total=value.owner_total_alpha===null||value.owner_total_alpha===undefined||value.owner_total_alpha===""?NaN:Number(value.owner_total_alpha);
 const supplied=value.owner_locked_ratio_pct===null||value.owner_locked_ratio_pct===undefined||value.owner_locked_ratio_pct===""?NaN:Number(value.owner_locked_ratio_pct);
 const ratio=Number.isFinite(locked)&&locked>=0&&Number.isFinite(total)&&total>0&&locked<=total
  ?locked/total*100
  :(Number.isFinite(supplied)&&supplied>=0&&supplied<=100?supplied:null);
 const block=value.as_of_block===null||value.as_of_block===undefined||value.as_of_block===""?NaN:Number(value.as_of_block);
 const basis=String(value.ratio_basis||"").toLowerCase();
 const verified=value.locks_known===true&&ratio!==null&&Number.isFinite(ratio)&&ratio>=0&&ratio<=100&&Number.isSafeInteger(block)&&block>0&&basis.includes("coldkey owner");
 if(verified)return {...row,value:{...value,owner_locked_ratio_pct:ratio,revalidation_required:false}};
 return {...row,status:"unknown",verified_at:null,value:{...value,detail:value.detail||"Conviction non vérifiée : ratio Owner, base coldkey ou bloc absent/invalide",revalidation_required:true}};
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
async function performLoadSharedHealth(){
 try{
  // Le snapshot rapide est la source commune. Éviter de relancer la même lecture
  // via une seconde route Supabase : le cache local conserve le dernier état valide.
  let payload=null,lastHealthError=null;
  try{
   const response=await fetch('/api/health-fast',{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(22000)});
   if(!response.ok)throw new Error('Santé rapide HTTP '+response.status);
   const candidate=await response.json();
   if(candidate?.mode!=='fast-live'||!Array.isArray(candidate.data)||!candidate.data.length||Number(candidate.count)!==candidate.data.length)throw new Error('Snapshot Santé rapide incomplet');
   payload=candidate;
  }catch(error){lastHealthError=error}
  if(!payload)throw lastHealthError||new Error('Registre Santé indisponible');
  const next=new Map();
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
   items[row.indicator]={status:statusMap[row.status]||'unknown',detail,at,verified_at:row.verified_at||null,observed_at:row.observed_at||null,source:row.source||'',value:row.value||null,freshness:healthFreshness(row),age_seconds:healthAgeSeconds(row)};
   next.set(id,items);
  }
  for(const logo of (payload.logos||[])){
   const id=Number(logo.netuid);if(!Number.isInteger(id)||typeof logo.logo_url!=='string')continue;
   const items=next.get(id)||{};items.logo={status:'unknown',detail:'Logo officiel enregistré dans les métadonnées du subnet',value:{logo_url:logo.logo_url,name:logo.name||null,symbol:logo.symbol||null},source:'Métadonnées publiques du subnet'};next.set(id,items);
  }
  // Préserver le dernier relevé vérifié lorsqu'un rafraîchissement central
  // renvoie temporairement un indicateur absent / inconnu / non vérifié.
  // Une nouvelle mesure vérifiée gagne toujours ; une ancienne mesure périmée
  // n'est jamais conservée. Cette règle s'applique aux 10 critères, pas seulement
  // au marché et aux réalisations, afin d'éviter la disparition transitoire des notes.
  const verifiedStatuses=new Set(['good','warn','bad']);
  for(const [id,currentItems] of sharedHealth){
   const incomingItems=next.get(id)||{};
   let changed=false;
   for(const [indicator,live] of Object.entries(currentItems||{})){
    if(indicator==='logo'||!live||!verifiedStatuses.has(live.status)||!['fresh','aging'].includes(String(live.freshness||'')))continue;
    const liveAt=Number(live.at||Date.parse(live.verified_at||live.observed_at||''));
    const ageMs=Number.isFinite(liveAt)?Date.now()-liveAt:Infinity;
    if(ageMs<0||ageMs>48*3600000)continue;
    const incoming=incomingItems[indicator];
    const incomingVerified=incoming&&verifiedStatuses.has(incoming.status)&&['fresh','aging'].includes(String(incoming.freshness||''));
    if(!incomingVerified){
     incomingItems[indicator]=live;
     changed=true;
    }
   }
   if(changed)next.set(id,incomingItems);
  }
  // Keep the live map update small; localStorage parsing/writes are deferred
  // until the browser is idle so the health refresh cannot freeze table scrolling.
  // Publier la santé de tous les subnets en une seule mise à jour.
  sharedHealth.clear();localHealthCache.clear();
  for(const [id,items] of next){sharedHealth.set(id,items);localHealthCache.set(id,items)}
  sharedHealthSnapshotLoaded=true;
  const persistHealthCache=()=>{try{localStorage.setItem('taozoom:health:all',JSON.stringify({savedAt:Date.now(),entries:[...next.entries()]}))}catch(error){console.warn('Cache santé groupé non enregistré',error)}};
  if(typeof requestIdleCallback==='function')requestIdleCallback(persistHealthCache,{timeout:2500});else setTimeout(persistHealthCache,1200);
  if(next.size)render();
  // La fiche subnet peut avoir été rendue avant l'arrivée du registre santé partagé.
  // Réafficher immédiatement la Conviction active avec les données owner fraîchement chargées.
  const activeId=Number(selected),activeModal=$('modal');
  if(Number.isInteger(activeId)&&activeModal?.classList.contains('open')){
   const activeState=chainCache[activeId];
   if(activeState)renderConviction(activeState.conviction||{},activeState.economics||{});
  }
 }catch(e){console.warn('Registre Santé partagé indisponible ; nouvelle tentative automatique',e?.message||e);if(!sharedHealthRetryTimer)sharedHealthRetryTimer=setTimeout(()=>{sharedHealthRetryTimer=null;if(document.visibilityState==='visible')loadSharedHealth()},15000)}finally{sharedHealthLoading=false}
}
async function loadSharedHealth(){
 if(sharedHealthPromise)return sharedHealthPromise;
 sharedHealthLoading=true;
 sharedHealthPromise=performLoadSharedHealth().finally(()=>{sharedHealthLoading=false;sharedHealthPromise=null});
 return sharedHealthPromise;
}
const subnetHealthLoads=new Map();
async function loadSubnetHealth(id){
 const key=Number(id),current=sharedHealth.get(key)||{};
 const fresh=row=>row&&row.value&&Date.now()-(Date.parse(row.verified_at||'')||Number(row.at)||0)<10*60*1000;
 if(fresh(current.lock)&&fresh(current.burn))return current.github||null;
 if(subnetHealthLoads.has(key))return subnetHealthLoads.get(key);
 const task=(async()=>{try{
  const response=await fetch('/api/health?netuid='+encodeURIComponent(id),{headers:{accept:'application/json'},cache:'no-store'});
  if(!response.ok)throw new Error('Health API '+response.status);
  const payload=await response.json(),items={...(sharedHealth.get(key)||{}),...current},statusMap={red:'bad',yellow:'warn',green:'good',unknown:'unknown'};
  for(const rawRow of payload.data||[]){
   const row=normalizeLegacyEmissionSplitRow(normalizeOwnerLockRow(normalizeOwnerEconomicsRow(normalizeConfirmedMissingLinksRow(rawRow))));
   if(Number(row.netuid)!==key)continue;
   const at=Date.parse(row.verified_at||row.updated_at||row.observed_at||'')||Date.now();
   items[row.indicator]={status:statusMap[row.status]||'unknown',detail:row.value?.detail||'',at,verified_at:row.verified_at||null,observed_at:row.observed_at||null,source:row.source||'',value:row.value||null,freshness:healthFreshness(row),age_seconds:row.age_seconds??null};
  }
  sharedHealth.set(key,items);saveSubnetHealth(key,items);return items.github||null;
 }catch(error){console.warn('Subnet health unavailable for SN'+id,error.message);return (sharedHealth.get(key)||current).github||null}
 })().finally(()=>subnetHealthLoads.delete(key));
 subnetHealthLoads.set(key,task);return task;
}
window.tzGetSharedHealthRows=async function(id){const key=Number(id);if(!sharedHealth.has(key)||!Object.keys(sharedHealth.get(key)||{}).length)await loadSharedHealth();const items=readSubnetHealth(key);const reverse={good:'green',warn:'yellow',bad:'red',unknown:'unknown'};return Object.entries(items).filter(([indicator])=>indicator!=='logo').map(([indicator,item])=>({netuid:key,indicator,status:reverse[item.status]||'unknown',value:item.value||{},source:item.source||'',verified_at:item.verified_at||null,observed_at:item.observed_at||(Number.isFinite(Number(item.at))?new Date(Number(item.at)).toISOString():null),freshness:item.freshness||'unverified',age_seconds:item.age_seconds??(Number.isFinite(Number(item.at))?Math.max(0,Math.floor((Date.now()-Number(item.at))/1000)):null)}));};
window.tzGetSharedHealthSnapshot=async function(){
 if(!sharedHealthSnapshotLoaded)await loadSharedHealth();
 if(!sharedHealthSnapshotLoaded)return [];
 const reverse={good:'green',warn:'yellow',bad:'red',unknown:'unknown'};
 const rows=[];
 for(const [netuid,items] of sharedHealth){
  for(const [indicator,item] of Object.entries(items||{})){
   if(indicator==='logo')continue;
   rows.push({netuid,indicator,status:reverse[item.status]||'unknown',value:item.value||{},source:item.source||'',verified_at:item.verified_at||null,observed_at:item.observed_at||(Number.isFinite(Number(item.at))?new Date(Number(item.at)).toISOString():null),freshness:item.freshness||'unverified',age_seconds:item.age_seconds??(Number.isFinite(Number(item.at))?Math.max(0,Math.floor((Date.now()-Number(item.at))/1000)):null)});
  }
 }
 return rows;
};
function readSubnetHealth(id){
 const key=Number(id);let local=localHealthCache.get(key);
 if(!local){local={};try{const x=JSON.parse(localStorage.getItem('taozoom:health:'+key)||'null');if(x&&Date.now()-x.savedAt<=7*86400000)local=x.items||{}}catch(e){}localHealthCache.set(key,local)}
 return {...local,...(sharedHealth.get(key)||{})};
}
function subnetAgeDays(id){
 const rows=Object.values(readSubnetHealth(id)||{});
 const ages=rows.map(row=>Number(row?.value?.subnet_age_days)).filter(age=>Number.isFinite(age)&&age>=0);
 if(ages.length)return Math.max(...ages);
 const subnet=(all||[]).find(row=>Number(row.netuid)===Number(id));
 const raw=subnet?.registrationDate??pick(subnet?.raw,['registration_date','created_at','creation_date']);
 const timestamp=Date.parse(String(raw||''));
 return Number.isFinite(timestamp)&&timestamp>0?Math.max(0,Math.floor((Date.now()-timestamp)/86400000)):null;
}
window.tzGetSubnetAgeDays=subnetAgeDays;
function saveSubnetHealth(id,items){
 const key=Number(id);localHealthCache.set(key,items);
 try{localStorage.setItem('taozoom:health:'+key,JSON.stringify({savedAt:Date.now(),items}))}catch(e){}
}
function healthInlineStyle(status){
 const styles={blue:'background:#102f50!important;border-color:#55aaff!important;color:#8bc7ff!important',good:'background:#123a30!important;border-color:#48e0a7!important;color:#48e0a7!important',warn:'background:#423719!important;border-color:#ffd05c!important;color:#ffd05c!important',bad:'background:#421f2a!important;border-color:#ff7186!important;color:#ff7186!important',unknown:'background:#252b33!important;border-color:#65707d!important;color:#c0c8d2!important'};
 return styles[status]||styles.unknown;
}
function setSubnetHealth(id,key,status,detail,value=null){
 const normalized=({green:'good',yellow:'warn',red:'bad',blue:'blue',unknown:'unknown',good:'good',warn:'warn',bad:'bad'})[status]||'unknown';
 const now=Date.now(),iso=new Date(now).toISOString();
 const items=readSubnetHealth(id),entry={status:normalized,detail:detail||'',at:now,verified_at:iso,observed_at:iso,freshness:'fresh',value:value&&typeof value==='object'?value:{}};items[key]=entry;saveSubnetHealth(id,items);sharedHealth.set(Number(id),{...(sharedHealth.get(Number(id))||{}),[key]:entry});
 const targetKey=key==='delivery'?'works':key;
 const el=document.querySelector('[data-health="'+id+'-'+targetKey+'"]');
 if(el){el.className='health-dot '+normalized;el.setAttribute('style',healthInlineStyle(normalized));el.title=healthTitle(key,items[key]);}
}
window.tzSetSubnetHealth=setSubnetHealth;
function healthTitle(key,item){
 const labels={github:'GitHub · activité du code',market:'Flux net & participants du marché',api:'Site officiel & disponibilité API',owner:'Concentration du coldkey Owner',lock:'Conviction · Alpha verrouillée',root:'Présence dans le Root Basket',miners:'Mineurs réellement rémunérés',economy:'Burn & rachats mesurés',works:'Réalisations documentées',liquidity:'Liquidité · impact simulé pour un achat de 100 TAO'};
 if(!item)return labels[key]+': non vérifié · aucune donnée exploitable';
 const when=new Date(item.at||Date.now()).toLocaleString('fr-FR');
 const states={blue:'BLEU · subnet récent, critère neutre à 50/100',green:'VERT · signal confirmé / seuil atteint',good:'VERT · signal confirmé / seuil atteint',yellow:'JAUNE · signal intermédiaire',warn:'JAUNE · signal intermédiaire',red:'ROUGE · signal défavorable confirmé',bad:'ROUGE · signal défavorable confirmé',unknown:'GRIS · donnée non vérifiée'};
 const raw=String(item.status||'unknown');
 const freshness={fresh:'donnée fraîche',aging:'donnée à actualiser',stale:'donnée périmée',unverified:'fraîcheur non vérifiée'}[item.freshness||'unverified'];
 const age=Number.isFinite(Number(item.age_seconds))&&item.age_seconds!==null?' · âge '+(item.age_seconds<3600?Math.round(item.age_seconds/60)+' min':Math.round(item.age_seconds/3600)+' h'):'';
 const notes={github:" · vert = plus de 30 commits sur 30 jours ; jaune = 6 à 30 ; rouge = 0 à 5",market:" · fenêtre 30 jours : vert = flux net positif, volume brut ≥ 10 τ, au moins 5 acheteurs et 5 vendeurs distincts ; jaune = flux positif avec mesures complètes mais seuils non atteints ; rouge = flux nul ou négatif avec les 5 mesures vérifiées ; gris = une ou plusieurs mesures manquantes",api:" · vert = au moins une interface fonctionnelle et aucune interface en échec",owner:" · part du coldkey Owner dans la supply Alpha ; vert = 0 à 10 % ; jaune = plus de 10 à 20 % ; rouge = plus de 20 %",lock:" · part des Alpha verrouillées dans le solde total du coldkey owner ; vert = 80 à 100 % ; jaune = 40 à 79,9 % ; rouge = moins de 40 %",miners:" · vert = au moins 20 coldkeys avec incentive mineur positif",burn:" · fenêtre 30 jours : vert = plus de 2 opérations confirmées ; jaune = 1 à 2 ; rouge = 0 avec couverture complète ; gris = historique incomplet ou non vérifiable"};const note=raw==='blue'?' · bleu = subnet de moins de 30 jours ; critère provisoire noté 50/100, sans pénalité ni validation définitive':(notes[key]||'');
 const source=item.source?' · source : '+item.source:'';
 const refreshError=item.value&&item.value.last_refresh_error?' · dernier échec de mise à jour : '+item.value.last_refresh_error:'';
 const coverageMissing=key==='owner_economics'?item.value?.coverage_complete_30d!==true:key==='emission_split'?!(Array.isArray(item.value?.complete_windows)?[1,7,30].every(day=>item.value.complete_windows.includes(day)):Array.isArray(item.value?.windows)&&[1,7,30].every(day=>item.value.windows.some(w=>w&&w.window_days===day&&w.validated_complete===true))):false;
 const isGreen=raw==='green'||raw==='good';
 const neutralized=(item.freshness==='stale'||item.freshness==='unverified')?' · couleur neutralisée : mesure trop ancienne ou non vérifiée':isGreen&&coverageMissing?' · vert neutralisé : couverture 30 jours non démontrée':'';
 return labels[key]+': '+(isGreen&&coverageMissing?'NON VÉRIFIÉ':(states[raw]||states.unknown))+' · '+(item.detail||'Détail non publié')+note+' · '+freshness+age+' · mesure du '+when+source+refreshError+neutralized;
}
const HEALTH_GLYPHS={"github":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M12 .9a11.1 11.1 0 0 0-3.5 21.6c.5.1.7-.2.7-.5v-2.1c-3.1.7-3.8-1.3-3.8-1.3-.5-1.3-1.2-1.6-1.2-1.6-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 1.7 2.6 1.2 3.2.9.1-.7.4-1.2.7-1.5-2.5-.3-5.1-1.2-5.1-5.5 0-1.2.4-2.2 1.2-3-.2-.3-.5-1.4.1-3 0 0 .9-.3 3.1 1.2a10.6 10.6 0 0 1 5.5 0c2.1-1.5 3-1.2 3-1.2.6 1.6.3 2.7.1 3 .7.8 1.2 1.8 1.2 3 0 4.3-2.6 5.2-5.1 5.5.4.4.8 1 .8 2.1V22c0 .3.2.6.8.5A11.1 11.1 0 0 0 12 .9Z\"/></svg>","api":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M4 3h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 10h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Zm2-7v2h2V6H6Zm0 10v2h2v-2H6Zm5-10v2h7V6h-7Zm0 10v2h7v-2h-7Z\"/></svg>","owner":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"m3 6 5.1 4.1L12 3l3.9 7.1L21 6l-1.7 12H4.7L3 6Zm2.2 14h13.6v2H5.2v-2Z\"/></svg>","lock":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M7 10V7a5 5 0 0 1 10 0v3h1.5A1.5 1.5 0 0 1 20 11.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20.5v-9A1.5 1.5 0 0 1 5.5 10H7Zm2 0h6V7a3 3 0 0 0-6 0v3Z\"/></svg>","miners":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M14.2 2.2a1 1 0 0 1 1.4 0l2.2 2.2a1 1 0 0 1 0 1.4l-1.3 1.3 2.7 2.7-2.1 2.1-2.7-2.7-5.7 5.7 2.7 2.7-2.1 2.1-2.7-2.7-1.3 1.3a1 1 0 0 1-1.4 0l-2.2-2.2a1 1 0 0 1 0-1.4L14.2 2.2ZM3 20h8v2H3v-2Z\"/></svg>","burn":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M13.2 2.2c.7 4.1-2.1 5.4-2.1 8.1 0 1.1.7 1.9 1.7 2.2-.1-2.3 1.5-3.8 2.9-5.1 2 2.2 3.3 4.5 3.3 7.2A7 7 0 0 1 5 14.7c0-2.4 1.2-4.6 3.7-7.1-.1 2.5.3 3.5 1.2 4.2.2-3.6 3.8-5.2 3.3-9.6Z\"/></svg>","works":"<svg viewBox=\"0 0 24 24\"><path fill=\"currentColor\" d=\"M14.7 2.3a4.2 4.2 0 0 0-5.5 5.5l-7 7a2.1 2.1 0 0 0 3 3l7-7a4.2 4.2 0 0 0 5.5-5.5l-2.5 2.5-2.5-.5-.5-2.5 2.5-2.5ZM4 16.3l1.7 1.7-1 1L3 17.3l1-1Z\"/></svg>"};
const SUBNET_WORKS={
 4:{status:"green",detail:"Targon · SDK v4 publié : cloud de calcul et outils développeurs accessibles."},
 9:{status:"yellow",detail:"IOTA · entraînement distribué et modèle IOTA Decide 4B rapportés ; performances et adoption à confirmer."},
 18:{status:"green",detail:"Zeus · benchmark public de prévision face aux références ECMWF publié ; produit professionnel également présenté."},
 23:{status:"green",detail:"Trishool · HaloGuard 2.0 publié en open-weight avec résultats sur six benchmarks."},
 25:{status:"yellow",detail:"UR · tableau de bord public et métriques d’usage réseau rapportées ; chiffres non assimilés à des clients payants."},
 41:{status:"yellow",detail:"Almanac · changement on-chain de répartition des allocations rapporté ; configuration à recontrôler."},
 44:{status:"green",detail:"Score / Manako · cas d’usage de vision IA présenté en environnement industriel avec Cémoi et PwC."},
 51:{status:"yellow",detail:"Lium · facturations GPU et activité commerciale rapportées ; chiffres non audités."},
 53:{status:"yellow",detail:"Engy · volumes d’inférence et intégrations multi-subnets rapportés ; revenus non vérifiés."},
 54:{status:"yellow",detail:"Yanez · traction commerciale et ARR estimé déclarés par le fondateur ; chiffres non audités."},
 60:{status:"yellow",detail:"Bitsec · résultats de test et commercialisation de Sentios rapportés ; preuve externe limitée."},
 61:{status:"yellow",detail:"RedTeam · intégrations bancaires en pipeline annoncées ; pipeline distinct de contrats signés."},
 64:{status:"yellow",detail:"Chutes · partenariats de lancement et intégrations de modèles annoncés ; portée commerciale à confirmer."},
 65:{status:"yellow",detail:"TPN · utilisateurs et exécutions payantes rapportés, avec compétition technique active."},
 66:{status:"green",detail:"Conjectures · résultat TorchLean publié, accélération d’inférence rapportée jusqu’à 137× avec preuve d’équivalence."},
 75:{status:"yellow",detail:"Hippius · évolution vers Arion et calcul confidentiel rapportée ; adoption industrielle non établie."},
 80:{status:"yellow",detail:"OpenRoboto · accord de collecte de données robotiques annoncé ; livraison complète non démontrée."},
 85:{status:"green",detail:"Vidaio · benchmark comparatif publié et produit Studio/API présenté comme disponible."},
 91:{status:"yellow",detail:"Cascade · benchmark et produits/API présentés ; résultat à reproduire indépendamment."},
 92:{status:"green",detail:"REAX · REAX 1.4 publié et classé premier sur le Hugging Face Decision Index."},
 93:{status:"yellow",detail:"Bitcast · activité d’inférence et modèle économique rapportés ; chiffres à vérifier au niveau du subnet."},
 99:{status:"yellow",detail:"Axonry · résultats de benchmark et classement rapportés ; reproduction indépendante à confirmer."},
 116:{status:"yellow",detail:"Carbon · lancement mainnet et première compétition de physique IA ; adoption commerciale non démontrée."},
 127:{status:"yellow",detail:"Zils · z3-mini classé dans le top 10 de JevBench ; classement daté et évolutif."}
};
function ownerLockSnapshot(netuid,convOverride){
 const health=readSubnetHealth(netuid)||{},lock=health.lock?.value||{},owner=health.owner?.value||{};
 const subnet=(all||[]).find(row=>Number(row.netuid)===Number(netuid))?.raw||{};
 const conviction=convOverride||subnet.conviction||subnet.data?.conviction||{};
 const num=value=>value!==null&&value!==undefined&&value!==""&&Number.isFinite(Number(value))?Number(value):null;
 let locked=num(lock.owner_locked_alpha);
 if(locked===null&&conviction.king_is_owner===true)locked=alphaAmount(conviction,["king_locked","king_locked_alpha","king_locked_alpha_rao"]);
 let total=num(lock.owner_total_alpha);
 if(total===null)total=num(owner.owner_alpha);
 if(total===null){const pct=num(owner.owner_pct),supply=num(pick(subnet,["total_supply","alpha_total_supply","total_alpha_supply"]));if(pct!==null&&pct>=0&&pct<=100&&supply!==null&&supply>0)total=supply*pct/100;}
 const suppliedRatio=num(lock.owner_locked_ratio_pct);
 const ratio=locked!==null&&locked>=0&&total!==null&&total>0&&locked<=total?locked/total*100:(suppliedRatio!==null&&suppliedRatio>=0&&suppliedRatio<=100?suppliedRatio:null);
 const block=num(lock.as_of_block)??num(conviction.as_of_block),lockStamp=Date.parse(health.lock?.verified_at||health.lock?.observed_at||""),ownerStamp=Date.parse(health.owner?.verified_at||health.owner?.observed_at||""),now=Date.now();
 const lockFresh=Number.isFinite(lockStamp)&&lockStamp<=now+5*60*1000&&now-lockStamp<=14*60*60*1000;
 const ownerFresh=Number.isFinite(ownerStamp)&&ownerStamp<=now+5*60*1000&&now-ownerStamp<=26*60*60*1000;
 const directOwnerLock=lock.locks_known===true&&String(lock.ratio_basis||"").toLowerCase().includes("coldkey owner");
 const taoSwapKingLock=conviction.king_is_owner===true&&locked!==null&&ownerFresh&&block!==null&&Number.isSafeInteger(block)&&block>0;
 return {locked,total,ratio,block,verified:ratio!==null&&((directOwnerLock&&lockFresh)||taoSwapKingLock),decaying:lock.owner_lock_decaying===true};
}
function healthDisplayStatus(key,item,raw,netuid){
 const value=item?.value&&typeof item.value==="object"?item.value:{};
 const toNum=v=>v===null||v===undefined||v===""?NaN:Number(v);
 const detail=String(value.detail||item?.detail||"");
 if(key==="lock"){
  const locked=toNum(value.owner_locked_alpha),total=toNum(value.owner_total_alpha),supplied=toNum(value.owner_locked_ratio_pct),block=toNum(value.as_of_block);
  const ratio=Number.isFinite(locked)&&locked>=0&&Number.isFinite(total)&&total>0&&locked<=total
   ?locked/total*100
   :(Number.isFinite(supplied)&&supplied>=0&&supplied<=100?supplied:NaN);
  const basis=String(value.ratio_basis||"").toLowerCase();
  const identityVerified=value.locks_known===true&&Number.isSafeInteger(block)&&block>0&&basis.includes("coldkey owner");
  if(!identityVerified)return "unknown";
  // Un état de décroissance confirmé suffit à classer le verrouillage en rouge,
  // même si le ratio est inexploitable (ex. locked Alpha > total Alpha).
  if(value.owner_lock_decaying===true||toNum(value.owner_decaying_locked_alpha_rao)>0)return "bad";
  const ratioVerified=Number.isFinite(ratio)&&ratio>=0&&ratio<=100;
  if(!ratioVerified)return "unknown";
  return ratio>=80?"good":ratio>=40?"warn":"bad";
 }
 const freshness=item?.freshness||"unverified";
 const transientUnavailable=freshness==="unverified"&&/(?:temporarily unavailable|temporairement indisponible|timeout|timed out|signal timed out|comptage github temporairement indisponible|HTTP\s*503|service unavailable)/i.test(detail);
 if((freshness==="stale"||freshness==="unverified")&&!transientUnavailable)return "unknown";
 if(transientUnavailable)return "warn";
 const scoreStatus=n=>n>=80?"good":n>=40?"warn":"bad";
 if(key==="github"){
  const commits=toNum(value.commits_30d),age=toNum(value.subnet_age_days);
  if(value.repository&&Number.isFinite(commits)){
   if(commits===0&&!(age>=30))return "unknown";
   if(commits>30)return "good";
   if(commits>=6)return "warn";
   return "bad";
  }
  if(value.absence_confirmed===true&&age>=30&&Number(value.identity_registry_checks)>=3)return "bad";
  return "unknown";
 }
 if(key==="owner"){
  // Owner column measures the non-locked concentration only when a verified lock
  // ratio exists; otherwise use the directly measured owner share so a temporary
  // Conviction outage cannot grey out an otherwise verified Owner observation.
  const pct=toNum(value.owner_pct);
  if(Number.isFinite(pct)&&pct>=0){
   return pct<=10?"good":pct<=20?"warn":"bad";
  }
  return "unknown";
 }
 if(key==="lock"){
  const source=String(item?.source||"");
  if(source.includes("TaoSwap")){
   const conviction=toNum(value.conviction_pct);
   if(Number.isFinite(conviction)&&conviction>=0&&conviction<=100)return conviction>=80?"good":conviction>=40?"warn":"bad";
   return "unknown";
  }
  const ratio=toNum(value.owner_locked_ratio_pct);
  if(value.owner_lock_decaying===true||Number(value.owner_decaying_locked_alpha_rao)>0)return "bad";
  if(Number.isFinite(ratio))return ratio>=80?"good":ratio>=40?"warn":"bad";
  return "unknown";
 }
  if(key==="api"){
  const total=Number(value.surfaces_total),ok=Number(value.surfaces_ok),verified=Number(value.surfaces_verified);
  if(value.absence_confirmed===true&&Number(value.subnet_age_days)>=30&&Number(value.identity_registry_checks)>=3&&value.bittensor_identity_checked===true&&total===0)return "bad";
  if(value.website_reachable===true&&Number.isFinite(total)&&total>0&&Number.isFinite(ok)&&verified>=total)return scoreStatus(Math.max(0,Math.min(100,ok/total*100)));
  if(Number.isFinite(total)&&total>0&&Number.isFinite(ok)&&verified>=total)return scoreStatus(Math.max(0,Math.min(100,ok/total*100)));
  return "unknown";
 }
 if(key==="market"){
  const buy=toNum(value.buy_volume_tao_30d??value.buy_volume_tao??value.buys_tao??value.buy);
  const sell=toNum(value.sell_volume_tao_30d??value.sell_volume_tao??value.sells_tao??value.sell);
  const buyers=toNum(value.unique_buyers??value.buyers_count??value.distinct_buyers??value.buyers);
  const sellers=toNum(value.unique_sellers??value.sellers_count??value.distinct_sellers??value.sellers);
  const total=toNum(value.volume_tao_30d??value.volume_tao??value.total_volume_tao??value.total);
  const complete=[buy,sell,buyers,sellers,total].every(Number.isFinite);
  if(!complete)return "unknown";
  const net=buy-sell;
  if(net<=0)return "bad";
  return total>=10&&buyers>=5&&sellers>=5?"good":"warn";
 }
 if(key==="burn"){
  const count=toNum(value.event_count_30d??value.burn_events_30d);
  if(value.burn_events_complete!==true||value.stale===true||!Number.isFinite(count))return "unknown";
  return count>2?"good":count>0?"warn":"bad";
 }
  if(key==="miners"){
  if(value.taoswap_absence_confirmed===true&&Number(value.taoswap_empty_attempts)>=2&&Number(value.subnet_age_days)>=30)return "bad";
  const count=toNum(value.coldkeys_with_positive_incentive??value.distinct_rewarded_coldkeys??value.rewarded_miners??value.miner_count);
  const parsed=detail.match(/(\d+) coldkey\(s\) distincte\(s\) avec incentive mineur positif/i);
  const measured=Number.isFinite(count)?count:parsed?Number(parsed[1]):null;
  if(value.complete===true&&measured!==null){
   const score=measured===0?0:measured<=4?20:measured<=19?40:measured<=49?60:measured<=99?80:100;
   return scoreStatus(score);
  }
  return "unknown";
 }
 if(raw==="red"||raw==="bad")return "bad";
 if(raw==="green"||raw==="good")return "good";
 if(raw==="yellow"||raw==="warn")return "warn";
 return "unknown";
}
function healthLogo(key){
 const paths={
 github:'<path d="M12 .8a11.2 11.2 0 0 0-3.54 21.83c.56.1.76-.24.76-.54v-2.1c-3.1.67-3.76-1.32-3.76-1.32-.5-1.28-1.23-1.62-1.23-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15 1 .1.75 2.01 3.2 1.53.1-.72.39-1.21.7-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.21 1.15-2.99-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.08 1.14a10.7 10.7 0 0 1 5.61 0c2.14-1.44 3.08-1.14 3.08-1.14.61 1.54.23 2.68.11 2.96.72.78 1.15 1.77 1.15 2.99 0 4.29-2.61 5.23-5.1 5.51.4.35.75 1.03.75 2.08v3.08c0 .3.2.65.77.54A11.2 11.2 0 0 0 12 .8Z"/>',
 market:'<path d="M3 7h13l-3-3 1.4-1.4L20 8l-5.6 5.4L13 12l3-3H3V7Zm18 10H8l3 3-1.4 1.4L4 16l5.6-5.4L11 12l-3 3h13v2Z"/>',
 api:'<path d="m8 5-7 7 7 7 1.8-1.8L4.6 12l5.2-5.2L8 5Zm8 0-1.8 1.8 5.2 5.2-5.2 5.2L16 19l7-7-7-7Z"/>',
 owner:'<path d="M12 12a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4Zm0 2c-4.5 0-8 2.3-8 5.2V21h16v-1.8c0-2.9-3.5-5.2-8-5.2Z"/>',
 lock:'<path d="M6 10V7a6 6 0 0 1 12 0v3h1.5A1.5 1.5 0 0 1 21 11.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 20.5v-9A1.5 1.5 0 0 1 4.5 10H6Zm2 0h8V7a4 4 0 0 0-8 0v3Zm4 4a2 2 0 0 0-1 3.73V19h2v-1.27A2 2 0 0 0 12 14Z"/>',
 miners:'<path d="m3 5 18 5-1 3L2 8l1-3Zm5 5 2 1-4 9-2-1 4-9Zm7 2 2 1-4 8-2-1 4-8Z"/>',
 root:'<path d="M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 2.3 6.7 3.7L12 11.7 5.3 8 12 4.3ZM5 9.7l6 3.3v6.1l-6-3.3V9.7Zm8 9.4V13l6-3.3v6.1l-6 3.3Z"/>',
 burn:'<path d="M13.2 2.2c.5 3.4-1.3 4.8-2.8 6.5-1.4 1.6-2.3 3-2.3 5.2a4 4 0 0 0 8 0c0-1.3-.5-2.4-1.5-3.5.1 2-1 2.9-2 3.3.8-3.6-.4-7.7-3.1-11.5 1.6.4 2.7.4 3.7 0ZM12 22a7 7 0 0 1-7-7c0-2.5 1.1-4.6 3.2-7.1C7.8 13 9.3 15 11 16c.4-2.5 2.1-4 3.4-5.2C18 14 19 16 19 17a7 7 0 0 1-7 5Z"/>',
 liquidity:'<path d="M12 2 4 11a8 8 0 1 0 16 0L12 2Zm0 3.1 5.9 6.7a5.9 5.9 0 1 1-11.8 0L12 5.1Zm-3.5 7.1a3.5 3.5 0 0 0 3.5 3.5v-2a1.5 1.5 0 0 1-1.5-1.5h-2Z"/>',
 works:'<path d="m22.7 19.3-9.1-9.1a6 6 0 0 1-7.8-7.8l3.5 3.5 2.8-2.8-3.5-3.5a6 6 0 0 1 7.8 7.8l9.1 9.1a2 2 0 0 1-2.8 2.8ZM2 20.5 10.5 12l2.8 2.8-8.5 8.5a2 2 0 0 1-2.8-2.8Z"/>'
 };
 return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="currentColor"></g></svg>'.replace('<g fill="currentColor"></g>','<g fill="currentColor">'+(paths[key]||paths.api)+'</g>');
}
function rootBasketAbsenceConfirmed(id,capturedAt,ageDays){
 if(!(Number(ageDays)>=30)||!capturedAt)return false;
 try{
  const key='taozoom:root-absence:v1:'+Number(id),saved=JSON.parse(localStorage.getItem(key)||'null');
  const current=String(capturedAt),previous=String(saved?.last_snapshot_at||'');
  let attempts=Math.max(0,Number(saved?.attempts)||0);
  if(current!==previous){attempts=Math.min(2,attempts+1);localStorage.setItem(key,JSON.stringify({attempts,last_snapshot_at:current,updated_at:Date.now()}));}
  return attempts>=2;
 }catch(_){return false;}
}
window.tzRootBasketAbsenceConfirmed=rootBasketAbsenceConfirmed;
function rootBasketHealthStatus(id){
 const snapshot=rootBasketSnapshotCache?.rootBasket,payload=snapshot?.payload;
 const captured=Date.parse(snapshot?.captured_at||''),providers=Number(snapshot?.provider_count);
 if(!payload||!Array.isArray(payload.validators)||!Array.isArray(payload.subnet_aggregates)||!Number.isFinite(captured)||Date.now()-captured>2*3600000||!Number.isFinite(providers)||providers<2)return {status:'unknown',detail:'Snapshot Root Basket absent, trop ancien ou confirmé par moins de deux fournisseurs'};
 const aggregate=payload.subnet_aggregates.find(x=>Number(x.netuid)===Number(id));
 const holdings=payload.validators.map(v=>(v.holdings||[]).find(h=>Number(h.netuid)===Number(id))).filter(Boolean);
 const expected=Number(payload.validator_count),complete=Number.isFinite(expected)&&payload.validators.length===expected&&payload.validators.every(v=>Array.isArray(v?.holdings));
 if(!aggregate&&!holdings.length&&complete){
  const age=subnetAgeDays(Number(id)),confirmed=rootBasketAbsenceConfirmed(id,snapshot.captured_at,age);
  return confirmed?{status:'bad',detail:'Aucune position Root Basket confirmée dans deux snapshots complets et distincts'}:{status:'unknown',detail:'Première vérification complète sans position Root Basket · seconde vérification distincte requise'};
 }
 const amounts=holdings.map(h=>Number(h.realizable_tao??h.spot_tao)).filter(n=>Number.isFinite(n)&&n>0);
 const capital=Number(aggregate?.realizable_tao)||amounts.reduce((a,b)=>a+b,0),count=Number(aggregate?.validators_count??holdings.length);
 if(aggregate&&count===0){
  const age=subnetAgeDays(Number(id)),confirmed=rootBasketAbsenceConfirmed(id,snapshot.captured_at,age);
  return confirmed?{status:'bad',detail:'Aucune position Root Basket confirmée dans deux snapshots complets et distincts'}:{status:'unknown',detail:'Première vérification complète sans position Root Basket · seconde vérification distincte requise'};
 }
 if(complete&&aggregate&&Number.isFinite(capital)&&capital>=0){
  const status=capital>800?'good':capital>=300?'warn':'bad';
  return {status,detail:count+' validateurs Root · '+capital.toFixed(2)+' τ liquidables · seuil direct par capital · '+providers+' fournisseurs'};
 }
 if((!aggregate&&!holdings.length)||!amounts.length||!(capital>0)||!(count>0))return {status:'unknown',detail:'Positions Root Basket non suffisamment documentées'};
 const status=capital>800?'good':capital>=300?'warn':'bad';
 return {status,detail:count+' validateurs Root · '+capital.toFixed(2)+' τ liquidables · seuil direct par capital · '+providers+' fournisseurs'};
 
}
function healthDot(id,key,glyph){
 if(key==="liquidity"){
  const row=liquidityByNetuid.get(Number(id)),m=liquidityImpact100Tao(row),baseStatus=liquidityStatus(id),age=subnetAgeDays(id),status=baseStatus==='unknown'&&age!==null&&age<30?'blue':baseStatus;
  const freshness=status==='unknown'?'unverified':'fresh';
  const detail=m?'Achat de référence 100 TAO · impact '+m.impact.toFixed(2)+' % · réserves '+m.tao.toFixed(2)+' τ / '+m.alpha.toFixed(2)+' α':'Réserves TaoSwap absentes, périmées ou non vérifiables';
  return '<span class="health-dot '+status+'" style="'+healthInlineStyle(status)+'" data-health="'+id+'-liquidity" data-status="'+status+'" data-freshness="'+freshness+'" title="'+esc('Liquidité : '+detail)+'">'+healthLogo('liquidity')+'</span>';
 }
 if(key==="root"){
  const item=rootBasketHealthStatus(id),age=subnetAgeDays(id),status=item.status==='unknown'&&age!==null&&age<30?'blue':item.status;
  return '<span class="health-dot '+status+'" style="'+healthInlineStyle(status)+'" data-health="'+id+'-root" data-status="'+status+'" data-freshness="'+(status==='unknown'?'unverified':'fresh')+'" title="'+esc('Root Basket : '+item.detail)+'">'+healthLogo("root")+'</span>';
 }
 if(key==="works"){
  const item=readSubnetHealth(id).delivery,raw=item?.status||"unknown";
  let status=healthDisplayStatus("delivery",item,raw),freshness=item?.freshness||"unverified";
  const age=subnetAgeDays(id);if(status==='unknown'&&age!==null&&age<30&&(!item||['fresh','aging','unverified'].includes(String(item.freshness||'unverified'))))status='blue';
  return '<span class="health-dot '+status+'" style="'+healthInlineStyle(status)+'" data-health="'+id+'-works" data-status="'+status+'" data-freshness="'+freshness+'" title="'+esc("Réalisations · TAO Daily : "+(item?.detail||"preuve publique non vérifiée"))+'">'+healthLogo("works")+'</span>';
 }
 const sourceKey=key==='economy'?'burn':key;
 const item=readSubnetHealth(id)[sourceKey],raw=item&&item.status?item.status:"unknown";
 const freshness=item?.freshness||"unverified";
 let status=healthDisplayStatus(sourceKey,item,raw,id);
 const age=subnetAgeDays(id);if(status==='unknown'&&age!==null&&age<30&&(!item||['fresh','aging','unverified'].includes(String(item.freshness||'unverified'))))status='blue';
 return '<span class="health-dot '+status+'" style="'+healthInlineStyle(status)+'" data-health="'+id+'-'+key+'" data-status="'+status+'" data-freshness="'+freshness+'" title="'+esc(healthTitle(key,item))+'">'+healthLogo(key)+'</span>';
}
function healthCell(id){return '<div class="health-icons">'+healthDot(id,"github","GH")+healthDot(id,"owner","👑")+healthDot(id,"lock","🔒")+healthDot(id,"root","RB")+healthDot(id,"api","API")+healthDot(id,"market","↔")+healthDot(id,"works","🛠")+healthDot(id,"economy","💣")+healthDot(id,"miners","⛏")+healthDot(id,"liquidity","100 τ")+'</div>';}
const TZ_HEALTH_COLUMNS=[
 {key:'commits',source:'github',label:'GitHub',icon:'github'},
 {key:'owner',source:'owner',label:'Owner',icon:'owner'},
 {key:'conviction',source:'lock',label:'Conviction',icon:'lock'},
 {key:'root',source:'root',label:'Root Basket',icon:'root'},
 {key:'health',source:'api',label:'Site / API',icon:'api'},
 {key:'market',source:'market',label:'Flux',icon:'market'},
 {key:'delivery',source:'delivery',label:'Réalisation',icon:'works'},
 {key:'economy',source:'burn',label:'Burn',icon:'burn'},
 {key:'miners',source:'miners',label:'Mineurs',icon:'miners'},
 {key:'liquidity',source:'liquidity',label:'Liquidité · 100 τ',icon:'liquidity'}
];
function healthMetricValue(id,column,item){
 const v=item?.value&&typeof item.value==='object'?item.value:{};
 const n=(...keys)=>{for(const k of keys){const x=Number(v[k]);if(v[k]!==null&&v[k]!==undefined&&v[k]!==''&&Number.isFinite(x))return x;}return null;};
 const f=x=>x===null?'—':new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(x);
 const pct=x=>x===null?'—':f(x)+' %';
 if(column.key==='commits'){const x=n('commits_30d');return x===null?'—':f(x)+' commits|30 jours';}
 if(column.key==='owner'){const x=n('owner_pct');return x===null?'—':pct(x)+'|de l’offre';}
 if(column.key==='conviction'){
  const snapshot=ownerLockSnapshot(id),x=snapshot.verified?snapshot.ratio:null;
  return x===null?'—':pct(x)+'|du solde Alpha owner verrouillé';
 }
 if(column.key==='root'){
  const snap=rootBasketSnapshotCache?.rootBasket?.payload,agg=snap?.subnet_aggregates?.find(z=>Number(z.netuid)===Number(id));
  const count=Number(agg?.validators_count),capital=Number(agg?.realizable_tao??agg?.spot_tao);
  return Number.isFinite(count)?f(count)+' validateurs|'+(Number.isFinite(capital)?f(capital)+' τ liquidables':'positions Root'):'—';
 }
 if(column.key==='health'){const total=n('surfaces_total'),ok=n('surfaces_ok');return total!==null&&ok!==null?f(ok)+' / '+f(total)+' interfaces|vérifiées':v.website_reachable===true?'Site accessible|API vérifiée':'—';}
 if(column.key==='market'){
  const buy=n('buy_volume_tao_30d','buy_volume_tao','buys_tao','buy'),sell=n('sell_volume_tao_30d','sell_volume_tao','sells_tao','sell'),net=buy!==null&&sell!==null?buy-sell:null;
  return net===null?'—':(net>0?'+':'')+f(net)+' τ|net · 30 jours';
 }
 if(column.key==='delivery'){
  const launches=n('launches','developments','development_count'),partnerships=n('partnerships','partnership_count');
  if(launches!==null||partnerships!==null)return f(launches??0)+' lancements · '+f(partnerships??0)+' partenariats|TAO Daily · 90 jours';
  const d=String(v.detail||item?.detail||'');return d?d.slice(0,100)+'|TAO Daily · 90 jours':'—';
 }
 if(column.key==='economy'){
  const operations=n('event_count_30d','burn_events_30d');
  const burn=n('alpha_burn_30d'),buyback=n('buyback_alpha_30d','buybacks_30d'),buybackTao=n('buyback_tao_30d'),ownerBuys=n('owner_pool_buys_tao_30d');
  if(operations!==null)return f(operations)+' opération(s)|30 jours · '+(burn===null?'volumes complémentaires N/D':f(burn)+' α brûlés');
  if(burn===null&&buyback===null&&buybackTao===null&&ownerBuys===null)return '—';
  const buybackLabel=buyback!==null?f(buyback)+' α':buybackTao!==null?f(buybackTao)+' τ':ownerBuys!==null?f(ownerBuys)+' τ':'—';
  return f(burn??0)+' α brûlés|Rachat : '+buybackLabel;
 }
 if(column.key==='miners'){const x=n('coldkeys_with_positive_incentive','distinct_rewarded_coldkeys','rewarded_miners','miner_count');return x===null?'—':f(x)+' mineurs|incentive positive';}
 return '—';
}
function healthPriceCell(x){
 const price=Number(x.price),change=Number(x.change24),validPrice=Number.isFinite(price)&&price>0,validChange=x.change24!==null&&x.change24!==undefined&&x.change24!==''&&Number.isFinite(change);
 const state=!validChange?'unknown':change>0.1?'good':change< -0.1?'bad':'warn';
 const color=state==='good'?'#25c987':state==='bad'?'#f05b72':state==='warn'?'#e8bc36':'#8793a2';
 const label=validChange?(change>0.1?'Hausse':change< -0.1?'Baisse':'Stable'):'Variation N/D';
 const value=validPrice?new Intl.NumberFormat('fr-FR',{maximumFractionDigits:8}).format(price)+' τ':'—';
 const delta=validChange?(change>0?'+':'')+new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2}).format(change)+' %':'Variation non vérifiée';
 return '<td class="tz-health-price"><div class="tz-health-price-card '+state+'" title="Prix Alpha actuel · '+esc(delta)+' sur 24 h"><span class="tz-health-price-dot" style="background:'+color+'"></span><strong>'+value+'</strong><small>'+esc(delta)+'</small></div></td>';
}
function healthRatingCell(id){
 const scores=window.tzGetNotationScores?.(),entry=scores instanceof Map?scores.get(Number(id)):scores?.[Number(id)];
 const official=entry?.count===10&&entry?.coverage===100&&Number.isFinite(Number(entry?.score)),score=official?Number(entry.score):(entry?.indicativeScore===null||entry?.indicativeScore===undefined?NaN:Number(entry.indicativeScore)),hasIndicative=!official&&Number.isFinite(score),tone=!(official||hasIndicative)?'unknown':score>=80?'rating-good':score>=40?'rating-warn':'rating-bad';
 return '<td class="tz-health-rating"><div class="tz-health-rating-card '+tone+'" title="'+(official?'Note officielle · 10 critères vérifiés':hasIndicative?'Score indicatif normalisé sur '+entry.count+'/10 critères vérifiés · ne constitue pas une note officielle':'Aucune mesure vérifiée exploitable')+'"><strong>'+(official||hasIndicative?new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(score)+'/100':'—')+'</strong><small>'+(official?'10/10 officiel':hasIndicative?entry.count+'/10 indicatif':'Non noté')+'</small></div></td>';
}
function healthMetricCell(id,column){
 if(column.key==='liquidity')return healthLiquidityCell(id);
 const item=column.key==='root'?null:readSubnetHealth(id)[column.source];
 let status,freshness='unverified',detail='';
 if(column.key==='root'){const root=rootBasketHealthStatus(id);status=root.status;detail=root.detail;freshness=status==='unknown'?'unverified':'fresh';}
 else{const raw=item?.status||'unknown';status=healthDisplayStatus(column.source,item,raw,id);freshness=item?.freshness||'unverified';detail=healthTitle(column.key==='delivery'?'works':column.key==='economy'?'economy':column.source,item);if(status==='unknown'&&subnetAgeDays(id)!==null&&subnetAgeDays(id)<30&&(!item||['fresh','aging','unverified'].includes(String(item.freshness||'unverified')))){status='blue';detail='Subnet de moins de 30 jours · critère provisoire neutre noté 50/100';}}
 const parts=healthMetricValue(id,column,item).split('|');
 // Unknown stays unknown in the data model, but is displayed in neutral blue rather than grey.
 const displayStatus=status==='unknown'?'blue':status;
 if(status==='unknown')detail=(detail?detail+' · ':'')+'Donnée non vérifiée · couleur bleue neutre, aucun score positif ou négatif attribué';
 return '<td class="tz-health-cell tz-health-cell-'+column.key+'"><div class="tz-health-value '+displayStatus+'" data-health="'+id+'-'+column.key+'" data-status="'+status+'" data-freshness="'+freshness+'" title="'+esc((detail||column.label)+' · '+(parts[0]||'—')+(parts[1]?' · '+parts[1]:''))+'"><span class="tz-health-icon">'+healthLogo(column.icon)+'</span><span class="tz-health-copy"><strong>'+esc(parts[0]||'—')+'</strong><small>'+esc(parts[1]||column.label)+'</small></span></div></td>';
}
function liquidityImpact100Tao(row){
  // Les réserves proviennent du snapshot des pools : tao_in_tao / alpha_in_tao
  // (ou équivalents RAO). Les champs root_in_pool / alpha_in_pool sont absents
  // de l'endpoint subnets et rendaient le critère systématiquement inconnu.
  const tao=reserve(row),alpha=alphaReserve(row);
  if(!Number.isFinite(tao)||!Number.isFinite(alpha)||tao<=0||alpha<=0)return null;
  const input=100,fee=33/65535,netInput=input*(1-fee);
  const alphaOut=alpha*netInput/(tao+netInput);
  const spotAlpha=input*alpha/tao;
  if(!(alphaOut>0)||!(spotAlpha>0))return null;
  const impact=Math.max(0,Math.min(100,(1-alphaOut/spotAlpha)*100));
  return {tao,alpha,alphaOut,impact};
 }
async function loadLiquiditySnapshot(){
   if(liquidityLoadPromise)return liquidityLoadPromise;
   if(liquidityByNetuid.size&&liquidityFetchedAt>0&&Date.now()-liquidityFetchedAt<30*60*1000)return;
   liquidityLoadPromise=(async()=>{
    try{
     // TaoSwap is the canonical source: /v2/subnets/ returns all subnet pools
     // with root_in_pool (TAO) and alpha_in_pool (ALPHA) in one request.
     // Keep the chain snapshot only as a fallback if TaoSwap is unavailable.
     const taoSwapPath='taoswap/v2/subnets/';
     const taoSwapData=await get(taoSwapPath).catch(error=>{console.warn('TaoSwap liquidity source unavailable',error?.message||error);return null});
     const taoSwapRows=embedded(taoSwapData).filter(row=>Number.isInteger(normPool(row))&&normPool(row)>=0);
     const taoSwapPoolRows=taoSwapRows.filter(row=>reserve(row)>0&&alphaReserve(row)>0);
     let sourceRows=taoSwapPoolRows;
     let sourceLabel='TaoSwap';
     if(!sourceRows.length){
      const chain=chainSnapshotCache||readPersistedChainSnapshot();
      const fallbackRows=chain?chainPoolRows(chain):[];
      sourceRows=fallbackRows.filter(row=>reserve(row)>0&&alphaReserve(row)>0);
      sourceLabel='snapshot blockchain de secours';
     }
     const next=new Map(),capturedTimes=[];
     for(const row of sourceRows){
      const id=normPool(row),tao=reserve(row),alpha=alphaReserve(row);
      if(!Number.isInteger(id)||id<0||!(tao>0)||!(alpha>0))continue;
      const rawCaptured=row.captured_at||row.updated_at||row.observed_at||taoSwapData?.captured_at||taoSwapData?.observed_at;
      const parsedCaptured=Date.parse(rawCaptured||'');
      const captured=Number.isFinite(parsedCaptured)?parsedCaptured:Date.now();
      if(captured>Date.now()+5*60000||Date.now()-captured>5*3600000)continue;
      next.set(id,row);capturedTimes.push(captured);
     }
     liquidityByNetuid=next;
     liquidityLoadedAt=capturedTimes.length?Math.min(...capturedTimes):0;
     liquidityFetchedAt=Date.now();
     if(next.size){render();window.dispatchEvent(new Event('tz-liquidity-snapshot-updated'));console.info('Liquidité chargée depuis '+sourceLabel+': '+next.size+' pools vérifiés');}
     else console.warn('Mesure de liquidité indisponible : aucune réserve TAO/ALPHA fraîche et vérifiable');
    }catch(error){console.warn('Mesure de liquidité indisponible',error?.message||error)}
   })().finally(()=>{liquidityLoadPromise=null});
   return liquidityLoadPromise;
  }
  window.tzGetLiquidityScoreMap=async()=>{
 await loadLiquiditySnapshot();
 const values=new Map();
 if(!liquidityLoadedAt||Date.now()-liquidityLoadedAt>5*60*60*1000)return values;
 for(const [id,row] of liquidityByNetuid){
  const m=liquidityImpact100Tao(row);if(!m)continue;
  values.set(Number(id),m.impact<=1?100:m.impact<=3?50:0);
 }
 return values;
};
window.tzLiquiditySnapshotAt=()=>liquidityLoadedAt;
function liquidityStatus(id){if(!liquidityLoadedAt||Date.now()-liquidityLoadedAt>5*60*60*1000)return 'unknown';const m=liquidityImpact100Tao(liquidityByNetuid.get(Number(id)));return !m?'unknown':m.impact<=1?'good':m.impact<=3?'warn':'bad';}
function healthLiquidityCell(id){
 const row=liquidityByNetuid.get(Number(id)),m=liquidityImpact100Tao(row),baseStatus=liquidityStatus(id),status=baseStatus==='unknown'?'blue':baseStatus;
 if(!m||status==='blue')return '<td class="tz-health-liquidity"><div class="tz-health-liquidity-card '+status+'" data-status="'+baseStatus+'" title="'+(baseStatus==='unknown'?'Liquidité non vérifiée · affichage bleu neutre, aucune note positive ou négative attribuée':'Liquidité provisoire · subnet de moins de 30 jours')+'"><strong>—</strong><small>Non vérifiée</small></div></td>';

 const fmt=(n,d=2)=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:d}).format(n);
 const title='Simulation indicative achat 100 TAO · impact '+fmt(m.impact,2)+' % · sortie estimée '+fmt(m.alphaOut,4)+' α · réserve '+fmt(m.tao,2)+' τ et '+fmt(m.alpha,2)+' α. Frais théoriques 33/65535 ; le frais propre au subnet et les poids live peuvent différer.';
 return '<td class="tz-health-liquidity"><div class="tz-health-liquidity-card '+status+'" title="'+esc(title)+'"><strong>'+fmt(m.impact,2)+' %</strong><small>'+fmt(m.tao,0)+' τ dans le pool</small></div></td>';
}
function healthCoverageCell(id){
 let count=0;
 for(const column of TZ_HEALTH_COLUMNS){
  let status;
  if(column.key==='root')status=rootBasketHealthStatus(id).status;
  else if(column.key==='liquidity')status=liquidityStatus(id);
  else{const item=readSubnetHealth(id)[column.source];status=healthDisplayStatus(column.source,item,item?.status||'unknown',id);}
  if(['good','warn','bad'].includes(status))count++;
 }
 return '<td class="tz-health-coverage"><strong>'+count+'/10</strong><small>'+Math.round(count/10*100)+' % vérifiés</small></td>';
}
function healthStatusCounts(id){
 const counts={good:0,warn:0,bad:0,unknown:0,known:0};
 for(const column of TZ_HEALTH_COLUMNS){
  const status=column.key==='root'?rootBasketHealthStatus(id).status:column.key==='liquidity'?liquidityStatus(id):(()=>{const item=readSubnetHealth(id)[column.source];return healthDisplayStatus(column.source,item,item?.status||'unknown',id)})();
  if(Object.prototype.hasOwnProperty.call(counts,status))counts[status]++;
 }
 counts.known=counts.good+counts.warn+counts.bad;
 return counts;
}
window.addEventListener('tz-root-basket-snapshot-updated',()=>render());
window.addEventListener('tz-rating-scores-updated',()=>render());
function subnetMark(x){const label=String(x.symbol||x.name||'α').replace(/[^A-Za-z0-9]/g,'').slice(0,2).toUpperCase()||'α';const hue=(Math.abs(Number(x.netuid)||0)*47+193)%360;const fallback='<span class="subnet-mark-fallback" style="background:hsl('+hue+' 48% 27%);color:hsl('+hue+' 90% 92%);border:1px solid hsl('+hue+' 55% 52% / .48)">'+esc(label)+'</span>';const logo=x.logoUrl||readSubnetHealth(x.netuid).logo?.value?.logo_url||subnetLogoUrl(x.raw);return '<span class="subnet-mark" style="--subnet-hue:'+hue+'" aria-label="Logo du subnet '+x.netuid+'" title="SN '+x.netuid+'">'+(logo?'<img class="subnet-logo-img" src="'+esc(logo)+'" alt="Logo SN '+x.netuid+'" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">':'')+fallback+'</span>'}
function subnetAgeLabel(x){const days=subnetAgeDays(Number(x?.netuid))??subnetAgeDaysFromRecord(x);return '<span class="subnet-age-label" title="Âge calculé depuis la date d’enregistrement">'+(days===null?'Âge · N/D':'Âge · '+days.toLocaleString('fr-FR')+' j')+'</span>'}
let tzMarketHealthWarmupStarted=false;
function renderCore(){if(!tzMarketHealthWarmupStarted&&all.length){tzMarketHealthWarmupStarted=true;const startMarketWarmup=()=>{if(document.visibilityState==='visible')fetchGlobalMarket('30d').catch(error=>console.warn('Santé Flux globale indisponible',error))};if(typeof requestIdleCallback==='function')requestIdleCallback(()=>setTimeout(startMarketWarmup,5000),{timeout:10000});else setTimeout(startMarketWarmup,8000)}all.forEach(x=>{const repo=readSubnetHealth(x.netuid).github?.value?.repository;if(repo)x.repo=repo});updateBreadth();window.dispatchEvent(new Event('tz-home-data-updated'));const q=String($('search')?.value||'').toLowerCase(),f=$('filter').value;let list=all.filter(x=>{const v=volumeData(x.netuid);return (String(x.netuid).includes(q)||x.name.toLowerCase().includes(q)||x.symbol.toLowerCase().includes(q))&&(f==='all'||(f==='validated'?healthStatusCounts(x.netuid).good===10:f==='partial'?healthStatusCounts(x.netuid).warn>0:f==='adverse'?healthStatusCounts(x.netuid).bad>0:f==='unknown'?healthStatusCounts(x.netuid).known===0:false))});const order=$('sort')?.value||'netuid';list.sort((a,b)=>{
 const metric=(x,key)=>{
  if(key==='rating'){
   const scores=window.tzGetNotationScores?.()||new Map();
   const z=scores instanceof Map?scores.get(Number(x.netuid)):scores[Number(x.netuid)];
   return z&&Number.isFinite(Number(z.score))?Number(z.score):z&&z.indicativeScore!==null&&z.indicativeScore!==undefined&&Number.isFinite(Number(z.indicativeScore))?Number(z.indicativeScore):null;
  }
  if(key==='github')return finiteMetric(readSubnetHealth(x.netuid).github?.value?.commits_30d);
  if(key==='owner')return finiteMetric(readSubnetHealth(x.netuid).owner?.value?.owner_pct);
  if(key==='conviction'){
   const v=readSubnetHealth(x.netuid).lock?.value||{},locked=finiteMetric(v.owner_locked_alpha),total=finiteMetric(v.owner_total_alpha);
   return locked!==null&&total!==null&&total>0&&locked>=0&&locked<=total?locked/total*100:finiteMetric(v.owner_locked_ratio_pct);
  }
  if(key==='root_validators'||key==='root_tao'){
   const payload=rootBasketSnapshotCache?.rootBasket?.payload;
   if(!payload||!Array.isArray(payload.subnet_aggregates))return null;
   const aggregate=payload.subnet_aggregates.find(row=>Number(row.netuid)===Number(x.netuid));
   if(!aggregate)return null;
   const value=key==='root_validators'?aggregate.validators_count:aggregate.realizable_tao;
   return finiteMetric(value);
  }
  if(key==='coverage')return healthStatusCounts(x.netuid).known;
  return null;
 };
 function finiteMetric(v){return v===null||v===undefined||v===''||!Number.isFinite(Number(v))?null:Number(v)}
 if(order==='netuid')return a.netuid-b.netuid;
 const av=metric(a,order),bv=metric(b,order);
 if(av===null&&bv===null)return a.netuid-b.netuid;
 if(av===null)return 1;
 if(bv===null)return -1;
 const direction=order==='owner'?1:-1;
 return (av-bv)*direction||a.netuid-b.netuid;
});;$('count').textContent=list.length+' / '+all.length+' subnets';$('rows').innerHTML=list.map(x=>{return '<tr data-id="'+x.netuid+'"><td><div class="subnet-identity">'+subnetMark(x)+'<span class="subnet-identity-copy"><span class="name">SN '+x.netuid+'</span><span class="ticker">'+esc(x.name)+' · '+esc(x.symbol)+'</span>'+subnetAgeLabel(x)+'</span></div></td>'+healthPriceCell(x)+healthRatingCell(x.netuid)+TZ_HEALTH_COLUMNS.map(column=>healthMetricCell(x.netuid,column)).join('')+healthCoverageCell(x.netuid)+'</tr>'}).join('')||'<tr><td colspan="14" class="muted">Aucun résultat.</td></tr>';$('rows').querySelectorAll('tr[data-id]').forEach(tr=>{tr.setAttribute('role','button');tr.setAttribute('tabindex','0');tr.onclick=()=>openDetail(Number(tr.dataset.id));tr.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openDetail(Number(tr.dataset.id))}}})}
function render(){
 try{
  renderCore();
  const status=document.querySelector('[data-tz-explorer-diagnostic]');
  if(status)status.remove();
 }catch(error){
  console.error('TaoZoom Explorer render failed:',error);
  const rows=$('rows'),count=$('count');
  if(count)count.textContent='Erreur de rendu · diagnostic disponible';
  if(rows){
   rows.innerHTML='<tr><td colspan="11" class="muted" style="white-space:normal;text-align:left;padding:16px">Le chargement des données a répondu, mais le rendu du tableau a échoué. Erreur : <code>'+esc(error?.message||String(error))+'</code>. Rechargez la page après correction.</td></tr>';
   rows.dataset.renderError=String(error?.stack||error);
  }
  window.dispatchEvent(new CustomEvent('tz-explorer-render-error',{detail:{message:String(error?.message||error),stack:String(error?.stack||'')}}));
 }
}
if($('search'))$('search').addEventListener('input',render);$('filter').addEventListener('change',render);$('sort').addEventListener('change',async()=>{const key=$('sort').value;if(key==='root_validators'||key==='root_tao'){try{await readRootBasketSnapshotData();}catch(error){console.warn('Root Basket sorting snapshot unavailable',error)}}render()});$('refresh').onclick=load;
async function loadEconomics(id){
 const box=$('econarea');if(!box)return;box.innerHTML='<div class="small">Chargement des données économiques on-chain…</div>';
 try{
  const response=await fetch('/api/economics?netuid='+encodeURIComponent(id),{cache:'no-store'});
  if(!response.ok)throw new Error('Source indisponible ('+response.status+')');
  const d=await response.json();if(selected!==id)return;
   const burnHistoryRaw=await get('taoswap/v2/subnets/'+encodeURIComponent(id)+'/history/?days=31').catch(()=>null);
   const burnHistory=chainRows(burnHistoryRaw,['results','days']).filter(row=>row&&row.date).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
   const historySum=(field,days)=>{const rows=burnHistory.slice(-days);if(rows.length<days||rows.some(row=>row[field]===null||row[field]===undefined||row[field]===''))return null;const sum=rows.reduce((total,row)=>total+Number(row[field]),0);return Number.isFinite(sum)?sum/1e9:null};
   const historyLast=burnHistory[burnHistory.length-1]||null;
   const historyBurn24h=historyLast?.alpha_burned_day!=null?Number(historyLast.alpha_burned_day)/1e9:null,historyBurn7d=historySum('alpha_burned_day',7),historyBurn30d=historySum('alpha_burned_day',30),historyBurnLifetime=historyLast?.alpha_burned_all_time!=null?Number(historyLast.alpha_burned_all_time)/1e9:null;
   const historyRecycle24h=historyLast?.alpha_recycled_day!=null?Number(historyLast.alpha_recycled_day)/1e9:null,historyRecycle7d=historySum('alpha_recycled_day',7),historyRecycle30d=historySum('alpha_recycled_day',30);
  const subnetPrice=Number((all||[]).find(x=>Number(x.netuid)===Number(id))?.price);
  const pairedMetric=(value,unit)=>{
   if(value===null||value===undefined||value===''||!Number.isFinite(Number(value)))return 'Non publié';
   const n=Number(value),primary=unit.includes('τ')?window.tzFormatTao(n,3):fmt(n,2)+unit;
   if(!(subnetPrice>0))return primary;
   if(unit.includes('α'))return primary+' · ≈ '+window.tzFormatAlphaPrice(n*subnetPrice,2);
   if(unit.includes('τ'))return primary+' · ≈ '+fmt(n/subnetPrice,2)+' α (dTAO)';
   return primary;
  };
  const healthBurn=readSubnetHealth(id).burn||null,apiBurn=d.burn&&typeof d.burn==='object'?d.burn:null,chainRow=healthBurn||null;
  const liveBurn=d.burnActivity?.subnet_metrics&&typeof d.burnActivity.subnet_metrics==='object'?d.burnActivity.subnet_metrics:{};
  const storedBurn={...(apiBurn||{}),...(chainRow?.value||{})};
  const chain={...storedBurn,...Object.fromEntries(Object.entries(liveBurn).filter(([,value])=>value!==null&&value!==undefined))};
  const coverage=chain.burn_events_complete===true?(chain.economic_coverage==='complete'?'Opérations et volumes vérifiés':'Opérations vérifiées · volumes économiques partiels'):({complete:'Complète',partial:'Partielle',stale:'Dernière mesure conservée',none:'Aucune donnée exploitable',unavailable:'Sources indisponibles'})[chain.coverage]||(historyBurn30d!==null?'Historique quotidien TaoSwap · 30 jours':'Données on-chain partielles');
  const verified=chainRow?.verified_at?new Date(chainRow.verified_at).toLocaleString('fr-FR'):chainRow?.at?new Date(chainRow.at).toLocaleString('fr-FR'):d.burnActivity?.generated_at?new Date(d.burnActivity.generated_at).toLocaleString('fr-FR'):'Horodatage non disponible';
  const burn=historyBurn30d??chain.alpha_burn_30d??d.alphaBurn30d?.value,buyTao=chain.buybacks_30d??d.buybacks30d?.value,buyAlpha=chain.buyback_alpha_30d??d.buybacks30d?.alpha_value,poolTao=chain.owner_pool_buys_tao_30d,poolAlpha=chain.owner_pool_buys_alpha_30d;
  const recycle=historyRecycle30d??chain.recycle_alpha_30d??chain.alpha_recycled_30d??d.recycleAlpha30d?.value;
  const rawBurnEventCount=chain.event_count_30d??chain.burn_events_30d;
  const burnEventCount=rawBurnEventCount===null||rawBurnEventCount===undefined||rawBurnEventCount===''?null:Number(rawBurnEventCount);
  const burnAlpha=chain.burn_alpha_30d??d.burnAlpha30d?.value;
  const burn24h=historyBurn24h??chain.alpha_burn_24h,burn7d=historyBurn7d??chain.alpha_burn_7d,burnLifetime=historyBurnLifetime??chain.alpha_burn_lifetime;
  const recycle24h=historyRecycle24h??chain.alpha_recycled_24h,recycle7d=historyRecycle7d??chain.alpha_recycled_7d,recycle30d=historyRecycle30d??chain.alpha_recycled_30d;
  const card=(tone,label,value,note)=>'<article class="tz-econ-card tz-econ-'+tone+'"><div class="tz-econ-label">'+label+'</div><strong>'+value+'</strong><p>'+note+'</p></article>';
  const owner=d.ownerEconomics||null,ol=owner&&(owner.latest||(owner.points||[])[0]);
  const pct=v=>v===null||v===undefined||v===''?'Non publié':Number.isFinite(Number(v))?fmt(Number(v)*100,2)+' %':'Non publié';
  const ownerCards=ol?[
   ['Cut protocole owner',pct(ol.owner_cut_share),'Part reconstruite du budget d’émission'],
   ['Cut owner estimé',ol.owner_cut_alpha==null?'Non publié':pairedMetric(ol.owner_cut_alpha,' α')+' /j','Montant reconstruit, pas un revenu net'],
   ['Émission vers UID attribué',ol.owner_uid_alpha==null?'Non publié':pairedMetric(ol.owner_uid_alpha,' α')+' /j','Ne prouve pas la propriété économique'],
   ['Part attribuée au hotkey',pct(ol.owner_attributed_share),'Attribution parfois non résolue'],
   ['UID owner observés',String(ol.owner_uid_count??'Non publié'),'Positions identifiées']
  ]: [['Économie owner','Non disponible','Aucune mesure enregistrée pour ce subnet']];
  const grid=items=>'<div class="tz-econ-detail-grid">'+items.map(x=>'<div class="tz-econ-detail"><span>'+x[0]+'</span><strong>'+x[1]+'</strong><small>'+x[2]+'</small></div>').join('')+'</div>';
  const burnBars=[
   {label:'Burn confirmé',value:burn,tone:'#c65a62',note:'Alpha détruits'},
   {label:'Recycle',value:recycle,tone:'#c49b42',note:'Alpha recyclés'},
   {label:'Dont : burn Owner',value:buyAlpha,tone:'#329f91',note:'Sous-ensemble du burn total · add_stake_burn'},
   {label:'Achats pool',value:poolAlpha,tone:'#658ac8',note:'Achats bruts · non assimilés à un burn'}
  ].map(x=>({...x,value:x.value===null||x.value===undefined||x.value===''?null:Number(x.value)})).filter(x=>x.value!==null&&Number.isFinite(x.value)&&x.value>=0);
  const burnMax=Math.max(0,...burnBars.map(x=>x.value));
  const burnChart=burnBars.length?'<div class="tz-econ-chart"><div class="tz-econ-chart-title"><strong>Comparaison des mécanismes · 30 jours</strong><span>Volumes Alpha</span></div>'+burnBars.map(x=>'<div class="tz-econ-chart-row"><div class="tz-econ-chart-label"><b>'+x.label+'</b><small>'+x.note+'</small></div><div class="tz-econ-track"><i style="width:'+(burnMax?Math.max(1,x.value/burnMax*100):0)+'%;background:'+x.tone+'"></i></div><strong>'+fmt(x.value,0)+' α</strong></div>').join('')+'</div>':'<p class="tz-econ-note">Aucun volume Alpha exploitable pour comparer les mécanismes.</p>';
  const fallback=chain.fallback_metrics||null;
  const fallbackNote=fallback?'<p class="tz-econ-note">Mesure complémentaire non reconstruite par l’indexeur : burn '+(fallback.alpha_burn_30d==null?'non publié':fmt(fallback.alpha_burn_30d,0)+' α')+' · buybacks '+(fallback.buybacks_30d==null?'non publiés':window.tzFormatTao(fallback.buybacks_30d,0))+'. Elle ne remplace pas les champs on-chain détaillés.</p>':'';
  const revenues=(d.revenues||[]).map(x=>'<div class="tz-econ-detail"><span>Revenu externe · '+esc(String(x.status||'').toUpperCase())+'</span><strong>'+esc(x.display)+'</strong><small>Revenu externe déclaré</small></div>').join('');
  const burnRecycleMax=Math.max(Number(burn)||0,Number(recycle)||0,1);
  const volumeRows=[
   {label:'Burn confirmé',value:burn,color:'#ff8b38',note:'Alpha détruits sur 30 jours'},
   {label:'Recyclage',value:recycle,color:'#a78bfa',note:'Alpha recyclés sur 30 jours'},
   {label:'Buyback Owner',value:buyAlpha,color:'#35a7f2',note:'Inclus dans le burn confirmé · ne pas additionner'}
  ].filter(x=>x.value!==null&&x.value!==undefined&&Number.isFinite(Number(x.value))&&Number(x.value)>=0);
  const volumeBars=volumeRows.map(x=>'<div class="tz-burn-volume-row"><div class="tz-burn-volume-label"><span>'+x.label+'</span><strong>'+fmt(x.value,2)+' α</strong></div><div class="tz-burn-track"><i style="width:'+Math.max(Number(x.value)>0?1:0,Number(x.value)/burnRecycleMax*100)+'%;background:'+x.color+'"></i></div><small>'+x.note+'</small></div>').join('');
  const summaryCard=(label,value,note,tone)=>'<article class="tz-burn-kpi '+(tone||'')+'"><span>'+label+'</span><strong>'+value+'</strong><small>'+note+'</small></article>';
  const eventWindow=chain.burn_events_window_start?new Date(chain.burn_events_window_start).toLocaleDateString('fr-FR')+' → '+new Date(chain.burn_events_verified_at||chainRow?.verified_at||Date.now()).toLocaleDateString('fr-FR'):'30 derniers jours';
  const eventTypes=Array.isArray(chain.event_types)&&chain.event_types.length?chain.event_types.map(x=>String(x)).join(' · '):'SubtensorModule.AlphaBurned + AddStakeBurn';
  const eventCountText=burnEventCount===null?'Non publié':fmt(burnEventCount,0)+' opération(s)';
  const eventBlockText=(chain.burn_events_cutoff_block!==undefined&&chain.burn_events_latest_block!==undefined)?'Blocs '+fmt(chain.burn_events_cutoff_block,0)+' → '+fmt(chain.burn_events_latest_block,0):'Bloc de référence non publié';
  const statusText=coverage+' · vérifié '+verified;
  box.innerHTML='<style>'+
   '.tz-burn-dashboard{display:grid;gap:16px;color:var(--text)}.tz-burn-hero{display:flex;align-items:flex-end;justify-content:space-between;gap:14px;padding:8px 2px 4px}.tz-burn-hero h3{margin:5px 0 4px;font-size:clamp(22px,3vw,29px);letter-spacing:-.04em}.tz-burn-hero p{margin:0;color:var(--muted);font-size:12px}.tz-burn-eyebrow{display:block;color:var(--muted);font-size:9px;font-weight:750;letter-spacing:.13em}.tz-burn-status,.tz-burn-period{display:inline-flex;align-items:center;border:1px solid var(--border);border-radius:999px;padding:6px 10px;color:var(--muted);background:var(--card);font-size:10px;white-space:nowrap}.tz-burn-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px}.tz-burn-kpi{min-width:0;padding:15px;border:1px solid var(--border);border-radius:13px;background:var(--card);box-shadow:0 2px 8px #00000008}.tz-burn-kpi>span,.tz-burn-kpi>small{display:block;color:var(--muted);font-size:11px;line-height:1.45}.tz-burn-kpi>strong{display:block;margin:9px 0 7px;font-size:clamp(17px,2.1vw,25px);line-height:1.15;letter-spacing:-.025em;overflow-wrap:anywhere}.tz-burn-kpi.orange{border-top:2px solid #f07845}.tz-burn-kpi.purple{border-top:2px solid #9276cf}.tz-burn-kpi.blue{border-top:2px solid #4d94c8}.tz-burn-panel{padding:16px;border:1px solid var(--border);border-radius:14px;background:var(--card);min-width:0}.tz-burn-panel-head{display:flex;justify-content:space-between;align-items:center;gap:10px}.tz-burn-panel h4{margin:4px 0 6px;font-size:15px;letter-spacing:-.01em}.tz-burn-muted{color:var(--muted);font-size:11px;line-height:1.55;margin:7px 0 0}.tz-burn-volume-list{display:grid;gap:17px;margin-top:16px}.tz-burn-volume-label{display:flex;justify-content:space-between;gap:10px;font-size:12px;margin-bottom:7px}.tz-burn-volume-label strong{white-space:nowrap}.tz-burn-volume-row small{display:block;color:var(--muted);font-size:10px;margin-top:6px}.tz-burn-track{height:8px;border-radius:20px;background:var(--surface);overflow:hidden}.tz-burn-track i{height:100%;display:block;border-radius:20px;min-width:0}.tz-burn-detail-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin-top:14px}.tz-burn-details{border:1px solid var(--border);border-radius:13px;background:var(--card);padding:14px}.tz-burn-details summary{cursor:pointer;font-size:13px;font-weight:650;list-style:none}.tz-burn-details summary::-webkit-details-marker{display:none}.tz-burn-details summary:after{content:"＋";float:right;color:var(--muted)}.tz-burn-details[open] summary:after{content:"−"}.tz-burn-details[open] summary{padding-bottom:12px;border-bottom:1px solid var(--border);margin-bottom:12px}.tz-burn-subsection{margin-top:14px}.tz-burn-subsection h4{font-size:13px;margin:0 0 8px}'+
   '.tz-burn-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px}'+
   '.tz-burn-kpi{min-width:0;padding:14px;border:1px solid var(--border);border-radius:14px;background:var(--card)}'+
   '.tz-burn-kpi>span,.tz-burn-kpi>small{display:block;color:var(--muted);font-size:11px;line-height:1.4}'+
   '.tz-burn-kpi>strong{display:block;margin:8px 0;font-size:clamp(17px,2.1vw,25px);line-height:1.15;overflow-wrap:anywhere}'+
   '.tz-burn-kpi.orange{border-top:2px solid #ff8b38}.tz-burn-kpi.purple{border-top:2px solid #a78bfa}.tz-burn-kpi.blue{border-top:2px solid #35a7f2}'+
   '.tz-burn-panel{padding:15px;border:1px solid var(--border);border-radius:15px;background:var(--card);min-width:0}'+
   '.tz-burn-panel h4{margin:0 0 5px;font-size:15px}.tz-burn-muted{color:var(--muted);font-size:11px;line-height:1.5;margin:8px 0 0}'+
   '.tz-burn-chart-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}'+

   '.tz-burn-bottom-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}'+
   '.tz-burn-detail-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin-top:12px}'+
   '.tz-burn-details{border:1px solid var(--border);border-radius:13px;background:var(--card);padding:13px}.tz-burn-details summary{cursor:pointer;font-size:13px;font-weight:650;list-style:none}.tz-burn-details summary::-webkit-details-marker{display:none}.tz-burn-details summary:after{content:"＋";float:right;color:var(--muted)}.tz-burn-details[open] summary:after{content:"−"}.tz-burn-details[open] summary{padding-bottom:12px;border-bottom:1px solid var(--border);margin-bottom:12px}'+
   '.tz-burn-subsection{margin-top:14px}.tz-burn-subsection h4{font-size:13px;margin:0 0 8px}'+
   '@media(max-width:760px){.tz-burn-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.tz-burn-chart-grid,.tz-burn-bottom-grid{grid-template-columns:1fr}.tz-burn-detail-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}'+
   '@media(max-width:390px){.tz-burn-detail-grid{grid-template-columns:1fr}.tz-burn-kpi{padding:11px}}'+
   '</style><div class="tz-burn-dashboard">'+
   '<div class="tz-burn-hero"><div><span class="tz-burn-eyebrow">ON-CHAIN ANALYTICS</span><h3>Burn & Buyback</h3><p>Suivi des destructions d’Alpha et des opérations de recyclage.</p></div><span class="tz-burn-status">'+esc(coverage)+'</span></div>'+
   '<div class="tz-burn-kpis">'+
   summaryCard('Opérations on-chain · 30 j',eventCountText,'AlphaBurned + AddStakeBurn · TaoSwap','blue')+
   summaryCard('Volume Burn · 24 h',pairedMetric(burn24h,' α'),'Dernier relevé journalier UTC · TaoSwap','orange')+
   summaryCard('Volume Burn · 7 jours',pairedMetric(burn7d,' α'),'Somme des journées UTC · TaoSwap','orange')+
   summaryCard('Volume Burn · 30 jours',pairedMetric(burn,' α'),'Somme des journées UTC · TaoSwap','orange')+
   summaryCard('Burn cumulé',pairedMetric(burnLifetime,' α'),'Génération actuelle du subnet','orange')+
   '</div>'+
   '<section class="tz-burn-panel"><div class="tz-burn-panel-head"><div><span class="tz-burn-eyebrow">VÉRIFICATION BLOCKCHAIN</span><h4>Opérations confirmées sur la fenêtre</h4></div><span class="tz-burn-period">'+eventCountText+'</span></div><p class="tz-burn-muted">'+esc(eventTypes)+' · '+esc(eventWindow)+'</p><p class="tz-burn-muted">'+esc(eventBlockText)+' · '+esc(chain.burn_events_source||'Indexeur public TaoSwap')+'</p><p class="tz-burn-muted">'+(chain.burn_events_complete===true?'La lecture des événements est complète.':'La lecture des événements n’est pas complète : le compteur ne doit pas être interprété comme définitif.')+' '+(burn===null?'Les volumes Alpha brûlés ne sont pas publiés pour ce relevé ; le nombre d’opérations reste affiché séparément.':'Le volume Alpha est publié et vérifié.')+'</p></section>'+
   '<div class="tz-burn-chart-grid">'+
   '<section class="tz-burn-panel"><div class="tz-burn-panel-head"><div><span class="tz-burn-eyebrow">ACTIVITÉ ON-CHAIN</span><h4>Burn & recyclage</h4></div><span class="tz-burn-period">30 JOURS</span></div><p class="tz-burn-muted">Volumes réellement observés. Le recyclage est présenté séparément des tokens détruits.</p><div class="tz-burn-volume-list">'+(volumeBars||'<p class="tz-burn-muted">Aucun volume vérifié disponible.</p>')+'</div><p class="tz-burn-muted">Le buyback Owner est inclus dans le burn confirmé : il ne faut pas l’ajouter une seconde fois.</p></section>'+
   '<section class="tz-burn-panel"><div class="tz-burn-panel-head"><div><span class="tz-burn-eyebrow">RECYCLAGE</span><h4>Historique des volumes</h4></div><span class="tz-burn-period">24 H / 7 J / 30 J</span></div><div class="tz-burn-detail-grid">'+
   summaryCard('Recyclage · 24 h',pairedMetric(recycle24h,' α'),'Alpha recyclés','purple')+
   summaryCard('Recyclage · 7 jours',pairedMetric(recycle7d,' α'),'Alpha recyclés','purple')+
   summaryCard('Recyclage · 30 jours',pairedMetric(recycle30d,' α'),'Alpha recyclés','purple')+
   '</div></section></div>'+
   '</div>';
 }catch(error){if(selected!==id)return;const fallback=readSubnetHealth(id).burn?.value||{},count=fallback.event_count_30d??fallback.burn_events_30d,complete=fallback.burn_events_complete===true;box.innerHTML=complete&&count!==null&&count!==undefined?'<div class="tz-burn-dashboard"><section class="tz-burn-panel"><div class="tz-burn-panel-head"><h3>Burn & Buyback · relevé de secours</h3><span class="tz-burn-period">TaoSwap</span></div><div class="tz-burn-kpis">'+'<article class="tz-burn-kpi blue"><span>Opérations on-chain · 30 j</span><strong>'+fmt(count,0)+' opération(s)</strong><small>AlphaBurned + AddStakeBurn</small></article>'+'</div><p class="tz-burn-muted">Lecture complète des événements · '+esc(fallback.burn_events_window_start||'fenêtre 30 jours')+' · '+esc(fallback.burn_events_source||'TaoSwap')+'.</p><p class="tz-burn-muted">Les volumes Alpha brûlés ne sont pas publiés dans ce relevé. Le compteur d’opérations reste vérifié ; aucun volume n’est estimé.</p></section></div>':'<div class="small">Les données économiques on-chain sont temporairement indisponibles. Aucun chiffre n’est remplacé par zéro.</div>'}
}

const marketActivityCache=new Map(),marketHealthInFlight=new Map();
window.tzGetMarketActivitySnapshot=function(id,period='30d'){
 const entry=marketActivityCache.get(Number(id)+'|'+period);
 if(!entry||!entry.data||Date.now()-entry.at>4*3600000)return null;
 const d=entry.data,age=Date.now()-entry.at;
 return {buy:d.buy??null,sell:d.sell??null,total:d.total??null,buyers:d.buyers??null,sellers:d.sellers??null,verified_at:new Date(entry.at).toISOString(),freshness:age<=2*3600000?'fresh':'aging',source:'Cache marché partagé'};
};
window.tzWarmMarketHealth=()=>fetchGlobalMarket('30d');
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
  marketActivityCache.set(key,{at:Date.now(),data});
  if(period==='30d'){
   const net=data.buy!==null&&data.sell!==null?data.buy-data.sell:null;
   const complete=net!==null&&data.total!==null&&data.buyers!==null&&data.sellers!==null;
   const status=!complete?'unknown':net<=0?'bad':data.total>=10&&data.buyers>=5&&data.sellers>=5?'good':'warn';
   setSubnetHealth(id,'market',status,complete?'Flux net '+fmt(net,2)+' τ · volume brut '+fmt(data.total,2)+' τ · '+fmt(data.buyers,0)+' acheteurs / '+fmt(data.sellers,0)+' vendeurs distincts sur 30 jours':'Données de flux ou de participants incomplètes',data);
  }
  renderMarketActivity(data,period);
 }catch(e){
  const fallback=marketActivityFallback(id,period);
  if(fallback.buy!==null||fallback.sell!==null||fallback.total!==null){marketActivityCache.set(key,{at:Date.now(),data:fallback});renderMarketActivity(fallback,period)}
  else box.innerHTML='<div class="bubble-empty">Volume non communiqué pour cette période. Les données ne sont pas estimées ni remplacées par zéro.</div>';
 }
}
async function loadMarketHealth(id){
 const key=Number(id)+'|30d',cached=marketActivityCache.get(key);
 if(cached&&Date.now()-cached.at<4*3600000&&[cached.data?.buy,cached.data?.sell,cached.data?.total,cached.data?.buyers,cached.data?.sellers].every(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))))return cached.data;
 if(marketHealthInFlight.has(key))return marketHealthInFlight.get(key);
 const task=(async()=>{
  try{
   const end=new Date(),start=new Date(end.getTime()-30*86400000);
   const params=new URLSearchParams({start:start.toISOString(),end:end.toISOString(),resolution:'1d'});
   const raw=await get('/bittensor/subnets/'+id+'/trading-volume?'+params.toString());
   const fallback=marketActivityFallback(Number(id),'30d');
   const buy=activityValue(raw,['buy_volume_30d_tao_rao','buy_volume_30d_tao','buy_volume_tao_rao','buy_volume_rao','buy_volume_tao','tao_buy_volume','buy_volume','buy_tao','buy_amount_tao','buy_amount_rao'])??fallback.buy;
   const sell=activityValue(raw,['sell_volume_30d_tao_rao','sell_volume_30d_tao','sell_volume_tao_rao','sell_volume_rao','sell_volume_tao','tao_sell_volume','sell_volume','sell_tao','sell_amount_tao','sell_amount_rao'])??fallback.sell;
   const total=activityValue(raw,['volume_30d_tao_rao','volume_30d_tao','volume_30d','volume_tao_rao','total_volume_tao_rao','volume_rao','total_volume_rao','volume_tao','total_volume','volume'])??fallback.total??(buy!==null&&sell!==null?buy+sell:null);
   const buyers=activityValue(raw,['unique_buyers_30d','unique_buyers','unique_buyers_count','buyers_count','buyer_count','distinct_buyers']);
   const sellers=activityValue(raw,['unique_sellers_30d','unique_sellers','unique_sellers_count','sellers_count','seller_count','distinct_sellers']);
   const net=buy!==null&&sell!==null?buy-sell:null,directional=net!==null,complete=directional&&total!==null&&buyers!==null&&sellers!==null;
   const data={buy,sell,total,buyers,sellers};
   marketActivityCache.set(key,{at:Date.now(),data});
   const status=!complete?'unknown':net<=0?'bad':total>=10&&buyers>=5&&sellers>=5?'good':'warn';
   setSubnetHealth(id,'market',status,complete?'Flux net '+fmt(net,2)+' τ · volume brut '+fmt(total,2)+' τ · '+fmt(buyers,0)+' acheteurs / '+fmt(sellers,0)+' vendeurs distincts sur 30 jours':'Données de flux ou de participants incomplètes',data);
   return data;
  }catch(error){setSubnetHealth(id,'market','unknown','Flux du marché non vérifié · '+String(error?.message||error).slice(0,100));return null}
 })();
 marketHealthInFlight.set(key,task);
 try{return await task}finally{if(marketHealthInFlight.get(key)===task)marketHealthInFlight.delete(key)}
}
window.tzEnsureMarketActivitySnapshot=loadMarketHealth;
function renderMarketActivity(data,period){
 const d=data||{},buy=numericValue(d.buy),sell=numericValue(d.sell),total=numericValue(d.total)??(buy!==null&&sell!==null?buy+sell:null);
 const buys=numericValue(d.buys),sells=numericValue(d.sells),buyers=numericValue(d.buyers),sellers=numericValue(d.sellers),traders=numericValue(d.traders);
 let bars='';
 if(buy!==null&&sell!==null){
  bars=comparisonBar(buy,sell,['Achats','Ventes'],[window.tzFormatTao(buy,0),window.tzFormatTao(sell,0)]);
 }else if(total!==null){
  const width=total>0?100:0;
  bars='<div class="comparison-bar-block"><div class="comparison-bar-labels"><span><b>Volume total</b><strong>'+window.tzFormatTao(total,0)+'</strong></span></div><div class="comparison-bar-track" role="img" aria-label="Volume total '+window.tzFormatTao(total,0)+'"><span class="comparison-bar-buy" style="width:'+width+'%"></span></div></div>';
 }
 const cards=[];
 if(total!==null)cards.push(['Volume total',window.tzFormatTao(total,0)]);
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
 const subnet=all.find(s=>s.netuid===id),raw=subnet?.raw||{},identities=[taoData?.identity,taoData?.subnet_identity,raw.identity,raw.subnet_identity,raw.subnetIdentity].filter(v=>v&&typeof v==='object'),sources=[taoData||{},raw,...identities];
 const github=externalHttpUrl(firstValue(sources,['repo_url','github_repo','github_url','github']));
 const website=externalHttpUrl(firstValue(sources,['website_url','website','subnet_url','homepage','web','external_url','url']));
 const link=(label,url,detail)=>'<a class="subnet-social-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer"><b>'+label+' ↗</b><span>'+esc(detail||url.replace(/^https?:\/\//,''))+'</span></a>';
 const missing=label=>'<div class="subnet-social-link unavailable"><b>'+label+'</b><span>Non publié par les sources consultées</span></div>';
 const box=$('socialarea');if(!box)return;
 box.innerHTML='<div class="subnet-social-grid">'+(github?link('GitHub',github,'Dépôt public'):missing('GitHub'))+(website?link('Site officiel',website,'Site du subnet'):missing('Site officiel'))+'</div>';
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
 const dailySubnetTao=typeof selected==='number'?emissionFields(emissionData(selected)).tao:null;
 const amountFromShare=(share)=>dailySubnetTao!==null&&share!==null?dailySubnetTao*share/100:null;
 const validatorTao=roleAmount('validator')??amountFromShare(validatorShare);
 const minerTao=roleAmount('miner')??amountFromShare(minerShare);
 const main=[
  {key:'validator',label:'Validators',pct:validatorShare,tao:validatorTao,cls:'validator'},
  {key:'miner',label:'Miners',pct:minerShare,tao:minerTao,cls:'miner'},
  {key:'owner',label:'Owner',pct:ownerShare,tao:ownerTaoDay??amountFromShare(ownerShare),cls:'owner'},
 ];
 // Lorsque le metagraph fournit une émission Alpha complète pour chaque UID,
 // les deux panneaux utilisent exactement le même snapshot et le même dénominateur.
 const roleSnapshot=d._roleEmissionSnapshot||window.__tzEmissionRoleSnapshot;
 const roleSnapshotApplied=!!(roleSnapshot&&roleSnapshot.epochComplete&&roleSnapshot.total.epoch>0);
 let chainUnallocated=chainWeights?(chainPercent(chainWeights.unallocated_percent)||0):0;
 if(roleSnapshotApplied){
  for(const entry of main){
   const metric=roleSnapshot.metrics[entry.key];
   entry.pct=metric&&metric.epochKnown===metric.count&&metric.count>0?metric.epoch/roleSnapshot.total.epoch*100:null;
   const alphaDay=metric&&metric.dailyKnown===metric.count&&metric.count>0?metric.daily:null;
   entry.tao=alphaDay!==null&&tokenPrice!==null?alphaDay*tokenPrice:amountFromShare(entry.pct);
  }
  protocolFallback=false;
  chainUnallocated=0;
 }
 const gamma=Array.isArray(d.gamma_emission_shares)?d.gamma_emission_shares:[];
 const gammaEntries=gamma.map((g,i)=>({key:'gamma-'+i,label:'Gamma · SN'+(g.netuid??'?'),pct:fraction(g.share),tao:numericValue(g.tao_per_day),cls:'gamma'}));
 const principalRoles=main.filter(e=>['validator','miner','owner'].includes(e.key));
 const pctSum=principalRoles.reduce((s,e)=>s+(e.pct??0),0),pctComplete=principalRoles.every(e=>e.pct!==null),barValid=pctComplete&&(chainWeights?Math.abs(pctSum+chainUnallocated-100)<=0.5:pctSum>=99.5&&pctSum<=100.5);
 const fmtTao=v=>v===null?'—':(window.tzFormatTao?window.tzFormatTao(v,0):fmt(v,0)+' τ')+' / jour';
 const fmtPct=v=>v===null?'—':fmt(v,2)+' %';
 const segment=e=>'<span class="emission-split-segment '+e.cls+'" style="width:'+Math.max(0,Math.min(100,e.pct||0))+'%" title="'+esc(e.label)+' · '+fmtPct(e.pct)+'"></span>';
 const mainRows=main.map(e=>'<div class="emission-split-row"><span class="emission-split-name"><i class="'+e.cls+'"></i>'+esc(e.label)+'</span><strong>'+fmtPct(e.pct)+'</strong><span class="emission-split-tao">'+fmtTao(e.tao)+'</span></div>').join('')+(chainWeights&&chainUnallocated>0?'<div class="emission-split-row"><span class="emission-split-name"><i class="unallocated"></i>Non attribué</span><strong>'+fmtPct(chainUnallocated)+'</strong><span class="emission-split-tao">—</span></div>':'');
 const gammaSum=gammaEntries.reduce((s,e)=>s+(e.pct??0),0);
 const gammaRows=gammaEntries.map(e=>'<div class="emission-split-row"><span class="emission-split-name"><i class="gamma"></i>'+esc(e.label)+'</span><strong>'+fmtPct(e.pct)+'</strong><span class="emission-split-tao">'+fmtTao(e.tao)+'</span></div>').join('');
 const mainTaoKnown=principalRoles.every(e=>e.tao!==null),mainTao=mainTaoKnown?principalRoles.reduce((s,e)=>s+e.tao,0):null;
 const gammaTaoKnown=gammaEntries.length>0&&gammaEntries.every(e=>e.tao!==null),gammaTao=gammaTaoKnown?gammaEntries.reduce((s,e)=>s+e.tao,0):null;
 const notes=[];

 if(!roleSnapshotApplied&&d._sourceUnavailable&&!chainWeights)notes.push('La source détaillée ne répond pas pour ce subnet. La barre affiche uniquement la répartition protocolaire indicative 41 % / 41 % / 18 % ; les montants individuels non publiés restent indisponibles.');
 if(!roleSnapshotApplied&&window.__tzEmissionRoleSnapshot)notes.push('Comparaison non alignée : le metagraph ne publie pas une émission Alpha complète pour chaque UID. La répartition runtime reste séparée et ne doit pas être interprétée comme identique à la part mesurée par rôle.');
 if(d._sourceUnavailable&&chainWeights)notes.push('La source complémentaire TaoSwap ne répond pas. La répartition ci-dessus reste lue directement sur la blockchain.');
 if(chainWeights&&!roleSnapshotApplied)notes.push('Parts lues directement dans le runtime Subtensor au bloc '+(chainWeights.block_number??d.as_of_block??'—')+', avec accord de '+(chainWeights.provider_count??2)+' nœuds. La part non attribuée est conservée séparément ; aucun pourcentage n’est artificiellement redistribué.');

 if(ownerAmountEstimated)notes.push('Montant Owner/jour estimé à partir de l’émission quotidienne du subnet et de sa part Owner ; ce n’est pas une récompense individuelle observée.');
 if(protocolFallback)notes.push('Répartition protocolaire indicative affichée (41 % validateurs / 41 % mineurs / 18 % owner), car les parts TaoSwap sont absentes ou incohérentes ; ce graphique ne représente pas une mesure individuelle vérifiée du subnet.');
 if(gammaEntries.length)notes.push('Gamma est présenté séparément : ses parts sont des allocations sur l’émission Alpha et ne sont pas ajoutées une seconde fois à la barre principale.');
 const chartRoles=main.filter(e=>e.pct!==null&&Number.isFinite(e.pct));
 const verticalChart=chartRoles.length?'<section class="emission-split-chart"><div class="emission-split-chart-head"><strong>Répartition par acteur</strong><span>Part de l’émission · %</span></div><div class="emission-split-columns-chart" role="img" aria-label="Graphique vertical des parts d’émission">'+main.map(e=>'<div class="emission-split-column"><div class="emission-split-column-value">'+(e.pct===null?'—':fmt(e.pct,1)+' %')+'</div><div class="emission-split-column-track"><i class="'+e.cls+'" style="height:'+Math.max(0,Math.min(100,e.pct||0)).toFixed(2)+'%"></i></div><div class="emission-split-column-label">'+esc(e.label)+'</div></div>').join('')+'</div><div class="small">'+(pctComplete?'Répartition complète publiée.':'Les barres représentent uniquement les parts disponibles ; les rôles sans donnée restent indiqués par « — ».')+'</div></section>':'<div class="bubble-empty">Graphique indisponible : aucune part d’émission exploitable n’est publiée.</div>';
 const chartCss='<style>.emission-split-chart{margin:14px 0;padding:16px;border:1px solid var(--line,rgba(130,155,185,.2));border-radius:14px;background:var(--panel,rgba(15,28,44,.45))}.emission-split-chart-head{display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:12px}.emission-split-chart-head strong{font-size:14px}.emission-split-chart-head span{font-size:11px;color:var(--muted,#9eafc4)}.emission-split-columns-chart{height:210px;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;align-items:end;border-bottom:1px solid var(--line,rgba(130,155,185,.2));padding:0 4px}.emission-split-column{height:100%;min-width:0;display:grid;grid-template-rows:22px 1fr 38px;gap:5px;text-align:center}.emission-split-column-value{font-size:11px;font-weight:700;white-space:nowrap}.emission-split-column-track{height:100%;display:flex;align-items:flex-end;justify-content:center;background:rgba(130,155,185,.08);border-radius:7px 7px 0 0;overflow:hidden}.emission-split-column-track i{display:block;width:min(70%,34px);min-height:0;border-radius:6px 6px 0 0}.emission-split-column-track i.validator{background:#438ff0}.emission-split-column-track i.miner{background:#35c994}.emission-split-column-track i.owner{background:#b18ae8}.emission-split-column-track i.staker{background:#e5ad52}.emission-split-column-track i.unknown{background:#8795a8}.emission-split-column-label{font-size:10px;line-height:1.2;color:var(--muted,#9eafc4);overflow-wrap:anywhere;align-self:start}@media(max-width:520px){.emission-split-chart{padding:10px}.emission-split-columns-chart{gap:5px;height:185px}.emission-split-column-label{font-size:9px}.emission-split-column-value{font-size:10px}}</style>';
 box.innerHTML=chartCss+'<div class="emission-split-top"><div><span class="klabel">Émission quotidienne · répartition principale</span><strong>'+(mainTao===null?'—':fmt(mainTao,0)+' τ / jour')+'</strong></div><span class="tag">Bloc '+esc(d.as_of_block??'—')+'</span></div>'+(barValid?'':'<div class="bubble-empty">Répartition principale indisponible : parts incomplètes ou incohérentes.</div>')+'<div class="emission-split-columns"><span>Acteur</span><span>Part des émissions</span><span>Montant quotidien</span></div><div class="emission-split-legend emission-split-legend-large">'+mainRows+'</div>'+(gammaEntries.length?'<div class="emission-gamma-block"><div class="emission-gamma-heading"><strong>Allocations Gamma</strong><span>'+(gammaTao===null?'—':fmt(gammaTao,0)+' τ / jour')+'</span></div>'+(gammaEntries.every(e=>e.pct!==null)&&gammaSum<=100.5?'<div class="emission-split-bar emission-split-bar-large emission-gamma-bar">'+gammaEntries.filter(e=>e.pct>0).map(segment).join('')+'</div>':'<div class="small">Barre Gamma indisponible : parts non publiées ou incohérentes.</div>')+'<div class="emission-split-columns"><span>Allocation</span><span>Part</span><span>Montant quotidien</span></div><div class="emission-split-legend emission-split-legend-large">'+gammaRows+'</div></div>':'' )+'<div class="small emission-split-note">'+notes.map(esc).join(' ')+'</div>';
}
async function readCentralTaoswapSubnetDetail(id){
 const response=await fetch('/api/subnet-detail?netuid='+encodeURIComponent(id),{
  headers:{Accept:'application/json'},
  cache:'no-store',signal:AbortSignal.timeout(7000)
 });
 if(!response.ok)throw Error('Snapshot Taoswap HTTP '+response.status);
 const row=await response.json();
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
  $('flowgrid').innerHTML=progressBar(firstValue([data],['miner_burn','miner_burn_percent','miner_burn_percentage']),'Miner burn')+progressBar(firstValue([data],['root_proportion','root_emission_proportion','root_percentage']),'Root proportion');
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

async function renderSubnetMarketLiquidity(id,x,p,requestId){
 const box=$('detailgrid');if(!box)return;
 const tao=reserve(p),alpha=alphaReserve(p);
 const spot=tao>0&&alpha>0?tao/alpha:Number(x.price);
 const impact=(pct)=>tao>0?tao*(Math.sqrt(1+pct)-1):null;
 const fmtT=(v,d=2)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':window.tzFormatTao(Number(v),d);
 const pctText=v=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':(Number(v)>0?'+':'')+fmt(v,2)+'%';
 box.innerHTML='<div class="detail"><span class="klabel">Prix actuel · Alpha</span><strong>'+fmt(spot,7)+' τ</strong></div><div class="detail"><span class="klabel">Variation · 1 heure</span><strong data-subnet-change="1h">Calcul…</strong></div><div class="detail"><span class="klabel">Variation · 7 jours</span><strong data-subnet-change="7d">Calcul…</strong></div><div class="detail"><span class="klabel">Variation · 30 jours</span><strong data-subnet-change="30d">Calcul…</strong></div><div class="detail"><span class="klabel">Réserve TAO du pool</span><strong>'+fmtT(tao,2)+'</strong></div><div class="detail"><span class="klabel">Réserve Alpha du pool</span><strong>'+fmt(alpha,2)+' α</strong></div><div class="detail"><span class="klabel">TAO estimés pour +2 %</span><strong>'+fmtT(impact(.02),2)+'</strong></div><div class="detail"><span class="klabel">TAO estimés pour +5 %</span><strong>'+fmtT(impact(.05),2)+'</strong></div><div class="small" style="grid-column:1/-1">Impact théorique calculé sur le modèle de réserve constante (TAO × Alpha), hors frais, arbitrage et changements de liquidité. Il s’agit d’une estimation du capital entrant nécessaire pour déplacer le prix spot, pas d’une garantie d’exécution.</div>';
 const windows=[['1h','5m',13],['7d','1h',169],['30d','1d',31]];
 await Promise.all(windows.map(async([key,interval,limit])=>{
  try{
   const end=new Date(),start=new Date(end.getTime()-(key==='1h'?3600000:key==='7d'?7*86400000:30*86400000));
   const resolution=interval==='5m'?'5':interval==='1h'?'60':'D';
   const params=new URLSearchParams({from:start.toISOString(),to:end.toISOString(),resolution,limit:String(limit)});
   const raw=await get('taoswap/subnet-price-history/?netuid='+id+'&'+params.toString());
   const points=embedded(raw).map(row=>({at:chartDate(pick(row,['time','timestamp','created_at','date'])),price:Number(pick(row,['close_tao','price_tao','close','price','value']))})).filter(row=>row.at&&Number.isFinite(row.price)&&row.price>0).sort((a,b)=>a.at-b.at);
   if(window.__tzDetailRequestId!==requestId)return;
   const cell=box.querySelector('[data-subnet-change="'+key+'"]');if(!cell)return;
   if(points.length<2){cell.textContent='Non disponible';return}
   const first=points[0].price,last=points[points.length-1].price,change=(last/first-1)*100;
   cell.textContent=pctText(change);cell.className=change>0?'pos':change<0?'neg':'';
  }catch(_){if(window.__tzDetailRequestId===requestId){const cell=box.querySelector('[data-subnet-change="'+key+'"]');if(cell)cell.textContent='Non disponible'}}
 }));
}
async function openDetail(id){id=Number(id);if(!Number.isInteger(id)||id<0)return;selected=id;window.__tzSelectedSubnet=id;const detailRequestId=(window.__tzDetailRequestId||0)+1;window.__tzDetailRequestId=detailRequestId;const x=all.find(s=>Number(s.netuid)===id);if(!x){const modal=$('modal');if(modal){modal.classList.add('open');$('detailtitle').textContent='SN '+id;$('detaildesc').textContent='Données du subnet momentanément indisponibles';$('detailgrid').innerHTML='<div class="notice">Ce subnet ne figure pas dans le dernier relevé. Actualisez les données puis réessayez.</div>';}return}const p=pools.find(p=>normPool(p)===id)||{},r=reserve(p),lp=Number(pick(p,['price_tao','alpha_price_tao','price'])),hc=Number.isFinite(lp)&&x.price>0?(lp/x.price-1)*100:null,v=volumeData(id),em=emissionFields(emissionData(id));$('modal').classList.add('open');$('detailtitle').textContent='SN '+id+' · '+x.name;window.dispatchEvent(new Event('tz-subnet-selected'));setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadSubnetHealth(id)},100);setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadMarketActivity(id,'24h');loadMarketHealth(id)},220);if($('socialarea'))$('socialarea').innerHTML='<div class="bubble-empty">Chargement des liens publics…</div>';if($('emissionsplit'))$('emissionsplit').innerHTML='<div class="bubble-empty">Chargement de la répartition…</div>';setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadTaoswapSubnet(id)},350);$('detaildesc').textContent='Symbole '+x.symbol+' · Prix Alpha '+window.tzFormatAlphaPrice(x.price,6);const bioBox=$('tz-subnet-bio'),bioText=$('tz-subnet-bio-text'),bioSource=$('tz-subnet-bio-source');if(bioBox&&bioText){bioBox.hidden=false;bioText.textContent='Chargement de la présentation…';if(bioSource)bioSource.textContent='';loadSubnetDescription(id,x.description,x.repo).then(result=>{if(window.__tzDetailRequestId!==detailRequestId)return;bioText.textContent=result.text||'Présentation non disponible dans les sources publiques consultées.';bioBox.hidden=!result.text;if(bioSource)bioSource.textContent=result.source==='docs+github'?'Source : documentation du subnet et dépôt public du projet.':result.source==='docs'?'Source : documentation publique des subnets.':result.source==='chain'?'Source : identité publiée sur la blockchain Bittensor.':'Aucune description publique trouvée.';}).catch(()=>{if(window.__tzDetailRequestId!==detailRequestId)return;bioBox.hidden=true;});}if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><div><strong>GitHub</strong><div class="small">Chargement…</div></div></div>';if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML=subnetAgeCard(x)+'<div class="detail"><span class="klabel">Commits · 7 jours</span><strong>…</strong></div><div class="detail"><span class="klabel">Commits · 30 jours</span><strong>…</strong></div><div class="detail"><span class="klabel">Big Commit (5 derniers)</span><strong>…</strong></div><div class="detail"><span class="klabel">Avg Lines (5 derniers)</span><strong>…</strong></div><div class="detail"><span class="klabel">Lines / Day (5 derniers)</span><strong>…</strong></div>';$('flowgrid').innerHTML=progressBar(null,'Miner burn')+progressBar(null,'Root proportion');$('econarea').innerHTML='<div class="small">Chargement des données économiques publiques…</div>';setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)loadEconomics(id)},480);renderSubnetMarketLiquidity(id,x,p,detailRequestId);void (async()=>{if(x.repo){
 // Charger d'abord le registre Santé partagé : openDetail déclenche ce chargement
 // de façon asynchrone, il n'est pas garanti qu'il soit prêt ici.
 await loadSubnetHealth(id);
 if(window.__tzDetailRequestId!==detailRequestId)return;
 const gh=readSubnetHealth(id).github?.value||{};
 try{
  let stats={d7:numericValue(gh.commits_7d),d30:numericValue(gh.commits_30d)};
  if(stats.d7===null||stats.d30===null){
   try{const fetched=await commitWindowStats(x.repo);if(stats.d7===null)stats.d7=fetched.d7;if(stats.d30===null)stats.d30=fetched.d30}catch(error){console.warn('Compteurs GitHub indisponibles pour SN '+id,error)}
  }
  let detailStats=null;
  try{detailStats=await commitStats(x.repo)}catch(error){console.warn('Détail des lignes GitHub indisponible pour SN '+id,error)}
  if(window.__tzDetailRequestId!==detailRequestId)return;
  $('gitgrid').innerHTML=subnetAgeCard(x)+'<div class="detail"><span class="klabel">Commits · 7 jours</span><strong>'+fmt(stats.d7,0)+'</strong></div><div class="detail"><span class="klabel">Commits · 30 jours</span><strong>'+fmt(stats.d30,0)+'</strong></div><div class="detail"><span class="klabel">Big Commit (5 derniers)</span><strong>'+(detailStats?fmt(detailStats.big,0)+' lignes':'—')+'</strong></div><div class="detail"><span class="klabel">Avg Lines (5 derniers)</span><strong>'+(detailStats?fmt(detailStats.avg,0)+' lignes':'—')+'</strong></div><div class="detail"><span class="klabel">Lines / Day (5 derniers)</span><strong>'+(detailStats?fmt(detailStats.perDay,0):'—')+'</strong></div>';
 }catch(error){
  if(window.__tzDetailRequestId!==detailRequestId)return;
  $('gitgrid').innerHTML=subnetAgeCard(x)+'<div class="detail"><span class="klabel">Commits · 7 jours</span><strong>'+fmt(numericValue(readSubnetHealth(id).github?.value?.commits_7d),0)+'</strong></div><div class="detail"><span class="klabel">Commits · 30 jours</span><strong>'+fmt(numericValue(readSubnetHealth(id).github?.value?.commits_30d),0)+'</strong></div><div class="detail"><span class="klabel">Big Commit (5 derniers)</span><strong>—</strong><div class="small">Détail GitHub indisponible</div></div><div class="detail"><span class="klabel">Avg Lines (5 derniers)</span><strong>—</strong><div class="small">Détail GitHub indisponible</div></div><div class="detail"><span class="klabel">Lines / Day (5 derniers)</span><strong>—</strong><div class="small">Détail GitHub indisponible</div></div>';
 }
 const g=await ghRepo(x.repo);
 if(g&&!g.error){if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><div><a href="'+esc(g.url)+'" target="_blank" rel="noopener">'+esc(g.full)+'</a><div class="small">'+esc(g.description||'Dépôt GitHub')+' · '+(g.stars||0)+' stars · '+(g.forks||0)+' forks · '+esc(g.language||'langage non précisé')+'</div></div></div>'}
 else{if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><strong>Dépôt GitHub non vérifié</strong><div class="small">'+esc(g?.error||'Métadonnées indisponibles')+'</div></div>'}
}else{if(window.__tzDetailRequestId!==detailRequestId)return;$('repoarea').innerHTML='<div class="repo"><strong>Aucun dépôt GitHub associé dans la source.</strong></div>';if(window.__tzDetailRequestId!==detailRequestId)return;$('gitgrid').innerHTML=subnetAgeCard(x)+'<div class="detail"><span class="klabel">Analyse GitHub</span><strong>Non disponible</strong></div>'}})().catch(error=>console.warn('Chargement GitHub du subnet interrompu',error));setTimeout(()=>{if(window.__tzDetailRequestId===detailRequestId)void Promise.allSettled([loadChainDetail(id)])},650);}
window.openDetail=openDetail;
window.tzGetSubnetAlphaPrice=netuid=>{const subnet=all.find(item=>Number(item.netuid)===Number(netuid));const price=Number(subnet?.price);return Number.isFinite(price)&&price>0?price:null};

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
  if(Array.isArray(obj))return obj;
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
 const row=(x,i,positive)=>{const n=positive?x.topNetuid:x.topDistNetuid,name=positive?x.topName:x.topDistName;return '<div class="owner-ranking-row"><span>#'+(i+1)+'</span><div><code title="'+esc(x.owner.owner)+'">'+esc(x.owner.owner.slice(0,9)+'…'+x.owner.owner.slice(-6))+'</code><div class="owner-activity-status">'+x.owner.subnets.length+' subnet(s) détenu(s) · '+x.tradedSubnets+' subnet(s) tradé(s) · '+x.count+' opérations · '+esc(n===null?'':'SN'+n+' '+name)+'</div></div><strong class="'+(positive?'pos':'neg')+'">'+fmt(positive?x.accumulation:x.distribution,0)+' τ</strong></div>'};
 const box=(title,arr,positive)=>'<div class="owner-ranking-box"><h4>'+title+'</h4>'+(arr.length?arr.slice(0,5).map((x,i)=>row(x,i,positive)).join(''):'<div class="bubble-empty">Aucun flux net confirmé sur la période.</div>')+'</div>';
 const label=data.period==='1d'?'dernier jour UTC complet':data.period==='7d'?'7 jours UTC complets':'30 jours UTC complets';
 const ev=(data.events||[]).filter(e=>(ownerGlobalEventFilter==='all'||e.side===ownerGlobalEventFilter)&&((e.owner+' SN'+e.netuid+' '+e.name+' '+(e.counterparty||'')).toLowerCase().includes(ownerGlobalEventSearch)));const totalBuy=ev.filter(e=>e.side==='buy'||e.side==='stake').reduce((s,e)=>s+(e.tao||e.alphaTao||0),0),totalSell=ev.filter(e=>e.side==='sell'||e.side==='unstake').reduce((s,e)=>s+(e.tao||e.alphaTao||0),0),activeOwners=new Set(ev.map(e=>e.owner)).size,activeSubnets=new Set(ev.map(e=>e.netuid)).size,transferCount=ev.filter(e=>e.side==='transfer').length,stakeCount=ev.filter(e=>e.side==='stake'||e.side==='unstake').length;const flowVolume=e=>Number(e.tao??e.alphaTao??0)||0,transferEvents=ev.filter(e=>e.side==='transfer'),stakeEvents=ev.filter(e=>e.side==='stake'||e.side==='unstake'),transferVolume=transferEvents.reduce((s,e)=>s+flowVolume(e),0),stakeVolume=stakeEvents.reduce((s,e)=>s+flowVolume(e),0);const summary='<div class="owner-global-stats"><div class="owner-activity-stat"><span>Achats cumulés</span><strong>'+fmt(totalBuy,0)+' τ</strong></div><div class="owner-activity-stat"><span>Ventes cumulées</span><strong>'+fmt(totalSell,0)+' τ</strong></div><div class="owner-activity-stat"><span>Solde achats − ventes</span><strong class="'+(totalBuy-totalSell>=0?'pos':'neg')+'">'+(totalBuy-totalSell>=0?'+':'')+fmt(totalBuy-totalSell,0)+' τ</strong></div><div class="owner-activity-stat"><span>Transferts · volume TAO équiv.</span><strong>'+transferEvents.length+' · '+fmt(transferVolume,0)+' τ</strong></div><div class="owner-activity-stat"><span>Stake / Unstake · volume TAO équiv.</span><strong>'+stakeEvents.length+' · '+fmt(stakeVolume,0)+' τ</strong></div><div class="owner-activity-stat"><span>Owners / subnets actifs</span><strong>'+activeOwners+' / '+activeSubnets+'</strong></div></div>';const magnitude=e=>Math.max(0,Number(e.tao||e.alphaTao||0));const max=Math.max(1,...ev.map(magnitude));const bubbles=ev.slice(0,100).map(e=>{const size=36+Math.round(34*Math.sqrt(magnitude(e)/max)),label=({buy:'ACHAT',sell:'VENTE',transfer:'TRANSFERT',stake:'STAKE',unstake:'UNSTAKE'})[e.side]||String(e.side).toUpperCase(),amount=e.tao!==null&&e.tao!==undefined?fmt(e.tao,0)+' τ':e.alpha!==null&&e.alpha!==undefined?fmt(e.alpha,0)+' α'+(e.alphaTao!==null&&e.alphaTao!==undefined?' · '+fmt(e.alphaTao,0)+' τ eq.':''):'Montant non publié';return '<div class="owner-bubble '+(e.side==='buy'?'buy':e.side==='sell'?'sell':'')+'" style="min-height:'+size+'px"><div class="bubble-type">'+label+' · SN'+e.netuid+'</div><strong>'+amount+'</strong><div class="bubble-meta">'+esc(e.name)+'<br><code>'+esc(e.owner.slice(0,8)+'…'+e.owner.slice(-6))+'</code>'+(e.counterparty?'<br>Vers : '+esc(e.counterparty.slice(0,10))+'…':'')+'<br>'+e.time.toLocaleString('fr-FR')+(e.tx?'<br>'+esc(String(e.tx).slice(0,20)):'')+'</div></div>'}).join('');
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
function ownerActivityAmounts(e){const tao=chainNum(e,['amount_tao','tao_amount','value_tao','gross_tao','tao'],1)??chainNum(e,['amount_tao_rao','tao_amount_rao','tao_rao'],1e9);const alpha=alphaAmount(e,['amount_alpha','alpha_amount','amount_alpha_rao','alpha_amount_rao','token_amount_alpha','amount_in_alpha','alpha_rao','alpha']);return {tao,alpha}}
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
 const bubbles=events.slice(0,60).map(e=>{const amount=e.tao!==null&&e.tao!==undefined?fmt(e.tao,0)+' τ':e.alpha!==null&&e.alpha!==undefined?fmt(e.alpha,0)+' α'+(e.alphaTao!==null?' · '+fmt(e.alphaTao,0)+' τ eq.':''):'Unité non publiée';const size=34+Math.round(38*Math.sqrt(magnitude(e)/max)),cls=e.direction==='buy'||e.direction==='stake'?'buy':e.direction==='sell'||e.direction==='unstake'?'sell':'',label=({buy:'ACHAT',sell:'VENTE',stake:'STAKE',unstake:'UNSTAKE'})[e.direction]||e.direction.toUpperCase();return '<div class="owner-bubble '+cls+'" style="min-width:'+size+'px;min-height:'+size+'px"><div class="bubble-type">'+label+' · SN'+e.netuid+'</div><strong>'+amount+'</strong><div class="bubble-meta">'+esc(e.name)+'<br>'+e.time.toLocaleString('fr-FR')+'<br><code>'+esc(String(e.tx||e.block||'—').slice(0,20))+'</code></div></div>'}).join('');
 const rows=events.slice(0,60).map(e=>'<tr><td>SN'+e.netuid+' · '+esc(e.name)+'</td><td>'+e.direction.toUpperCase()+'</td><td>'+(e.tao!==null&&e.tao!==undefined?fmt(e.tao,0)+' τ':e.alpha!==null&&e.alpha!==undefined?fmt(e.alpha,0)+' α'+(e.alphaTao!==null?' · '+fmt(e.alphaTao,0)+' τ eq.':''):'Unité inconnue')+'</td><td>'+e.time.toLocaleString('fr-FR')+'</td><td><code>'+esc(String(e.tx||e.block||'—').slice(0,20))+'</code></td></tr>').join('');
 panel.innerHTML='<div class="owner-activity-head"><div><strong>Mouvements de l’owner · '+esc(owner.owner.slice(0,12))+'…</strong><div class="owner-activity-status">'+ok+'/'+data.checked+' subnets interrogés · '+data.results.reduce((n,r)=>n+(r.pages||0),0)+' pages lues · '+events.length+' événements exacts correspondants</div></div><div class="periods">'+buttons+'</div></div><div class="owner-activity-stats">'+stat('Achats / stakes TAO',fmt(buyTao,0)+' τ')+stat('Ventes / unstakes TAO',fmt(sellTao,0)+' τ')+stat('Alpha valorisé en TAO',fmt(buyAlphaTao+sellAlphaTao,0)+' τ')+stat('Opérations confirmées',String(events.length))+'</div><div class="owner-activity-status">Unités TAO et Alpha séparées : aucune somme de tokens Alpha de subnets différents. Les montants sans unité explicite ne sont pas convertis. '+(data.limited?'Limite : 10 subnets maximum par owner. ':'')+(data.hasMore?'Des pages supplémentaires restent à lire. ':'')+(data.errors.length?'Échecs : '+esc(data.errors.join(' · '))+' ':'')+'</div><div class="owner-bubbles">'+(bubbles||'<div class="bubble-empty">Aucune opération trouvée dans les événements consultés.</div>')+'</div><details class="owner-activity-events"><summary>Voir le tableau détaillé ('+events.length+')</summary>'+(rows?'<table><thead><tr><th>Subnet</th><th>Type</th><th>Montant</th><th>Date</th><th>Référence</th></tr></thead><tbody>'+rows+'</tbody></table>':'')+'</details>';
 panel.querySelectorAll('[data-owner-period]').forEach(b=>b.onclick=()=>loadNetworkOwnerActivity(ownerNetworkRows.indexOf(owner),b.dataset.ownerPeriod))
}

function alphaToTao(v,netuid=selected){const s=(all||[]).find(x=>Number(x.netuid)===Number(netuid));return s&&Number.isFinite(Number(s.price))&&Number(v)?Number(v)*Number(s.price):null}function alphaTaoLabel(v,netuid=selected){const t=alphaToTao(v,netuid);return t===null?'':' · '+fmt(t,0)+' τ'}
function emissionAlphaMetric(row,key){
  const direct=chainVal(row,[key]);
  if(direct!==null){const n=Number(direct);return Number.isFinite(n)?n:null}
  const candidates=key==='daily_alpha'?['daily_rewards_alpha','daily_alpha_rao','daily_rewards_alpha_rao']:['emission','emission_alpha_rao','emission_rao'];
  for(const field of candidates){const raw=chainVal(row,[field]);if(raw===null)continue;const n=Number(raw);if(Number.isFinite(n))return field.endsWith('_rao')?n/1e9:n;}return null;
}
function classifyEmissionRole(row){
  const raw=String(row?.role||row?.type||row?.neuron_role||row?.account_role||'').toLowerCase();
  if(/^(staker|delegator|nominator|nominee)$/.test(raw))return 'staker';
  if(raw==='owner'||row?.is_owner===true||row?.owner===true)return 'owner';
  if(raw==='validator'||row?.is_validator===true||row?.validator_permit===true||row?.validator_permit===1)return 'validator';
  if(raw==='miner'||row?.is_miner===true||row?.is_miner===1||row?.is_validator===false||row?.is_validator===0||row?.validator_permit===false||row?.validator_permit===0)return 'miner';
  return 'unknown';
}
function renderEmissionMix(rows,meta){
  const labels={miner:'Miners',validator:'Validators',owner:'Owner',staker:'Stakers / délégateurs',unknown:'Rôle non classé'};
  const groups={miner:[],validator:[],owner:[],staker:[],unknown:[]};
  for(const row of rows||[]){
    const role=classifyEmissionRole(row);
    (labels[role]?groups[role]:groups.unknown).push(row);
  }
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
  const val=(v,n)=>n?fmt(v,0)+' α'+alphaTaoLabel(v):'—';
  const pct=(v)=>total.epochKnown&&total.epoch!==0?(v/total.epoch*100).toFixed(1)+'%':'—';
  const epochComplete=total.count>0&&total.epochKnown===total.count;
  const dailyComplete=total.count>0&&total.dailyKnown===total.count;
  const visibleRoles=['miner','validator','owner'];
  const pieRoles=visibleRoles.map(role=>({role,label:labels[role],value:metrics[role].epoch,share:total.epoch>0?metrics[role].epoch/total.epoch*100:null})).filter(x=>x.value>0);
  const pieColors={miner:'#35c994',validator:'#438ff0',owner:'#b18ae8',staker:'#e5ad52',unknown:'#8795a8'};
  let pieCursor=0;
  const pieStops=pieRoles.map(x=>{const start=pieCursor;pieCursor+=x.share||0;return pieColors[x.role]+' '+start.toFixed(2)+'% '+pieCursor.toFixed(2)+'%'}).join(',');
  const pieHtml=pieRoles.length&&total.epoch>0?'<div class="emission-visual-grid"><section class="emission-visual-card"><h4>Répartition Alpha par rôle · camembert</h4><div class="emission-pie-layout"><div class="emission-pie" style="background:conic-gradient('+pieStops+')" role="img" aria-label="Répartition Alpha des émissions connues par rôle"><div><strong>'+fmt(total.epoch,0)+'</strong><span>Alpha connus / epoch</span></div></div><div class="emission-pie-legend">'+pieRoles.map(x=>'<div><i style="background:'+pieColors[x.role]+'"></i><span>'+esc(x.label)+'</span><b>'+fmt(x.share,1)+'%</b></div>').join('')+'</div></div><div class="small">'+(epochComplete?'Couverture complète du metagraph.':'Vue partielle : parts calculées uniquement sur les émissions Alpha effectivement publiées.')+'</div></section></div>':'<div class="emission-visual-card"><h4>Répartition Alpha par rôle</h4><div class="notice">Graphique indisponible : aucune émission Alpha exploitable ou total nul. Les données manquantes ne sont pas assimilées à zéro.</div></div>';
  const roleTable='<div class="emission-role-table-wrap"><table class="emission-role-table"><thead><tr><th>Rôle</th><th>UID</th><th>Émission / epoch</th><th>Alpha / jour</th><th>Équiv. TAO / jour</th></tr></thead><tbody>'+visibleRoles.map(role=>{const label=labels[role],m=metrics[role],dayKnown=m.count>0&&m.dailyKnown===m.count,tao=dayKnown&&typeof alphaToTao==='function'?alphaToTao(m.daily,selected):null;return '<tr><td>'+esc(label)+'</td><td>'+fmt(m.count,0)+'</td><td>'+(m.epochKnown===m.count&&m.count?fmt(m.epoch,2)+' α':'—')+'</td><td>'+(dayKnown?fmt(m.daily,2)+' α':'—')+'</td><td>'+(tao===null?'—':(window.tzFormatTao?window.tzFormatTao(tao,2):fmt(tao,2)+' τ'))+'</td></tr>'}).join('')+'</tbody></table></div>';
  const visualStyle='<style>.emission-visual-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:14px 0}.emission-visual-card{min-width:0;padding:14px;border:1px solid var(--line,rgba(130,155,185,.2));border-radius:13px;background:var(--panel,rgba(15,28,44,.5))}.emission-visual-card h4{margin:0 0 14px;font-size:14px}.emission-pie-layout{display:flex;align-items:center;gap:16px;flex-wrap:wrap}.emission-pie{width:170px;height:170px;max-width:45vw;border-radius:50%;display:grid;place-items:center;flex:none}.emission-pie>div{width:58%;height:58%;border-radius:50%;background:var(--card,#101d2d);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}.emission-pie strong{font-size:15px}.emission-pie span{font-size:10px;color:var(--muted,#9eafc4)}.emission-pie-legend{flex:1;min-width:140px}.emission-pie-legend>div,.emission-role-bar>div:first-child{display:flex;align-items:center;gap:8px;justify-content:space-between;font-size:12px;margin:8px 0}.emission-pie-legend i{width:9px;height:9px;border-radius:50%;flex:none}.emission-pie-legend span{flex:1}.emission-role-bar>div:last-child{height:8px;border-radius:99px;background:rgba(130,155,185,.16);overflow:hidden}.emission-role-bar i{display:block;height:100%;border-radius:99px}.emission-role-table-wrap{max-width:100%;overflow-x:auto;margin:12px 0}.emission-role-table{width:100%;border-collapse:collapse;min-width:600px;font-size:12px}.emission-role-table th,.emission-role-table td{padding:10px 8px;text-align:right;border-bottom:1px solid var(--line,rgba(130,155,185,.16));white-space:nowrap}.emission-role-table th:first-child,.emission-role-table td:first-child{text-align:left}@media(max-width:700px){.emission-visual-grid{grid-template-columns:1fr}.emission-pie-layout{justify-content:center}.emission-pie{width:150px;height:150px}}</style>';
  const totalCard='<div class="emission-role-card total"><div class="emission-role-head"><b>Couverture metagraph</b><span>'+fmt(total.count)+' UID</span></div><div class="small">Émission Alpha connue : '+fmt(total.epochKnown,0)+' / '+fmt(total.count,0)+' UID · Alpha / jour connu : '+fmt(total.dailyKnown,0)+' / '+fmt(total.count,0)+' UID · '+total.positive+' UID avec émission positive · '+(meta&&meta.as_of_block?'Bloc '+esc(meta.as_of_block):'Bloc non publié')+' · '+(meta&&meta.as_of_time?esc(new Date(meta.as_of_time).toLocaleString('fr-FR')):'horodatage non publié')+'</div></div>';
  const snapshot={metrics,total,epochComplete,dailyComplete,asOfBlock:meta&&meta.as_of_block||null,asOfTime:meta&&meta.as_of_time||null};
  window.__tzEmissionRoleSnapshot=snapshot;
  const splitData=taoswapSubnetCache.get(Number(selected));
  if(splitData&&typeof renderTaoswapEmissionSplit==='function')renderTaoswapEmissionSplit({...splitData,_roleEmissionSnapshot:snapshot});
  const box=$('emissionmix');if(box)box.innerHTML=visualStyle+totalCard+pieHtml+roleTable+'<div class="small" style="grid-column:1/-1">Le camembert exprime la part de chaque rôle dans les émissions Alpha connues du snapshot metagraph. Cette mesure est distincte de la répartition économique en TAO / jour affichée plus haut. Les achats Gamma par d’autres subnets sont des flux d’achat distincts, pas une émission Alpha supplémentaire. Une donnée absente n’est jamais assimilée à zéro.</div>';
}

function renderEmissionMixSafely(rows,meta){
 const box=$('emissionmix');if(!box)return;
 try{renderEmissionMix(Array.isArray(rows)?rows:[],meta||{});}
 catch(error){
  console.error('TaoZoom emission role renderer failed',error);
  box.innerHTML='<div class="notice">Affichage des émissions Alpha indisponible : '+esc(error?.message||'erreur de calcul')+'. Les autres sections du subnet restent accessibles.</div>';
 }
}

function chainVal(o,keys){return pick(o,keys)}
function chainNum(o,keys,scale=1){const v=chainVal(o,keys);if(v===null)return null;const n=Number(v);return Number.isFinite(n)?n/scale:null}
function chainName(n){return chainVal(n,['name','identity_name','display_name','validator_name'])||chainVal(n?.identity||{},['name'])||'—'}
function chainStakeAlpha(n){const direct=chainVal(n,['alpha_stake','stake_weight_alpha','stake']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['stake_alpha_rao','stake_alpha','total_alpha_stake_rao','alpha_stake_rao','balance_alpha_rao','total_alpha_rao'],1e9)}
function chainStakeTao(n){const direct=chainVal(n,['root_stake','stake_weight_tao','stake_spot_tao','stake_tao','tao_stake','total_stake_tao']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['stake_spot_tao_rao','stake_tao_rao'],1e9)}
function chainEmission(n){const direct=chainVal(n,['emission_alpha','daily_alpha','emission']);if(direct!==null){const v=Number(direct);return Number.isFinite(v)?v:null}return chainNum(n,['emission_alpha_rao','emission_rao','daily_emission_rao','miner_emission_rao','miner_emission_alpha_rao'],1e9)}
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
  conv=conv?.conviction||conv?.data?.conviction||conv?.data||conv||{};
  const lockHealth=readSubnetHealth(selected).lock?.value||{};
  const metricNumber=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?Number(value):null;
  const totalLockedPct=metricNumber(lockHealth.total_locked_pct_supply)??metricNumber(conv.total_locked_pct_supply);
  const locked=alphaAmount(conv,['locked_alpha','total_locked','locked_alpha_rao','total_locked_alpha_rao','alpha_locked_rao','locked'])??metricNumber(lockHealth.total_locked_alpha);
  const unlocked=alphaAmount(conv,['unlocked_alpha','unlocked_alpha_rao','total_unlocked_alpha_rao','alpha_unlocked_rao','unlocked'])??(locked!==null&&metricNumber(conv.total_supply)!==null?Math.max(0,metricNumber(conv.total_supply)-locked):(locked!==null&&totalLockedPct!==null&&totalLockedPct>0&&totalLockedPct<=100?locked*(100-totalLockedPct)/totalLockedPct:null));
  const owner=alphaAmount(conv,['owner_conviction_alpha_rao','owner_conviction_rao','owner_conviction_alpha','owner_conviction'])??(conv.king_is_owner===true&&metricNumber(conv.king_conviction)!==null?metricNumber(conv.king_conviction)/1e9:null);
  const leaderDirect=deepNumber(conv,['leader_concentration','leader_concentration_pct','leader_share','leader_pct','leader_conviction_percent','leader_conviction_pct']);
  const leaderAlpha=alphaAmount(conv,['leader_conviction_alpha','leader_conviction_alpha_rao','leader_alpha','leader_alpha_rao']);
  const totalConvictionAlpha=alphaAmount(conv,['total_conviction_alpha','total_conviction_alpha_rao','total_alpha']);
  const leader=leaderDirect!==null?leaderDirect:(leaderAlpha!==null&&totalConvictionAlpha>0?leaderAlpha/totalConvictionAlpha*100:null);
  const lockAuto=typeof lockHealth.owner_cut_auto_lock_enabled==='boolean'?(lockHealth.owner_cut_auto_lock_enabled?'Activé':'Désactivé'):'Non vérifié';
  const lockMode=typeof lockHealth.owner_lock_decaying==='boolean'?(lockHealth.owner_lock_decaying?'Décroissant · sortie':'Perpétuel'):'Non vérifié';
  const ownerKey=chainVal(econ?.owner||{},['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);
  const ownerHolder=(Array.isArray(econ?.holders)?econ.holders:[]).find(row=>ownerKey&&String(holderAddress(row)).toLowerCase()===String(ownerKey).toLowerCase())||null;
  const ownerLock=ownerLockSnapshot(selected,conv);
  const ownerLocked=ownerLock.verified?ownerLock.locked:null;
  const ownerTotal=ownerLock.verified?ownerLock.total:null;
  const lockAmount=ownerLocked!==null?fmt(ownerLocked,0)+' α':'—';
  const ownerAmount=ownerTotal!==null?fmt(ownerTotal,0)+' α':'—';
  const ownerAlphaTaoPrice=Number((all||[]).find(row=>Number(row.netuid)===Number(selected))?.price);
  const ownerTotalTao=ownerTotal!==null&&Number.isFinite(ownerAlphaTaoPrice)&&ownerAlphaTaoPrice>0?ownerTotal*ownerAlphaTaoPrice:null;
  const ownerAmountWithTao=ownerAmount+(ownerTotalTao!==null?' · '+fmt(ownerTotalTao,3)+' τ':' · TAO indisponible');
  const ownerLockPct=ownerLock.verified&&ownerLock.ratio!==null?fmt(ownerLock.ratio,2)+' %':'Non vérifié';
  const ownerUnlocked=ownerTotal!==null&&ownerLocked!==null&&ownerTotal>=ownerLocked?ownerTotal-ownerLocked:null;
  const kingIsOwner=conv.king_is_owner===true?'Oui':conv.king_is_owner===false?'Non':'Non vérifié';
  const kingLocked=alphaAmount(conv,['king_locked']);
  const kingPerpetual=alphaAmount(conv,['king_locked_perpetual']);
  const kingDecaying=alphaAmount(conv,['king_locked_decaying']);
  const totalPerpetual=alphaAmount(conv,['total_locked_perpetual']);
  const totalDecaying=alphaAmount(conv,['total_locked_decaying']);
  const totalConviction=alphaAmount(conv,['total_conviction_alpha'])??(metricNumber(conv.total_conviction)!==null?metricNumber(conv.total_conviction)/1e9:null);
  const kingConviction=metricNumber(conv.king_conviction)!==null?metricNumber(conv.king_conviction)/1e9:null;
  const kingConvictionPct=metricNumber(conv.owner_conviction_pct);
  const kingSupplyPct=metricNumber(conv.owner_conviction_pct_supply);
  const kingLockedSupplyPct=metricNumber(conv.king_locked_pct_supply);
  const holdersCount=metricNumber(conv.holder_count);
  const contested=conv.is_contested===true?'Oui':conv.is_contested===false?'Non':'Non vérifié';
  const thresholdPct=metricNumber(conv.threshold_used_pct);
  const thresholdAlpha=alphaAmount(conv,['threshold_alpha']);
  const eligibleAlpha=alphaAmount(conv,['eligible_alpha']);
  const ownerImpactPool=(pools||[]).find(row=>normPool(row)===Number(selected))||{};
  const lockedSellImpact=ownerLocked!==null?ownerSellImpactPercent(ownerImpactPool,ownerLocked):null;
  const unlockedSellImpact=ownerUnlocked!==null?ownerSellImpactPercent(ownerImpactPool,ownerUnlocked):null;
  const impactLabel=value=>value===null?'—':fmt(value,2)+'%';
  const subnetRow=(all||[]).find(row=>Number(row.netuid)===Number(selected))?.raw||{};
  const subnetPrice=Number(pick(subnetRow,['price_tao','price','price_in_tao']));
  const publishedSupply=Number(pick(subnetRow,['total_supply','alpha_total_supply','total_alpha_supply']));
  const subnetFdv=Number(pick(subnetRow,['fully_diluted_value_tao','fdv_tao','fdv']));
  const subnetSupply=Number.isFinite(publishedSupply)&&publishedSupply>0?publishedSupply:(subnetPrice>0&&subnetFdv>0?subnetFdv/subnetPrice:null);
  const ownerSupplyShare=metricNumber(readSubnetHealth(selected).owner?.value?.owner_pct);
  const convictionAsOf=conv.as_of_time||conv.updated_at||conv.timestamp||null;
  const items=[
    ['Alpha verrouillées · subnet entier',locked===null?'—':fmt(locked,0)+' α'],
    ['Dont verrouillage perpétuel · subnet',totalPerpetual===null?'—':fmt(totalPerpetual,0)+' α'],
    ['Dont verrouillage décroissant · subnet',totalDecaying===null?'—':fmt(totalDecaying,0)+' α'],
    ['Part de la supply totale verrouillée',totalLockedPct===null?'—':fmt(totalLockedPct,2)+' %'],
    ['Alpha non verrouillées · subnet',unlocked===null?'—':fmt(unlocked,0)+' α'],
    ['Conviction totale · tous les participants',totalConviction===null?'—':fmt(totalConviction,0)+' α'],
    ['Conviction du King · hotkey dominante',kingConviction===null?'—':fmt(kingConviction,0)+' α'],
    ['Part du King dans la conviction totale',kingConvictionPct===null?'—':fmt(kingConvictionPct,2)+' %'],
    ['Conviction du King rapportée à la supply',kingSupplyPct===null?'—':fmt(kingSupplyPct,3)+' %'],
    ['Alpha verrouillées par le King',kingLocked===null?'—':fmt(kingLocked,0)+' α'],
    ['King : propriétaire actuel du subnet',kingIsOwner],
    ['Hotkeys avec verrouillage de conviction',holdersCount===null?'—':fmt(holdersCount,0)],
    ['Concurrence entre plusieurs détenteurs',contested],
    ['Seuil de transfert de propriété atteint',thresholdPct===null?'—':fmt(thresholdPct,1)+' %'],
    ['Seuil de propriété · Alpha',thresholdAlpha===null?'—':fmt(thresholdAlpha,0)+' α'],
    ['Alpha éligibles au calcul du seuil',eligibleAlpha===null?'—':fmt(eligibleAlpha,0)+' α'],
    ['Alpha verrouillées · coldkey owner',lockAmount],
    ['Part du solde Alpha owner verrouillée',ownerLockPct],
    ['Solde Alpha total du coldkey owner',ownerAmountWithTao],
    ['Alpha non verrouillées · coldkey owner',ownerUnlocked===null?'—':fmt(ownerUnlocked,0)+' α'],
    ['Part de la supply détenue par l’owner',ownerSupplyShare===null?'—':fmt(ownerSupplyShare,3)+' %'],
    ['Alpha perpétuelles · King',kingPerpetual===null?'—':fmt(kingPerpetual,0)+' α'],
    ['Alpha décroissantes · King',kingDecaying===null?'—':fmt(kingDecaying,0)+' α'],
    ['Impact prix si vente des tokens verrouillés owner',impactLabel(lockedSellImpact)],
    ['Impact prix si vente des tokens non verrouillés owner',impactLabel(unlockedSellImpact)],
    ['Auto-lock du coldkey owner',lockAuto],
    ['Mode de verrouillage du coldkey owner',lockMode]
  ];

  let convictionChart='';
  // La répartition demandée concerne exclusivement les tokens du coldkey owner.
  // Ne jamais réutiliser les agrégats locked/unlocked du subnet entier.
  const ownerChartLocked=ownerLocked!==null&&ownerLocked>=0?ownerLocked:null;
  const ownerChartUnlocked=ownerTotal!==null&&ownerLocked!==null&&ownerTotal>=ownerLocked?ownerTotal-ownerLocked:null;
  const ownerChartBase=ownerChartLocked!==null&&ownerChartUnlocked!==null?ownerChartLocked+ownerChartUnlocked:null;
  if(ownerChartBase!==null&&ownerChartBase>0){
    const ratio=ownerChartLocked/ownerChartBase,available=ownerChartUnlocked,circ=2*Math.PI*42;
    const lockedLength=circ*ratio,availableLength=circ-lockedLength;
    const lockedTao=Number.isFinite(ownerAlphaTaoPrice)&&ownerAlphaTaoPrice>0?ownerChartLocked*ownerAlphaTaoPrice:null;
    const availableTao=Number.isFinite(ownerAlphaTaoPrice)&&ownerAlphaTaoPrice>0?available*ownerAlphaTaoPrice:null;
    const taoValue=v=>v===null?'TAO indisponible':fmt(v,3)+' τ';
    const lockedAlphaLabel=fmt(ownerChartLocked,0)+' α';
    const availableAlphaLabel=fmt(available,0)+' α';
    const totalAlphaLabel=fmt(Math.round(ownerChartLocked)+Math.round(available),0)+' α';
    const lockedPercentLabel=fmt(ratio*100,2)+'%';
    const availablePercentLabel=fmt((1-ratio)*100,2)+'%';
    const lockedTaoLabel=taoValue(lockedTao),availableTaoLabel=taoValue(availableTao);
    const totalTaoLabel=taoValue((lockedTao===null||availableTao===null)?null:Math.round(lockedTao*1000)/1000+Math.round(availableTao*1000)/1000);
    convictionChart='<section class="owner-conviction-chart" aria-label="Répartition des Alpha du coldkey owner uniquement">'+
      '<div class="owner-conviction-chart-head"><strong>Répartition des tokens du propriétaire</strong><span>SN'+esc(String(selected))+'</span></div>'+
      '<div class="owner-conviction-total-tao"><span>Total Alpha détenues par l’owner</span><strong>'+totalAlphaLabel+' · '+totalTaoLabel+'</strong><small>Solde owner vérifié dans les données de verrouillage</small></div>'+
      '<div class="owner-conviction-chart-body"><div class="owner-conviction-donut"><svg viewBox="0 0 112 112" role="img" aria-label="Owner : Alpha verrouillées '+lockedAlphaLabel+' ('+lockedPercentLabel+') ; Alpha non verrouillées '+availableAlphaLabel+' ('+availablePercentLabel+')"><circle class="owner-conviction-track" cx="56" cy="56" r="42"></circle>'+
      '<circle class="owner-conviction-locked" cx="56" cy="56" r="42" stroke-dasharray="'+lockedLength.toFixed(2)+' '+(circ-lockedLength).toFixed(2)+'"></circle>'+
      '<circle class="owner-conviction-available" cx="56" cy="56" r="42" stroke-dasharray="'+availableLength.toFixed(2)+' '+(circ-availableLength).toFixed(2)+'" stroke-dashoffset="'+(-lockedLength).toFixed(2)+'"></circle>'+
      '<text x="56" y="52" class="owner-conviction-center-value">'+totalAlphaLabel+'</text><text x="56" y="67" class="owner-conviction-center-label">OWNER</text></svg></div>'+
      '<div class="owner-conviction-legend"><div><i class="locked"></i><span>Alpha verrouillées · owner</span><strong>'+lockedAlphaLabel+' · '+lockedTaoLabel+' · '+lockedPercentLabel+'</strong></div>'+
      '<div><i class="available"></i><span>Alpha non verrouillées · owner</span><strong>'+availableAlphaLabel+' · '+availableTaoLabel+' · '+availablePercentLabel+'</strong></div></div>'+
      '<div class="owner-conviction-table-wrap"><table class="owner-conviction-table"><thead><tr><th>Répartition owner</th><th>Alpha</th><th>TAO</th><th>Part</th></tr></thead><tbody>'+
      '<tr><td>Verrouillées</td><td>'+lockedAlphaLabel+'</td><td>'+lockedTaoLabel+'</td><td>'+lockedPercentLabel+'</td></tr>'+
      '<tr><td>Non verrouillées</td><td>'+availableAlphaLabel+'</td><td>'+availableTaoLabel+'</td><td>'+availablePercentLabel+'</td></tr>'+
      '<tr><th>Total owner</th><th>'+totalAlphaLabel+'</th><th>'+totalTaoLabel+'</th><th>100%</th></tr>'+
      '</tbody></table><small>Camembert et tableau portent exclusivement sur les tokens du coldkey owner, hors autres participants du subnet.</small></div></div>'+
      '</section>';
  }else if(locked!==null&&unlocked!==null&&locked>=0&&unlocked>=0&&locked+unlocked>0){
    const total=locked+unlocked,ratio=locked/total,circ=2*Math.PI*42,lockedLength=circ*ratio,unlockedLength=circ-lockedLength;
    convictionChart='<section class="owner-conviction-chart" aria-label="Répartition globale des Alpha verrouillées et déverrouillées du subnet"><div class="owner-conviction-chart-head"><strong>Répartition globale du capital verrouillé</strong><span>SN'+esc(String(selected))+'</span></div><div class="owner-conviction-chart-body"><div class="owner-conviction-donut"><svg viewBox="0 0 112 112" role="img" aria-label="Subnet : '+fmt(locked,0)+' Alpha verrouillées et '+fmt(unlocked,0)+' Alpha déverrouillées"><circle class="owner-conviction-track" cx="56" cy="56" r="42"></circle><circle class="owner-conviction-locked" cx="56" cy="56" r="42" stroke-dasharray="'+lockedLength.toFixed(2)+' '+(circ-lockedLength).toFixed(2)+'"></circle><circle class="owner-conviction-available" cx="56" cy="56" r="42" stroke-dasharray="'+unlockedLength.toFixed(2)+' '+(circ-unlockedLength).toFixed(2)+'" stroke-dashoffset="'+(-lockedLength).toFixed(2)+'"></circle><text x="56" y="52" class="owner-conviction-center-value">'+fmt(total,0)+' α</text><text x="56" y="67" class="owner-conviction-center-label">SUBNET</text></svg></div><div class="owner-conviction-legend"><div><i class="locked"></i><span>Alpha verrouillées · subnet</span><strong>'+fmt(locked,0)+' α · '+fmt(ratio*100,2)+'%</strong></div><div><i class="available"></i><span>Alpha déverrouillées · subnet</span><strong>'+fmt(unlocked,0)+' α · '+fmt(100-ratio*100,2)+'%</strong></div></div></div><small>Source : conviction TaoSwap. Ce camembert porte sur le subnet entier, pas uniquement sur le coldkey owner.</small></section>';
  }else{
    convictionChart='<section class="owner-conviction-chart"><strong>Répartition des tokens</strong><div class="notice">Le graphique attend les soldes verrouillés et déverrouillés vérifiés. Aucune valeur n’est estimée.</div></section>';
  }
  $('convictionstats').innerHTML=convictionChart+'<div class="sectionhead"><h3>Indicateurs détaillés · subnet, King et owner</h3></div>'+items.map(([k,v])=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+v+'</strong></div>').join('');
}
function ownerTradeCards(trades,ownerKey){
  // Le registre canonique /api/owner-events est prioritaire. Ne jamais laisser le flux trades TaoSwap (partiel) écraser son affichage.
  if(Number(window.__tzOwnerLedgerLoadedFor)===Number(selected)||document.getElementById('tz-owner-flow-chart-wrap')||document.querySelector('#ownerbubbles .owner-flow-stats'))return;
  const own=(trades||[]).filter(t=>{const w=chainVal(t,['wallet','coldkey','source_coldkey','actor_coldkey']);return ownerKey&&w&&String(w).toLowerCase()===String(ownerKey).toLowerCase()&&t.success!==false});
  const rows=own.slice(0,8);
  if(!rows.length){$('ownerbubbles').innerHTML='<div class="bubble-empty">Aucun achat ou vente de l’owner identifié dans les derniers événements indexés. Cela ne signifie pas qu’il n’a effectué aucun mouvement.</div>';return}
  $('ownerbubbles').innerHTML='<div class="owner-bubbles">'+rows.map(t=>{
    const dir=String(chainVal(t,['side','direction','type','action','operation'])||'').toLowerCase();
    const isBuy=['buy','stake','stakeadded','add'].some(x=>dir.includes(x)),isSell=['sell','unstake','stakeremoved','remove'].some(x=>dir.includes(x));
    const cls=isBuy?'buy':isSell?'sell':'',label=isBuy?'ACHAT OWNER':isSell?'VENTE OWNER':'TRANSFERT OWNER';
    const amount=chainNum(t,['tao_rao'],1e9)??chainNum(t,['amount_tao','tao_amount'],1)??chainNum(t,['amount_rao','amount'],1e9);
    const stamp=chainVal(t,['timestamp','created_at','time'])||'Date non fournie';
    const block=chainVal(t,['block_number','block']),tx=chainVal(t,['extrinsic_id','extrinsic_hash','event_id']);
    return '<div class="owner-bubble '+cls+'"><div class="bubble-type">'+label+'</div><strong>'+(amount===null?'Montant indisponible':fmt(amount,0)+' τ')+'</strong><div class="bubble-meta">'+esc(stamp)+'<br>Bloc '+esc(block??'—')+(tx?'<br>'+esc(String(tx).slice(0,24)):'')+'</div></div>';
  }).join('')+'</div>';
}
function chainRatio(n,keys){const v=chainNum(n,keys);return v===null?null:v*100}
function holderAlphaBalance(n){
 const keys=['alpha_raw_tao','balance','total_alpha','total_alpha_balance','balance_alpha_rao','alpha_balance_rao','amount_alpha_rao','stake_alpha_rao','total_alpha_rao'];
 for(const key of keys){
  const raw=chainVal(n,[key]);if(raw===null||raw==='')continue;
  const value=Number(raw);if(!Number.isFinite(value))return null;
  // TaoMarketCap publishes total_alpha in Rao (1e9 Rao = 1 Alpha).
  return key.endsWith('_rao')||key==='total_alpha'||key==='total_alpha_balance'?value/1e9:value;
 }
 return null;
}
function holderConcentration(rows,owner){
 const ranked=rows.map(n=>({n,b:holderAlphaBalance(n),cold:chainVal(n,['coldkey','owner_coldkey','cold_key','address','account'])})).filter(x=>x.b!==null&&x.b>=0).sort((a,b)=>b.b-a.b);
 const total=ranked.reduce((s,x)=>s+x.b,0);
 const ownerKey=chainVal(owner,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);
 const ownerIndex=ownerKey?ranked.findIndex(x=>x.cold&&String(x.cold).toLowerCase()===String(ownerKey).toLowerCase()):-1;
 const alphaPrice=Number((all||[]).find(s=>Number(s.netuid)===Number(selected))?.price),toTao=v=>Number.isFinite(alphaPrice)&&alphaPrice>0?fmt(v*alphaPrice,0)+' τ':'TAO indisponible';const shares=[5,10,20].map(n=>{const sum=ranked.slice(0,n).reduce((s,x)=>s+x.b,0);return ['Top '+n,total>0?fmt(sum/total*100,2)+'%':'—',fmt(sum,0)+' α · '+toTao(sum)]});
 return '<div class="holder-concentration"><div class="sectionhead"><h3>Concentration des détenteurs</h3><span class="tag">Échantillon public · max. 30</span></div><div class="holder-concentration-grid">'+shares.map(([k,p,v])=>'<div class="detail"><span class="klabel">'+k+' dans les détenteurs chargés</span><strong>'+p+'</strong><div class="small">'+v+'</div></div>').join('')+'</div><div class="holder-concentration-foot">Base de calcul : '+ranked.length+' détenteur(s) avec solde Alpha exploitable, total '+fmt(total,0)+' α · '+toTao(total)+'. Ces pourcentages décrivent uniquement l’échantillon retourné, pas toute l’offre Alpha.</div><div class="holder-owner-position"><span class="klabel">Position de l’owner dans cet échantillon</span><strong>'+(ownerKey?(ownerIndex>=0?'Rang '+(ownerIndex+1)+' · '+fmt(ranked[ownerIndex].b,0)+' α · '+toTao(ranked[ownerIndex].b):'Non présent dans les '+ranked.length+' détenteurs chargés'):'Coldkey owner non publiée')+'</strong></div></div>';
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
  const cols=holders?['Rang','Détenteur / coldkey','Solde Alpha','Valeur spot TAO','Type de compte','Bloc']:validators?['Rang','Validator / identité','Stake Alpha','Équiv. TAO','Nominators','APY 30j','Permit','Hotkey']:['UID','Mineur / identité','Stake α','Stake TAO','Émission epoch','Alpha / jour','TAO / jour','Incentive','Actif','Adresse hotkey complète','Adresse coldkey complète'];
  const body=rows.slice().sort((a,b)=>holders?(holderAlphaBalance(b)??-1)-(holderAlphaBalance(a)??-1):(chainStakeTao(b)??chainStakeAlpha(b)??-1)-(chainStakeTao(a)??chainStakeAlpha(a)??-1)).slice(0,30).map((n,i)=>{
    const hot=chainVal(n,['hotkey','hot_key','validator_hotkey']),cold=chainVal(n,['coldkey','owner_coldkey','cold_key','address','account']);
    const uid=chainVal(n,['uid','netuid'])??'—',name=chainName(n);
    const sa=chainStakeAlpha(n),st=chainStakeTao(n),em=chainEmission(n);
    const inc=chainRatio(n,['incentive_ratio','incentive','incentive_ratio_percent']);
    const div=chainRatio(n,['dividends_ratio','dividends','dividends_ratio_percent']);
    const trust=chainRatio(n,['validator_trust_ratio','validator_trust','trust']);
    const status=String(chainVal(n,['status'])||'').toUpperCase(),active=chainVal(n,['active','is_active'])??(status==='ACTIVE'?true:status==='IMMUNE'?false:null);
    if(holders){const bal=holderAlphaBalance(n),spot=bal===null?null:alphaToTao(bal),kind=chainVal(n,['account_label','account_kind','type'])||'—',block=chainVal(n,['block_number','as_of_block']);return '<tr><td>'+(i+1)+'</td><td class="addr" title="'+esc(cold||hot||'')+'">'+esc(name!=='—'?name:shortAddr(cold||hot))+'</td><td>'+(bal===null?'—':fmt(bal,0)+' α')+'</td><td>'+(spot===null?'—':fmt(spot,0)+' τ')+'</td><td>'+esc(kind)+'</td><td>'+esc(block??'—')+'</td></tr>'}
    const identityUrl=chainVal(n,['url','identity_url']);const displayName=identityUrl?'<a href="'+esc(identityUrl)+'" target="_blank" rel="noopener">'+esc(name)+'</a>':esc(name);const spotAlpha=sa===null?null:alphaToTao(sa),nominators=chainVal(n,['nominator_count']),apy=chainVal(n,['apy_30d','apy_30d_percent','apy_percent']),permit=chainVal(n,['validator_permit','is_validator']);return '<tr><td>'+esc(validators?(chainVal(n,['subnet_stake_rank'])??i+1):uid)+'</td><td>'+displayName+'</td><td>'+(sa===null?'—':fmt(sa,0)+' α')+'</td><td>'+(validators?(spotAlpha===null?'—':fmt(spotAlpha,0)+' τ'):(st===null?'—':fmt(st,0)+' τ'))+'</td>'+
      (validators?'<td>'+(nominators===null?'—':fmt(nominators,0))+'</td><td>'+(apy===null?'—':fmt(apy,2)+'%')+'</td><td>'+(permit===null?(active===null?'—':active?'Oui':'Non'):permit?'Oui':'Non')+'</td><td class="addr" title="'+esc(hot||'')+'">'+esc(shortAddr(hot))+'</td>':
      '<td>'+(em===null?'—':fmt(em,0)+' α')+'</td><td>'+(emissionAlphaMetric(n,'daily_alpha')===null?'—':fmt(emissionAlphaMetric(n,'daily_alpha'),0)+' α')+'</td><td>'+(emissionAlphaMetric(n,'daily_alpha')===null||alphaToTao(emissionAlphaMetric(n,'daily_alpha'),selected)===null?'—':fmt(alphaToTao(emissionAlphaMetric(n,'daily_alpha'),selected),0)+' τ')+'</td><td>'+(inc===null?'—':fmt(inc,3)+'%')+'</td><td>'+(active===null?'—':active?'Oui':'Non')+'</td><td class="addr" title="'+esc(hot||'')+'">'+esc(hot||'—')+'</td><td class="addr tz-mv-fulladdr" title="'+esc(cold||'Adresse coldkey non publiée')+'"><code>'+esc(cold||'—')+'</code></td>')+'</tr>';
  }).join('');
  return '<div class="small">Top '+Math.min(rows.length,30)+' / '+rows.length+' lignes, triées par stake disponible. Stake Alpha et valeur spot en TAO sont séparés.</div><div class="chain-table-wrap"><table class="chain-table"><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
}

function renderMinerValidatorInsights(id,miners,validators){
 const box=$('tz-miner-validator-insights');if(!box)return;
 const validNum=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));
 const daily=n=>{const v=emissionAlphaMetric(n,'daily_alpha');return validNum(v)?Number(v):null};
 const epoch=n=>{const v=chainEmission(n);return validNum(v)?Number(v):null};
 const med=values=>{const a=values.filter(validNum).map(Number).sort((x,y)=>x-y);if(!a.length)return null;const m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2};
 const minerDaily=miners.map(daily).filter(validNum),validatorDaily=validators.map(daily).filter(validNum);
 // Source canonique commune aux onglets « Émission » et « Mineurs & validateurs ».
 // Si le relevé quotidien n'est pas complet pour tous les UID, ne pas recalculer
 // un total partiel avec un dénominateur différent : afficher les parts comme indisponibles.
 const sharedRoleSnapshot=window.__tzEmissionRoleSnapshot||null;
 const sharedDailyComplete=!!(sharedRoleSnapshot&&sharedRoleSnapshot.dailyComplete&&sharedRoleSnapshot.total&&sharedRoleSnapshot.total.count>0&&sharedRoleSnapshot.total.dailyKnown===sharedRoleSnapshot.total.count);
 const sharedDaily=role=>sharedDailyComplete?Number(sharedRoleSnapshot.metrics?.[role]?.daily):null;
 const minerTotal=sharedDailyComplete?sharedDaily('miner'):null;
 const validatorTotal=sharedDailyComplete?sharedDaily('validator'):null;
 const totalMeasured=sharedDailyComplete?Number(sharedRoleSnapshot.total.daily):null;
 const epochValues=miners.map(epoch).filter(validNum),rewarded=epochValues.filter(v=>v>0).length;
 const activeValues=miners.map(n=>{const v=chainVal(n,['active','is_active']);if(v!==null)return v;const status=String(chainVal(n,['status'])||'').toUpperCase();return status==='ACTIVE'?true:status==='IMMUNE'?false:null}).filter(v=>v===true||v===false||v===1||v===0);
 const active=activeValues.filter(v=>v===true||v===1).length;
 const vStake=validators.map(n=>chainStakeAlpha(n)).filter(validNum),totalVStake=vStake.reduce((a,b)=>a+b,0);
 const shareTop=(values,count)=>{const total=values.reduce((a,b)=>a+b,0);return total>0?values.slice().sort((a,b)=>b-a).slice(0,count).reduce((a,b)=>a+b,0)/total*100:null};
 const minerShares=[5,10,20].map(n=>shareTop(minerDaily.filter(v=>v>0),n));
 const validatorShares=[5,10,20].map(n=>shareTop(vStake.filter(v=>v>0),n));
 const minerMedian=med(minerDaily),minerAverage=minerDaily.length?minerTotal/minerDaily.length:null;
 const minerMax=minerDaily.length?Math.max(...minerDaily):null;
 const topShare=count=>shareTop(vStake.filter(v=>v>0),count);
 const nominators=validators.map(n=>{const v=chainVal(n,['nominator_count']);return validNum(v)?Number(v):null}).filter(validNum);
 const avgNominators=nominators.length?nominators.reduce((a,b)=>a+b,0)/nominators.length:null;
 const minerTao=minerTotal!==null?alphaToTao(minerTotal,id):null,validatorTao=validatorTotal!==null?alphaToTao(validatorTotal,id):null;
 const fmtTao=v=>v===null?'—':(window.tzFormatTao?window.tzFormatTao(v,2):fmt(v,2)+' τ');
 const cards=[
  ['Mineurs recensés',fmt(miners.length,0),'Entrées classées mineurs dans le metagraph'],
  ['Mineurs actifs',activeValues.length?fmt(active,0)+' / '+fmt(activeValues.length,0):'Non publié','Statut actif explicitement fourni'],
  ['Mineurs rémunérés',epochValues.length?fmt(rewarded,0)+' / '+fmt(epochValues.length,0):'Non publié','Incentive positif au dernier epoch'],
  ['Émission mineurs / jour',minerDaily.length?fmt(minerTotal,2)+' α':'Non publiée',fmtTao(minerTao)+' au prix spot'],
  ['Validateurs',fmt(validators.length,0),'Permit ou rôle validateur publié'],
  ['Stake validateurs',vStake.length?fmt(totalVStake,2)+' α':'Non publié',vStake.length?fmtTao(alphaToTao(totalVStake,id))+' au prix spot':'Stake Alpha non publié']
 ];
 const cardHtml=cards.map(([k,v,n])=>'<div class="tz-mv-kpi"><span>'+esc(k)+'</span><strong>'+esc(v)+'</strong><small>'+esc(n)+'</small></div>').join('');
 const minerTop=miners.filter(n=>validNum(daily(n))).sort((a,b)=>daily(b)-daily(a)).slice(0,10);
 const validatorTop=validators.filter(n=>validNum(daily(n))||validNum(chainStakeAlpha(n))).sort((a,b)=>(daily(b)??-1)-(daily(a)??-1)||((chainStakeAlpha(b)??-1)-(chainStakeAlpha(a)??-1))).slice(0,10);
 const shareMiner=totalMeasured>0&&minerTotal!==null?minerTotal/totalMeasured*100:null,shareValidator=totalMeasured>0&&validatorTotal!==null?validatorTotal/totalMeasured*100:null;
 const sharedOtherRoles=['owner'].map(role=>({role,label:'Owner',value:sharedDaily(role),tao:sharedDaily(role)!==null?alphaToTao(sharedDaily(role),id):null}));
 const bar=(label,value,total,tao)=>{const pct=total>0?value/total*100:0;return '<div class="tz-mv-role"><div><b>'+label+'</b><strong>'+(validNum(value)?fmt(value,2)+' α / j':'—')+'</strong></div><div class="tz-mv-track"><i style="width:'+Math.max(0,Math.min(100,pct)).toFixed(2)+'%"></i></div><small>'+(total>0?fmt(pct,1)+' % des émissions quotidiennes mesurées':'Part indisponible')+' · '+fmtTao(tao)+'</small></div>'};
 const pctText=v=>v===null?'—':fmt(v,1)+' %';
 const concentrationRows=(title,values,labels,accent)=>'<section class="tz-mv-analysis '+accent+'"><h4>'+title+'</h4>'+labels.map((label,i)=>'<div class="tz-mv-analysis-row"><span>'+label+'</span><strong>'+pctText(values[i])+'</strong></div>').join('')+'<div class="tz-mv-analysis-row total"><span>Reste des '+(title.includes('mineurs')?'mineurs':'validateurs')+'</span><strong>'+(values[2]===null?'—':pctText(Math.max(0,100-values[2])))+'</strong></div></section>';
 const minerTop5=minerShares[0],validatorTop5=validatorShares[0];
 const ratio=minerMedian!==null&&minerMedian>0&&minerMax!==null?minerMax/minerMedian:null;
 const dispersionRows=[
  ['Émission moyenne / mineur',minerAverage===null?'—':fmt(minerAverage,3)+' α / j'],
  ['Émission médiane / mineur',minerMedian===null?'—':fmt(minerMedian,3)+' α / j'],
  ['Émission du premier mineur',minerMax===null?'—':fmt(minerMax,3)+' α / j'],
  ['Écart premier / médiane',ratio===null?'—':'× '+fmt(ratio,1)],
  ['Mineurs avec émission mesurée',fmt(minerDaily.filter(v=>v>0).length,0)+' / '+fmt(minerDaily.length,0)]
 ];
 const analysisHtml='<div class="sectionhead"><h3>Efficacité & concentration des émissions</h3><span class="tag">Données mesurées uniquement</span></div><div class="tz-mv-analysis-grid">'+
 concentrationRows('Concentration des émissions · mineurs',minerShares,['Top 5 mineurs','Top 10 mineurs','Top 20 mineurs'],'miners')+
 concentrationRows('Concentration du stake · validateurs',validatorShares,['Top 5 validateurs','Top 10 validateurs','Top 20 validateurs'],'validators')+
 '<section class="tz-mv-analysis dispersion"><h4>Dispersion · émissions des mineurs</h4>'+dispersionRows.map(([label,value])=>'<div class="tz-mv-analysis-row"><span>'+label+'</span><strong>'+value+'</strong></div>').join('')+'</section></div>';
 box.innerHTML='<style>'+
 '#tz-miner-validator-insights{color:var(--text,#e8eef8)}.tz-mv-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:12px 0}.tz-mv-kpi,.tz-mv-panel,.tz-mv-analysis{background:linear-gradient(145deg,rgba(17,29,44,.96),rgba(8,16,27,.96));border:1px solid rgba(123,158,195,.17);border-radius:14px;padding:14px;min-width:0}.tz-mv-kpi span{display:block;color:var(--muted,#9eafc4);font-size:12px}.tz-mv-kpi strong{display:block;font-size:21px;margin:7px 0 4px;overflow-wrap:anywhere}.tz-mv-kpi small,.tz-mv-role small{display:block;color:var(--muted,#9eafc4);font-size:11px;line-height:1.45}.tz-mv-grid{display:grid;grid-template-columns:1fr;gap:12px;margin:12px 0}.tz-mv-panel h4,.tz-mv-analysis h4{font-size:14px;margin:0 0 14px}.tz-mv-role{margin:12px 0}.tz-mv-role>div:first-child{display:flex;justify-content:space-between;gap:10px;font-size:13px}.tz-mv-role strong{font-variant-numeric:tabular-nums}.tz-mv-track{height:9px;background:rgba(120,145,170,.15);border-radius:99px;overflow:hidden;margin:8px 0 5px}.tz-mv-track i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#2388f5,#27d889)}.tz-mv-role:nth-child(2) .tz-mv-track i{background:linear-gradient(90deg,#16c784,#54e3a1)}.tz-mv-analysis-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:12px 0}.tz-mv-analysis{padding:14px}.tz-mv-analysis.miners{border-color:rgba(39,216,137,.42)}.tz-mv-analysis.validators{border-color:rgba(35,136,245,.48)}.tz-mv-analysis.dispersion{border-color:rgba(155,116,230,.42)}.tz-mv-analysis.miners h4{color:#39d99a}.tz-mv-analysis.validators h4{color:#55aaff}.tz-mv-analysis.dispersion h4{color:#b69aff}.tz-mv-analysis-row{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;padding:8px 0;border-bottom:1px solid rgba(123,158,195,.12);font-size:12px}.tz-mv-analysis-row:last-child{border-bottom:0}.tz-mv-analysis-row span{color:var(--muted,#9eafc4)}.tz-mv-analysis-row strong{font-variant-numeric:tabular-nums;text-align:right}.tz-mv-analysis-row.total{margin-top:5px;border-top:1px solid rgba(123,158,195,.25);font-weight:600}.tz-mv-tablegrid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}.tz-mv-tablegrid>div{min-width:0}.tz-mv-fulladdr{min-width:250px;max-width:320px;white-space:normal;overflow-wrap:anywhere}.tz-mv-fulladdr code{font-size:10px;line-height:1.45;white-space:normal;overflow-wrap:anywhere;color:var(--text,#e8eef8)}.tz-mv-tablegrid .sectionhead{margin-top:4px!important}@media(max-width:850px){.tz-mv-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.tz-mv-analysis-grid,.tz-mv-tablegrid{grid-template-columns:1fr}}@media(max-width:480px){.tz-mv-kpi,.tz-mv-panel,.tz-mv-analysis{padding:11px}.tz-mv-kpi strong{font-size:18px}.tz-mv-analysis-row{font-size:11px}}'+
 '</style>'+
 '<div class="sectionhead"><h3>Mineurs & validateurs · Vue d’ensemble</h3><span class="tag">Metagraph · instantané on-chain</span></div>'+
 '<div class="tz-mv-kpis">'+cardHtml+'</div>'+
 '<div class="tz-mv-grid"><section class="tz-mv-panel"><h4>Répartition des émissions quotidiennes · même relevé que l’onglet Émission</h4>'+(sharedDailyComplete?bar('Mineurs',minerTotal,totalMeasured,minerTao)+bar('Validateurs',validatorTotal,totalMeasured,validatorTao)+sharedOtherRoles.map(x=>bar(x.label,x.value,totalMeasured,x.tao)).join(''):'<div class="notice">Répartition non affichée : le relevé quotidien du metagraph n’est pas complet pour tous les UID. Les deux onglets restent alignés et aucun total partiel n’est substitué.</div>')+'<div class="small" style="margin-top:12px">Source unique : snapshot metagraph et même dénominateur global que l’onglet Émission. Le rôle owner reste inclus dans la répartition.</div></section></div>'+
 analysisHtml+
 '<div class="tz-mv-tablegrid"><div><div class="sectionhead"><h3>Top mineurs · émission quotidienne</h3><span class="tag">Top 10</span></div>'+(minerTop.length?chainTable(minerTop,'miners'):'<div class="chain-empty">Aucune émission quotidienne exploitable publiée pour les mineurs.</div>')+'</div><div><div class="sectionhead"><h3>Top validateurs · stake Alpha</h3><span class="tag">Top 10</span></div>'+(validatorTop.length?chainTable(validatorTop,'validators'):'<div class="chain-empty">Aucun stake ou émission exploitable publié pour les validateurs.</div>')+'</div></div>'+
 '<div class="small" style="margin-top:12px">Les données affichées proviennent du metagraph disponible pour ce subnet. Les équivalents TAO sont des conversions au prix spot, pas des revenus encaissés. Les parts Top 5 / 10 / 20 sont calculées sur les valeurs positives mesurées ; le reste correspond à la part non détenue par ce groupe. Les mineurs sans émission mesurée ne sont pas assimilés à des mineurs à zéro émission. Cet instantané ne permet pas de reconstituer une évolution 24 h / 7 j / 30 j, les nouveaux entrants, les sorties, l’uptime ou la latence : ces indicateurs restent masqués tant qu’une source historique fiable n’est pas disponible. Une donnée absente n’est jamais assimilée à zéro.</div>';
}
function renderOwnerQuick(id,s){const box=$('ownerquick');if(!box)return;const o=s?.owner||{},cold=chainVal(o,['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']),hot=chainVal(o,['owner_hotkey','subnet_owner_hotkey','hotkey']),name=chainVal(o,['name','identity_name'])||'Owner du subnet';const epoch=emissionAlphaMetric(o,'emission_alpha'),daily=emissionAlphaMetric(o,'daily_alpha'),spot=epoch===null?null:alphaToTao(epoch,id),dailySpot=daily===null?null:alphaToTao(daily,id),alpha=chainStakeAlpha(o),root=chainStakeTao(o);const item=(k,v)=>'<div class="detail"><span class="klabel">'+k+'</span><strong>'+esc(v===null||v===undefined?'Non publié':String(v))+'</strong></div>';box.innerHTML='<div class="sectionhead"><h3>Owner identifié · '+esc(name)+'</h3><span class="tag">Metagraph on-chain</span></div><div class="owner-quick-grid">'+item('Coldkey',cold?shortAddr(cold):null)+item('Hotkey',hot?shortAddr(hot):null)+item('Émission / epoch',epoch===null?null:fmt(epoch,0)+' α · '+(spot===null?'TAO indisponible':fmt(spot,0)+' τ'))+item('Émission / jour',daily===null?null:fmt(daily,0)+' α · '+(dailySpot===null?'TAO indisponible':fmt(dailySpot,0)+' τ'))+item('Stake Alpha',alpha===null?null:fmt(alpha,0)+' α')+item('Stake Root',root===null?null:fmt(root,0)+' τ')+'</div><div class="small">Source : rôle owner du metagraph. Les équivalents TAO sont des conversions au prix spot, pas des revenus encaissés.</div>'}
const holderDatasetCache=new Map(),HOLDER_PAGE_SIZE=50,HOLDER_DISPLAY_PAGE_SIZE=50;
function holderPageRows(raw){if(Array.isArray(raw))return raw;const queue=[raw,raw?.data,raw?.result,raw?.payload,raw?._embedded],seen=new Set();while(queue.length){const source=queue.shift();if(!source||typeof source!=='object'||seen.has(source))continue;seen.add(source);if(Array.isArray(source))return source;for(const key of ['delegators','results','holders','accounts','items'])if(Array.isArray(source[key]))return source[key];for(const key of ['data','result','payload','_embedded'])if(source[key]&&typeof source[key]==='object')queue.push(source[key]);}return [];}
function holderPageInfo(raw){
 const p=raw?.delegators_pagination||raw?.pagination||{};
 const count=Number(p.total_count??p.total??raw?.total_count??raw?.count);
 const next=p.next_cursor??raw?.next_cursor??null;
 return {count:Number.isFinite(count)?count:null,next,nextOffset:null,hasNext:typeof p.has_next==='boolean'?p.has_next:!!next};
 }
 function holderNext(raw){return holderPageInfo(raw).next}
async function fetchNextHolderPage(id,ds){
  if(ds.pageFetchPromise)return ds.pageFetchPromise;
  if(!ds.hasNext||ds.complete||!ds.next)return 0;
  ds.pageFetchLoading=true;renderHolderPanel(id);
  ds.pageFetchPromise=(async()=>{
   const path='taoswap/v2/subnets/'+encodeURIComponent(id)+'/?delegators=true&group_by=coldkey&page_size=100&sort_by=alpha_root_tao&sort_dir=desc&after='+encodeURIComponent(ds.next)+'&omit=neurons,conviction,hyperparameters';
   const raw=await get(path),page=holderPageRows(raw),seen=new Set(ds.rows.map(row=>holderAddress(row).toLowerCase()));
   let added=0;for(const row of page){const address=holderAddress(row).toLowerCase();if(address&&!seen.has(address)){seen.add(address);ds.rows.push(row);added++}}
   const info=holderPageInfo(raw);ds.offset=(Number(ds.offset)||0)+page.length;ds.total=info.count??ds.total;ds.next=info.next;ds.hasNext=info.hasNext;
   if(!page.length||!ds.hasNext){ds.hasNext=false;ds.complete=true}
   else if(!added){ds.duplicatePages=(Number(ds.duplicatePages)||0)+1;if(ds.duplicatePages>=2){ds.hasNext=false;ds.error='La source a renvoyé deux pages sans nouvelle coldkey ; pagination arrêtée.'}}
   else ds.duplicatePages=0;
   return added;
  })();
  try{return await ds.pageFetchPromise}
  catch(error){ds.error='Impossible de charger la page suivante : '+String(error?.message||error);throw error}
  finally{ds.pageFetchPromise=null;ds.pageFetchLoading=false;renderHolderPanel(id)}
 }
 function holderDataset(id,raw,initialRows){
  const key=Number(id);let ds=holderDatasetCache.get(key);if(ds)return ds;
  const rows=Array.isArray(initialRows)&&initialRows.length?initialRows:holderPageRows(raw),info=holderPageInfo(raw),count=info.count;
  const byKey=new Map();for(const row of rows){const address=holderAddress(row);if(address)byKey.set(address.toLowerCase(),row)}
  const clean=[...byKey.values()],initialOffset=rows.length,moreAvailable=info.hasNext;
  ds={rows:clean,total:count,offset:initialOffset,nextOffset:initialOffset,next:info.next,hasNext:moreAvailable,complete:raw?(!moreAvailable):false,loading:false,page:0,search:'',activity:new Map(),activityLoaded:false,activityLoading:false,activityComplete:false,activityError:null,activityPages:0,activityCount:0,activityAt:null,duplicatePages:0,sourceUnavailable:!raw,retrying:false};
  if(!raw)ds.error='Les données TaoSwap des détenteurs sont indisponibles. Le tableau peut être rechargé.';
  holderDatasetCache.set(key,ds);return ds;
 }
 function holderAddress(row){return String(chainVal(row,['account','coldkey','owner_coldkey','cold_key','address'])||'')}
function holderMetric(row,keys){for(const key of keys){const value=chainVal(row,[key]);if(value===null||value==='')continue;const number=Number(value);if(!Number.isFinite(number))return null;return /_rao$/i.test(key)?number/1e9:number}return null}
function holderMetricText(value,digits=3){return value===null?'—':fmt(value,digits)}
function holderActivitySide(event){
 const raw=String(deepValue(event,['direction','side','action','type','operation','event_type','trade_type','event','kind'])||'').toLowerCase().replace(/([a-z])([A-Z])/g,'$1_$2').replace(/[\s-]/g,'_');
 if(['buy','stake','stake_added','stake_add','stakeadded','buy_alpha','alpha_buy','alpha_stake','stakeadd'].includes(raw)||raw.includes('stakeadded')||raw.includes('stake_added'))return 'buy';
 if(['sell','unstake','stake_removed','stake_remove','stakeremoved','sell_alpha','alpha_sell','alpha_unstake','stakeremove'].includes(raw)||raw.includes('stakeremoved')||raw.includes('stake_removed'))return 'sell';
 return null;
}
function holderEventWallet(event){
 const value=deepValue(event,['wallet','coldkey','cold_key','coldkey_ss58','coldkey_address','source_coldkey','from_coldkey','wallet_address','trader','account']);
 if(value&&typeof value==='object')return String(pick(value,['coldkey','address','ss58','key'])||'');
 return String(value||'');
}
function holderEventAmounts(event){
 const alpha=deepNumber(event,['amount_alpha_rao','alpha_amount_rao','token_amount_alpha_rao','alpha_rao','alpha'],1e9)??alphaAmount(event,['amount_alpha','alpha_amount','token_amount_alpha','amount_in_alpha']);
 const tao=deepNumber(event,['amount_tao_rao','tao_amount_rao','tao_rao'],1e9)??deepNumber(event,['amount_tao','tao_amount','value_tao','gross_tao','tao']);
 return {alpha,tao};
}
function holderCursor(raw){
 const direct=raw?.pagination?.next_before??raw?.pagination?.next_cursor??raw?.meta?.page?.next_cursor??raw?.next_cursor;
 if(direct)return direct;
 const href=raw?._links?.next?.href||raw?._links?.next;
 if(typeof href==='string'){try{return new URL(href,'https://api.tao.com').searchParams.get('cursor')}catch(e){}}
 return null;
}
function holderRenderActivityCell(item,side,complete){
 if(!item)return complete?'—':'Non vérifié';
 const count=side==='buy'?item.buyCount:item.sellCount,known=side==='buy'?item.buyAlphaKnown:item.sellAlphaKnown,unknown=side==='buy'?item.buyAlphaUnknown:item.sellAlphaUnknown,alpha=side==='buy'?item.buyAlpha:item.sellAlpha,tao=side==='buy'?item.buyTao:item.sellTao;
 if(!count)return complete?'—':'Non vérifié';
 const amount=known?fmt(alpha,0)+' α'+(unknown?' + '+unknown+' op. sans montant α':''):unknown?'α non publié':'montant indisponible';
 return (complete?'':'≥ ')+count+' op. · '+amount+(tao>0?' · '+fmt(tao,0)+' τ':'');
}
const holderHistoryCache=new Map(),holderHistoryLoading=new Set();
function holderHistoryRows(raw){const root=raw?.data&&typeof raw.data==='object'?raw.data:raw;const rows=Array.isArray(root?.results)?root.results:Array.isArray(root?.days)?root.days:[];return rows.map(x=>({day:String(x.date||x.day||''),count:Number(x.holders_count??x.holder_count)})).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.day)&&Number.isFinite(x.count)).sort((a,b)=>a.day.localeCompare(b.day));}
function holderHistoryMarkup(id,days=90){const key=Number(id)+':'+days,rows=holderHistoryCache.get(key),loading=holderHistoryLoading.has(key),buttons=[30,90,180].map(n=>'<button class="btn '+(n===days?'active':'')+'" type="button" data-holder-history-days="'+n+'">'+n+' j</button>').join('');
if(!rows)return '<section class="tz-holder-history"><div class="sectionhead"><h3>Évolution du nombre de holders</h3><span class="tag">TaoSwap · quotidien</span></div><div class="tz-holder-history-controls">'+buttons+'</div><div class="notice">'+(loading?'Chargement de l’historique…':'Historique non encore chargé.')+'</div></section>';
if(!rows.length)return '<section class="tz-holder-history"><div class="sectionhead"><h3>Évolution du nombre de holders</h3><span class="tag">TaoSwap · quotidien</span></div><div class="tz-holder-history-controls">'+buttons+'</div><div class="notice">Historique indisponible pour cette période.</div></section>';
const w=720,h=190,l=48,r=14,t=12,b=32,vals=rows.map(x=>x.count),min=Math.min(...vals),max=Math.max(...vals),span=Math.max(1,max-min),xx=i=>l+(rows.length===1?0:i*(w-l-r)/(rows.length-1)),yy=v=>t+(max-v)*(h-t-b)/span,points=rows.map((p,i)=>xx(i).toFixed(1)+','+yy(p.count).toFixed(1)).join(' '),first=rows[0],last=rows[rows.length-1],delta=last.count-first.count,pct=first.count?delta/first.count*100:null,date=v=>v.slice(8,10)+'/'+v.slice(5,7);
return '<section class="tz-holder-history"><div class="sectionhead"><h3>Évolution du nombre de holders</h3><span class="tag">TaoSwap · quotidien</span></div><div class="tz-holder-history-controls">'+buttons+'</div><div class="tz-holder-history-kpis"><div><span>Dernier relevé</span><strong>'+fmt(last.count,0)+'</strong></div><div><span>Variation période</span><strong class="'+(delta>0?'pos':delta<0?'neg':'')+'">'+(delta>0?'+':'')+fmt(delta,0)+(pct===null?'':' · '+(pct>0?'+':'')+fmt(pct,2)+'%')+'</strong></div><div><span>Historique</span><strong>'+rows.length+' jours</strong></div></div><div class="tz-holder-history-chart"><svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="Évolution quotidienne du nombre de holders"><line x1="'+l+'" y1="'+t+'" x2="'+(w-r)+'" y2="'+t+'" class="tz-holder-grid"/><line x1="'+l+'" y1="'+(h-b)+'" x2="'+(w-r)+'" y2="'+(h-b)+'" class="tz-holder-grid"/><polyline points="'+points+'" fill="none" stroke="var(--accent,#43d3a0)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="'+xx(rows.length-1)+'" cy="'+yy(last.count)+'" r="4" fill="var(--accent,#43d3a0)"/><text x="4" y="'+(t+4)+'" class="tz-holder-axis">'+fmt(max,0)+'</text><text x="4" y="'+(h-b+4)+'" class="tz-holder-axis">'+fmt(min,0)+'</text><text x="'+l+'" y="'+(h-7)+'" class="tz-holder-axis">'+date(first.day)+'</text><text x="'+(w-r)+'" y="'+(h-7)+'" text-anchor="end" class="tz-holder-axis">'+date(last.day)+'</text></svg></div><div class="tz-holder-method">Coldkeys détenant de l’Alpha (&gt; 0), à la clôture de chaque journée UTC. Source : historique quotidien TaoSwap.</div></section>';}
async function loadHolderHistory(id,days=90){const key=Number(id)+':'+days;if(holderHistoryCache.has(key)||holderHistoryLoading.has(key))return;holderHistoryLoading.add(key);const ds=holderDatasetCache.get(Number(id));if(ds)ds.historyDays=days;renderHolderPanel(id);try{const raw=await get('taoswap/v2/subnets/'+encodeURIComponent(id)+'/history/?days='+days);holderHistoryCache.set(key,holderHistoryRows(raw));}catch(error){holderHistoryCache.set(key,[]);const current=holderDatasetCache.get(Number(id));if(current)current.historyError=String(error?.message||error);}finally{holderHistoryLoading.delete(key);if(Number(selected)===Number(id))renderHolderPanel(id);}}
function renderHolderPanel(id){
 const box=$('holder-content'),ds=holderDatasetCache.get(Number(id));if(!box||!ds)return;
 const valid=ds.rows.map((row,index)=>({row,index,balance:holderAlphaBalance(row),address:holderAddress(row)})).filter(x=>x.address);
 const measuredBalances=valid.filter(x=>x.balance!==null&&x.balance>=0);
 const loadedBalance=measuredBalances.reduce((sum,x)=>sum+x.balance,0),totalBalance=ds.complete&&measuredBalances.length===valid.length?loadedBalance:null;
 const search=String(ds.search||'').trim().toLowerCase();
 const filtered=valid.filter(x=>!search||x.address.toLowerCase().includes(search));
 const pages=Math.max(1,Math.ceil(filtered.length/HOLDER_DISPLAY_PAGE_SIZE));ds.page=Math.max(0,Math.min(ds.page,pages-1));
 const visible=filtered.slice(ds.page*HOLDER_DISPLAY_PAGE_SIZE,(ds.page+1)*HOLDER_DISPLAY_PAGE_SIZE),activity=ds.activity;
 const buys=[...activity.values()].reduce((n,x)=>n+x.buyCount,0),sells=[...activity.values()].reduce((n,x)=>n+x.sellCount,0);
 const status=ds.error?'<span class="neg">'+esc(ds.error)+'</span>':(ds.loading||ds.pageFetchLoading)?'Chargement des détenteurs : '+fmt(ds.rows.length,0)+(ds.total!==null?' / '+fmt(ds.total,0):'')+' · pagination en cours.':ds.complete?'Liste complète chargée · '+fmt(ds.rows.length,0)+' détenteurs.':'Liste partielle · '+fmt(ds.rows.length,0)+' détenteurs chargés.';
 const pct=x=>{const direct=holderMetric(x.row,['stake_percent','percentage','supply_percentage','percent_supply']);return direct!==null&&direct>=0?fmt(direct,4)+'%':'—'};
 const rows=visible.map(x=>{
  const a=activity.get(x.address.toLowerCase()),net=a&&a.buyAlphaUnknown===0&&a.sellAlphaUnknown===0?a.buyAlpha-a.sellAlpha:null;
  const rank=chainVal(x.row,['rank','position'])??(x.index+1);
  const movement=a?(a.buyCount?'ACHAT':'')+(a.buyCount&&a.sellCount?' / ':'')+(a.sellCount?'VENTE':''):'';
  const stake=x.balance,realized=holderMetric(x.row,['realized_pnl_tao','realized_pnl','realised_pnl','realizedPnl']),unrealized=holderMetric(x.row,['unrealized_pnl_tao','unrealized_pnl','unrealised_pnl','unrealizedPnl']),spot=alphaToTao(x.balance,id);
  return '<tr><td>'+esc(rank)+'</td><td class="addr" title="'+esc(x.address)+'">'+esc(shortAddr(x.address))+'</td><td>'+(x.balance===null?'—':fmt(x.balance,0)+' α')+'</td><td>'+pct(x)+'</td><td>'+(stake===null?'—':fmt(stake,0)+' α')+'</td><td>'+(spot===null?'—':fmt(spot,0)+' τ')+'</td><td class="'+(realized===null?'':realized>=0?'pos':'neg')+'">'+(realized===null?'—':holderMetricText(realized,3)+' τ')+'</td><td class="'+(unrealized===null?'':unrealized>=0?'pos':'neg')+'">'+(unrealized===null?'—':holderMetricText(unrealized,3)+' τ')+'</td><td class="pos">'+holderRenderActivityCell(a,'buy',ds.activityComplete)+'</td><td class="neg">'+holderRenderActivityCell(a,'sell',ds.activityComplete)+'</td><td class="'+(net===null?'':net>=0?'pos':'neg')+'">'+(net===null?'—':(net>0?'+':'')+fmt(net,0)+' α')+'</td><td>'+(movement|| (ds.activityComplete?'Aucun':'—'))+'</td></tr>';
 }).join('');
 const coveredSupply=valid.reduce((sum,x)=>sum+Math.max(0,holderMetric(x.row,['stake_percent','percentage','supply_percentage','percent_supply'])||0),0);
 const totalText=(measuredBalances.length?fmt(loadedBalance,0)+' α':'Soldes Alpha non publiés')+' · '+(coveredSupply>0?fmt(coveredSupply,2)+' % de supply couverte':'part de supply indisponible')+(ds.complete?' · liste complète':' · couverture partielle');
 const activityText=ds.activityLoading?'Lecture des achats et ventes on-chain · page '+((Number(ds.activityPages)||0)+1)+'…':ds.activityError?'Activité 24 h partielle : '+esc(ds.activityError):ds.activityComplete?ds.activityCount+' opérations · '+buys+' achats · '+sells+' ventes · données complètes sur 24 h':ds.activityLoaded?'Couverture partielle · '+ds.activityCount+' opérations chargées':'Préparation de la lecture des mouvements 24 h…';
 const historyDays=Number(ds.historyDays)||90,historyChart=holderHistoryMarkup(id,historyDays);
 box.innerHTML=historyChart+'<div class="tz-holder-head"><div class="tz-holder-kpis"><div class="detail"><span class="klabel">Détenteurs chargés</span><strong>'+fmt(ds.rows.length,0)+(ds.total!==null?' / '+fmt(ds.total,0):'')+'</strong></div><div class="detail"><span class="klabel">Supply détenue par les holders</span><strong>'+totalText+'</strong></div><div class="detail"><span class="klabel">Achats 24 h</span><strong class="pos">'+(ds.activityComplete?fmt(buys,0):ds.activityLoaded?'≥ '+fmt(buys,0):'…')+'</strong></div><div class="detail"><span class="klabel">Ventes 24 h</span><strong class="neg">'+(ds.activityComplete?fmt(sells,0):ds.activityLoaded?'≥ '+fmt(sells,0):'…')+'</strong></div></div><div class="tz-holder-status">'+status+'<br>'+activityText+(ds.activityLoaded&&!ds.activityComplete&&!ds.activityLoading?'<button class="btn" type="button" data-holder-activity-more>Charger la suite des opérations</button>':'')+'</div></div><div class="tz-holder-tools"><input id="tz-holder-search" type="search" value="'+esc(ds.search)+'" placeholder="Rechercher une coldkey…"><span class="small">Classement par solde Alpha · 50 holders par page · fenêtre glissante 24 h</span>'+(ds.sourceUnavailable?'<button class="btn" type="button" data-holder-retry '+(ds.retrying?'disabled':'')+'>'+(ds.retrying?'Reconnexion…':'Recharger le tableau des holders')+'</button>':ds.error&&!ds.loading?'<button class="btn" type="button" data-holder-retry>Reprendre la collecte</button>':'')+'</div><div class="chain-table-wrap"><table class="chain-table tz-holder-table"><thead><tr><th>Rang</th><th>Détenteur / coldkey</th><th>Solde Alpha</th><th>% supply détenue</th><th>Stake (API)</th><th>Valeur spot TAO</th><th>PnL réalisé*</th><th>PnL latent*</th><th>Achats 24 h</th><th>Ventes 24 h</th><th>Flux net Alpha</th><th>Activité</th></tr></thead><tbody>'+(rows||'<tr><td colspan="12" class="muted">Aucun détenteur exploitable dans les données reçues.</td></tr>')+'</tbody></table></div><div class="tz-holder-pagination"><button class="btn" type="button" data-holder-page="-1" '+(ds.page===0||ds.pageFetchLoading?'disabled':'')+'>← Précédent</button><span>Page '+(ds.page+1)+' / '+pages+(ds.hasNext?' +':'')+' · '+fmt(filtered.length,0)+' détenteurs chargés</span><button class="btn" type="button" data-holder-page="1" '+(ds.page>=pages-1&&!ds.hasNext||ds.pageFetchLoading?'disabled':'')+'>'+(ds.pageFetchLoading?'Chargement…':'Suivant →')+'</button></div><div class="tz-holder-method">Les coldkeys, soldes Alpha, parts de supply et PnL proviennent des délégations TaoSwap regroupées par coldkey. Les PnL sont exprimés en TAO ; les soldes sont en Alpha. Les transferts ne sont pas assimilés à des achats ou ventes. Les achats/ventes sont attribués à la coldkey source des événements on-chain.</div>';
 box.querySelectorAll('[data-holder-history-days]').forEach(button=>button.addEventListener('click',()=>{const days=Number(button.dataset.holderHistoryDays);ds.historyDays=days;loadHolderHistory(id,days)}));
 box.querySelector('[data-holder-retry]')?.addEventListener('click',()=>retryHolderFirstPage(id));
 box.querySelector('[data-holder-activity-more]')?.addEventListener('click',()=>loadSubnetHolderActivity(id));
 const searchInput=$('tz-holder-search');if(searchInput)searchInput.oninput=()=>{const value=searchInput.value,position=value.length;ds.search=value;ds.page=0;renderHolderPanel(id);const next=$('tz-holder-search');if(next){next.focus();next.setSelectionRange(position,position)}};
 box.querySelectorAll('[data-holder-page]').forEach(button=>button.addEventListener('click',async()=>{
  if(ds.pageFetchLoading)return;
  const delta=Number(button.dataset.holderPage),target=ds.page+delta;
  if(target<0)return;
  const needed=(target+1)*HOLDER_DISPLAY_PAGE_SIZE;
  if(delta>0){
   try{
    while(needed>ds.rows.length&&ds.hasNext&&!ds.pageFetchLoading){
     const before=ds.rows.length,added=await fetchNextHolderPage(id,ds);
     if(!added||ds.rows.length<=before)break;
    }
   }catch(error){ds.error='Pagination impossible : '+String(error?.message||error)}
  }
  const maxPage=Math.max(0,Math.ceil(ds.rows.length/HOLDER_DISPLAY_PAGE_SIZE)-1);
  if(target<=maxPage)ds.page=target;
  renderHolderPanel(id);
 }));

}
async function loadRemainingSubnetHolders(id){
 const ds=holderDatasetCache.get(Number(id));if(!ds||ds.loading||ds.complete)return;
 ds.loading=true;ds.error=null;renderHolderPanel(id);
 try{
  while(!ds.complete&&ds.rows.length<100000&&Number(selected)===Number(id)){
   await new Promise(resolve=>setTimeout(resolve,6500));
   if(Number(selected)!==Number(id))break;
   const added=await fetchNextHolderPage(id,ds);
   if(!added)break;
   renderHolderPanel(id);
  }
  if(ds.rows.length>=100000&&!ds.complete)ds.error='Limite de sécurité atteinte à 100 000 détenteurs ; liste partielle.';
 }catch(error){ds.error=String(error?.message||error)}
 finally{ds.loading=false;renderHolderPanel(id)}
}
async function loadSubnetHolderActivity(id){
 const ds=holderDatasetCache.get(Number(id));if(!ds||ds.activityLoading||ds.activityComplete)return;
 ds.activityLoading=true;renderHolderPanel(id);
 const activity=new Map(ds.activity||[]),start=ds.activityStart||new Date(Date.now()-86400000).toISOString(),end=ds.activityEnd||new Date().toISOString();
 const cursor=ds.activityCursor||null;let total=0;
 try{
  // Une seule page de 100 opérations par chargement : la fiche reste réactive.
  // Les pages suivantes sont lues uniquement si l'utilisateur le demande.
  const params=new URLSearchParams({netuid:String(id),date_from:start.slice(0,10),date_to:end,page_size:'100'});if(cursor)params.set('before',cursor);
  const raw=await get('taoswap/trades/?'+params.toString());
  const events=chainRows(raw,['trades','events','items','data']);
  for(const event of events){
   const time=chartDate(chainVal(event,['timestamp','time','created_at','block_timestamp']));if(!time||time.getTime()<Date.now()-86400000||time.getTime()>Date.now()+60000)continue;
   const side=holderActivitySide(event),wallet=holderEventWallet(event);if(!side||!wallet)continue;
   const key=wallet.toLowerCase(),amounts=holderEventAmounts(event);
   let item=activity.get(key);if(!item){item={buyCount:0,sellCount:0,buyAlpha:0,sellAlpha:0,buyAlphaKnown:0,sellAlphaKnown:0,buyAlphaUnknown:0,sellAlphaUnknown:0,buyTao:0,sellTao:0,lastTrade:null};activity.set(key,item)}
   const prefix=side==='buy'?'buy':'sell';item[prefix+'Count']++;
   if(amounts.alpha!==null){item[prefix+'Alpha']+=amounts.alpha;item[prefix+'AlphaKnown']++}else item[prefix+'AlphaUnknown']++;
   if(amounts.tao!==null)item[prefix+'Tao']+=amounts.tao;
   if(!item.lastTrade||time>item.lastTrade)item.lastTrade=time;total++;
  }
  ds.activity=activity;ds.activityPages=(Number(ds.activityPages)||0)+1;ds.activityCount=(Number(ds.activityCount)||0)+total;
  ds.activityLoaded=true;ds.activityCursor=holderCursor(raw);ds.activityComplete=!ds.activityCursor;
  ds.activityStart=start;ds.activityEnd=end;ds.activityAt=Date.now();ds.activityError=null;
 }catch(error){ds.activity=activity;ds.activityLoaded=true;ds.activityComplete=false;ds.activityError=String(error?.message||error)}
 finally{ds.activityLoading=false;renderHolderPanel(id)}
}
async function retryHolderFirstPage(id){
  const ds=holderDatasetCache.get(Number(id)),state=chainState[id];if(!ds||!state||ds.retrying)return;
  ds.retrying=true;ds.error=null;renderHolderPanel(id);
  try{
   const path='taoswap/v2/subnets/'+encodeURIComponent(id)+'/?delegators=true&group_by=coldkey&page_size=100&sort_by=alpha_root_tao&sort_dir=desc&omit=neurons,conviction,hyperparameters';
   const raw=await get(path),rows=holderPageRows(raw),info=holderPageInfo(raw),seen=new Set(),clean=[];
   for(const row of rows){const address=holderAddress(row).toLowerCase();if(address&&!seen.has(address)){seen.add(address);clean.push(row)}}
   ds.rows=clean;ds.total=info.count;ds.offset=clean.length;ds.next=info.next;ds.hasNext=info.hasNext;ds.complete=!ds.hasNext;ds.sourceUnavailable=false;
   ds.error=clean.length?'':(info.count===0?'Aucun holder publié pour ce subnet.':'Réponse reçue, mais aucune coldkey exploitable dans les champs retournés.');
   state.holderRaw=raw;state.holders=clean;chainState[id]=state;chainCache[id]=state;chainCacheAt[id]=Date.now();
  }catch(error){ds.sourceUnavailable=true;ds.error='Reconnexion impossible : '+String(error?.message||error)}
  finally{ds.retrying=false;renderHolderPanel(id)}
 }
 function openHolderTab(id){
 const s=chainState[id];if(!s)return;
 const ds=holderDataset(id,s.holderRaw,s.holders||[]);
 renderHolderPanel(id);
 if(!holderHistoryCache.has(Number(id)+':'+(Number(ds.historyDays)||90)))loadHolderHistory(id,Number(ds.historyDays)||90);
 if(!ds.activityLoaded&&!ds.activityLoading)loadSubnetHolderActivity(id);
 // Charger les pages suivantes uniquement à la demande : pas de balayage automatique des milliers de holders.
}
function showChainTab(id,tab='holders'){
 const s=chainState[id];if(!s)return;
 document.querySelectorAll('[data-chain-tab]').forEach(b=>b.classList.toggle('active',b.dataset.chainTab==='holders'));
 if(tab!=='holders')return;
 openHolderTab(id);
}

async function loadChainDetail(id){
  $('chainstamp').textContent='Connexion TaoSwap…';
  $('holder-content').innerHTML='<div class="notice">Chargement des données du subnet…</div>';
  // Garantit que Conviction/Burn disposent du relevé santé complet, même si
  // GitHub était déjà en cache lors de l'ouverture de la fiche.
  await loadSubnetHealth(id);
  if(selected!==id)return;
  const cached=chainCache[id];
  if(cached&&Date.now()-(chainCacheAt[id]||0)<300000){
    chainState[id]=cached;$('chainstamp').textContent=cached.stamp||'Snapshot partagé';
    $('chainstats').innerHTML=cached.stats;renderEmissionMixSafely(cached.neurons||[],cached.emissionMeta||{});
    try{renderMinerValidatorInsights(id,cached.miners||[],cached.validators||[])}catch(error){console.warn('Miner/validator insights unavailable',error)}
    try{renderConviction(cached.conviction||{},cached.economics||{})}catch(error){console.warn('Conviction panel unavailable',error)}
    const cachedOwner=chainVal(cached.owner||{},['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);
    ownerTradeCards(cached.trades||[],cachedOwner);showChainTab(id,'holders');return;
  }
  const q=encodeURIComponent(id);
  // TaoSwap fournit le metagraph, la conviction, les validateurs et les trades.
  // TaoMarketCap reste uniquement le complément pour la liste des holders Alpha.
  const detailResult=await Promise.allSettled([
     get('taoswap/v2/subnets/'+q+'/?delegators=true&group_by=coldkey&page_size=100&sort_by=alpha_root_tao&sort_dir=desc&omit=hyperparameters'),
     get('taoswap/v2/subnets/'+q+'/validators/?page_size=500'),
     get('taoswap/trades/?netuid='+q+'&page_size=20')
   ]);
   if(selected!==id)return;
  const detail=detailResult[0].status==='fulfilled'?(detailResult[0].value?.data||detailResult[0].value||{}):{};
  const validatorPayload=detailResult[1].status==='fulfilled'?(detailResult[1].value?.data||detailResult[1].value||{}):{};
  const tradePayload=detailResult[2].status==='fulfilled'?(detailResult[2].value?.data||detailResult[2].value||{}):{};
  const holderRaw=detail;
  let neurons=chainRows(detail,['neurons','metagraph','items']);
  let holders=holderPageRows(holderRaw);
  const validatorRowsFromApi=chainRows(validatorPayload,['results','validators','items','data']);
  const validatorByHotkey=new Map(validatorRowsFromApi.map(v=>[String(chainVal(v,['hotkey','hot_key'])||'').toLowerCase(),v]).filter(x=>x[0]));
  const mergedMetagraph=neurons.map(n=>({... (validatorByHotkey.get(String(chainVal(n,['hotkey','hot_key'])||'').toLowerCase())||{}),...n}));
  if(!neurons.length&&validatorRowsFromApi.length)neurons=validatorRowsFromApi.slice();
  let miners=mergedMetagraph.length?mergedMetagraph.filter(n=>classifyEmissionRole(n)==='miner'):[];
  let validatorRows=mergedMetagraph.length?mergedMetagraph.filter(n=>classifyEmissionRole(n)==='validator'):validatorRowsFromApi;
  if(!miners.length&&neurons.length)miners=neurons.filter(n=>n.validator_permit===false||n.validator_permit===0||n.role==='miner'||n.type==='miner'||n.is_miner===true||n.is_miner===1);
  if(!validatorRows.length&&validatorRowsFromApi.length)validatorRows=validatorRowsFromApi;
  const convictionData=detail.conviction||{};
  const ownerMeta=mergedMetagraph.find(n=>String(n.role||n.type||'').toLowerCase()==='owner'||n.is_owner===true)||null;
  const detailOwner=typeof detail.owner==='string'?detail.owner:chainVal(detail,['owner_coldkey','subnet_owner_coldkey']);
  const owner=ownerMeta?{
    owner_coldkey:chainVal(ownerMeta,['coldkey','owner_coldkey'])||detailOwner,
    owner_hotkey:chainVal(ownerMeta,['hotkey','owner_hotkey']),
    name:chainVal(ownerMeta,['name','identity_name']),
    emission_alpha:chainVal(ownerMeta,['emission_alpha','emission']),
    daily_alpha:chainVal(ownerMeta,['daily_alpha','daily_rewards_alpha']),
    alpha_stake:chainVal(ownerMeta,['alpha_stake','stake_weight_alpha','stake']),
    root_stake:chainVal(ownerMeta,['root_stake','stake_weight_tao']),
    uid:chainVal(ownerMeta,['uid'])
  }:(detailOwner?{owner_coldkey:detailOwner,owner_hotkey:chainVal(detail,['owner_hotkey'])}:null);
  const economicsData={owner,holders};
  const trades=chainRows(tradePayload,['results','trades','items','events','data']);
  const ownerKey=chainVal(owner||{},['owner_coldkey','subnet_owner_coldkey','subnet_owner','coldkey']);
  selectedOwnerKey=ownerKey?String(ownerKey):null;
  ownerTradeCards(trades,ownerKey);
  if(ownerKey){
    const params=new URLSearchParams({netuid:String(id),coldkey:String(ownerKey),page_size:'100'});
    get('taoswap/trades/?'+params.toString()).then(ownerFeed=>{
      if(selected!==id)return;
      const ownerTrades=chainRows(ownerFeed,['results','trades','items','events','data']);
      const current=chainCache[id];
      if(current){current.trades=ownerTrades;chainState[id]=current;}
      ownerTradeCards(ownerTrades,ownerKey);
    }).catch(()=>{});
  }
  renderConviction(convictionData,economicsData);
  const alphaTotal=neurons.reduce((sum,n)=>sum+(chainStakeAlpha(n)||0),0);
  const rewardedMiners=miners.filter(n=>{
    const v=emissionAlphaMetric(n,'emission_alpha')??chainEmission(n);
    return Number.isFinite(Number(v))&&Number(v)>0;
  }).length;
  const rankedValidators=validatorRows.map(n=>chainStakeAlpha(n)??chainStakeTao(n)).filter(v=>v!==null).sort((a,b)=>b-a);
  const validatorStakeTotal=rankedValidators.reduce((a,b)=>a+b,0);
  const concentration=count=>validatorStakeTotal>0?rankedValidators.slice(0,count).reduce((a,b)=>a+b,0)/validatorStakeTotal*100:null;
  const stats='<div class="detail"><span class="klabel">UID récupérés</span><strong>'+fmt(neurons.length)+'</strong></div><div class="detail"><span class="klabel">Miners enregistrés</span><strong>'+fmt(miners.length)+'</strong></div><div class="detail"><span class="klabel">Miners rémunérés</span><strong>'+fmt(rewardedMiners)+'</strong><div class="small">Émission Alpha positive au dernier relevé disponible</div></div><div class="detail"><span class="klabel">Validators</span><strong>'+fmt(validatorRows.length)+'</strong></div><div class="detail"><span class="klabel">Détenteurs Alpha listés</span><strong>'+fmt(holders.length)+'</strong></div><div class="detail"><span class="klabel">Stake Alpha observé</span><strong>'+(alphaTotal?fmt(alphaTotal,0)+' α'+alphaTaoLabel(alphaTotal):'—')+'</strong></div><div class="detail"><span class="klabel">Stake validators Top 5</span><strong>'+(concentration(5)===null?'—':fmt(concentration(5),1)+'%')+'</strong></div><div class="detail"><span class="klabel">Stake validators Top 10</span><strong>'+(concentration(10)===null?'—':fmt(concentration(10),1)+'%')+'</strong></div>';
  const stamp='TaoSwap · metagraph, conviction, validateurs, délégateurs et trades'+(holderRaw?' · '+fmt(holders.length,0)+' holders chargés':' · holders non disponibles');
   const state={miners,validators:validatorRows,neurons,emissionMeta:detail,holders,holderRaw,trades,owner,stamp,stats,source:'TaoSwap',conviction:convictionData,economics:economicsData};
   chainState[id]=state;chainCache[id]=state;chainCacheAt[id]=Date.now();
  renderEmissionMixSafely(neurons,detail);
  try{renderOwnerQuick(id,state)}catch(error){console.warn('Owner quick panel unavailable',error)}
  $('chainstats').innerHTML=stats;
  try{renderMinerValidatorInsights(id,miners,validatorRows)}catch(error){console.warn('Miner/validator insights unavailable',error)}
  $('chainstamp').textContent=stamp;
  if(!neurons.length&&!miners.length&&!holders.length&&!validatorRows.length){
    const errors=detailResult.map((r,i)=>r.status==='rejected'?['Metagraph + holders TaoSwap','Validateurs TaoSwap','Trades TaoSwap'][i]+': '+r.reason.message:null).filter(Boolean);
    $('holder-content').innerHTML='<div class="chain-empty">Données de la fiche temporairement indisponibles. '+esc(errors.join(' · '))+'</div>';return;
  }
  showChainTab(id,'holders');
}
document.querySelectorAll('[data-chain-tab]').forEach(b=>b.addEventListener('click',()=>showChainTab(selected,b.dataset.chainTab)));

function chartDate(v){if(v===null||v===undefined||v==='')return null;const s=String(v).trim();if(typeof v==='number'||/^[0-9]+$/.test(s)){let n=Number(s);if(!Number.isFinite(n))return null;if(n<1e12)n*=1000;const d=new Date(n);return Number.isNaN(d.getTime())?null:d}const d=new Date(s);return Number.isNaN(d.getTime())?null:d}
async function loadOwnerChartEvents(period,pts){
 const netuid=Number(selected),requestId=Number(window.__tzDetailRequestId)||0,isCurrent=()=>Number(window.__tzSelectedSubnet)===netuid&&Number(window.__tzDetailRequestId)===requestId&&!!document.getElementById('modal')?.classList.contains('open'),dates=pts.map(p=>chartDate(p.x??p.time)).filter(Boolean).sort((a,b)=>a-b);if(!dates.length)throw new Error('Dates des chandeliers invalides');
 // L’historique Owner est indépendant du zoom prix : toujours charger les 30 jours précédant la dernière bougie disponible.
 const ownerEnd=dates[dates.length-1],ownerStart=new Date(ownerEnd.getTime()-30*24*60*60*1000),start=ownerStart.toISOString(),end=ownerEnd.toISOString();
 const rangeKey=netuid+'|'+period+'|'+start+'|'+end;
 const cached=ownerEventsCache.get(rangeKey);
 if(cached&&Date.now()-cached.time<45000){
  window.__tzOwnerLedgerLoadedFor=netuid;selectedOwnerKey=cached.owner||null;
  if(isCurrent())renderOwnerEventCards(cached.rows,cached.truncated);
  return cached.rows;
 }
 const storedKey='taozoom:owner-events:v3:'+netuid+':'+period+':'+encodeURIComponent(start)+':'+encodeURIComponent(end);
 try{
  const saved=JSON.parse(localStorage.getItem(storedKey)||'null');
  if(saved&&saved.owner&&saved.start===start&&saved.end===end&&Array.isArray(saved.rows)&&Date.now()-Number(saved.time||0)<45000){
   window.__tzOwnerLedgerLoadedFor=netuid;const rows=saved.rows.map(e=>({...e,time:chartDate(e.time)})).filter(e=>e.time);
   selectedOwnerKey=saved.owner;
   ownerEventsCache.set(rangeKey,{time:Number(saved.time),rows,truncated:!!saved.truncated,owner:saved.owner});
   if(isCurrent())renderOwnerEventCards(rows,!!saved.truncated);
   return rows;
  }
 }catch(e){}
 const endpoint='/api/owner-events';
 $('ownerbubbles').innerHTML='<div class="bubble-empty">Vérification de l’owner protocolaire et chargement des opérations…</div>';
 try{
  let cursor=null,page=0,all=[],allFunded=[],canonicalOwner=null,hasMore=false;
  do{
   if(!isCurrent())return[];
   const u=new URL(endpoint,window.location.origin);u.searchParams.set('netuid',String(netuid));u.searchParams.set('limit','100');u.searchParams.set('start',start);u.searchParams.set('end',end);if(cursor)u.searchParams.set('cursor',cursor);
   const response=await fetch(u.toString(),{headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)});
   let payload={};try{payload=await response.json()}catch(e){}
   if(!isCurrent())return[];
   if(!response.ok){const msg=payload.message||(payload.status==='owner_source_unavailable'?'Source de l’owner protocolaire indisponible.':'Source des opérations indisponible.');throw new Error(msg)}
   if(payload.status==='owner_not_captured'||!payload.owner){window.__tzOwnerLedgerLoadedFor=netuid;selectedOwnerKey=null;if(isCurrent())$('ownerbubbles').innerHTML='<div class="bubble-empty">Owner protocolaire non identifié pour SN '+netuid+'. Aucun détenteur Alpha ne sera utilisé à sa place.</div>';return[]}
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
   all.push(...payload.events);
   if(Array.isArray(payload.fundedEvents)){
    for(const e of payload.fundedEvents){
     const time=chartDate(e.timestamp||e.time||e.created_at||e.block_timestamp);
     if(!time)continue;
     const taoRao=e.tao_amount_rao??e.amount_tao_rao??e.tao_rao;
     const alphaRao=e.alpha_amount_rao??e.amount_alpha_rao??e.alpha_rao;
     const rawTao=e.value_tao??e.amount_tao??e.tao_amount;
     const rawAlpha=e.amount_alpha??e.alpha_amount;
     const amountTao=taoRao!==null&&taoRao!==undefined?Number(taoRao)/1e9:rawTao!==null&&rawTao!==undefined?Number(rawTao):null;
     const amountAlpha=alphaRao!==null&&alphaRao!==undefined?Number(alphaRao)/1e9:rawAlpha!==null&&rawAlpha!==undefined?Number(rawAlpha):null;
     const id='funded:'+String(e.event_id||e.id||[e.block_number,e.extrinsic_index,e.event_index,e.funded_wallet].join(':'));
     allFunded.push({id,direction:'funded_sell',time,amountTao:Number.isFinite(amountTao)?amountTao:null,amountAlpha:Number.isFinite(amountAlpha)?amountAlpha:null,valueTao:Number.isFinite(amountTao)?amountTao:null,block:e.block_number??e.block,extrinsic:e.hash||e.extrinsic_index||e.extrinsic,eventIndex:e.event_index,counterparty:String(e.funded_wallet||e.counterparty||''),fundedBy:String(e.funded_by||canonicalOwner||''),ownerRole:'funded'});
    }
   }
   cursor=payload.nextCursor||null;hasMore=!!payload.hasMore;page++;
  }while(cursor&&page<100&&isCurrent());
  const truncated=!!cursor||hasMore,byId=new Map();
  for(const e of all){
   const action=String(e.action||e.category||e.type||'').toLowerCase().replace(/[\\s-]+/g,'_');
   const rawDirection=String(e.direction||e.transfer_direction||e.side||'').toLowerCase().replace(/[\\s-]+/g,'_');
   let direction='';
   if(['buy','stake','alpha_buy','alpha_stake'].includes(action)||(['swap','alpha_swap'].includes(action)&&['incoming','in','inbound','received'].includes(rawDirection)))direction='buy';
   else if(['sell','unstake','alpha_sell','alpha_unstake'].includes(action)||(['swap','alpha_swap'].includes(action)&&['outgoing','out','outbound','sent'].includes(rawDirection)))direction='sell';
   else if(['transfer','alpha_move','alpha_transfer','alpha_movement','transfer_alpha'].includes(action)||rawDirection==='incoming'||rawDirection==='outgoing'){
    if(['incoming','in','inbound','received','transfer_in'].includes(rawDirection))direction='transfer_in';
    else if(['outgoing','out','outbound','sent','transfer_out'].includes(rawDirection))direction='transfer_out';
   }
   if(!direction)continue;
   const time=chartDate(e.timestamp||e.time||e.created_at||e.block_timestamp);if(!time)continue;
   const taoRao=e.tao_amount_rao??e.amount_tao_rao??e.tao_rao;
   const alphaRao=e.alpha_amount_rao??e.amount_alpha_rao??e.alpha_rao;
   const rawTao=e.value_tao??e.amount_tao??e.tao_amount;
   const rawAlpha=e.amount_alpha??e.alpha_amount;
   const amountTao=taoRao!==null&&taoRao!==undefined?Number(taoRao)/1e9:rawTao!==null&&rawTao!==undefined?Number(rawTao):null;
   const amountAlpha=alphaRao!==null&&alphaRao!==undefined?Number(alphaRao)/1e9:rawAlpha!==null&&rawAlpha!==undefined?Number(rawAlpha):null;
   const rawValue=e.value_tao??e.amount_tao_value,valueTao=rawValue===null||rawValue===undefined?null:Number(rawValue);
   const id=String(e.event_id||e.id||[e.block_number,e.extrinsic_index,e.event_index].join(':'));
   byId.set(id,{id,direction,time,amountTao:Number.isFinite(amountTao)?amountTao:null,amountAlpha:Number.isFinite(amountAlpha)?amountAlpha:null,valueTao:Number.isFinite(valueTao)?valueTao:null,block:e.block_number??e.block,extrinsic:e.hash||e.extrinsic_index||e.extrinsic,eventIndex:e.event_index,counterparty:String(e.counterparty||e.to||e.destination||e.dest||e.recipient||e.target||e.from||e.source||e.sender||e.origin||'')});
  }
  const fundedById=new Map(allFunded.map(e=>[e.id,e]));
  const events=[...byId.values(),...fundedById.values()].sort((a,b)=>a.time-b.time);
  const savedAt=Date.now();window.__tzOwnerLedgerLoadedFor=netuid;
  ownerEventsCache.set(rangeKey,{time:savedAt,rows:events,truncated,owner:canonicalOwner});
  try{localStorage.setItem(storedKey,JSON.stringify({time:savedAt,owner:canonicalOwner,start,end,rows:events,truncated}))}catch(e){}
  if(isCurrent())renderOwnerEventCards(events,truncated);return events;
 }catch(error){if(isCurrent())$('ownerbubbles').innerHTML='<div class="bubble-empty">Flux owner indisponible : '+esc(error&&error.message?error.message:'erreur source')+'. Les autres données du subnet restent consultables.</div>';return[]}
}
function renderOwnerEventCards(events,truncated=false){
 if(!events.length){$('ownerbubbles').innerHTML='<div class="bubble-empty">Aucune opération owner trouvée dans la période et la couverture indexée. Cela ne prouve pas une absence d’activité hors période ou hors couverture.</div>';return}
 const buys=events.filter(e=>e.direction==='buy'),sells=events.filter(e=>e.direction==='sell'),funded=events.filter(e=>e.direction==='funded_sell'),ins=events.filter(e=>e.direction==='transfer_in'),outs=events.filter(e=>e.direction==='transfer_out');
 const total=(rows,key)=>rows.reduce((n,e)=>n+(Number.isFinite(e[key])?e[key]:0),0),buyTotal=total(buys,'amountTao'),sellTotal=total(sells,'amountTao'),net=buyTotal-sellTotal;
 const fundedTotal=total(funded,'amountTao');
 const stats='<div class="owner-flow-stats"><div class="owner-flow-stat buy"><span>Achats / stakes Owner</span><strong>'+fmt(buyTotal,0)+' τ</strong><small>'+buys.length+' opération(s)</small></div><div class="owner-flow-stat sell"><span>Ventes / unstakes Owner</span><strong>'+fmt(sellTotal,0)+' τ</strong><small>'+sells.length+' opération(s)</small></div><div class="owner-flow-stat funded"><span>Ventes Funded · provisoire</span><strong>'+fmt(fundedTotal,4)+' τ</strong><small>'+funded.length+' vente(s) observée(s)</small></div><div class="owner-flow-stat"><span>Transferts entrants</span><strong>'+ins.length+'</strong><small>'+fmt(total(ins,'amountAlpha'),4)+' α</small></div><div class="owner-flow-stat"><span>Transferts sortants</span><strong>'+outs.length+'</strong><small>'+fmt(total(outs,'amountAlpha'),4)+' α</small></div><div class="owner-flow-stat"><span>Net achats − ventes</span><strong class="'+(net>=0?'pos':'neg')+'">'+(net>0?'+':'')+fmt(net,0)+' τ</strong><small>Hors transferts</small></div></div>';
 const label=e=>e.direction==='buy'?'ACHAT / STAKE OWNER':e.direction==='sell'?'VENTE / UNSTAKE OWNER':e.direction==='funded_sell'?'VENTE FUNDÉE · PROVISOIRE':e.direction==='transfer_in'?'TRANSFERT ENTRANT':'TRANSFERT SORTANT';
 const color=e=>e.direction==='buy'?'#55d6a0':e.direction==='sell'?'#ff7185':e.direction==='funded_sell'?'#61b6e8':e.direction==='transfer_in'?'#65a8ff':'#c49bff';
 const rows=events.slice().sort((x,y)=>y.time-x.time).slice(0,1000).map(e=>{
  const transfer=e.direction.startsWith('transfer'),amount=transfer?(e.amountAlpha===null?'—':fmt(e.amountAlpha,0)+' α'):(e.amountTao===null?'—':fmt(e.amountTao,4)+' τ');
  const valuation=transfer&&e.valueTao!==null?' · ≈ '+fmt(e.valueTao,0)+' τ':'',tx=e.extrinsic||e.eventIndex||e.id||'—';
  return '<div class="owner-event-row"><span class="owner-event-kind" style="color:'+color(e)+';border-color:'+color(e)+'">'+label(e)+'</span><strong class="owner-event-amount" style="color:'+color(e)+'">'+amount+valuation+'</strong><span class="owner-event-date">'+esc(e.time.toLocaleString('fr-FR'))+'</span><span class="owner-event-block">Bloc '+esc(e.block??'—')+'</span><span class="owner-event-counterparty" title="'+esc(e.counterparty||'')+'">'+(e.counterparty?esc(e.counterparty.slice(0,10)+'…'+e.counterparty.slice(-6)):'—')+'</span><span class="owner-event-id" title="'+esc(String(tx))+'">'+esc(String(tx))+'</span></div>';
 }).join('');
 $('ownerbubbles').innerHTML=stats+(truncated?'<div class="bubble-empty">Historique partiel : limite de 1 000 événements atteinte. Les totaux portent sur les opérations récupérées.</div>':'')+'<div class="owner-event-table-wrap"><div class="owner-event-header"><span>TYPE</span><span>MONTANT</span><span>DATE</span><span>BLOC</span><span>CONTREPARTIE</span><span>TRANSACTION</span></div><div class="owner-event-list">'+rows+'</div></div><div class="bubble-empty">Les ventes Owner sont les opérations du propriétaire. Funded regroupe séparément les ventes observées après un transfert depuis l’Owner : attribution indicative, non assimilable à une preuve de provenance des tokens. Transferts exprimés en Alpha.</div>';
 if(typeof window.renderTzOwnerChart==='function')window.renderTzOwnerChart(events,truncated?'Historique partiel : limite de collecte atteinte.':'');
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
async function drawChart(period){try{await window.ensureChartJs()}catch(e){$('chartnote').textContent='Bibliothèque graphique indisponible : '+e.message;return}document.querySelectorAll('[data-chart]').forEach(b=>b.classList.toggle('active',b.dataset.chart===period));$('chartnote').textContent='Chargement des prix et volumes…';$('chartstats').innerHTML='<div class="chartstat"><span>Dernier prix</span><strong>—</strong></div><div class="chartstat"><span>Variation période</span><strong>—</strong></div><div class="chartstat"><span>Plus haut / bas</span><strong>—</strong></div><div class="chartstat"><span>Volume cumulé</span><strong>—</strong></div>';try{const interval=period==='24h'?'5m':period==='7d'?'1h':'1d',resolution=period==='24h'?'5':period==='7d'?'60':'D',limit=period==='24h'?288:period==='7d'?168:30,raw=await get('taoswap/subnet-price-history/?netuid='+selected+'&resolution='+resolution+'&limit='+limit),data=embedded(raw),pts=data.map(p=>{const dt=chartDate(pick(p,['time','timestamp','created_at','date']));const y=Number(pick(p,['close','close_tao','price_tao','price','value']));const hi=Number(pick(p,['high','high_tao','close'])),lo=Number(pick(p,['low','low_tao','close']));const v=Number(pick(p,['volume','volume_tao']));return {x:dt,y,high:Number.isFinite(hi)?hi:y,low:Number.isFinite(lo)?lo:y,volume:Number.isFinite(v)&&v>=0?v:null}}).filter(p=>p.x&&Number.isFinite(p.y)).sort((a,b)=>a.x-b.x);if(!pts.length)throw Error('Aucun point historique renvoyé.');loadOwnerChartEvents(period,pts).catch(()=>{});if(chart)chart.destroy();const labels=pts.map(p=>p.x.toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:period==='30d'?undefined:'2-digit',minute:period==='30d'?undefined:'2-digit'}));const first=pts[0].y,last=pts[pts.length-1].y,low=Math.min(...pts.map(p=>p.low)),high=Math.max(...pts.map(p=>p.high)),vols=pts.map(p=>p.volume),hasVolume=vols.some(v=>v!==null),totalVol=hasVolume?vols.reduce((a,v)=>a+(v||0),0):null;const change=first!==0?(last/first-1)*100:null;$('chartstats').innerHTML='<div class="chartstat"><span>Dernier prix · TAO</span><strong>'+fmt(last,6)+'</strong></div><div class="chartstat"><span>Variation période</span><strong style="color:'+(change>=0?'#55d6a0':'#ff7185')+'">'+signed(change,2)+'%</strong></div><div class="chartstat"><span>Plus haut / bas · TAO</span><strong>'+fmt(high,5)+' / '+fmt(low,5)+'</strong></div><div class="chartstat"><span>Volume cumulé · TAO</span><strong>'+(totalVol===null?'—':fmt(totalVol,2))+'</strong></div>';const datasets=[{type:'line',label:'Prix Alpha (TAO)',data:pts.map(p=>p.y),yAxisID:'y',borderColor:'#55d6a0',backgroundColor:'#55d6a022',fill:true,tension:.22,pointRadius:0,borderWidth:2,order:1}];if(hasVolume)datasets.push({type:'bar',label:'Volume (TAO)',data:vols.map(v=>v||0),yAxisID:'y1',backgroundColor:'#5c83ad55',borderColor:'#5c83ad88',borderWidth:0,barPercentage:.9,categoryPercentage:.95,order:2});chart=new Chart($('pricechart').getContext('2d'),{type:'bar',data:{labels,datasets},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:true,labels:{color:'#91a2b9',boxWidth:10,font:{size:10}}},tooltip:{callbacks:{label:c=>{if(c.dataset.ownerEventsByIndex){const evs=c.dataset.ownerEventsByIndex[c.dataIndex]||[];return evs.slice(0,5).map(e=>(e.direction==='buy'||e.direction==='stake'?'ACHAT':'VENTE')+' · '+(e.amount===null?'—':fmt(e.amount,0)+' τ')+' · bloc '+(e.block??'—')+(e.extrinsic?' · '+String(e.extrinsic).slice(0,16):''))}return c.dataset.yAxisID==='y1'?'Volume : '+fmt(c.parsed.y,4)+' TAO':'Prix : '+fmt(c.parsed.y,7)+' TAO'}}}},scales:{x:{ticks:{color:'#91a2b9',maxTicksLimit:8},grid:{color:'#223248'}},y:{position:'left',ticks:{color:'#91a2b9'},grid:{color:'#223248'},title:{display:true,text:'Prix Alpha · TAO',color:'#91a2b9'}},y1:{position:'right',display:hasVolume,grid:{drawOnChartArea:false},ticks:{display:false},title:{display:false}}}}});$('chartnote').textContent=pts.length+' points historiques · '+interval+' · prix et volumes exprimés en TAO'+(hasVolume?'':' · volume non fourni par la source')}catch(e){$('chartnote').textContent='Historique indisponible : '+e.message;if(chart){chart.destroy();chart=null}}}
document.querySelectorAll('[data-tz-global-period]').forEach(b=>b.addEventListener('click',()=>{tzGlobalMarketPeriod=b.dataset.tzGlobalPeriod;document.querySelectorAll('[data-tz-global-period]').forEach(x=>{const active=x===b;x.classList.toggle('is-active',active);x.setAttribute('aria-pressed',active?'true':'false')});loadGlobalMarket(tzGlobalMarketPeriod)}));
document.querySelectorAll('[data-market-period]').forEach(b=>b.onclick=()=>loadMarketActivity(selected,b.dataset.marketPeriod));document.querySelectorAll('[data-chart]').forEach(b=>b.onclick=()=>drawChart(b.dataset.chart));const closeSubnetDetail=()=>{$('modal').classList.remove('open');window.__tzSelectedSubnet=null;window.__tzDetailRequestId=(window.__tzDetailRequestId||0)+1};$('close').onclick=closeSubnetDetail;$('modal').onclick=e=>{if(e.target===$('modal'))closeSubnetDetail()};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('modal').classList.contains('open'))closeSubnetDetail()});window.addEventListener('error',()=>{const s=document.querySelector('header .status');if(s){s.style.color='#e7b45b';s.firstChild.textContent='● AFFICHAGE PROTÉGÉ '}});window.addEventListener('unhandledrejection',()=>{const s=document.querySelector('header .status');if(s){s.style.color='#e7b45b';s.firstChild.textContent='● SOURCE EN RETARD '}});load();
const scheduleHealthRefresh=()=>{if(document.visibilityState!=='visible')return;loadSharedHealth()};
if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(scheduleHealthRefresh,{timeout:4500});else setTimeout(scheduleHealthRefresh,2500);
// Root Basket is fetched only when the strict home ranking or its dedicated tab needs it.
setInterval(()=>{if(document.visibilityState==='visible'){load();scheduleHealthRefresh()}},300000);window.addEventListener('online',()=>load());document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')load()});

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
function updateCurrencyButtons(){const unit=window.__tzCurrencyMode==='usd'?'USD':'TAO';const labels={'tz-price-unit-heading':'Prix α / '+unit,'tz-emission-unit-heading':'Émission '+unit,'tz-reserve-unit-heading':'Réserve '+unit};for(const [id,label] of Object.entries(labels)){const node=$(id);if(node)node.textContent=label}document.querySelectorAll('[data-tz-currency]').forEach(b=>{const active=b.dataset.tzCurrency===window.__tzCurrencyMode;b.classList.toggle('active',active);b.setAttribute('aria-pressed',active?'true':'false')})}
function setCurrencyMode(mode){if(!['tao','usd'].includes(mode))return;window.__tzCurrencyMode=mode;try{localStorage.setItem('taozoom:currency',mode)}catch(_){}updateCurrencyButtons();if(typeof render==='function'&&all.length)render();if(selected!==null&&$('modal')?.classList.contains('open'))openDetail(selected);window.dispatchEvent(new CustomEvent('tz-currency-changed',{detail:{mode,taoUsd:window.__tzTaoUsd}}))}
document.querySelectorAll('[data-tz-currency]').forEach(b=>b.addEventListener('click',()=>setCurrencyMode(b.dataset.tzCurrency)));updateCurrencyButtons();window.tzSetCurrencyMode=setCurrencyMode;


// Public, narrowly scoped hooks for the Explorer recovery module.
window.tzReloadExplorer=()=>load();
window.tzRenderExplorer=()=>{if(all.length)render();return all.length};
window.tzGetExplorerStatus=()=>({subnets:all.length,rows:document.querySelectorAll('#rows tr[data-id]').length,loading:apiLoading,lastSuccess:lastSuccessfulLoad});
window.tzOpenSubnetDetail=id=>openDetail(Number(id));
window.tzGetHomeData=()=>({subnets:all.map(x=>({netuid:x.netuid,name:x.name,symbol:x.symbol,price:x.price,change24:x.change24,change7:x.change7,change30:x.change30})),taoUsd:Number(window.__tzTaoUsd)||null});



