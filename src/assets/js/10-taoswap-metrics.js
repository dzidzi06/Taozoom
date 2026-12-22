(()=>{
'use strict';
const PROXY='/api/data?path=';
const $=id=>document.getElementById(id);
const fmt=(v,d=2)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d});
const compact=(v)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':new Intl.NumberFormat('fr-FR',{notation:'compact',maximumFractionDigits:2}).format(Number(v));
const colors={blue:'#79b8ff',green:'#55d6a0',violet:'#b69cff',gold:'#e7b45b',cyan:'#54d5df'};
const charts={};
let activePeriod='1d',requestNo=0,chartLoadPromise=null;
const CACHE_PREFIX='tz-metrics-snapshot-v3:';
const CACHE_FRESH_MS=10*60*1000;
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
  class TaoZoomCanvasChart{
   constructor(context,config){this.context=context;this.canvas=context?.canvas||context;this.config=config;this.render();this._resize=()=>this.render();window.addEventListener('resize',this._resize)}
   destroy(){window.removeEventListener('resize',this._resize);const ctx=this.canvas?.getContext?.('2d');if(ctx)ctx.clearRect(0,0,this.canvas.width,this.canvas.height)}
   render(){const canvas=this.canvas,ctx=canvas?.getContext?.('2d');if(!ctx)return;const ratio=Math.max(1,Math.min(2,window.devicePixelRatio||1)),w=Math.max(280,canvas.clientWidth||600),h=Math.max(180,canvas.clientHeight||260);canvas.width=w*ratio;canvas.height=h*ratio;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);const pad={l:48,r:16,t:16,b:34},cw=w-pad.l-pad.r,ch=h-pad.t-pad.b,sets=this.config?.data?.datasets||[],all=sets.flatMap(s=>(s.data||[]).map(Number).filter(Number.isFinite));if(!all.length){ctx.fillStyle='#91a2b9';ctx.font='12px sans-serif';ctx.fillText('Aucune donnée exploitable',pad.l,pad.t+24);return}let min=Math.min(0,...all),max=Math.max(...all);if(max===min)max=min+1;const y=v=>pad.t+ch-(v-min)/(max-min)*ch,x=i=>pad.l+(sets[0]?.data?.length>1?i/(sets[0].data.length-1):.5)*cw;ctx.font='10px sans-serif';ctx.fillStyle='#91a2b9';ctx.strokeStyle='#34465d';ctx.lineWidth=1;for(let i=0;i<=4;i++){const yy=pad.t+ch*i/4,val=max-(max-min)*i/4;ctx.beginPath();ctx.moveTo(pad.l,yy);ctx.lineTo(w-pad.r,yy);ctx.stroke();ctx.fillText(new Intl.NumberFormat('fr-FR',{notation:'compact',maximumFractionDigits:1}).format(val),4,yy+3)}for(const set of sets){ctx.beginPath();ctx.strokeStyle=set.borderColor||'#54d5df';ctx.lineWidth=2;let begun=false;(set.data||[]).forEach((raw,i)=>{const v=Number(raw);if(!Number.isFinite(v)){begun=false;return}if(!begun){ctx.moveTo(x(i),y(v));begun=true}else ctx.lineTo(x(i),y(v))});ctx.stroke()}const labels=this.config?.data?.labels||[];ctx.fillStyle='#91a2b9';for(let i=0;i<Math.min(5,labels.length);i++){const ix=Math.round(i*(labels.length-1)/Math.max(1,Math.min(5,labels.length)-1));ctx.fillText(String(labels[ix]||'').slice(5,16),x(ix)-18,h-10)}}
  }
  window.Chart=TaoZoomCanvasChart;
  return window.Chart;
 })();
 try{return await chartLoadPromise}catch(error){chartLoadPromise=null;throw error}
}
function dateWindow(period){
 const now=new Date(),to=now.toISOString(),day=86400000;
 if(period==='4h')return{from:new Date(now.getTime()-4*3600000).toISOString(),to,resolution:'hour'};
 if(period==='1d')return{from:new Date(now.getTime()-day).toISOString(),to,resolution:'hour'};
 if(period==='7d')return{from:new Date(now.getTime()-7*day).toISOString(),to,resolution:'hour'};
 if(period==='30d')return{from:new Date(now.getTime()-30*day).toISOString(),to,resolution:'hour'};
 if(period==='90d')return{from:new Date(now.getTime()-90*day).toISOString(),to,resolution:'4h'};
 if(period==='1y')return{from:new Date(now.getTime()-365*day).toISOString(),to,resolution:'day'};
 return{from:'2025-02-13T00:00:00Z',to,resolution:'day'};
}
function periodBounds(period,history){
 const w=dateWindow(period),times=(Array.isArray(history?.results)?history.results:[]).map(row=>Date.parse(row.time)).filter(t=>Number.isFinite(t)&&t<=Date.now()+60000);
 if(!times.length)return{from:Date.parse(w.from),to:Date.parse(w.to),availableFrom:null,availableTo:null};
 const availableFrom=Math.min(...times),availableTo=Math.max(...times);
 const duration=period==='4h'?4*3600000:period==='1d'?86400000:period==='7d'?7*86400000:period==='30d'?30*86400000:period==='90d'?90*86400000:period==='1y'?365*86400000:null;
 return{from:duration===null?availableFrom:availableTo-duration,to:availableTo,availableFrom,availableTo};
}
function filterPeriodRows(history,period){
 const bounds=periodBounds(period,history);
 const rows=(Array.isArray(history?.results)?history.results:[]).filter(row=>{const t=Date.parse(row.time);return Number.isFinite(t)&&t>=bounds.from&&t<=bounds.to});
 return{rows,bounds};
}
function coverageMessage(period,bounds){
 if(bounds.availableFrom===null)return '';
 const expected=period==='all'?null:period==='4h'?4*3600000:period==='1d'?86400000:period==='7d'?7*86400000:period==='30d'?30*86400000:period==='90d'?90*86400000:365*86400000;
 const covered=bounds.availableTo-bounds.availableFrom;
 if(expected!==null&&covered<expected-Math.max(2*3600000,expected*.05)){
  const days=Math.max(0,Math.floor(covered/86400000));
  return ' · historique disponible : '+(days?days+' j':'moins de 1 j')+' (période demandée '+period.toUpperCase()+')';
 }
 if(period==='all'&&bounds.availableFrom>Date.parse('2025-02-13T00:00:00Z')+86400000)return ' · historique complet non fourni par la source';
 return '';
}
function readCache(period){try{return JSON.parse(localStorage.getItem(CACHE_PREFIX+period)||'null')}catch(e){return null}}
function saveCache(period,value){try{localStorage.setItem(CACHE_PREFIX+period,JSON.stringify(value))}catch(e){}}
async function getJSON(path,params,signal){
 const requestedSpan=Date.parse(params?.date_to||'')-Date.parse(params?.date_from||'');
 const isThirtyDayHistory=path==='network-metrics/history/'&&params?.resolution==='hour'&&requestedSpan>7*86400000&&Date.parse(params?.date_from||'')>=Date.now()-30*86400000;
 const dataset=isThirtyDayHistory?'taoswap_network_history_30d':null;
 const requestParams={...(params||{})};
 if(isThirtyDayHistory){
  const now=new Date(),startOfDay=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
  requestParams.date_from=new Date(startOfDay-30*86400000).toISOString();
  requestParams.date_to=new Date(startOfDay+86400000).toISOString();
 }
 const q=new URLSearchParams(requestParams),route='taoswap/'+path+(q.size?'?'+q.toString():'');
 const response=await fetch(PROXY+encodeURIComponent(route),{method:'GET',headers:{Accept:'application/json'},cache:'default',signal});
 if(!response.ok){
  let msg='HTTP '+response.status;
  try{const j=await response.json();msg=j.detail||j.message||j.error||msg}catch{}
  throw Error(msg);
 }
 const source=response.headers.get('X-TaoZoom-Data-Source');
 const ageSeconds=Number(response.headers.get('X-TaoZoom-Snapshot-Age-Seconds'));
 if(dataset&&source&&Number.isFinite(ageSeconds)){
  window.__tzMetricsCentralAges=window.__tzMetricsCentralAges||{};
  window.__tzMetricsCentralAges[dataset]=Math.max(0,ageSeconds)*1000;
  if(source==='supabase-stale-fallback')window.__tzMetricsCentralStale=true;
 }
 return response.json();
}
function dateLabel(value,full=false,period=activePeriod){
 const d=new Date(value);if(Number.isNaN(d.getTime()))return String(value??'');
 if(full)return d.toLocaleString('fr-FR',{day:'2-digit',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC';
 const options=period==='all'||period==='1y'?{day:'2-digit',month:'2-digit',year:'2-digit',timeZone:'UTC'}:{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'UTC'};
 return d.toLocaleString('fr-FR',options);
}
function tooltipValue(key,value){
 if(value===null||value===undefined||!Number.isFinite(Number(value)))return '—';
 if(key==='market_cap_usd')return '$'+compact(value);
 if(key==='tao_price_usd')return '$'+fmt(value,2);
 if(key==='sum_alpha_price')return fmt(value,6)+' τ / α';
 if(key==='median_alpha_price')return fmt(value,8)+' τ / α';
 if(key.endsWith('_share_pct')||key==='basket_root_pct')return fmt(value,3)+' %';
 if(key==='priced_subnets')return fmt(value,0)+' subnets';
 return fmt(value,2)+' τ';
}
function makeChart(id,rows,defs,opts={}){
 const canvas=$(id);if(!canvas)throw Error('Graphique manquant : '+id);
 if(!window.Chart)throw Error('Chart.js ne s’est pas chargé');
 if(charts[id])charts[id].destroy();
 const labels=rows.map(row=>row.time);
 const datasets=defs.map(def=>({
  label:def.label,data:rows.map(row=>row[def.key]===null||row[def.key]===undefined?null:Number(row[def.key])),
  borderColor:def.color,backgroundColor:def.color+'24',borderWidth:2.4,
  borderCapStyle:'round',borderJoinStyle:'round',pointRadius:0,pointHoverRadius:4,pointHitRadius:12,
  spanGaps:false,tension:.18,fill:false,yAxisID:def.key===opts.axis2Key?'y1':'y'
 }));
 const axisTick=(axis,value)=>axis==='y1'&&opts.axis2Key==='market_cap_usd'?'$'+compact(value):opts.axis1Prefix==='USD'?'$'+fmt(value,2):opts.percent?fmt(value,1)+' %':opts.decimals===0?compact(value):fmt(value,opts.decimals??2);
 const scales={
  x:{type:'category',ticks:{color:'#91a2b9',maxTicksLimit:10,maxRotation:0,autoSkip:true,callback:(v,i)=>dateLabel(labels[i])},grid:{display:false},border:{color:'#30445d'}},
  y:{beginAtZero:!!opts.zero,ticks:{color:'#a9bad0',maxTicksLimit:6,callback:v=>axisTick('y',v)},grid:{color:'#34465d'},border:{display:false},title:{display:!!opts.axis1Title,text:opts.axis1Title||'',color:'#a9bad0',font:{size:10}}},
 };
 if(opts.axis2Key)scales.y1={position:'right',beginAtZero:!!opts.axis2Zero,ticks:{color:opts.axis2Color||colors.green,maxTicksLimit:6,callback:v=>axisTick('y1',v)},grid:{drawOnChartArea:false},border:{display:false},title:{display:!!opts.axis2Title,text:opts.axis2Title||'',color:opts.axis2Color||colors.green,font:{size:10}}};
 charts[id]=new Chart(canvas.getContext('2d'),{
  type:'line',data:{labels,datasets},
  options:{responsive:true,maintainAspectRatio:false,normalized:true,animation:{duration:160},
   interaction:{mode:'index',intersect:false},
   plugins:{
    legend:{position:'bottom',labels:{color:'#c7d2e3',usePointStyle:true,pointStyle:'circle',boxWidth:7,boxHeight:7,padding:14,font:{size:11,weight:'600'}}},
    tooltip:{backgroundColor:'#07111f',borderColor:'#38516d',borderWidth:1,titleColor:'#fff',bodyColor:'#d9e5f4',padding:10,displayColors:true,
     callbacks:{title:items=>items?.length?dateLabel(labels[items[0].dataIndex],true):'',label:item=>item.dataset.label+': '+tooltipValue(defs[item.datasetIndex].key,item.parsed.y)}}
   },scales
  }
 });
}
const specs=[
 {id:'tm-marketcap-price-chart',defs:[{key:'tao_price_usd',label:'Prix du TAO',color:colors.cyan},{key:'market_cap_usd',label:'Capitalisation du TAO',color:colors.gold}],opts:{axis2Key:'market_cap_usd',axis1Prefix:'USD',axis1Title:'Prix TAO · USD',axis2Title:'Capitalisation · USD',axis2Color:colors.gold}},
 {id:'tm-alpha-sum-chart',defs:[{key:'sum_alpha_price',label:'Somme des prix Alpha',color:colors.violet}],opts:{decimals:6,axis1Title:'TAO par Alpha'}},
 {id:'tm-alpha-median-chart',defs:[{key:'median_alpha_price',label:'Prix Alpha médian',color:colors.green}],opts:{decimals:8,axis1Title:'TAO par Alpha'}},
 {id:'tm-root-tao-chart',defs:[{key:'root_stake_tao',label:'TAO sur Root',color:colors.violet}],opts:{decimals:0,axis1Title:'TAO',zero:true}},
 {id:'tm-subnets-share-chart',defs:[{key:'subnets_share_pct',label:'TAO dans les subnets',color:colors.green}],opts:{percent:true,decimals:3,axis1Title:'Part de l’émission · %'}},
 {id:'tm-root-share-chart',defs:[{key:'root_share_pct',label:'TAO sur Root',color:colors.violet}],opts:{percent:true,decimals:3,axis1Title:'Part de l’émission · %'}},
 {id:'tm-wallets-share-chart',defs:[{key:'wallets_share_pct',label:'TAO dans les portefeuilles',color:colors.gold}],opts:{percent:true,decimals:3,axis1Title:'Part de l’émission · %'}},
 {id:'tm-basket-root-pct-chart',defs:[{key:'basket_root_pct',label:'Root Baskets / réserve Root',color:colors.cyan}],opts:{percent:true,decimals:3,axis1Title:'Valeur des baskets / Root · %'}},
 {id:'tm-active-subnets-chart',defs:[{key:'priced_subnets',label:'Subnets actifs avec prix',color:colors.blue}],opts:{decimals:0,zero:true,axis1Title:'Nombre de subnets'}},
 {id:'tm-reserves-injected-chart',defs:[{key:'subnets_stake_tao',label:'Réserves TAO des pools subnet',color:colors.green},{key:'injected_since_dtao_tao',label:'TAO injecté par la chaîne depuis dTAO',color:colors.gold}],opts:{decimals:0,zero:true,axis1Title:'TAO cumulés'}}
];
function drawAll(rows){
 for(const spec of specs)makeChart(spec.id,rows,spec.defs,spec.opts);
}
function removeFallback(){const el=$('tz-metrics-data-fallback');if(el)el.remove()}
function showError(message){const el=$('tz-metrics-error');el.textContent=message;el.style.display='block'}
function setUpdated(message){const el=$('tz-metrics-updated');if(el)el.textContent=message}
async function load(){
 const seq=++requestNo,period=activePeriod,saved=readCache(period),previousText=$('tz-metrics-updated')?.textContent||'';
 const cacheAge=saved?.savedAt?Math.max(0,Date.now()-Number(saved.savedAt)):Infinity;
 if(saved&&Array.isArray(saved.history?.results)&&saved.history.results.length&&cacheAge<CACHE_FRESH_MS){
  const cached=filterPeriodRows(saved.history,period);
  if(cached.rows.length){
   setUpdated('Cache récent · '+cached.rows.length+' points · actualisé il y a '+Math.max(1,Math.floor(cacheAge/60000))+' min');
   try{await ensureChart();if(seq===requestNo){drawAll(cached.rows);removeFallback();}}catch(error){showError('Graphiques indisponibles : '+error.message);}
   return;
  }
 }
 window.__tzMetricsCentralAges={};window.__tzMetricsCentralStale=false;
 $('tz-metrics-error').style.display='none';setUpdated('Chargement des données historiques…');
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),60000);
 if(saved&&Array.isArray(saved.history?.results)&&saved.history.results.length){
  const cached=filterPeriodRows(saved.history,period);
  if(cached.rows.length){
   const age=Math.max(0,Date.now()-(Number(saved.savedAt)||Date.now())),minutes=Math.floor(age/60000);
   const ageLabel=minutes<60?minutes+' min':Math.floor(minutes/60)+' h '+(minutes%60)+' min';
   setUpdated('Affichage immédiat du cache · actualisation en arrière-plan…');
   ensureChart().then(()=>{if(seq!==requestNo)return;drawAll(cached.rows);removeFallback();setUpdated('Cache affiché · '+cached.rows.length+' points · '+ageLabel+' · actualisation en cours…')}).catch(()=>{});
  }
 }
 try{
  const w=dateWindow(period);
  const history=await getJSON('network-metrics/history/',{date_from:w.from,date_to:w.to,resolution:w.resolution},controller.signal);
  if(seq!==requestNo)return;
  const {rows,bounds}=filterPeriodRows(history,period);
  if(!rows.length)throw Error('Aucun snapshot exploitable pour cette période');
  saveCache(period,{savedAt:Date.now(),history,from:w.from,to:w.to,resolution:w.resolution});
  await ensureChart();
  if(seq!==requestNo)return;
  drawAll(rows);removeFallback();
  const ages=Object.values(window.__tzMetricsCentralAges||{}),age=ages.length?Math.max(...ages):null;
  if(window.__tzMetricsCentralStale){
   const ageLabel=age===null?'':age<3600000?Math.max(1,Math.round(age/60000))+' min':Math.floor(age/3600000)+' h';
   showError('Le fournisseur historique est indisponible. Dernier instantané central conservé : '+ageLabel+'.');
   setUpdated('Instantané central de secours · '+rows.length+' points · '+ageLabel);
  }else if(age!==null){
   const ageLabel=age<3600000?Math.max(1,Math.round(age/60000))+' min':Math.floor(age/3600000)+' h '+Math.floor((age%3600000)/60000)+' min';
   setUpdated('Données réseau · '+rows.length+' points · snapshot central '+ageLabel+coverageMessage(period,bounds));
  }else{
   setUpdated('Données réseau · '+rows.length+' points · résolution '+w.resolution+' · '+new Date().toLocaleTimeString('fr-FR')+coverageMessage(period,bounds));
  }
 }catch(error){
  if(seq!==requestNo)return;
  if(saved&&Array.isArray(saved.history?.results)){
   const {rows,bounds}=filterPeriodRows(saved.history,period);
   if(rows.length){
    try{await ensureChart();if(seq!==requestNo)return;drawAll(rows);removeFallback()}
    catch(chartError){showError('Graphiques indisponibles avec le cache : '+chartError.message)}
    const age=Math.max(0,Date.now()-(Number(saved.savedAt)||Date.now())),minutes=Math.floor(age/60000);
    const ageLabel=minutes<60?minutes+' min':Math.floor(minutes/60)+' h '+(minutes%60)+' min';
    showError('Le fournisseur historique est temporairement indisponible ('+(error.name==='AbortError'?'délai dépassé':error.message)+'). Dernières données locales affichées, datant de '+ageLabel+'.');
    setUpdated('Cache local de secours · '+rows.length+' points · '+ageLabel+' de retard'+coverageMessage(period,bounds));
    return;
   }
  }
  showError('Chargement impossible : '+(error.name==='AbortError'?'délai dépassé':error.message)+'. Aucune donnée récente ou cache local exploitable.');
  setUpdated(previousText==='En attente du chargement'?'Données indisponibles':'Dernières données conservées');
 }finally{clearTimeout(timeout)}
}
function choosePeriod(period){
 activePeriod=period;
 document.querySelectorAll('#tz-metrics-periods [data-period]').forEach(button=>{
  const selected=button.dataset.period===period;
  button.classList.toggle('is-active',selected);button.setAttribute('aria-pressed',selected?'true':'false');
 });
 load();
}
window.tzLoadTaoswapMetrics=()=>load();
const periodBar=$('tz-metrics-periods');
periodBar?.addEventListener('click',event=>{
 const button=event.target.closest('[data-period]');
 if(button&&!button.disabled&&button.dataset.period!==activePeriod)choosePeriod(button.dataset.period);
});
$('tz-metrics-refresh')?.addEventListener('click',()=>load());
})();
