(()=>{
const $=id=>document.getElementById(id),
 fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—',
 esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let loadedFor=null,loading=false,requestId=0,activePeriod='24h',currentData=null,seriesRenderId=0,seriesCache=new Map(),seriesPromises=new Map();
function panel(){return $('tz-detail-panel-rootbasket')}
function currentNetuid(){const selected=Number(window.__tzSelectedSubnet);if(Number.isInteger(selected)&&selected>=0)return selected;const m=($('detailtitle')?.textContent||'').match(/SN\s*(\d+)/i);return m?Number(m[1]):null}
function signed(n,d=2){if(n==null||!Number.isFinite(Number(n)))return '—';const v=Number(n);return (v>0?'+':'')+fmt(v,d)}
function tao(v){return Number.isFinite(v)?fmt(v,3)+' τ':'—'}
function deltaMarkup(now,base){
 if(base==null||!Number.isFinite(Number(base)))return '<strong>En constitution</strong><small>Historique de référence indisponible</small>';
 const diff=Number(now)-Number(base),pct=Number(base)!==0?diff/Number(base)*100:null,cls=diff>0?'positive':diff<0?'negative':'';
 return '<strong class="'+cls+'">'+tao(diff)+'</strong><small>'+(pct==null?'—':signed(pct,2)+' %')+' sur la période</small>';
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
function periodConfig(period,currentAt){
 if(period==='24h')return {label:'24 h',span:86400000,step:4*3600000,tolerance:4*3600000,count:6};
 if(period==='7d')return {label:'7 jours',span:7*86400000,step:86400000,tolerance:8*3600000,count:7};
 return {label:'30 jours',span:30*86400000,step:2*86400000,tolerance:8*3600000,count:15};
}
function chartMarkup(points,period,price){
 const valid=points.filter(p=>p&&Number.isFinite(Number(p.accAlpha))&&Number.isFinite(Number(p.distAlpha)));
 if(!valid.length)return '<div class="rb-chart-empty">Aucune comparaison historique vérifiable pour cette période. Les snapshots sont conservés sans extrapolation.</div>';
 const totals=valid.reduce((a,p)=>({accAlpha:a.accAlpha+Math.max(0,Number(p.accAlpha)),distAlpha:a.distAlpha+Math.max(0,Number(p.distAlpha)),matched:a.matched+Number(p.matched||0)}),{accAlpha:0,distAlpha:0,matched:0});
 const safePrice=Number.isFinite(Number(price))&&Number(price)>0?Number(price):null;
 const accTao=safePrice===null?null:totals.accAlpha*safePrice,distTao=safePrice===null?null:totals.distAlpha*safePrice;
 const scaleValues=valid.map(p=>(Number(p.accAlpha)+Number(p.distAlpha))*(safePrice||1)),max=Math.max(1e-12,...scaleValues);
 const width=760,height=260,left=44,right=12,top=18,bottom=34,plotW=width-left-right,plotH=height-top-bottom,gap=plotW/valid.length,barW=Math.min(34,gap*.42);
 let bars='',linePoints=[];
 valid.forEach((p,i)=>{
  const accValue=Number(p.accAlpha)*(safePrice||1),distValue=Number(p.distAlpha)*(safePrice||1),x=left+gap*(i+.5),accH=accValue/max*plotH,distH=distValue/max*plotH;
  bars+='<rect x="'+(x-barW/2)+'" y="'+(top+plotH-accH)+'" width="'+barW+'" height="'+Math.max(.5,accH)+'" rx="3" fill="#16c784"/>';
  bars+='<rect x="'+(x-barW/2)+'" y="'+(top+plotH-accH-distH)+'" width="'+barW+'" height="'+Math.max(.5,distH)+'" rx="3" fill="#ea4d5a"/>';
  const net=accValue-distValue,y=top+plotH/2-(net/max)*plotH*.7;linePoints.push(x+','+Math.max(top+4,Math.min(top+plotH-4,y)));
  const stamp=Number.isFinite(p.to)?new Date(p.to).toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit'}):'—';
  bars+='<text x="'+x+'" y="'+(height-8)+'" text-anchor="middle" fill="currentColor" font-size="11">'+stamp+'</text>';
 });
 const grid=[0,.25,.5,.75,1].map(t=>'<line x1="'+left+'" x2="'+(width-right)+'" y1="'+(top+plotH*(1-t))+'" y2="'+(top+plotH*(1-t))+'" stroke="currentColor" opacity=".10"/>').join('');
 const line=linePoints.length>1?'<polyline points="'+linePoints.join(' ')+'" fill="none" stroke="#279cf4" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>':'';
 const legend='<div class="rb-legend"><span><i style="background:#16c784"></i>Accumulateurs</span><span><i style="background:#ea4d5a"></i>Distributeurs</span><span><i style="background:#279cf4"></i>Solde net</span></div>';
 const totalAlpha=totals.accAlpha+totals.distAlpha,accPct=totalAlpha>0?totals.accAlpha/totalAlpha*100:0,distPct=totalAlpha>0?totals.distAlpha/totalAlpha*100:0,circumference=2*Math.PI*48,accLength=circumference*accPct/100;
 const donut=totalAlpha>0?'<div class="rb-donut-svg" role="img" aria-label="Répartition : '+fmt(accPct,1)+' % accumulation et '+fmt(distPct,1)+' % distribution"><svg viewBox="0 0 120 120" width="116" height="116"><circle cx="60" cy="60" r="48" fill="none" stroke="#ea4d5a" stroke-width="16"/><circle cx="60" cy="60" r="48" fill="none" stroke="#16c784" stroke-width="16" stroke-dasharray="'+accLength+' '+circumference+'" transform="rotate(-90 60 60)" stroke-linecap="butt"/></svg><div><strong>'+fmt(accPct,1)+' %</strong><small>accumulation</small></div></div>':'<div class="rb-donut-empty">Aucun flux mesuré</div>';
 const spanDays=valid.length>1?(valid[valid.length-1].to-valid[0].from)/86400000:0,partial=period==='30d'&&spanDays<25?' · historique 30 jours incomplet : collecte disponible sur environ '+fmt(spanDays,0)+' jour(s)':'';
 const amount=(alpha,taoValue)=>safePrice===null?fmt(alpha,3)+' α':tao(taoValue)+' · '+fmt(alpha,2)+' α';
 return '<div class="rb-chart-summary"><div><small>Accumulation estimée</small><strong class="positive">+'+amount(totals.accAlpha,accTao)+'</strong></div><div><small>Distribution estimée</small><strong class="negative">−'+amount(totals.distAlpha,distTao)+'</strong></div><div><small>Solde net des positions</small><strong class="'+(totals.accAlpha>=totals.distAlpha?'positive':'negative')+'">'+(totals.accAlpha>=totals.distAlpha?'+':'−')+amount(Math.abs(totals.accAlpha-totals.distAlpha),safePrice===null?null:Math.abs(accTao-distTao))+'</strong></div><div><small>Comparaisons de fonds</small><strong>'+fmt(totals.matched,0)+'</strong></div></div>'+legend+'<div class="rb-chart-wrap"><svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="Évolution des positions Root Basket sur '+esc(period)+'">'+grid+bars+line+'</svg></div><div class="rb-chart-bottom">'+donut+'<div class="rb-donut-legend"><div><i style="background:#16c784"></i><span>Accumulateurs</span><b>'+fmt(accPct,1)+' %</b></div><div><i style="background:#ea4d5a"></i><span>Distributeurs</span><b>'+fmt(distPct,1)+' %</b></div><small>Répartition calculée directement sur les quantités Alpha réellement ajoutées ou retirées par les mêmes validateurs comparables. '+(safePrice===null?'Conversion TAO indisponible.':'Valorisation TAO au prix Alpha actuel.')+'</small></div></div><div class="rb-note">Montants calculés à partir des variations de positions Alpha des mêmes validateurs entre snapshots vérifiés. Les validateurs absents d’un des deux snapshots sont exclus. Ce n’est pas le volume exact des transactions exécutées. '+valid.length+' intervalle(s) vérifié(s) sur la période'+partial+'.</div>';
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
  ['ÉVOLUTION DU CAPITAL · 24 H',null,null,'day'],
  ['ÉVOLUTION DU CAPITAL · 7 J',null,null,'week'],
  ['VALIDATEURS QUI ACCUMULENT · 24 H',null,null,'acc24'],
  ['VALIDATEURS QUI DISTRIBUENT · 24 H',null,null,'dist24'],
  ['VALIDATEURS QUI ACCUMULENT · 7 J',null,null,'acc7'],
  ['VALIDATEURS QUI DISTRIBUENT · 7 J',null,null,'dist7']
 ];
 p.innerHTML='<div class="rb-head"><div><div class="eyebrow">ROOT BASKET · EXPOSITION SUBNET</div><h3 style="margin:5px 0">Synthèse du capital Root sur SN'+data.netuid+'</h3><div class="small">Bloc '+fmt(data.block,0)+' · données confirmées par '+fmt(data.providers,0)+' nœuds</div></div><span class="tag">Vue agrégée · sans classement</span></div><div class="rb-kpis">'+cards.map(c=>{
  let value=c[1],sub=c[2];
  if(c[3]==='day'){value=deltaMarkup(data.dayNow,data.dayBase);sub='';}
  if(c[3]==='week'){value=deltaMarkup(data.weekNow,data.weekBase);sub='';}
  if(c[3]==='acc24'){value=countMarkup(data.acc24,'24 h');sub='';}
  if(c[3]==='dist24'){value=countMarkup(data.dist24,'24 h');sub='';}
  if(c[3]==='acc7'){value=countMarkup(data.acc7,'7 j');sub='';}
  if(c[3]==='dist7'){value=countMarkup(data.dist7,'7 j');sub='';}
  return '<div class="rb-kpi"><span>'+c[0]+'</span>'+(c[3]?'<div class="rb-kpi-value">'+value+'</div>':'<strong>'+value+'</strong>')+(sub?'<small>'+esc(sub)+'</small>':'')+'</div>';
 }).join('')+'</div><section class="rb-history"><div class="rb-history-head"><div><div class="eyebrow">HISTORIQUE DES POSITIONS ROOT</div><h4>Évolution du capital · Accumulateurs vs distributeurs</h4></div><div class="rb-periods" role="group" aria-label="Période de l’évolution du capital"><button type="button" data-rb-period="24h" class="'+(activePeriod==='24h'?'active':'')+'">24 H</button><button type="button" data-rb-period="7d" class="'+(activePeriod==='7d'?'active':'')+'">7 J</button><button type="button" data-rb-period="30d" class="'+(activePeriod==='30d'?'active':'')+'">30 J</button></div></div><div id="rb-history-chart"><div class="rb-chart-empty">Chargement de l’historique des positions…</div></div></section><div class="rb-note">Le capital représente la valeur réalisable cumulée des positions des validateurs Root sur ce subnet, rapportée à la NAV totale du Root Basket. L’accumulation et la distribution comparent les quantités Alpha des mêmes validateurs entre deux snapshots. '+esc(data.historyNote)+'</div>';
}
async function loadSeries(period,netuid,latestFlows){
 const key=netuid+'|'+period+'|'+(latestFlows?.captured_at||'');
 if(seriesCache.has(key))return seriesCache.get(key);
 if(seriesPromises.has(key))return seriesPromises.get(key);
 const task=(async()=>{
  const currentAt=Date.parse(latestFlows?.captured_at||'');
  if(!Number.isFinite(currentAt))throw Error('Date du snapshot Root Basket indisponible');
  const cfg=periodConfig(period,currentAt),aggregate=(latestFlows?.payload?.subnet_aggregates||[]).find(x=>Number(x.netuid)===netuid),price=Number(aggregate?.alpha)>0&&Number(aggregate?.spot_tao)>0?Number(aggregate.spot_tao)/Number(aggregate.alpha):(typeof window.tzGetSubnetAlphaPrice==='function'?Number(window.tzGetSubnetAlphaPrice(netuid)):null);
  const targets=[];
  for(let i=cfg.count;i>=1;i--)targets.push(currentAt-i*cfg.step);
  const snapshots=await Promise.all(targets.map(target=>fetchBaseline(target,cfg.tolerance).catch(()=>null)));
  const unique=new Map();
  for(const snapshot of snapshots){if(snapshot?.payload?.alpha_positions&&snapshot?.captured_at)unique.set(snapshot.captured_at,snapshot);}
  const ordered=[...unique.values()].sort((a,b)=>Date.parse(a.captured_at)-Date.parse(b.captured_at));
  if(latestFlows?.payload?.alpha_positions)ordered.push(latestFlows);
  const points=[];
  for(let i=1;i<ordered.length;i++){
   const point=compareSnapshots(ordered[i-1],ordered[i],netuid,price);
   if(point&&point.matched>0)points.push(point);
  }
  const result={points,price,coverage:ordered.length,period:cfg.label};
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
   dayNow:capital,dayBase:null,weekNow:capital,weekBase:null,acc24:null,dist24:null,acc7:null,dist7:null,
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
  const findCapital=base=>{
   const item=base?.payload?.subnet_aggregates?.find(x=>Number(x.netuid)===netuid);
   return item&&Number.isFinite(Number(item.realizable_tao))?Number(item.realizable_tao):null;
  };
  const dayFlows=flows?.payload?.alpha_positions?compareSnapshots(dayBase,flows,netuid,flowPrice):null;
  const weekFlows=flows?.payload?.alpha_positions?compareSnapshots(weekBase,flows,netuid,flowPrice):null;
  data.dayBase=findCapital(dayBase);data.weekBase=findCapital(weekBase);
  data.acc24=dayFlows?.acc??null;data.dist24=dayFlows?.dist??null;
  data.acc7=weekFlows?.acc??null;data.dist7=weekFlows?.dist??null;
  data.historyNote='Comparaison 24 h : '+(dayBase?'snapshot de référence disponible':'historique de référence indisponible')+'. Comparaison 7 j : '+(weekBase?'snapshot de référence disponible':'snapshot de référence indisponible')+'.';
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