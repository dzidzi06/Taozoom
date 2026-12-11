(()=>{
const $=id=>document.getElementById(id),
 fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—',
 esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let loadedFor=null,loading=false,requestId=0;
const PUBLIC_KEY='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
const SNAPSHOT_URL='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_chain_snapshots';
function panel(){return $('tz-detail-panel-rootbasket')}
function currentNetuid(){const m=($('detailtitle')?.textContent||'').match(/SN\s*(\d+)/i);return m?Number(m[1]):null}
function signed(n,d=2){if(n==null||!Number.isFinite(Number(n)))return '—';const v=Number(n);return (v>0?'+':'')+fmt(v,d)}
function deltaMarkup(now,base){
 if(base==null||!Number.isFinite(Number(base)))return '<strong>En constitution</strong><small>Historique de référence indisponible</small>';
 const diff=Number(now)-Number(base),pct=Number(base)!==0?diff/Number(base)*100:null,cls=diff>0?'positive':diff<0?'negative':'';
 return '<strong class="'+cls+'">'+(window.tzFormatTao?window.tzFormatTao(diff,2):signed(diff,2)+' τ')+'</strong><small>'+(pct==null?'—':signed(pct,2)+' %')+' sur la période</small>';
}
function countMarkup(value,period){
 if(value==null)return '<strong>En constitution</strong><small>Comparaison '+period+' indisponible</small>';
 return '<strong>'+fmt(value,0)+'</strong><small>Validateurs sur '+period+'</small>';
}
function render(data){
 const p=panel();if(!p)return;
 const cards=[
  ['VALIDATEURS DÉTENTEURS',fmt(data.validatorCount,0), 'Validateurs Root ayant une position sur SN'+data.netuid],
  ['CAPITAL ROOT SUR CE SUBNET',(window.tzFormatTao?window.tzFormatTao(data.capital,2):fmt(data.capital,2)+' τ'),data.share==null?'Part du capital Root indisponible':fmt(data.share,2)+' % de la NAV totale du Root Basket'],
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
 }).join('')+'</div><div class="rb-note">Le capital représente la valeur réalisable cumulée des positions des validateurs Root sur ce subnet, rapportée à la NAV totale du Root Basket. L’accumulation et la distribution comparent les quantités Alpha des mêmes validateurs entre deux snapshots ; les nouveaux validateurs sans point de comparaison sont exclus. '+esc(data.historyNote)+'</div>';
}
async function fetchBaseline(target,tolerance){
 const from=new Date(target-tolerance).toISOString(),to=new Date(target).toISOString();
 const q=new URLSearchParams({select:'payload,captured_at,block_number,provider_count',dataset:'eq.root_basket_history',netuid:'eq.-1',order:'captured_at.desc',limit:'2',and:'(captured_at.gte.'+from+',captured_at.lte.'+to+')'});
 const response=await fetch(SNAPSHOT_URL+'?'+q.toString(),{headers:{apikey:PUBLIC_KEY,Authorization:'Bearer '+PUBLIC_KEY,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('Historique Root Basket HTTP '+response.status);
 const rows=await response.json();
 return Array.isArray(rows)?rows.find(x=>Number(x.provider_count)>=2&&Array.isArray(x.payload?.alpha_positions)&&Array.isArray(x.payload?.subnet_aggregates))||null:null;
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
function validatorFlows(current,baseline,netuid){
 if(!current||!baseline)return {acc:null,dist:null};
 const now=holdingMap(current),before=holdingMap(baseline),old=before.get(netuid)||new Map(),latest=now.get(netuid)||new Map();
 let matched=0,acc=0,dist=0;
 for(const [hotkey,oldAlpha] of old){
  if(!latest.has(hotkey))continue;
  matched++;
  const change=latest.get(hotkey)-oldAlpha;
  if(change>0n)acc++;else if(change<0n)dist++;
 }
 return {acc,dist,matched};
}
async function load(){
 const netuid=currentNetuid(),p=panel();if(!p||netuid===null)return;
 if(loadedFor===netuid||loading)return;
 loading=true;const thisRequest=++requestId;
 p.innerHTML='<div class="chain-empty">Calcul des indicateurs Root Basket pour SN'+netuid+'…</div>';
 try{
  if(typeof readChainSnapshotData!=='function')throw Error('Lecteur blockchain indisponible');
  const chain=await readChainSnapshotData(),snapshot=chain?.rootBasket,flows=chain?.rootBasketFlows,payload=snapshot?.payload;
  if(!payload||!Array.isArray(payload.validators))throw Error('Snapshot Root Basket vérifié indisponible');
  const aggregate=(payload.subnet_aggregates||[]).find(x=>Number(x.netuid)===netuid);
  const holders=payload.validators.filter(v=>(v.holdings||[]).some(h=>Number(h.netuid)===netuid));
  const fallbackCapital=holders.reduce((sum,v)=>sum+Number((v.holdings||[]).find(h=>Number(h.netuid)===netuid)?.realizable_tao||0),0);
  const capital=aggregate?Number(aggregate.realizable_tao??0):fallbackCapital;
  const rootTotal=Number(payload.total_realizable_nav_tao||0);
  const currentAt=Date.parse(flows?.captured_at||snapshot.captured_at);
  let dayBase=null,weekBase=null,dayFlows=null,weekFlows=null;
  if(Number.isFinite(currentAt)){
   [dayBase,weekBase]=await Promise.all([
    fetchBaseline(currentAt-86400000,4*3600000).catch(()=>null),
    fetchBaseline(currentAt-7*86400000,8*3600000).catch(()=>null)
   ]);
  }
  if(thisRequest!==requestId)return;
  const findCapital=base=>{
   const item=base?.payload?.subnet_aggregates?.find(x=>Number(x.netuid)===netuid);
   return item?Number(item.realizable_tao??0):base?0:null;
  };
  if(flows?.payload?.alpha_positions){
   dayFlows=validatorFlows(flows,dayBase,netuid);
   weekFlows=validatorFlows(flows,weekBase,netuid);
  }
  const dayNow=capital,dayBefore=findCapital(dayBase),weekNow=capital,weekBefore=findCapital(weekBase);
  const historyNote='Comparaison 24 h : '+(dayBase?'snapshot de référence disponible':'historique en constitution ou référence indisponible')+'. Comparaison 7 j : '+(weekBase?'snapshot de référence disponible':'recul de 7 jours pas encore atteint ou snapshot de référence indisponible')+'.';
  render({
   netuid,validatorCount:aggregate?.validators_count??holders.length,capital,
   share:rootTotal>0?capital/rootTotal*100:null,
   dayNow,dayBase:dayBefore,weekNow,weekBase:weekBefore,
   acc24:dayFlows?.acc??null,dist24:dayFlows?.dist??null,
   acc7:weekFlows?.acc??null,dist7:weekFlows?.dist??null,
   block:snapshot.block_number,providers:snapshot.provider_count,historyNote
  });
  loadedFor=netuid;
 }catch(e){
  if(thisRequest!==requestId)return;
  p.innerHTML='<div class="chain-empty">Indicateurs Root Basket indisponibles : '+esc(e.message)+'. Les autres informations du subnet restent accessibles.</div>';
 }finally{if(thisRequest===requestId)loading=false;}
}
window.addEventListener('tz-subnet-selected',()=>{loadedFor=null;requestId++;loading=false;setTimeout(load,0)});window.addEventListener('tz-currency-changed',()=>{if(loadedFor!==null){loadedFor=null;requestId++;loading=false;setTimeout(load,0)}});
})();
