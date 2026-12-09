(()=>{
'use strict';
const PROXY='/api/data?path=';
const $=id=>document.getElementById(id);
const fmt=(v,d=2)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d});
const signed=(v,d=2)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':(Number(v)>0?'+':'')+fmt(v,d);
const colors={blue:'#79b8ff',green:'#55d6a0',violet:'#b69cff',gold:'#e7b45b',red:'#ff7185',cyan:'#54d5df'};
const charts={};let loaded=false,requestNo=0,activeRows=[],activePeriod='1d',chartLoadPromise=null;
async function ensureChart(){
 if(window.Chart)return window.Chart;
 if(chartLoadPromise)return chartLoadPromise;
 chartLoadPromise=(async()=>{
  const sources=[
   'https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js',
   'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.4/chart.umd.min.js',
   'https://unpkg.com/chart.js@4.4.4/dist/chart.umd.min.js'
  ];
  let lastError=null;
  for(const src of sources){
   try{
    await new Promise((resolve,reject)=>{
     const script=document.createElement('script');
     const timer=setTimeout(()=>{script.remove();reject(Error('Délai dépassé'))},12000);
     script.src=src;script.async=true;
     script.onload=()=>{clearTimeout(timer);resolve()};
     script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('Source indisponible'))};
     document.head.appendChild(script);
    });
    if(window.Chart)return window.Chart;
   }catch(error){lastError=error}
  }
  throw Error('Bibliothèque graphique indisponible depuis les trois sources ('+(lastError?.message||'erreur inconnue')+')');
 })();
 try{return await chartLoadPromise}catch(error){chartLoadPromise=null;throw error}
}
const series={
 allocation:[['root_stake_tao','Root',colors.violet],['subnets_stake_tao','Pools subnet',colors.green],['outside_pools_tao','Hors pools',colors.gold],['available_tao','Disponible',colors.blue]],
 flows:[['pools_from_chain_tao','Émission chaîne',colors.gold],['pools_from_miners_tao','Mineurs',colors.green],['pools_from_owners_tao','Propriétaires',colors.blue],['pools_from_stakers_tao','Participants en staking',colors.violet],['pools_from_root_claims_tao','Réclamations Root',colors.red],['pools_from_protocol_tao','Protocole',colors.cyan]],
 issuance:[['total_issuance_tao','Émission totale',colors.gold],['issued_since_dtao_tao','Émis depuis dTAO',colors.blue],['injected_since_dtao_tao','Injecté dans les pools',colors.green]],
 alpha:[['median_alpha_price','Prix médian α',colors.violet],['mean_alpha_price','Prix moyen α',colors.green]],
 shares:[['subnets_share_pct','Subnets',colors.green],['root_share_pct','Root',colors.violet],['wallets_share_pct','Wallets',colors.gold]],
 baskets:[['basket_spot_nav_tao','NAV au prix spot',colors.blue],['basket_nav_tao','NAV réalisable',colors.green]],
 basketFlows:[['basket_deposited_tao','Dépôts cumulés',colors.gold],['basket_redeemed_tao','Retraits cumulés',colors.red]],
 reserveCompare:[['subnets_stake_tao','Réserves des pools',colors.green],['injected_since_dtao_tao','TAO injecté depuis dTAO',colors.blue]],
 reserveGap:[['reserves_vs_injected_pct','Réserves vs injection',colors.cyan],['reserves_vs_issued_pct','Réserves vs émission',colors.violet]],
 cumulative:[['cumulative_volume_tao','Volume cumulé',colors.gold]],
 activity:[['stake_trades','Transactions de mise en jeu',colors.blue]],
 breadth:[['priced_subnets','Subnets avec prix actif',colors.green]],
 alphaSum:[['sum_alpha_price','Somme des prix Alpha',colors.violet]],
 basketFootprint:[['basket_root_pct','Valeur des paniers / position Root',colors.gold]],
 basketFunds:[['basket_funds','Fonds Beta suivis',colors.cyan]]
};
const additive=new Set(['pools_from_chain_tao','pools_from_miners_tao','pools_from_owners_tao','pools_from_stakers_tao','pools_from_root_claims_tao','pools_from_protocol_tao','volume_tao','net_flow_tao','stake_trades']);
function dateLabel(s,full=false,period=activePeriod){const d=new Date(s);if(Number.isNaN(d.getTime()))return String(s??'');const options=full?{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}:period==='all'?{day:'2-digit',month:'2-digit',year:'2-digit'}:{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'};return d.toLocaleString('fr-FR',options)}
function dateWindow(p){const now=new Date(),to=now.toISOString();if(p==='all')return{from:'2025-02-13T00:00:00Z',to,resolution:'day'};if(p==='1h'){const start=new Date(now);start.setUTCHours(0,0,0,0);return{from:start.toISOString(),to,resolution:'hour'}}const hours={'4h':4,'1d':24,'7d':168,'14d':336,'30d':720};if(hours[p])return{from:new Date(now.getTime()-hours[p]*3600000).toISOString(),to,resolution:'hour'};if(p==='3m')return{from:new Date(now.getTime()-90*86400000).toISOString(),to,resolution:'4h'};return{from:new Date(now.getTime()-365*86400000).toISOString(),to,resolution:'day'}}
const CENTRAL_SNAPSHOT_URL='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_market_snapshots';
const CENTRAL_SNAPSHOT_KEY='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
async function readCentralMetricsSnapshot(dataset,signal){
 const q=new URLSearchParams({select:'payload,captured_at',dataset:'eq.'+dataset,order:'snapshot_slot.desc',limit:'1'});
 const response=await fetch(CENTRAL_SNAPSHOT_URL+'?'+q.toString(),{headers:{apikey:CENTRAL_SNAPSHOT_KEY,Authorization:'Bearer '+CENTRAL_SNAPSHOT_KEY,Accept:'application/json'},cache:'no-store',signal});
 if(!response.ok)throw Error('Snapshot central HTTP '+response.status);
 const rows=await response.json(),row=Array.isArray(rows)?rows[0]:null;
 if(!row?.payload)return null;
 const at=Date.parse(row.captured_at);
 return {payload:row.payload,at:Number.isFinite(at)?at:0,age:Number.isFinite(at)?Math.max(0,Date.now()-at):Infinity};
}
function markCentralMetrics(dataset,snapshot,stale){
 window.__tzMetricsCentralAges=window.__tzMetricsCentralAges||{};
 window.__tzMetricsCentralAges[dataset]=snapshot.age;
 if(stale)window.__tzMetricsCentralStale=true;
}
async function getJSON(path,params,signal){
 const q=new URLSearchParams(params||{}),route='taoswap/'+path+(q.size?'?'+q.toString():'');
 const url=PROXY+encodeURIComponent(route);
 const isCurrent=path==='network-metrics/';
 const isThirtyDayHistory=path==='network-metrics/history/'&&params?.resolution==='hour'&&Date.parse(params?.date_from||'')>=Date.now()-30*86400000;
 const dataset=isCurrent?'taoswap_network_metrics':isThirtyDayHistory?'taoswap_network_history_30d':null;
 const ttl=isCurrent?30*60000:26*60*60000;
 let central=null;
 if(dataset){
  try{
   central=await readCentralMetricsSnapshot(dataset,signal);
   if(central&&central.age<=ttl){markCentralMetrics(dataset,central,false);return central.payload}
  }catch(error){console.warn('Snapshot central Taoswap indisponible',error.message)}
 }
 try{
  const response=await fetch(url,{method:'GET',headers:{Accept:'application/json'},cache:'no-store',signal});
  if(!response.ok){let msg='HTTP '+response.status;try{const j=await response.json();msg=j.detail||j.message||j.error||msg}catch{}throw Error(msg)}
  return await response.json();
 }catch(error){
  if(dataset){
   try{
    central=central||await readCentralMetricsSnapshot(dataset,signal);
    if(central?.payload){markCentralMetrics(dataset,central,central.age>ttl);return central.payload}
   }catch(snapshotError){console.warn('Aucun snapshot Taoswap exploitable',snapshotError.message)}
  }
  throw error;
 }
}
const METRICS_CACHE_PREFIX='tz-metrics-snapshot-v1:';
function readMetricsCache(period){try{return JSON.parse(localStorage.getItem(METRICS_CACHE_PREFIX+period)||'null')}catch(e){return null}}
function saveMetricsCache(period,value){try{localStorage.setItem(METRICS_CACHE_PREFIX+period,JSON.stringify(value))}catch(e){}}
function chartRows(rows){return rows}
function tooltipTitle(items){const i=items?.[0]?.dataIndex;return i==null?'':dateLabel(activeRows[i]?.time,true)}
function makeChart(id,rows,defs,opts={}){const cv=$(id);if(!cv)throw Error('Graphique manquant : '+id);if(!window.Chart)throw Error('Chart.js ne s’est pas chargé');if(charts[id])charts[id].destroy();const labels=rows.map(r=>r.time),datasets=defs.map(([key,label,color])=>({label,data:rows.map(r=>r[key]===null||r[key]===undefined?null:Number(r[key])),borderColor:color,backgroundColor:opts.type==='bar'?color+'F0':color+'30',borderWidth:opts.type==='bar'?1.5:2.4,borderCapStyle:'round',borderJoinStyle:'round',pointRadius:rows.length<=2?3:0,pointHoverRadius:5,pointHitRadius:12,spanGaps:false,tension:.24,fill:!!opts.fill,yAxisID:opts.dual&&key==='net_flow_tao'?'y1':'y',...(opts.type==='bar'?{borderWidth:1.2,borderRadius:5,borderSkipped:false,minBarLength:2,maxBarThickness:24,categoryPercentage:.84,barPercentage:.9}:{})}));
const scales={x:{type:'category',ticks:{color:'#91a2b9',maxTicksLimit:10,maxRotation:0,autoSkip:true,callback:(v,i)=>dateLabel(labels[i])},grid:{display:false},border:{color:'#30445d'}},y:{beginAtZero:!!opts.zero,ticks:{color:'#a9bad0',maxTicksLimit:6,callback:v=>fmt(v,opts.decimals??0)+(opts.percent?' %':'')},grid:{color:ctx=>ctx.tick.value===0?'#a7b9cf':'#34465d',lineWidth:ctx=>ctx.tick.value===0?1.6:1},border:{display:false}}};
if(opts.dual)scales.y1={position:'right',beginAtZero:true,ticks:{color:colors.green,maxTicksLimit:5,callback:v=>fmt(v,0)},grid:{drawOnChartArea:false},border:{display:false}};
charts[id]=new Chart(cv.getContext('2d'),{type:opts.type||'line',data:{labels,datasets},options:{responsive:true,maintainAspectRatio:false,normalized:true,animation:{duration:180},interaction:{mode:'index',intersect:false},plugins:{legend:{position:'bottom',labels:{color:'#c7d2e3',usePointStyle:true,pointStyle:'circle',boxWidth:7,boxHeight:7,padding:14,font:{size:11,weight:'600'}}},tooltip:{backgroundColor:'#07111f',borderColor:'#38516d',borderWidth:1,titleColor:'#fff',bodyColor:'#d9e5f4',padding:10,displayColors:true,callbacks:{title:tooltipTitle,label:c=>c.dataset.label+': '+fmt(c.parsed.y,opts.decimals??2)+(opts.percent?' %':opts.unit?' '+opts.unit:'')}}},scales}});
}

function drawAll(raw,period){
 const r=chartRows(raw);activeRows=r;activePeriod=period;
 const tasks=[
  ['tm-allocation-chart',()=>makeChart('tm-allocation-chart',r,series.allocation,{decimals:0,unit:'τ'})],
  ['tm-flows-chart',()=>makeChart('tm-flows-chart',r,series.flows,{type:'bar',zero:true,decimals:1,unit:'τ'})],
  ['tm-volume-chart',()=>makeChart('tm-volume-chart',r,[['volume_tao','Volume échangé',colors.blue],['net_flow_tao','Flux net',colors.green]],{type:'line',zero:true,decimals:1,unit:'τ',dual:true})],
  ['tm-issuance-chart',()=>makeChart('tm-issuance-chart',r,series.issuance,{decimals:0,unit:'τ'})],
  ['tm-alpha-chart',()=>makeChart('tm-alpha-chart',r,series.alpha,{decimals:6,unit:'τ / α'})],
  ['tm-tao-price-chart',()=>makeChart('tm-tao-price-chart',r,[['tao_price_usd','TAO / USD',colors.cyan]],{decimals:2,unit:'$'})],
  ['tm-shares-chart',()=>makeChart('tm-shares-chart',r,series.shares,{percent:true,decimals:1})],
  ['tm-baskets-chart',()=>makeChart('tm-baskets-chart',r,series.baskets,{decimals:0,unit:'τ'})],
  ['tm-basket-flows-chart',()=>makeChart('tm-basket-flows-chart',r,series.basketFlows,{decimals:0,unit:'τ'})],
  ['tm-reserve-compare-chart',()=>makeChart('tm-reserve-compare-chart',r,series.reserveCompare,{decimals:0,unit:'τ'})],
  ['tm-reserve-gap-chart',()=>makeChart('tm-reserve-gap-chart',r,series.reserveGap,{percent:true,decimals:1,zero:true})],
  ['tm-cumulative-chart',()=>makeChart('tm-cumulative-chart',r,series.cumulative,{decimals:0,unit:'τ'})],
  ['tm-activity-chart',()=>makeChart('tm-activity-chart',r,series.activity,{decimals:0,zero:true})],
  ['tm-breadth-chart',()=>makeChart('tm-breadth-chart',r,series.breadth,{decimals:0,zero:true})],
  ['tm-alpha-sum-chart',()=>makeChart('tm-alpha-sum-chart',r,series.alphaSum,{decimals:2,unit:'τ / α'})],
  ['tm-basket-footprint-chart',()=>makeChart('tm-basket-footprint-chart',r,series.basketFootprint,{percent:true,decimals:2})],
  ['tm-basket-funds-chart',()=>makeChart('tm-basket-funds-chart',r,series.basketFunds,{decimals:0,zero:true})]
 ];
 const errors=[];
 for(const [id,render] of tasks){try{render()}catch(error){errors.push(id+': '+error.message)}}
 if(errors.length)throw Error(errors.join(' · '));
}
function sumPeriod(rows,key){
 const vals=rows.map(x=>x[key]);
 return vals.length&&vals.every(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v)))?vals.reduce((s,v)=>s+Number(v),0):null;
}
function kpis(h,rows,period){
 const last=[...rows].reverse().find(x=>x.root_stake_tao!=null||x.subnets_stake_tao!=null)||{};
 $('tm-tao-price').textContent=h.tao_price_usd==null?'—':'$'+fmt(h.tao_price_usd);
 $('tm-tao-change').textContent='Variation 24 h '+signed(h.tao_price_change_24h_pct)+' %';
 $('tm-issuance').textContent=fmt(h.total_issuance_tao,0)+' τ';
 $('tm-marketcap').textContent='Capitalisation '+(h.market_cap_usd==null?'—':'$'+fmt(h.market_cap_usd,0));
 $('tm-root').textContent=fmt(last.root_stake_tao,0)+' τ';
 $('tm-subnets').textContent=fmt(last.subnets_stake_tao,0)+' τ';
 $('tm-volume').textContent=fmt(sumPeriod(rows,'volume_tao'),0)+' τ';
 $('tm-netflow').textContent=signed(sumPeriod(rows,'net_flow_tao'),0)+' τ';
}
function removeMetricsFallback(){
 const box=$('tz-metrics-data-fallback');
 if(box)box.remove();
}

async function load(force=false){
 const seq=++requestNo,period=activePeriod,oldText=$('tz-metrics-updated').textContent,saved=readMetricsCache(activePeriod);
 window.__tzMetricsCentralAges={};window.__tzMetricsCentralStale=false;
 $('tz-metrics-error').style.display='none';$('tz-metrics-updated').textContent='Chargement des données Taoswap…';
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),60000);
 try{
  let w=dateWindow(period);
  const [h,d]=await Promise.all([
   getJSON('network-metrics/',{},controller.signal),
   getJSON('network-metrics/history/',{date_from:w.from,date_to:w.to,resolution:w.resolution},controller.signal)
  ]);
  const centralAgesForCache=Object.values(window.__tzMetricsCentralAges||{});
  const cacheSavedAt=centralAgesForCache.length?Date.now()-Math.max(...centralAgesForCache):Date.now();
  saveMetricsCache(period,{savedAt:cacheSavedAt,h,d,from:w.from,to:w.to,resolution:w.resolution});
  if(seq!==requestNo)return;
  // The API accepts ISO instants but currently returns the full UTC day;
  // apply the exact rolling window locally so 6h/12h/24h are genuinely short.
  const from=Date.parse(w.from),to=Date.parse(w.to);
  let rows=(Array.isArray(d.results)?d.results:[]).filter(row=>{
   const t=Date.parse(row.time);return Number.isFinite(t)&&t>=from&&t<=to;
  });
  // Les snapshots sont horaires, mais le dernier point de l'heure en cours peut être incomplet.
  // Pour 1H, ancrer la fenêtre sur le dernier snapshot complet et afficher les deux bornes horaires disponibles.
  if(period==='1h'){
   const complete=rows.filter(row=>row.root_stake_tao!=null&&row.subnets_stake_tao!=null);
   if(complete.length){const anchor=Date.parse(complete[complete.length-1].time);rows=rows.filter(row=>{const t=Date.parse(row.time);return t>=anchor-3600000&&t<=anchor;});}
  }
  if(!rows.length)throw Error('Aucun snapshot horaire exploitable pour cette période');
  kpis(h,rows,period);
  try{
   await ensureChart();drawAll(rows,period);
   removeMetricsFallback();
   $('tz-metrics-error').style.display='none';
   const centralAges=Object.values(window.__tzMetricsCentralAges||{}),centralAge=centralAges.length?Math.max(...centralAges):null;
   const centralAgeLabel=centralAge===null?'':centralAge<3600000?Math.max(1,Math.round(centralAge/60000))+' min':Math.floor(centralAge/3600000)+' h '+Math.floor((centralAge%3600000)/60000)+' min';
   if(window.__tzMetricsCentralStale){
    $('tz-metrics-error').textContent='Le fournisseur Taoswap est indisponible. Dernier instantané central conservé : '+centralAgeLabel+'.';
    $('tz-metrics-error').style.display='block';
    $('tz-metrics-updated').textContent='Instantané central de secours · '+rows.length+' points · '+centralAgeLabel;
   }else if(centralAge!==null){
    $('tz-metrics-updated').textContent='Instantanés centralisés · '+rows.length+' points · '+centralAgeLabel;
   }else{
    $('tz-metrics-updated').textContent='Données réseau · '+rows.length+' points affichés · '+w.resolution+' · actualisé '+new Date().toLocaleTimeString('fr-FR');
   }
  }catch(chartError){
   removeMetricsFallback();
   $('tz-metrics-error').textContent='Les données sont reçues, mais certains graphiques ne sont pas disponibles : '+chartError.message+'.';
   $('tz-metrics-error').style.display='block';
   $('tz-metrics-updated').textContent='Données réseau · '+rows.length+' points reçus · graphiques indisponibles';
  }
  loaded=true;
 }catch(e){
  if(seq!==requestNo)return;
  if(saved&&saved.h&&Array.isArray(saved.d?.results)){
   const cachedWindow={from:saved.from,to:saved.to,resolution:saved.resolution};
   const from=Date.parse(cachedWindow.from),to=Date.parse(cachedWindow.to);
   const cachedRows=saved.d.results.filter(row=>{const t=Date.parse(row.time);return Number.isFinite(t)&&t>=from&&t<=to;});
   if(cachedRows.length){
    try{
     kpis(saved.h,cachedRows,period);
     try{await ensureChart();drawAll(cachedRows,period);const fallback=$('tz-metrics-data-fallback');if(fallback)fallback.style.display='none';}
     catch(chartError){removeMetricsFallback();$('tz-metrics-error').textContent='Graphiques indisponibles avec le cache : '+chartError.message;$('tz-metrics-error').style.display='block';}
     loaded=true;
     const age=Math.max(0,Date.now()-(Number(saved.savedAt)||Date.now())),minutes=Math.floor(age/60000),ageLabel=minutes<60?minutes+' min':Math.floor(minutes/60)+' h '+(minutes%60)+' min';
     $('tz-metrics-error').textContent='Le fournisseur de données est indisponible ('+(e.name==='AbortError'?'délai dépassé':e.message)+'). Les dernières données enregistrées localement sont affichées ; elles datent de '+ageLabel+'.';
     $('tz-metrics-error').style.display='block';
     $('tz-metrics-updated').textContent='Cache local de secours · '+cachedRows.length+' points · '+ageLabel+' de retard';
     return;
    }catch(cacheError){}
   }
  }
  $('tz-metrics-error').textContent='Chargement impossible : '+(e.name==='AbortError'?'délai dépassé':e.message)+'. Aucune donnée récente ou cache local exploitable.';
  $('tz-metrics-error').style.display='block';
  $('tz-metrics-updated').textContent=oldText==='En attente du chargement'?'Données indisponibles':'Dernières données conservées';
 }finally{clearTimeout(timeout);}
}
window.tzLoadTaoswapMetrics=()=>load(false);
const periodBar=$('tz-metrics-periods');
function setPeriod(period){activePeriod=period;periodBar?.querySelectorAll('[data-period]').forEach(button=>{const active=button.dataset.period===period;button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',active?'true':'false')});load(true)}
periodBar?.addEventListener('click',event=>{const button=event.target.closest('[data-period]');if(button&&!button.disabled&&button.dataset.period!==activePeriod)setPeriod(button.dataset.period)});
$('tz-metrics-refresh').addEventListener('click',()=>load(true));
})();