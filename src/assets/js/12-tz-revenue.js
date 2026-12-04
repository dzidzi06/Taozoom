(()=>{'use strict';
const $=id=>document.getElementById(id);
let period='30d',rows=[],meta={},loading=false,historyLoading=false;
let historyByNetuid={};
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
function periodField(r,field){if(period!=='30d')return null;const v=r[field];return rao(v);}
function buyTao(r){return periodField(r,'owner_pool_buys_30d_tao_rao')??periodField(r,'owner_buyback_30d_tao_rao');}
function burnTao(r){return periodField(r,'owner_buyback_burn_30d_tao_rao');}
function sumKnown(list,fn){let sum=0,n=0;for(const r of list){const v=fn(r);if(v!=null&&Number.isFinite(v)){sum+=v;n++;}}return n?sum:null;}
function dailyComponent(r,key){const days=PERIOD_DAYS[period];if(!days||days>30)return null;const x=r.emission?.['by_component_'+days+'d_rao']||r.emission?.['by_component_'+(days===1?'1d':days+'d')+'_rao']||{};return rao(x[key]);}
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
 if(historyLoading)return;historyLoading=true;
 const now=new Date(),from=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));from.setUTCDate(from.getUTCDate()-365);
 const fromDay=from.toISOString().slice(0,10);
 historyByNetuid=readLocalCache(fromDay);
 const pending=rows.filter(r=>Number(r.netuid)>0&&!historyByNetuid[String(r.netuid)]);
 if(!pending.length){historyLoading=false;render();return;}
 let next=0,done=0,failed=0;
 const workers=Array.from({length:5},async()=>{
  while(next<pending.length){
   const item=pending[next++],netuid=Number(item.netuid);
   try{
    const path='bittensor-ai/subnets/'+netuid+'/revenue?from_day='+fromDay;
    const res=await fetch('/api/data?path='+encodeURIComponent(path),{cache:'force-cache'});
    if(!res.ok)throw new Error('HTTP '+res.status);
    const payload=await res.json();
    historyByNetuid[String(netuid)]=aggregateHistory(payload.data);
   }catch(e){failed++;}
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
  const pool=buyTao(r),burn=burnTao(r);
  const coverage=h.coverageDays||0,required=PERIOD_DAYS[period];
  const sourceTag=h.complete?'Complet · '+coverage+' j':coverage?'Partiel · '+coverage+'/'+required+' j':'Non disponible';
  return '<tr><td><b>'+safe(rowName(r))+'</b><small>SN'+safe(r.netuid)+'</small></td><td>'+money(h.ownerCutTao)+'</td><td>'+money(h.ownerDivTao)+'</td><td>'+money(h.registrationTao)+'</td><td>'+money(pool)+'</td><td>'+money(burn)+'</td><td>Non publié</td><td><span class="tz-revenue-tag">'+sourceTag+'</span></td></tr>';
 }).join(''):'<tr><td colspan="8">Aucune donnée disponible pour ce filtre.</td></tr>';
 const owner=sumHistory('ownerCutTao'),dividends=sumHistory('ownerDivTao'),recycled=sumHistory('registrationTao');
 setText('tr-onchain',money(owner.sum));setText('tr-buybacks',money(dividends.sum));setText('tr-emission-ratio',money(recycled.sum));setText('tr-company','Non publié');
 const ownerAlpha=sumHistory('ownerCutAlpha'),dividendAlpha=sumHistory('ownerDivAlpha');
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
 foot('tr-onchain','Somme des subnets couverts · '+coverage);
 foot('tr-buybacks','Somme des subnets couverts · '+dividends.count+'/'+dividends.total);
 foot('tr-emission-ratio','Somme des subnets couverts · '+recycled.count+'/'+recycled.total);
 $('tz-revenue-updated').textContent=rows.length+' subnets · '+label+' · historique quotidien · couverture owner cut '+coverage;
 const setPrev=(id,text)=>{const el=$(id)?.previousElementSibling;if(el)el.textContent=text;};
 setPrev('tr-nature-owner','Owner cut · '+label+' (alpha)');
 setPrev('tr-nature-validator','Dividendes validators · '+label+' (alpha)');
 setPrev('tr-nature-miner','Miner incentive · '+label+' (alpha, si disponible)');
 setPrev('tr-nature-pool','Achats owner via pool · 30 j uniquement');
 setPrev('tr-nature-burn','Buybacks owner par burn · 30 j uniquement');
 setPrev('tr-nature-registration','TAO recyclé par inscriptions · '+label);
 setPrev('tr-flow-net30','Flux net TAO du pool · '+label+' (7 j / 30 j uniquement)');
 setPrev('tr-flow-ownerbuy','Achats bruts owner · 30 j uniquement');
 setPrev('tr-flow-ownerburn','Buybacks owner par burn · 30 j uniquement');
 setPrev('tr-flow-registration','TAO recyclé par inscriptions · '+label);
 $('tz-revenue-status').textContent='Historique quotidien Bittensor.ai : owner cut, dividendes du hotkey owner et TAO recyclé par inscriptions, agrégés sur la période choisie. Les buybacks owner via pool et par burn ne sont publiés ici que sur 30 jours. Les flux nets de pool ne sont disponibles dans le répertoire que sur 7 et 30 jours. Les chiffres d’affaires hors chaîne ne sont pas publiés. Couverture historique owner cut : '+coverage+'. Les périodes incomplètes restent vides. Historique quotidien conservé en cache navigateur et CDN pendant 4 h.';
}
async function load(){
 if(loading)return;loading=true;
 $('tz-revenue-status').textContent='Chargement des données on-chain Bittensor.ai…';
 $('tz-revenue-rows').innerHTML='<tr><td colspan="8">Récupération du répertoire des subnets…</td></tr>';
 try{
  const path='bittensor-ai/subnets?include=buyback,meta,emission';
  const res=await fetch('/api/data?path='+encodeURIComponent(path),{cache:'force-cache'});
  if(!res.ok)throw new Error('API '+res.status);
  const payload=await res.json();rows=Array.isArray(payload.data)?payload.data:[];meta=payload.meta||{};
  if(!rows.length)throw new Error('La source a répondu sans lignes de données.');
  loading=false;
  await loadRevenueHistory();
  render();
  window.tzRevenueDiagnostics={phase:'connected',connected:true,rows:rows.length,historyRows:Object.keys(historyByNetuid).length,period,availablePeriods:Object.keys(PERIODS)};
 }catch(err){
  loading=false;
  $('tz-revenue-rows').innerHTML='<tr><td colspan="8">Source indisponible : '+safe(err.message)+'. Réessayez plus tard ; aucune valeur fictive ne sera affichée.</td></tr>';
  $('tz-revenue-status').textContent='Échec de connexion à Bittensor.ai. Les données restent indisponibles, sans remplacement par des zéros.';
  $('tz-revenue-updated').textContent='API indisponible';
  window.tzRevenueDiagnostics={phase:'error',connected:false,error:err.message};
 }
}
buttons?.addEventListener('click',e=>{
 const b=e.target.closest('[data-period]');if(!b)return;
 period=b.dataset.period;
 buttons.querySelectorAll('[data-period]').forEach(x=>{const on=x===b;x.classList.toggle('is-active',on);x.setAttribute('aria-pressed',on?'true':'false')});
 render();
});
$('tz-revenue-refresh')?.addEventListener('click',()=>{historyByNetuid={};try{localStorage.removeItem(HISTORY_KEY)}catch(e){};load()});
$('tz-revenue-search')?.addEventListener('input',render);$('tz-revenue-sort')?.addEventListener('change',render);
window.tzLoadRevenue=()=>{if(!$('tz-revenue'))return;if(!rows.length)load();else render()};
window.tzRevenueDiagnostics={phase:'waiting',connected:false};
})();