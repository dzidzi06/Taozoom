(()=>{
'use strict';
const $=id=>document.getElementById(id);
const endpoint='https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_market_snapshots';
const publicKey='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
const periods={ '24h':86400000,'7d':7*86400000,'30d':30*86400000,'90d':90*86400000 };
const palette={blue:'#79b8ff',green:'#55d6a0',violet:'#b69cff',gold:'#e7b45b',cyan:'#54d5df',red:'#ff7185'};
let period='7d',chart=null,busy=false,subnets=[],selectedNetuid='all';
const fmt=(v,d=2)=>Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d});
function embedded(payload,key){const value=payload?._embedded?.[key];return Array.isArray(value)?value:[]}
function n(v){if(v===null||v===undefined||v==='')return null;const x=Number(v);return Number.isFinite(x)?x:null}
function timeLabel(value){const d=new Date(value);return Number.isNaN(d.getTime())?String(value):d.toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}
function aggregate(row,dataset){
 const p=row.payload||{},one=selectedNetuid==='all'?null:Number(selectedNetuid);
 if(dataset==='tao_price')return [{label:'Prix TAO (USD)',value:n(p.price_usd),color:palette.cyan}];
 if(dataset==='subnet_pools'){
  const pools=embedded(p,'subnet_pools');
  if(one!==null){const item=pools.find(x=>Number(x.netuid)===one);const name=subnets.find(x=>x.netuid===one)?.name||('SN'+one);return [{label:'Réserve TAO · SN'+one+' '+name,value:n(item?.tao_in_tao),color:palette.green}]}
  let root=null,total=0,hasTotal=false;
  for(const pool of pools){const value=n(pool.tao_in_tao);if(value===null)continue;if(Number(pool.netuid)===0)root=value;else{total+=value;hasTotal=true}}
  return [{label:'Pools subnet (hors Root)',value:hasTotal?total:null,color:palette.green},{label:'Réserve Root',value:root,color:palette.violet}];
 }
 if(dataset==='subnet_emissions'){
  const rows=embedded(p,'subnet_emissions');
  if(one!==null){const item=rows.find(x=>Number(x.netuid)===one),name=subnets.find(x=>x.netuid===one)?.name||('SN'+one);return [{label:'Émission / jour · SN'+one+' '+name,value:n(item?.emissions_per_day_tao),color:palette.gold},{label:'Part du propriétaire / jour',value:n(item?.owner_emissions_per_day_tao),color:palette.red}]}
  let total=0,owner=0,valid=false;
  for(const item of rows){if(Number(item.netuid)===0)continue;const e=n(item.emissions_per_day_tao),o=n(item.owner_emissions_per_day_tao);if(e!==null){total+=e;valid=true}if(o!==null)owner+=o}
  return [{label:'Émissions réseau / jour',value:valid?total:null,color:palette.gold},{label:'Part des propriétaires / jour',value:valid?owner:null,color:palette.red}];
 }
 return [];
}
async function loadSubnets(){
 const select=$('tz-central-history-subnet');if(!select)return;
 try{
  const q=new URLSearchParams({select:'payload',dataset:'eq.subnet_metrics',order:'snapshot_slot.desc',limit:'1'});
  const response=await fetch(endpoint+'?'+q.toString(),{headers:{apikey:publicKey,Authorization:'Bearer '+publicKey,Accept:'application/json'},cache:'no-store'});
  if(!response.ok)throw Error('Liste des subnets indisponible');
  const records=await response.json(),rows=embedded(records?.[0]?.payload,'subnets');
  subnets=rows.filter(x=>Number.isInteger(Number(x.netuid))&&Number(x.netuid)>0).map(x=>({netuid:Number(x.netuid),name:String(x.name||('Subnet '+x.netuid))})).sort((a,b)=>a.netuid-b.netuid);
  const current=selectedNetuid;select.replaceChildren(new Option('Tous les subnets','all'));
  for(const subnet of subnets)select.add(new Option('SN'+subnet.netuid+' · '+subnet.name,String(subnet.netuid)));
  select.value=[...select.options].some(o=>o.value===current)?current:'all';selectedNetuid=select.value;
 }catch(error){select.replaceChildren(new Option('Tous les subnets','all'));selectedNetuid='all'}
}
function syncSubnetVisibility(){const wrap=$('tz-central-history-subnet-wrap');if(wrap)wrap.hidden=$('tz-central-history-dataset').value==='tao_price'}
async function load(){
 if(busy)return;busy=true;
 const status=$('tz-central-history-status'),count=$('tz-central-history-count'),dataset=$('tz-central-history-dataset').value;
 syncSubnetVisibility();
 const now=Date.now(),from=new Date(now-periods[period]).toISOString();
 status.textContent='Lecture de l’historique central…';count.textContent='Chargement';
 try{
  const q=new URLSearchParams({select:'dataset,snapshot_slot,captured_at,payload',dataset:'eq.'+dataset,snapshot_slot:'gte.'+from,order:'snapshot_slot.desc',limit:'1000'});
  const response=await fetch(endpoint+'?'+q.toString(),{headers:{apikey:publicKey,Authorization:'Bearer '+publicKey,Accept:'application/json'},cache:'no-store'});
  if(!response.ok)throw Error('Historique indisponible (HTTP '+response.status+')');
  const records=await response.json();
  if(!Array.isArray(records)||!records.length)throw Error('Aucun snapshot enregistré sur cette période. La collecte vient de commencer ; l’historique va se remplir progressivement.');
  records.reverse();
  const labels=records.map(r=>r.snapshot_slot||r.captured_at);
  const defs=aggregate(records[0],dataset).map(d=>({label:d.label,color:d.color}));
  const values=defs.map(()=>[]);
  for(const row of records){const points=aggregate(row,dataset);for(let i=0;i<defs.length;i++)values[i].push(points[i]?.value??null)}
  if(chart)chart.destroy();
  chart=new Chart($('tz-central-history-chart').getContext('2d'),{
   type:'line',
   data:{labels,datasets:defs.map((d,i)=>({label:d.label,data:values[i],borderColor:d.color,backgroundColor:d.color+'22',borderWidth:2.2,pointRadius:records.length<3?3:0,pointHoverRadius:5,pointHitRadius:12,tension:.22,spanGaps:false,fill:false}))},
   options:{responsive:true,maintainAspectRatio:false,normalized:true,interaction:{mode:'index',intersect:false},plugins:{legend:{position:'bottom',labels:{color:document.body.dataset.theme==='light'?'#42536a':'#c7d2e3',usePointStyle:true,pointStyle:'circle',boxWidth:7,padding:14}},tooltip:{callbacks:{title:items=>items.length?timeLabel(labels[items[0].dataIndex]):'',label:item=>item.dataset.label+': '+(item.parsed.y===null?'—':fmt(item.parsed.y,dataset==='tao_price'?3:2)+(dataset==='tao_price'?' $':' τ'))}}},scales:{x:{ticks:{color:'#91a2b9',maxTicksLimit:9,maxRotation:0,autoSkip:true,callback:(v,i)=>timeLabel(labels[i])},grid:{display:false}},y:{ticks:{color:'#91a2b9',maxTicksLimit:6,callback:v=>fmt(v,dataset==='tao_price'?2:0)},grid:{color:'#34465d'}}}}
  });
  const first=Date.parse(labels[0]),last=Date.parse(labels[labels.length-1]),covered=Number.isFinite(first)&&Number.isFinite(last)?Math.max(0,(last-first)/86400000):0;
  count.textContent=records.length+' points';
  status.textContent=records.length+' snapshots conservés · couverture réelle '+(covered<1?fmt(covered*24,1)+' h':fmt(covered,1)+' j')+' · du '+timeLabel(labels[0])+' au '+timeLabel(labels[labels.length-1])+'. Les points absents ne sont pas interpolés.';
 }catch(error){
  if(chart){chart.destroy();chart=null}
  count.textContent='Indisponible';status.textContent=error.message||'Impossible de lire l’historique central.';
 }
 finally{busy=false}
}
$('tz-central-history-periods')?.addEventListener('click',event=>{const btn=event.target.closest('[data-central-period]');if(!btn||btn.dataset.centralPeriod===period)return;period=btn.dataset.centralPeriod;$('tz-central-history-periods').querySelectorAll('[data-central-period]').forEach(b=>{const active=b===btn;b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',String(active))});load()});
$('tz-central-history-dataset')?.addEventListener('change',load);
$('tz-central-history-subnet')?.addEventListener('change',event=>{selectedNetuid=event.target.value;load()});
$('tz-central-history-refresh')?.addEventListener('click',load);
document.addEventListener('click',event=>{if(event.target.closest('#tz-metrics-tab')&&$('tz-metrics').style.display!=='none'&&!chart)load()});
loadSubnets().then(()=>{if($('tz-metrics')?.style.display!=='none')load()});
window.tzLoadCentralHistory=load;
})();