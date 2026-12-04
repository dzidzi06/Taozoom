(()=>{'use strict';
const $=id=>document.getElementById(id);
let period='30d',rows=[],meta={},loading=false;
const PERIODS={'1d':'24 dernières heures','7d':'7 derniers jours','30d':'30 derniers jours','90d':'90 derniers jours','365d':'12 derniers mois','all':'Depuis le début du suivi'};
const PERIOD_DAYS={'1d':1,'7d':7,'30d':30,'90d':90,'365d':365};
const fmt=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('fr-FR',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const rao=v=>v==null||v===''?null:Number(v)/1e9;
const money=v=>v==null?'—':fmt(v)+' τ';
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const buttons=$('tz-revenue-periods');
function setText(id,value){const el=$(id);if(el)el.textContent=value??'—';}
function rowName(r){return r.meta?.display_name||r.display_name||r.name||r.subnet_name||('SN'+r.netuid);}
function periodField(r,patterns){
 if(period==='all'){for(const k of patterns.all||[])if(r[k]!=null)return rao(r[k]);}
 else {for(const k of patterns[period]||[])if(r[k]!=null)return rao(r[k]);
  const days=PERIOD_DAYS[period];
  const found=Object.keys(r).find(k=>patterns.match.test(k)&&new RegExp('(?:^|_)'+days+'d(?:_|$)').test(k));
  if(found)return rao(r[found]);
 }
 return null;
}
function buyTao(r){return periodField(r,{
 '1d':['owner_pool_buys_1d_tao_rao','owner_buyback_1d_tao_rao'],
 '7d':['owner_pool_buys_7d_tao_rao','owner_buyback_7d_tao_rao'],
 '30d':['owner_pool_buys_30d_tao_rao','owner_buyback_30d_tao_rao'],
 '90d':['owner_pool_buys_90d_tao_rao','owner_buyback_90d_tao_rao'],
 '365d':['owner_pool_buys_365d_tao_rao','owner_buyback_365d_tao_rao'],
 all:['owner_pool_buys_lifetime_tao_rao','owner_buyback_lifetime_tao_rao'],
 match:/owner.*(?:pool.*buys|buyback).*tao_rao$/
});}
function burnTao(r){return periodField(r,{
 '1d':['owner_buyback_burn_1d_tao_rao'],'7d':['owner_buyback_burn_7d_tao_rao'],
 '30d':['owner_buyback_burn_30d_tao_rao'],'90d':['owner_buyback_burn_90d_tao_rao'],
 '365d':['owner_buyback_burn_365d_tao_rao'],all:['owner_buyback_burn_lifetime_tao_rao'],
 match:/owner.*(?:buyback.*burn|burn.*buyback).*tao_rao$/
});}
function values(r){return {buy:buyTao(r),burn:burnTao(r)};}
function sumKnown(list,fn){let sum=0,n=0;for(const r of list){const v=fn(r);if(v!=null&&Number.isFinite(v)){sum+=v;n++;}}return n?sum:null;}
function rawTao(v){return rao(v);}
function flowValue(r,kind,days){
 const aliases={
  net: ['net_flow_'+days+'d_tao_rao','net_tao_flow_'+days+'d_rao','pool_net_flow_'+days+'d_tao_rao','tao_net_flow_'+days+'d_rao','net_flow_'+days+'d_rao'],
  buy: ['buy_volume_'+days+'d_tao_rao','tao_buy_volume_'+days+'d_rao','pool_buys_'+days+'d_tao_rao','gross_buys_'+days+'d_tao_rao'],
  sell:['sell_volume_'+days+'d_tao_rao','tao_sell_volume_'+days+'d_rao','pool_sells_'+days+'d_tao_rao','gross_sells_'+days+'d_tao_rao']
 };
 for(const k of aliases[kind])if(r[k]!=null)return rawTao(r[k]);
 const keys=Object.keys(r);
 const found=keys.find(k=>k.includes(String(days)+'d')&&/flow/.test(k)&&(/net/.test(k)=== (kind==='net'))&&(/buy/.test(k)=== (kind==='buy'))&&(/sell/.test(k)=== (kind==='sell'))&&/rao$/.test(k));
 return found?rawTao(r[found]):null;
}
function dailyComponent(r,key){const x=r.emission?.by_component_1d_rao||{};return rawTao(x[key]);}
function render(){
 const q=($('tz-revenue-search')?.value||'').trim().toLowerCase();
 const sort=$('tz-revenue-sort')?.value||'buyback';
 let shown=rows.filter(r=>(rowName(r)+' '+r.netuid).toLowerCase().includes(q));
 shown.sort((a,b)=>{const av=values(a),bv=values(b);if(sort==='coverage')return Number(bv.buy!=null)-Number(av.buy!=null);if(sort==='company')return 0;const aa=(av.buy||0)+(av.burn||0),bb=(bv.buy||0)+(bv.burn||0);return bb-aa;});
 const label=PERIODS[period]||PERIODS['30d'];
 $('tz-revenue-rows').innerHTML=shown.length?shown.map(r=>{const v=values(r),total=v.buy==null&&v.burn==null?null:(v.buy||0)+(v.burn||0),ratio=r.owner_pool_buys_share_of_owner_cut_30d_ratio;return '<tr><td><b>'+safe(rowName(r))+'</b><small>SN'+safe(r.netuid)+'</small></td><td>'+money(total)+'</td><td>'+money(v.buy)+'</td><td>'+money(v.burn)+'</td><td>Non publié</td><td>—</td><td>'+(ratio==null?'—':fmt(Number(ratio)*100,1)+' %')+'</td><td><span class="tz-revenue-tag">On-chain · API</span></td></tr>'}).join(''):'<tr><td colspan="8">Aucune donnée disponible pour ce filtre. Les valeurs inconnues ne sont pas remplacées par zéro.</td></tr>';
 const totals=rows.reduce((a,r)=>{const v=values(r);if(v.buy!=null)a.buy+=v.buy;if(v.burn!=null)a.burn+=v.burn;if(v.buy!=null||v.burn!=null)a.count++;return a;},{buy:0,burn:0,count:0});
 const sum=totals.buy+totals.burn;
 setText('tr-onchain',totals.count?money(sum):'—');setText('tr-buybacks',totals.count?money(totals.buy):'—');
 setText('tr-company','Non publié');setText('tr-emission-ratio','Non calculé');
 const ownerCut=sumKnown(rows,r=>dailyComponent(r,'owner_cut'));
 const validators=sumKnown(rows,r=>(dailyComponent(r,'validator_take')||0)+(dailyComponent(r,'nominator_dividend')||0));
 const miners=sumKnown(rows,r=>dailyComponent(r,'miner_incentive'));
 const registrations=sumKnown(rows,r=>rawTao(r.tao_recycled_24h_rao));
 setText('tr-nature-owner',ownerCut==null?'—':fmt(ownerCut)+' α');setText('tr-nature-validator',validators==null?'—':fmt(validators)+' α');setText('tr-nature-miner',miners==null?'—':fmt(miners)+' α');
 setText('tr-nature-pool',money(sumKnown(rows,buyTao)));setText('tr-nature-burn',money(sumKnown(rows,burnTao)));setText('tr-nature-registration',money(registrations));
 const selectedDays=PERIOD_DAYS[period];
 const selectedFlow=selectedDays?money(sumKnown(rows,r=>flowValue(r,'net',selectedDays))):'—';
 setText('tr-flow-net7',period==='7d'?selectedFlow:'—');
 setText('tr-flow-net30',period==='30d'?selectedFlow:'—');
 setText('tr-flow-ownerbuy',money(sumKnown(rows,buyTao)));setText('tr-flow-ownerburn',money(sumKnown(rows,burnTao)));setText('tr-flow-registration',money(registrations));
 $('tz-revenue-updated').textContent=rows.length+' subnets · '+label+' · source Bittensor.ai · TAO/USD '+(meta.tao_usd??'n/d');
 const natureLabels=document.querySelectorAll('#tz-revenue .tz-revenue-breakdown');
 const poolLabel=document.querySelector('#tz-revenue .tz-revenue-breakdown #tr-nature-pool')?.previousElementSibling;
 if(poolLabel)poolLabel.textContent='Achats owner via pool · '+label;
 const burnLabel=document.querySelector('#tz-revenue .tz-revenue-breakdown #tr-nature-burn')?.previousElementSibling;
 if(burnLabel)burnLabel.textContent='Buybacks owner par burn · '+label;
 const flowBuyLabel=document.querySelector('#tz-revenue .tz-revenue-breakdown #tr-flow-ownerbuy')?.previousElementSibling;
 if(flowBuyLabel)flowBuyLabel.textContent='Achats bruts owner · '+label;
 const flowBurnLabel=document.querySelector('#tz-revenue .tz-revenue-breakdown #tr-flow-ownerburn')?.previousElementSibling;
 if(flowBurnLabel)flowBurnLabel.textContent='Buybacks owner par burn · '+label;
 const netLabel=document.querySelector('#tz-revenue .tz-revenue-breakdown #tr-flow-net7')?.previousElementSibling;
 if(netLabel)netLabel.textContent='Flux net TAO du pool · '+label;
 $('tz-revenue-status').textContent='Nature des revenus : owner cut, revenus de validation, incentives miners, achats owner et TAO recyclé par inscriptions. Flux : net pool 7 j / 30 j si le champ est publié. Les achats organiques, ventes par rôle et achats de la chaîne ne sont pas ventilés par cette source et restent non disponibles. Les émissions globales ne sont pas assimilées à un revenu.';
}
async function load(){
 if(loading)return;loading=true;
 $('tz-revenue-status').textContent='Chargement des données on-chain Bittensor.ai…';
 $('tz-revenue-rows').innerHTML='<tr><td colspan="8">Récupération des données vérifiées…</td></tr>';
 try{
  const path='bittensor-ai/subnets?include=buyback,meta,emission';
  const res=await fetch('/api/data?path='+encodeURIComponent(path),{cache:'no-store'});
  if(!res.ok)throw new Error('API '+res.status);
  const payload=await res.json();rows=Array.isArray(payload.data)?payload.data:[];meta=payload.meta||{};
  if(!rows.length)throw new Error('La source a répondu sans lignes de données.');
  render();
  window.tzRevenueDiagnostics={phase:'connected',connected:true,rows:rows.length,updatedAt:meta.at?.time||null,period,availablePeriods:Object.keys(PERIODS),fields:Object.keys(rows[0]||{})};
 }catch(err){
  $('tz-revenue-rows').innerHTML='<tr><td colspan="8">Source indisponible : '+safe(err.message)+'. Réessayez plus tard ; aucune valeur fictive ne sera affichée.</td></tr>';
  $('tz-revenue-status').textContent='Échec de connexion à Bittensor.ai. Les données restent indisponibles, sans remplacement par des zéros.';
  $('tz-revenue-updated').textContent='API indisponible';
  window.tzRevenueDiagnostics={phase:'error',connected:false,error:err.message};
 }finally{loading=false;}
}
buttons?.addEventListener('click',e=>{const b=e.target.closest('[data-period]');if(b){period=b.dataset.period;buttons.querySelectorAll('[data-period]').forEach(x=>{const on=x===b;x.classList.toggle('is-active',on);x.setAttribute('aria-pressed',on?'true':'false')});render();}});
$('tz-revenue-refresh')?.addEventListener('click',load);$('tz-revenue-search')?.addEventListener('input',render);$('tz-revenue-sort')?.addEventListener('change',render);
window.tzLoadRevenue=()=>{if(!$('tz-revenue'))return;if(!rows.length)load();else render()};
window.tzRevenueDiagnostics={phase:'waiting',connected:false};
})();