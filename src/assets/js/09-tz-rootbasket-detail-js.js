(()=>{
const $=id=>document.getElementById(id),
 fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—',
 esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let loadedFor=null,loading=false,requestId=0,activePeriod='24h',currentData=null,seriesRenderId=0,seriesCache=new Map(),seriesPromises=new Map();
function panel(){return $('tz-detail-panel-rootbasket')}
function currentNetuid(){const selected=Number(window.__tzSelectedSubnet);if(Number.isInteger(selected)&&selected>=0)return selected;const m=($('detailtitle')?.textContent||'').match(/SN\s*(\d+)/i);return m?Number(m[1]):null}
function signed(n,d=2){if(n==null||!Number.isFinite(Number(n)))return '—';const v=Number(n);return (v>0?'+':'')+fmt(v,d)}
function tao(v){return Number.isFinite(v)?fmt(v,3)+' τ':'—'}
function deltaMarkup(netTao,period){
 if(netTao==null||!Number.isFinite(Number(netTao)))return '<strong>En constitution</strong><small>Comparaison '+period+' indisponible</small>';
 const value=Number(netTao),cls=value>0?'positive':value<0?'negative':'';
 return '<strong class="'+cls+'">'+(value>0?'+':value<0?'−':'')+tao(Math.abs(value))+'</strong><small>Solde net : accumulation − distribution · même calcul que le graphique</small>';
}
function countMarkup(value,period){
 if(value==null)return '<strong>En constitution</strong><small>Comparaison '+period+' indisponible</small>';
 return '<strong>'+fmt(value,0)+'</strong><small>Validateurs sur '+period+'</small>';
}
function holdingMap(snapshot){
 const out=new Map(),hotkeys=snapshot?.payload?.hotkeys||[];
 for(const entry of snapshot?.payload?.alpha_positions||[]){
  if(!Array.isArray(entry)||entry.length<3)continue;
  const id=Number(entry[0]),hotkey=String(hotkeys[Number(entry[1])]||'');
  if(!Number.isInteger(id)||!hotkey)continue;
  if(!out.has(id))out.set(id,new Map());
  try{out.get(id).set(hotkey,BigInt(entry[2]||'0'))}catch{}
 }
 return out;
}
function compareSnapshots(before,after,netuid,price){
 if(!before||!after)return null;
 const old=holdingMap(before).get(netuid)||new Map(),now=holdingMap(after).get(netuid)||new Map();
 let matched=0,acc=0,dist=0,accAlpha=0n,distAlpha=0n;
 for(const [hotkey,oldAlpha] of old){
  if(!now.has(hotkey))continue;
  matched++;
  const change=now.get(hotkey)-oldAlpha;
  if(change>0n){acc++;accAlpha+=change}else if(change<0n){dist++;distAlpha+=(-change)}
 }
 const accAmount=Number(accAlpha)/1e9,distAmount=Number(distAlpha)/1e9,safePrice=Number.isFinite(Number(price))&&Number(price)>0?Number(price):null;
 return {matched,acc,dist,accAlpha:accAmount,distAlpha:distAmount,accTao:safePrice===null?null:accAmount*safePrice,distTao:safePrice===null?null:distAmount*safePrice,from:Date.parse(before.captured_at),to:Date.parse(after.captured_at)};
}
async function fetchBaseline(target,tolerance){
 const q=new URLSearchParams({target:String(target),tolerance:String(tolerance)});
 const response=await fetch('/api/root-basket-history?'+q.toString(),{headers:{accept:'application/json'},signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('Historique Root Basket HTTP '+response.status);
 const result=await response.json();return result?.snapshot||result?.rootBasketFlows||result?.rootBasket||null;
}
function periodConfig(period){
 if(period==='24h')return {label:'24 h',span:86400000,tolerance:4*3600000};
 if(period==='7d')return {label:'7 jours',span:7*86400000,tolerance:8*3600000};
 return {label:'30 jours',span:30*86400000,tolerance:24*3600000};
}
function chartMarkup(points,period,price){
 const valid=points.filter(p=>p&&Number.isFinite(Number(p.accAlpha))&&Number.isFinite(Number(p.distAlpha)));
 if(!valid.length)return '<div class="rb-chart-empty">Aucune comparaison historique vérifiable pour cette période. Les snapshots sont conservés sans extrapolation.</div>';
 const totals=valid.reduce((a,p)=>({accAlpha:a.accAlpha+Math.max(0,Number(p.accAlpha)),distAlpha:a.distAlpha+Math.max(0,Number(p.distAlpha)),matched:a.matched+Number(p.matched||0)}),{accAlpha:0,distAlpha:0,matched:0});
 const safePrice=Number.isFinite(Number(price))&&Number(price)>0?Number(price):null;
 const accTao=safePrice===null?null:totals.accAlpha*safePrice,distTao=safePrice===null?null:totals.distAlpha*safePrice;
 const scaleValues=valid.map(p=>(Number(p.accAlpha)+Number(p.distAlpha))*(safePrice||1)),max=Math.max(1e-12,...scaleValues);
 const width=760,height=260,left=44,right=12,top=18,bottom=34,plotW=width-left-right,plotH=height-top-bottom,gap=plotW/valid.length,barW=Math.min(34,gap*.42);
 let runningNet=0;const netBalances=valid.map(p=>{runningNet+=(Number(p.accAlpha)-Number(p.distAlpha))*(safePrice||1);return runningNet});const netMin=Math.min(0,...netBalances),netMax=Math.max(0,...netBalances),netRange=Math.max(1e-12,netMax-netMin);
 let bars='',linePoints=[];
 valid.forEach((p,i)=>{
  const accValue=Number(p.accAlpha)*(safePrice||1),distValue=Number(p.distAlpha)*(safePrice||1),x=left+gap*(i+.5),net=accValue-distValue,accH=accValue/max*plotH,distH=distValue/max*plotH;
  const pairGap=Math.min(5,gap*.08),singleW=Math.max(3,(barW-pairGap)/2),baseY=top+plotH;
  bars+='<rect x="'+(x-singleW-pairGap/2)+'" y="'+(baseY-Math.max(.8,accH))+'" width="'+singleW+'" height="'+Math.max(.8,accH)+'" rx="3" fill="#16c784"><title>Accumulation : '+fmt(accValue,3)+'</title></rect>';
  bars+='<rect x="'+(x+pairGap/2)+'" y="'+(baseY-Math.max(.8,distH))+'" width="'+singleW+'" height="'+Math.max(.8,distH)+'" rx="3" fill="#ea4d5a"><title>Distribution : '+fmt(distValue,3)+'</title></rect>';
  const netY=top+plotH-((netBalances[i]-netMin)/netRange)*plotH;linePoints.push(x+','+Math.max(top+4,Math.min(top+plotH-4,netY)));
  bars+='<circle cx="'+x+'" cy="'+netY+'" r="4.5" fill="#279cf4" stroke="var(--panel,#0b1424)" stroke-width="2"><title>Flux net : '+(net>=0?'+':'')+fmt(net,3)+' · Solde cumulé : '+(netBalances[i]>=0?'+':'')+fmt(netBalances[i],3)+'</title></circle>';
  const stamp=Number.isFinite(p.to)?new Date(p.to).toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit'}):'—';
  bars+='<text x="'+x+'" y="'+(height-8)+'" text-anchor="middle" fill="currentColor" font-size="11">'+stamp+'</text>';
 });
 const grid=[0,.25,.5,.75,1].map(t=>'<line x1="'+left+'" x2="'+(width-right)+'" y1="'+(top+plotH*(1-t))+'" y2="'+(top+plotH*(1-t))+'" stroke="currentColor" opacity=".10"/>').join('');
 const line=linePoints.length?'<polyline points="'+linePoints.join(' ')+'" fill="none" stroke="#279cf4" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>'+(linePoints.length===1?'<circle cx="'+linePoints[0].split(',')[0]+'" cy="'+linePoints[0].split(',')[1]+'" r="4" fill="#279cf4"/>':''):'';
 const legend='<div class="rb-legend"><span><i style="background:#16c784"></i>Accumulateurs</span><span><i style="background:#ea4d5a"></i>Distributeurs</span><span><i style="background:#279cf4"></i>Solde net cumulé</span></div>';
 const totalAlpha=totals.accAlpha+totals.distAlpha,accPct=totalAlpha>0?totals.accAlpha/totalAlpha*100:0,distPct=totalAlpha>0?totals.distAlpha/totalAlpha*100:0,circumference=2*Math.PI*48,accLength=circumference*accPct/100;
 const donut=totalAlpha>0?'<div class="rb-donut-svg" role="img" aria-label="Répartition : '+fmt(accPct,1)+' % accumulation et '+fmt(distPct,1)+' % distribution"><svg viewBox="0 0 120 120" width="116" height="116"><circle cx="60" cy="60" r="48" fill="none" stroke="#ea4d5a" stroke-width="16"/><circle cx="60" cy="60" r="48" fill="none" stroke="#16c784" stroke-width="16" stroke-dasharray="'+accLength+' '+circumference+'" transform="rotate(-90 60 60)" stroke-linecap="butt"/></svg><div><strong>'+fmt(accPct,1)+' %</strong><small>accumulation</small></div></div>':'<div class="rb-donut-empty">Aucun flux mesuré</div>';
 const spanDays=valid.length?Math.max(0,(valid[valid.length-1].to-valid[0].from)/86400000):0,partial=period==='30d'&&spanDays<25?' · historique 30 jours incomplet : collecte disponible sur environ '+fmt(spanDays,0)+' jour(s)':'';
 const amount=(alpha,taoValue)=>safePrice===null?fmt(alpha,3)+' α':tao(taoValue)+' · '+fmt(alpha,2)+' α';
 return '<div class="rb-chart-summary"><div><small>Accumulation estimée</small><strong class="positive">+'+amount(totals.accAlpha,accTao)+'</strong></div><div><small>Distribution estimée</small><strong class="negative">−'+amount(totals.distAlpha,distTao)+'</strong></div><div><small>Solde net des positions</small><strong class="'+(totals.accAlpha>=totals.distAlpha?'positive':'negative')+'">'+(totals.accAlpha>=totals.distAlpha?'+':'−')+amount(Math.abs(totals.accAlpha-totals.distAlpha),safePrice===null?null:Math.abs(accTao-distTao))+'</strong></div><div><small>Comparaisons de fonds</small><strong>'+fmt(totals.matched,0)+'</strong></div></div>'+legend+'<div class="rb-chart-wrap"><svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="Évolution des positions Root Basket sur '+esc(period)+'">'+grid+bars+line+'</svg></div><div class="rb-chart-bottom">'+donut+'<div class="rb-donut-legend"><div><i style="background:#16c784"></i><span>Accumulateurs</span><b>'+fmt(accPct,1)+' %</b></div><div><i style="background:#ea4d5a"></i><span>Distributeurs</span><b>'+fmt(distPct,1)+' %</b></div><small>Répartition calculée directement sur les quantités Alpha réellement ajoutées ou retirées par les mêmes validateurs comparables. '+(safePrice===null?'Conversion TAO indisponible.':'Valorisation TAO au prix Alpha actuel.')+'</small></div></div>';
}
function injectStyles(){
 if($('tz-rb-detail-styles'))return;
 const style=document.createElement('style');style.id='tz-rb-detail-styles';
 style.textContent='.rb-history{margin-top:16px;padding:16px;border:1px solid var(--line,rgba(148,163,184,.2));border-radius:14px;background:var(--panel,rgba(15,23,42,.35))}.rb-history-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}.rb-history-head h4{margin:0;font-size:1.02rem}.rb-periods{display:flex;gap:6px;flex-wrap:wrap}.rb-periods button{border:1px solid var(--line,rgba(148,163,184,.25));background:transparent;color:inherit;border-radius:8px;padding:7px 12px;cursor:pointer}.rb-periods button.active{background:var(--accent,#279cf4);border-color:var(--accent,#279cf4);color:#06111f}.rb-chart-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:14px 0}.rb-chart-summary>div{padding:10px;border:1px solid var(--line,rgba(148,163,184,.18));border-radius:10px;min-width:0}.rb-chart-summary small{display:block;color:var(--muted,#94a3b8);font-size:.76rem}.rb-chart-summary strong{display:block;margin-top:5px;font-size:1.05rem;overflow-wrap:anywhere}.rb-legend{display:flex;gap:16px;flex-wrap:wrap;margin:8px 0;color:var(--muted,#94a3b8);font-size:.82rem}.rb-legend span,.rb-donut-legend>div{display:flex;align-items:center;gap:7px}.rb-legend i,.rb-donut-legend i{width:9px;height:9px;border-radius:50%;display:inline-block;flex:0 0 auto}.rb-chart-wrap{width:100%;overflow:hidden}.rb-chart-wrap svg{display:block;width:100%;height:auto;color:var(--muted,#94a3b8)}.rb-chart-bottom{display:flex;align-items:center;gap:22px;padding-top:12px;border-top:1px solid var(--line,rgba(148,163,184,.15))}.rb-donut-svg{width:116px;height:116px;position:relative;display:grid;place-items:center;flex:0 0 auto}.rb-donut-svg svg{width:116px;height:116px;display:block}.rb-donut-svg>div{position:absolute;inset:19px;border-radius:50%;background:var(--card,#0b1424);display:grid;place-content:center;text-align:center}.rb-donut-svg strong{font-size:1.05rem}.rb-donut-svg small{font-size:.68rem;color:var(--muted,#94a3b8)}.rb-donut-empty{width:116px;height:116px;border:8px solid var(--line,rgba(148,163,184,.2));border-radius:50%;display:grid;place-items:center}.rb-donut-legend{display:grid;gap:8px;min-width:0}.rb-donut-legend b{margin-left:auto}.rb-donut-legend small,.rb-note,.rb-chart-empty{display:block;color:var(--muted,#94a3b8);font-size:.78rem;line-height:1.5;margin-top:10px}.rb-chart-empty{padding:24px;text-align:center;border:1px dashed var(--line,rgba(148,163,184,.25));border-radius:10px}.rb-kpi-value{font-size:1.08rem;font-weight:700;margin-top:5px}.rb-kpi-value strong{display:block}.rb-kpi-value small{display:block;color:var(--muted,#94a3b8);font-size:.72rem;font-weight:400}@media(max-width:680px){.rb-chart-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.rb-chart-bottom{align-items:flex-start}.rb-donut-svg,.rb-donut-svg svg{width:96px;height:96px}.rb-donut-svg>div{inset:16px}.rb-chart-wrap svg{min-width:500px}.rb-chart-wrap{overflow-x:auto}}';
 document.head.appendChild(style);
}
function render(data){
 const p=panel();if(!p)return;
 const cards=[
  ['VALIDATEURS DÉTENTEURS',fmt(data.validatorCount,0),'Validateurs Root ayant une position sur SN'+data.netuid],
  ['CAPITAL ROOT SUR CE SUBNET',tao(data.capital),data.share==null?'Part du capital Root indisponible':fmt(data.share,2)+' % de la NAV totale du Root Basket'],
  ['VALIDATEURS QUI ACCUMULENT · 24 H',null,null,'acc24'],
  ['VALIDATEURS QUI DISTRIBUENT · 24 H',null,null,'dist24'],
  ['VALIDATEURS QUI ACCUMULENT · 7 J',null,null,'acc7'],
  ['VALIDATEURS QUI DISTRIBUENT · 7 J',null,null,'dist7']
 ];
 p.innerHTML='<div class="rb-head"><div><div class="eyebrow">ROOT BASKET · EXPOSITION SUBNET</div><h3 style="margin:5px 0">Synthèse du capital Root sur SN'+data.netuid+'</h3><div class="small">Bloc '+fmt(data.block,0)+' · données confirmées par '+fmt(data.providers,0)+' nœuds</div></div><span class="tag">Vue agrégée · sans classement</span></div><div class="rb-kpis">'+cards.map(c=>{
  let value=c[1],sub=c[2];
  if(c[3]==='day'){value=deltaMarkup(data.dayNetTao,'24 h');sub='';}
  if(c[3]==='week'){value=deltaMarkup(data.weekNetTao,'7 j');sub='';}
  if(c[3]==='acc24'){value=countMarkup(data.acc24,'24 h');sub='';}
  if(c[3]==='dist24'){value=countMarkup(data.dist24,'24 h');sub='';}
  if(c[3]==='acc7'){value=countMarkup(data.acc7,'7 j');sub='';}
  if(c[3]==='dist7'){value=countMarkup(data.dist7,'7 j');sub='';}
  return '<div class="rb-kpi"><span>'+c[0]+'</span>'+(c[3]?'<div class="rb-kpi-value">'+value+'</div>':'<strong>'+value+'</strong>')+(sub?'<small>'+esc(sub)+'</small>':'')+'</div>';
 }).join('')+'</div><section class="rb-history"><div class="rb-history-head"><div><div class="eyebrow">HISTORIQUE DES POSITIONS ROOT</div><h4>Évolution du capital · Accumulateurs vs distributeurs</h4></div><div class="rb-periods" role="group" aria-label="Période de l’évolution du capital"><button type="button" data-rb-period="24h" class="'+(activePeriod==='24h'?'active':'')+'">24 H</button><button type="button" data-rb-period="7d" class="'+(activePeriod==='7d'?'active':'')+'">7 J</button><button type="button" data-rb-period="30d" class="'+(activePeriod==='30d'?'active':'')+'">30 J</button></div></div><div id="rb-history-chart"><div class="rb-chart-empty">Chargement de l’historique des positions…</div></div></section>';
}
async function loadSeries(period,netuid,latestFlows){
 const key=netuid+'|'+period+'|'+(latestFlows?.captured_at||'');
 if(seriesCache.has(key))return seriesCache.get(key);
 if(seriesPromises.has(key))return seriesPromises.get(key);
 const task=(async()=>{
  const currentAt=Date.parse(latestFlows?.captured_at||'');
  if(!Number.isFinite(currentAt))throw Error('Date du snapshot Root Basket indisponible');
  const cfg=periodConfig(period),aggregate=(latestFlows?.payload?.subnet_aggregates||[]).find(x=>Number(x.netuid)===netuid),price=Number(aggregate?.alpha)>0&&Number(aggregate?.spot_tao)>0?Number(aggregate.spot_tao)/Number(aggregate.alpha):(typeof window.tzGetSubnetAlphaPrice==='function'?Number(window.tzGetSubnetAlphaPrice(netuid)):null);
  let points=[];
  if(period==='30d'){
   const from=new Date(currentAt-cfg.span).toISOString(),to=new Date(currentAt).toISOString();
   const q=new URLSearchParams({series:'1',from,to});
   const response=await fetch('/api/root-basket-history?'+q.toString(),{headers:{accept:'application/json'},signal:AbortSignal.timeout(20000)});
   if(!response.ok)throw Error('Historique 30 jours HTTP '+response.status);
   const result=await response.json(),snapshots=Array.isArray(result?.snapshots)?result.snapshots:[];
   const ordered=[...snapshots,latestFlows].filter(x=>x?.payload?.alpha_positions&&x?.payload?.hotkeys&&Number.isFinite(Date.parse(x.captured_at))).sort((a,b)=>Date.parse(a.captured_at)-Date.parse(b.captured_at));
   const unique=ordered.filter((x,i)=>i===0||x.captured_at!==ordered[i-1].captured_at);
   for(let i=1;i<unique.length;i++){
    const point=compareSnapshots(unique[i-1],unique[i],netuid,price);
    if(point&&point.matched>0)points.push(point);
   }
  }else{
   const baseline=await fetchBaseline(currentAt-cfg.span,cfg.tolerance).catch(()=>null);
   const point=baseline?.payload?.alpha_positions&&latestFlows?.payload?.alpha_positions?compareSnapshots(baseline,latestFlows,netuid,price):null;
   if(point&&point.matched>0)points=[point];
  }
  const result={points,price,coverage:points.length,period:cfg.label};
  seriesCache.set(key,result);return result;
 })();
 seriesPromises.set(key,task);
 try{return await task}finally{seriesPromises.delete(key)}
}
async function renderSeries(period,netuid,latestFlows){
 const renderId=++seriesRenderId,initialHost=$('rb-history-chart');
 if(!initialHost)return;
 initialHost.innerHTML='<div class="rb-chart-empty">Lecture des snapshots historiques vérifiés…</div>';
 try{
  const result=await loadSeries(period,netuid,latestFlows);
  if(renderId!==seriesRenderId||!currentData||currentData.netuid!==netuid||activePeriod!==period)return;
  const liveHost=$('rb-history-chart');
  if(!liveHost||!liveHost.isConnected)return;
  liveHost.innerHTML=chartMarkup(result.points,period,result.price);
 }catch(e){
  if(renderId!==seriesRenderId||!currentData||currentData.netuid!==netuid||activePeriod!==period)return;
  const liveHost=$('rb-history-chart');
  if(!liveHost||!liveHost.isConnected)return;
  liveHost.innerHTML='<div class="rb-chart-empty">Historique indisponible : '+esc(e.message)+'. Les positions actuelles restent consultables.</div>';
 }
}
async function load(){
 const netuid=currentNetuid(),p=panel();if(!p||netuid===null)return;
 if(loadedFor===netuid||loading)return;
 loading=true;const thisRequest=++requestId;
 p.innerHTML='<div class="chain-empty">Lecture des positions Root Basket pour SN'+netuid+'…</div>';
 try{
  let chain;
  if(typeof window.tzReadRootBasketSnapshotData==='function')chain=await window.tzReadRootBasketSnapshotData();
  else{
   const response=await fetch('/api/root-basket',{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Error('Root Basket snapshot HTTP '+response.status);
   const bundle=await response.json();
   chain={rootBasket:bundle.rootBasket,rootBasketFlows:bundle.rootBasketFlows};
  }
  const snapshot=chain?.rootBasket,flows=chain?.rootBasketFlows,payload=snapshot?.payload;
  if(!payload||!Array.isArray(payload.validators))throw Error('Snapshot Root Basket invalide : positions validateurs absentes');
  const aggregate=(payload.subnet_aggregates||[]).find(x=>Number(x.netuid)===netuid);
  const holders=payload.validators.filter(v=>(v.holdings||[]).some(h=>Number(h.netuid)===netuid));
  const fallbackCapital=holders.reduce((sum,v)=>sum+Number((v.holdings||[]).find(h=>Number(h.netuid)===netuid)?.realizable_tao||0),0);
  const capital=aggregate&&Number.isFinite(Number(aggregate.realizable_tao))?Number(aggregate.realizable_tao):fallbackCapital;
  const rootTotal=Number(payload.total_realizable_nav_tao||0);
  const flowAggregate=(flows?.payload?.subnet_aggregates||[]).find(x=>Number(x.netuid)===netuid);
  const flowPrice=Number(flowAggregate?.alpha)>0&&Number(flowAggregate?.spot_tao)>0?Number(flowAggregate.spot_tao)/Number(flowAggregate.alpha):null;
  const baseData={netuid,flows};
  const data={netuid,validatorCount:aggregate?.validators_count??holders.length,capital,share:rootTotal>0?capital/rootTotal*100:null,
   dayNetTao:null,weekNetTao:null,acc24:null,dist24:null,acc7:null,dist7:null,
   block:snapshot.block_number,providers:snapshot.provider_count,
   historyNote:'Les comparaisons historiques sont chargées séparément pour ne pas bloquer les positions actuelles.'};
  if(thisRequest!==requestId)return;
  currentData=baseData;render(data);loadedFor=netuid;injectStyles();
  renderSeries(activePeriod,netuid,flows);
  loading=false;
  const currentAt=Date.parse(flows?.captured_at||snapshot.captured_at);
  if(!Number.isFinite(currentAt))return;
  const [dayBase,weekBase]=await Promise.all([
   fetchBaseline(currentAt-86400000,4*3600000).catch(()=>null),
   fetchBaseline(currentAt-7*86400000,8*3600000).catch(()=>null)
  ]);
  if(thisRequest!==requestId||!currentData||currentData.netuid!==netuid)return;
  const dayFlows=flows?.payload?.alpha_positions?compareSnapshots(dayBase,flows,netuid,flowPrice):null;
  const weekFlows=flows?.payload?.alpha_positions?compareSnapshots(weekBase,flows,netuid,flowPrice):null;
  data.dayNetTao=dayFlows?.accTao!=null&&dayFlows?.distTao!=null?dayFlows.accTao-dayFlows.distTao:null;
  data.weekNetTao=weekFlows?.accTao!=null&&weekFlows?.distTao!=null?weekFlows.accTao-weekFlows.distTao:null;
  data.acc24=dayFlows?.acc??null;data.dist24=dayFlows?.dist??null;
  data.acc7=weekFlows?.acc??null;data.dist7=weekFlows?.dist??null;
  render(data);
  // render(data) replaces the panel DOM; redraw the chart in the newly-created host.
  renderSeries(activePeriod,netuid,flows);
 }catch(e){
  if(thisRequest!==requestId)return;
  p.innerHTML='<div class="chain-empty">Indicateurs Root Basket indisponibles : '+esc(e.message)+'. Les autres informations du subnet restent accessibles.</div>';
 }finally{if(thisRequest===requestId)loading=false;}
}
const host=panel();
if(host&&!host.dataset.rbBound){
 host.dataset.rbBound='1';
 host.addEventListener('click',event=>{
  const button=event.target.closest('[data-rb-period]');if(!button)return;
  const period=button.dataset.rbPeriod;if(!['24h','7d','30d'].includes(period)||period===activePeriod)return;
  activePeriod=period;host.querySelectorAll('[data-rb-period]').forEach(x=>x.classList.toggle('active',x===button));
  if(currentData)renderSeries(activePeriod,currentData.netuid,currentData.flows);
 });
}
window.tzLoadRootBasketDetail=()=>{loadedFor=null;requestId++;loading=false;currentData=null;seriesCache.clear();setTimeout(load,0)};
window.addEventListener('tz-subnet-selected',()=>{window.tzLoadRootBasketDetail();setTimeout(load,250);setTimeout(load,900)});
document.addEventListener('click',event=>{if(event.target.closest('[data-chain-tab="holders"], [data-detail-tab="rootbasket"], [data-subnet-tab="rootbasket"]')){if(!loadedFor)setTimeout(load,50)}});
})();