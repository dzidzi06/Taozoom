(()=>{'use strict';
const $=id=>document.getElementById(id);
let period='30d',rows=[],meta={},loading=false,historyLoading=false;
let historyByNetuid={},directorySource='source principale',historyProviderUnavailable=false,historyQuotaBlocked=false;
const PERIODS={'1d':'1 jour UTC clôturé','7d':'7 derniers jours','30d':'30 derniers jours','90d':'90 derniers jours','365d':'365 derniers jours'};
const PERIOD_DAYS={'1d':1,'7d':7,'30d':30,'90d':90,'365d':365};
const HISTORY_TTL=4*60*60*1000,HISTORY_KEY='tz-revenue-history-v2';
const fmt=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('fr-FR',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const rao=v=>v==null||v===''?null:Number(v)/1e9;
const money=v=>v==null?'—':fmt(v)+' τ';
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const buttons=$('tz-revenue-periods');
function setText(id,value){const el=$(id);if(el)el.textContent=value??'—';}
function rowName(r){return r.meta?.display_name||r.display_name||r.name||r.subnet_name||('SN'+r.netuid);}
function historyValue(r,field){return historyByNetuid[String(r.netuid)]?.[period]?.[field]??null;}
function sumHistory(field){let sum=0,count=0;for(const r of rows){if(Number(r.netuid)===0)continue;const v=historyValue(r,field);if(v!=null&&Number.isFinite(v)){sum+=v;count++;}}return {sum:count?sum:null,count,total:rows.filter(r=>Number(r.netuid)>0).length};}
function sumHistoryDailyAverage(field){const result=sumHistory(field),days=PERIOD_DAYS[period]||1;return {...result,sum:result.sum==null?null:result.sum/days};}
function periodField(r,field){if(period!=='30d')return null;const v=r[field];return rao(v);}
function buyTao(r){return periodField(r,'owner_pool_buys_30d_tao_rao')??periodField(r,'owner_buyback_30d_tao_rao');}
function burnTao(r){return periodField(r,'owner_buyback_burn_30d_tao_rao');}
function sumKnown(list,fn){let sum=0,n=0;for(const r of list){const v=fn(r);if(v!=null&&Number.isFinite(v)){sum+=v;n++;}}return n?sum:null;}
function dailyComponent(r,key){const x=r.emission?.by_component_1d_rao||{};return rao(x[key]);}
function dailyAverage(v){const days=PERIOD_DAYS[period]||1;return v==null?null:v/days;}
function flowValue(r){
 const d=PERIOD_DAYS[period];if(!d||![7,30].includes(d))return null;
 const names=['net_flow_'+d+'d_tao_rao','net_flow_'+d+'d_rao','net_tao_flow_'+d+'d_rao','pool_net_flow_'+d+'d_tao_rao','tao_net_flow_'+d+'d_rao'];
 for(const k of names)if(r[k]!=null)return rao(r[k]);
 const k=Object.keys(r).find(x=>x.includes(d+'d')&&/net.*flow|flow.*net/.test(x)&&/rao$/.test(x));
 return k?rao(r[k]):null;
}
function readLocalCache(fromDay){
 try{const c=JSON.parse(localStorage.getItem(HISTORY_KEY)||'null');if(c&&c.fromDay===fromDay&&Date.now()-c.savedAt<HISTORY_TTL&&c.byNetuid)return c.byNetuid;}catch(e){}
 return {};
}
function saveLocalCache(fromDay){
 try{localStorage.setItem(HISTORY_KEY,JSON.stringify({fromDay,savedAt:Date.now(),byNetuid:historyByNetuid}));}catch(e){/* CDN cache remains available even if browser storage is full. */}
}
function aggregateHistory(data){
 const arr=Array.isArray(data)?data.slice().sort((a,b)=>String(a.day).localeCompare(String(b.day))):[];
 const out={};
 for(const [key,n] of Object.entries(PERIOD_DAYS)){
  const slice=arr.slice(-n),complete=slice.length===n;
  const sumField=field=>{
   if(!complete)return null;let total=0;
   for(const day of slice){if(day[field]==null)return null;const v=Number(day[field]);if(!Number.isFinite(v))return null;total+=v/1e9;}
   return total;
  };
  out[key]={ownerCutAlpha:sumField('owner_cut_alpha_rao'),ownerCutTao:sumField('owner_cut_spot_tao_rao'),ownerDivAlpha:sumField('owner_validator_dividends_alpha_rao'),ownerDivTao:sumField('owner_validator_dividends_spot_tao_rao'),registrationTao:sumField('recycled_registration_tao_rao'),coverageDays:slice.length,complete};
 }
 return out;
}
async function loadRevenueHistory(){
 if(historyLoading)return;if(historyProviderUnavailable){render();return;}historyLoading=true;
 const now=new Date(),from=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));from.setUTCDate(from.getUTCDate()-365);
 const fromDay=from.toISOString().slice(0,10);
 historyByNetuid=readLocalCache(fromDay);
 const pending=rows.filter(r=>Number(r.netuid)>0&&!historyByNetuid[String(r.netuid)]);
 if(!pending.length){historyLoading=false;render();return;}
 let next=0,done=0,failed=0;
 const workers=Array.from({length:5},async()=>{
  while(next<pending.length&&!historyProviderUnavailable){
   const item=pending[next++],netuid=Number(item.netuid);
   try{
    const path='bittensor-ai/subnets/'+netuid+'/revenue?from_day='+fromDay;
    const res=await fetch('/api/data?path='+encodeURIComponent(path),{cache:'force-cache'});
    if(!res.ok){const error=new Error('HTTP '+res.status);error.status=res.status;throw error;}
    const payload=await res.json();
    historyByNetuid[String(netuid)]=aggregateHistory(payload.data);
   }catch(e){failed++;if(e.status===429)historyQuotaBlocked=true;if([401,403,429].includes(e.status)||e.status>=500||!e.status)historyProviderUnavailable=true;next=pending.length;}
   done++;
   if(done%10===0||done===pending.length){
    saveLocalCache(fromDay);
    setText('tz-revenue-updated','Historique quotidien : '+done+'/'+pending.length+' subnets traités · '+failed+' indisponibles');
   }
  }
 });
 await Promise.all(workers);
 saveLocalCache(fromDay);
 historyLoading=false;
 render();
}

let gammaByNetuid={},gammaLoading=false,gammaRequestQueue=Promise.resolve(),gammaLastRequest=0;
const GAMMA_TTL=4*60*60*1000,GAMMA_KEY='tz-revenue-gamma-v2',GAMMA_PAGE_SIZE=100,GAMMA_MAX_PAGES=25;
const GAMMA_SERVICES_KEY='tz-revenue-services-v1';
let gammaServicesData=null,gammaServicesError=null,gammaServicesLoading=false;
function gammaReadCache(){try{const c=JSON.parse(localStorage.getItem(GAMMA_KEY)||'null');if(c&&Date.now()-c.savedAt<GAMMA_TTL&&c.byNetuid)return c.byNetuid;}catch(e){}return {};}
function gammaSaveCache(){try{localStorage.setItem(GAMMA_KEY,JSON.stringify({savedAt:Date.now(),byNetuid:gammaByNetuid}));}catch(e){}}
function gammaWindow(){const days=PERIOD_DAYS[period]||30,now=new Date(),end=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());return {from:end-days*86400000,to:end};}
function gammaPace(){
 const next=gammaRequestQueue.then(async()=>{const delay=Math.max(0,320-(Date.now()-gammaLastRequest));if(delay)await new Promise(resolve=>setTimeout(resolve,delay));gammaLastRequest=Date.now();});
 gammaRequestQueue=next.catch(()=>{});return next;
}
async function fetchGammaSubnet(netuid){
 const now=new Date(),end=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()),w={from:end-365*86400000,to:end},events=[],seen=new Set();let page=1,hasNext=true,exhausted=false,oldestTs=Infinity;
 while(hasNext&&page<=GAMMA_MAX_PAGES){
  const path='taoswap/v1/gamma/?netuid='+encodeURIComponent(netuid)+'&page_size='+GAMMA_PAGE_SIZE+'&page='+page;
  await gammaPace();
  const res=await fetch('/api/data?path='+encodeURIComponent(path),{headers:{accept:'application/json'},cache:'force-cache'});
  if(!res.ok){const error=new Error('TaoSwap Gamma HTTP '+res.status);error.status=res.status;throw error;}
  const payload=await res.json(),batch=Array.isArray(payload.results)?payload.results:[];
  if(!batch.length){exhausted=true;break;}
  for(const ev of batch){const ts=ev.timestamp?Date.parse(ev.timestamp):NaN;if(Number.isFinite(ts)){oldestTs=Math.min(oldestTs,ts);const key=String(ev.block)+'-'+String(ev.event_idx??ev.extrinsic_idx??events.length);if(!seen.has(key)){seen.add(key);events.push(ev);}}}
  hasNext=payload.pagination?.has_next===true;
  if(!hasNext){exhausted=true;break;}
  if(Number.isFinite(oldestTs)&&oldestTs<=w.from)break;
  page++;
 }
 events.sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp));
 return {events,oldestTs:Number.isFinite(oldestTs)?oldestTs:null,exhausted:exhausted||!hasNext,savedAt:Date.now(),pageLimitReached:hasNext&&page>GAMMA_MAX_PAGES};
}
async function loadGammaHistory(){
 if(gammaLoading)return;gammaLoading=true;gammaByNetuid=gammaReadCache();
 const pending=rows.filter(r=>Number(r.netuid)>0&&!gammaByNetuid[String(r.netuid)]);
 let next=0,done=0,failed=0;
 const workers=Array.from({length:4},async()=>{while(next<pending.length){const r=pending[next++],id=String(r.netuid);try{gammaByNetuid[id]=await fetchGammaSubnet(Number(id));}catch(e){failed++;gammaByNetuid[id]={events:[],oldestTs:null,exhausted:false,error:e.message,status:e.status||null,savedAt:Date.now()};}done++;if(done%5===0||done===pending.length){gammaSaveCache();setText('tz-revenue-updated','Gamma : '+done+'/'+pending.length+' subnets traités · '+failed+' indisponibles');}}});
 await Promise.all(workers);gammaSaveCache();gammaLoading=false;
}
function gammaServicesReadCache(){try{const c=JSON.parse(localStorage.getItem(GAMMA_SERVICES_KEY)||'null');if(c&&Date.now()-c.savedAt<GAMMA_TTL&&Array.isArray(c.results))return c;}catch(e){}return null;}
async function loadGammaServices(){
 if(gammaServicesLoading)return;gammaServicesLoading=true;gammaServicesError=null;
 const cached=gammaServicesReadCache();if(cached){gammaServicesData=cached;gammaServicesLoading=false;return;}
 try{
  const path='taoswap/v1/gamma/services/';
  const res=await fetch('/api/data?path='+encodeURIComponent(path),{headers:{accept:'application/json'},cache:'force-cache'});
  if(!res.ok){const error=new Error('Crédits de service HTTP '+res.status);error.status=res.status;throw error;}
  const payload=await res.json();if(!Array.isArray(payload.results))throw new Error('Réponse Gamma services invalide');
  gammaServicesData={results:payload.results,savedAt:Date.now()};
  try{localStorage.setItem(GAMMA_SERVICES_KEY,JSON.stringify(gammaServicesData));}catch(e){}
 }catch(e){gammaServicesError=e.message;gammaServicesData=null;}
 finally{gammaServicesLoading=false;}
}
function gammaTotalsFor(r){
 const item=gammaByNetuid[String(r.netuid)];if(!item||item.error)return null;const w=gammaWindow(),covered=item.exhausted||(item.oldestTs!=null&&item.oldestTs<=w.from);if(!covered)return null;
 const totals={minted:0,spent:0,paidTao:0,burnedAlpha:0,fromStake:0,fromEmission:0};
 for(const ev of item.events||[]){const ts=Date.parse(ev.timestamp);if(!Number.isFinite(ts)||ts<w.from||ts>=w.to)continue;const g=Number(ev.gamma||0)/1e9;
  if(ev.kind==='mint'||ev.kind==='mint_with_stake'||ev.kind==='emission_mint'){totals.minted+=g;if(ev.kind==='mint')totals.paidTao+=Number(ev.tao_rao||0)/1e9;if(ev.kind==='mint'||ev.kind==='mint_with_stake')totals.burnedAlpha+=Number(ev.alpha_rao||0)/1e9;if(ev.kind==='mint_with_stake')totals.fromStake+=g;if(ev.kind==='emission_mint')totals.fromEmission+=g;}
  else if(ev.kind==='spend')totals.spent+=g;
 }
 return totals;
}
function gammaFmt(v){return v==null?'—':fmt(v)+' γ';}
function sumGamma(field){let sum=0,count=0,total=rows.filter(r=>Number(r.netuid)>0).length;for(const r of rows){if(Number(r.netuid)===0)continue;const g=gammaTotalsFor(r);if(g){sum+=g[field];count++;}}return {sum:count?sum:null,count,total};}
function renderGammaServices(){
 const status=$('tz-gamma-services-status'),body=$('tz-gamma-services-rows');
 if(!status||!body)return;
 if(gammaServicesLoading&&!gammaServicesData){status.textContent='Chargement des crédits consommés par les services…';body.innerHTML='<tr><td colspan="4">Récupération des services Gamma…</td></tr>';return;}
 if(gammaServicesError&&!gammaServicesData){status.textContent='Données de service indisponibles : '+gammaServicesError+'. Réessayez avec Actualiser.';body.innerHTML='<tr><td colspan="4">Aucune donnée reçue de la source publique.</td></tr>';return;}
 if(!gammaServicesData){status.textContent='En attente des données de service…';return;}
 const totals=new Map();
 for(const x of gammaServicesData.results){const id=Number(x.netuid);if(!Number.isInteger(id)||id<1||id>131)continue;const v=totals.get(id)||{spent:0,services:0,hotkeys:0};v.spent+=Number(x.spent||0)/1e9;v.services++;v.hotkeys+=Number(x.hotkeys_count||0);totals.set(id,v);}
 const list=[...totals.entries()].map(([netuid,v])=>({netuid,...v})).sort((a,b)=>b.spent-a.spent);
 const totalSpent=list.reduce((s,x)=>s+x.spent,0),totalServices=list.reduce((s,x)=>s+x.services,0);
 status.textContent=list.length+' subnets avec services · '+totalServices+' services référencés · '+fmt(totalSpent)+' γ consommés cumulés depuis leur enregistrement. Ce cumul n’est pas limité à la période sélectionnée.';
 body.innerHTML=list.slice(0,20).map(x=>'<tr><td><b>'+safe(rowName(rows.find(r=>Number(r.netuid)===x.netuid)||{netuid:x.netuid}))+'</b><small>SN'+x.netuid+'</small></td><td>'+gammaFmt(x.spent)+'</td><td>'+fmt(x.services,0)+'</td><td>'+fmt(x.hotkeys,0)+'</td></tr>').join('')||'<tr><td colspan="4">Aucun service publié ou aucune dépense enregistrée.</td></tr>';
}
function render(){
 const q=($('tz-revenue-search')?.value||'').trim().toLowerCase();
 const sort=$('tz-revenue-sort')?.value||'revenue';
 let shown=rows.filter(r=>(rowName(r)+' '+r.netuid).toLowerCase().includes(q));
 shown.sort((a,b)=>{
  const ah=historyByNetuid[String(a.netuid)]?.[period]?.ownerCutTao||0,bh=historyByNetuid[String(b.netuid)]?.[period]?.ownerCutTao||0;
  if(sort==='coverage')return Number(!!historyByNetuid[String(b.netuid)])-Number(!!historyByNetuid[String(a.netuid)]);
  if(sort==='company')return 0;
  return bh-ah;
 });
 const label=PERIODS[period]||PERIODS['30d'];
 $('tz-revenue-rows').innerHTML=shown.length?shown.map(r=>{
  const h=historyByNetuid[String(r.netuid)]?.[period]||{};
  const pool=buyTao(r),burn=burnTao(r),gamma=gammaTotalsFor(r);
  const coverage=h.coverageDays||0,required=PERIOD_DAYS[period];
  const sourceTag=h.complete?'Complet · '+coverage+' j':coverage?'Partiel · '+coverage+'/'+required+' j':'Non disponible';
  return '<tr><td><b>'+safe(rowName(r))+'</b><small>SN'+safe(r.netuid)+'</small></td><td>'+money(dailyAverage(h.ownerCutTao))+'</td><td>'+money(dailyAverage(h.ownerDivTao))+'</td><td>'+money(dailyAverage(h.registrationTao))+'</td><td>'+money(pool)+'</td><td>'+money(burn)+'</td><td><span class="tz-revenue-tag">Non communiqué</span></td><td>'+gammaFmt(gamma?.minted??null)+'</td><td>'+gammaFmt(gamma?.spent??null)+'</td><td>'+money(gamma?.paidTao??null)+'</td><td><span class="tz-revenue-tag">Blockchain · '+sourceTag+' · Gamma '+(gamma?'complet':'indisponible')+'</span></td></tr>';
 }).join(''):'<tr><td colspan="11">Aucune donnée disponible pour ce filtre.</td></tr>';
 const owner=sumHistoryDailyAverage('ownerCutTao'),dividends=sumHistoryDailyAverage('ownerDivTao'),recycled=sumHistoryDailyAverage('registrationTao');
 const gm=sumGamma('minted'),gs=sumGamma('spent'),gt=sumGamma('paidTao'),ga=sumGamma('burnedAlpha'),gsk=sumGamma('fromStake'),gem=sumGamma('fromEmission');
 renderGammaServices();
 setText('tr-gamma-minted',gammaFmt(gm.sum));setText('tr-gamma-spent',gammaFmt(gs.sum));setText('tr-gamma-tao',money(gt.sum));setText('tr-gamma-alpha',ga.sum==null?'—':fmt(ga.sum)+' α');setText('tr-gamma-stake',gammaFmt(gsk.sum));setText('tr-gamma-emission',gammaFmt(gem.sum));
 setText('tz-gamma-coverage','Couverture Gamma : '+gm.count+'/'+gm.total+' subnets complets sur la période. Données publiques agrégées ; cache local de 4 h. Les périodes incomplètes ou les requêtes en échec restent indisponibles.');
 setText('tr-onchain',money(owner.sum));setText('tr-buybacks',money(dividends.sum));setText('tr-emission-ratio',money(recycled.sum));setText('tr-company','Non communiqué');
 const ownerAlpha=sumHistoryDailyAverage('ownerCutAlpha'),dividendAlpha=sumHistoryDailyAverage('ownerDivAlpha');
 const miner=sumKnown(rows,r=>dailyComponent(r,'miner_incentive'));
 setText('tr-nature-owner',ownerAlpha.sum==null?'—':fmt(ownerAlpha.sum)+' α');
 setText('tr-nature-validator',dividendAlpha.sum==null?'—':fmt(dividendAlpha.sum)+' α');
 setText('tr-nature-miner',miner==null?'—':fmt(miner)+' α');
 setText('tr-nature-pool',period==='30d'?money(sumKnown(rows,buyTao)):'—');
 setText('tr-nature-burn',period==='30d'?money(sumKnown(rows,burnTao)):'—');
 setText('tr-nature-registration',money(recycled.sum));
 const flow=money(sumKnown(rows,flowValue));
 setText('tr-flow-net30',flow);
 setText('tr-flow-ownerbuy',period==='30d'?money(sumKnown(rows,buyTao)):'—');
 setText('tr-flow-ownerburn',period==='30d'?money(sumKnown(rows,burnTao)):'—');
 setText('tr-flow-registration',money(recycled.sum));
 const coverage=owner.count+'/'+owner.total+' subnets';
 const foot=(id,msg)=>{const el=$(id)?.nextElementSibling;if(el)el.textContent=msg;};
 foot('tr-onchain','Moyenne quotidienne cumulée · '+coverage);
 foot('tr-buybacks','Moyenne quotidienne cumulée · '+dividends.count+'/'+dividends.total+' subnets');
 foot('tr-emission-ratio','Moyenne quotidienne cumulée · '+recycled.count+'/'+recycled.total+' subnets');
 $('tz-revenue-updated').textContent=rows.length+' subnets · '+label+' · '+directorySource+' · couverture de la part du propriétaire '+coverage+(historyProviderUnavailable?' · historique source principale indisponible':'');
 const setPrev=(id,text)=>{const el=$(id)?.previousElementSibling;if(el)el.textContent=text;};
 setPrev('tr-nature-owner','Part du propriétaire · moyenne quotidienne sur '+label+' (alpha)');
 setPrev('tr-nature-validator','Dividendes des validateurs · moyenne quotidienne sur '+label+' (alpha)');
 setPrev('tr-nature-miner','Prime des mineurs · dernier jour fourni (alpha)');
 setPrev('tr-nature-pool','Achats du propriétaire via le pool · 30 j uniquement');
 setPrev('tr-nature-burn','Rachats du propriétaire suivis d’une destruction · 30 j uniquement');
 setPrev('tr-nature-registration','TAO recyclé par inscriptions · moyenne quotidienne sur '+label);
 setPrev('tr-flow-net30','Flux net TAO du pool · '+label+' (7 j / 30 j uniquement)');
 setPrev('tr-flow-ownerbuy','Achats bruts du propriétaire · 30 j uniquement');
 setPrev('tr-flow-ownerburn','Rachats du propriétaire suivis d’une destruction · 30 j uniquement');
 setPrev('tr-flow-registration','TAO recyclé par inscriptions · '+label);
 $('tz-revenue-status').textContent='Lecture simple : dans « Ce que reçoit le subnet », le propriétaire, les validateurs et inscriptions sont affichés en moyenne quotidienne sur la période choisie ; les mineurs correspondent au dernier montant quotidien fourni. Dans le tableau, les trois premières colonnes sont aussi des moyennes quotidiennes. Les montants en TAO/Alpha décrivent des mouvements internes à Bittensor, pas le chiffre d’affaires des entreprises. Les ventes aux clients sont hors chaîne et restent « Non communiqué » tant qu’une source publique exploitable et datée n’est pas disponible. Couverture de l’historique du propriétaire : '+coverage+'. Les périodes incomplètes restent vides. Les données historiques sont mises en cache 4 h.'+(historyProviderUnavailable?' L’API source principale est limitée ou indisponible'+(historyQuotaBlocked?' (HTTP 429).':' ; les historiques concernés restent vides.')+' Les données Gamma restent disponibles via le fournisseur secondaire.':'');
}
async function load(){
 if(loading)return;loading=true;historyProviderUnavailable=false;historyQuotaBlocked=false;directorySource='source principale';
 $('tz-revenue-status').textContent='Chargement des données économiques…';
 $('tz-revenue-rows').innerHTML='<tr><td colspan="11">Récupération du répertoire des subnets…</td></tr>';
 try{
  let payload=null,directoryError=null;
  try{
   const path='bittensor-ai/subnets?include=buyback,meta,emission';
   const res=await fetch('/api/data?path='+encodeURIComponent(path),{cache:'force-cache'});
   if(!res.ok){const error=new Error('source principale HTTP '+res.status);error.status=res.status;throw error;}
   payload=await res.json();
   rows=Array.isArray(payload.data)?payload.data:[];
   if(!rows.length)throw new Error('Répertoire source principale vide.');
  }catch(error){
   directoryError=error;
   if(error.status===429)historyQuotaBlocked=true;
   if([401,403,429].includes(error.status)||error.status>=500||!error.status)historyProviderUnavailable=true;
   const backup=await fetch('/api/data?path='+encodeURIComponent('subnets/latest'),{cache:'force-cache'});
   if(!backup.ok)throw new Error('source principale indisponible ('+(error.status||error.message)+') et source de secours HTTP '+backup.status);
   const backupPayload=await backup.json();
   const list=Array.isArray(backupPayload._embedded?.subnets)?backupPayload._embedded.subnets:[];
   rows=list.filter(item=>Number(item.netuid)>0&&Number(item.netuid)<=131);
   if(!rows.length)throw new Error('La source de secours n’a fourni aucun subnet exploitable.');
   directorySource='source de secours';
   payload={meta:{source:'tao.com',fallback:true}};
  }
  meta=payload.meta||{};
  loading=false;
  await Promise.all([loadRevenueHistory(),loadGammaHistory(),loadGammaServices()]);
  render();
  window.tzRevenueDiagnostics={phase:'connected',connected:true,rows:rows.length,directorySource,historyProviderUnavailable,historyQuotaBlocked,historyRows:Object.keys(historyByNetuid).length,gammaRows:Object.keys(gammaByNetuid).length,gammaFailed:Object.values(gammaByNetuid).filter(x=>x.error).length,gammaServices:gammaServicesData?.results?.length||0,gammaServicesError,period,availablePeriods:Object.keys(PERIODS),directoryError:directoryError?.message||null};
 }catch(err){
  loading=false;
  $('tz-revenue-rows').innerHTML='<tr><td colspan="11">Sources indisponibles : '+safe(err.message)+'. Réessayez plus tard ; aucune valeur fictive ne sera affichée.</td></tr>';
  $('tz-revenue-status').textContent='Impossible de charger le répertoire des subnets depuis les sources principale et de secours. Les données restent indisponibles, sans remplacement par des zéros.';
  $('tz-revenue-updated').textContent='Sources indisponibles';
  window.tzRevenueDiagnostics={phase:'error',connected:false,error:err.message};
 }
}
buttons?.addEventListener('click',e=>{
 const b=e.target.closest('[data-period]');if(!b)return;
 period=b.dataset.period;
 buttons.querySelectorAll('[data-period]').forEach(x=>{const on=x===b;x.classList.toggle('is-active',on);x.setAttribute('aria-pressed',on?'true':'false')});
 render();
});
$('tz-revenue-refresh')?.addEventListener('click',()=>{historyByNetuid={};gammaByNetuid={};gammaServicesData=null;gammaServicesError=null;try{localStorage.removeItem(HISTORY_KEY);localStorage.removeItem(GAMMA_KEY);localStorage.removeItem(GAMMA_SERVICES_KEY)}catch(e){};load()});
$('tz-revenue-search')?.addEventListener('input',render);$('tz-revenue-sort')?.addEventListener('change',render);
window.tzLoadRevenue=()=>{if(!$('tz-revenue'))return;if(!rows.length)load();else render()};
window.tzRevenueDiagnostics={phase:'waiting',connected:false};
})();