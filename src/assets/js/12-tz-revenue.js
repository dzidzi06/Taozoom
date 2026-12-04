(()=>{'use strict';
const $=id=>document.getElementById(id);
let period='30d',rows=[],meta={},loading=false;
const fmt=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('fr-FR',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const rao=v=>v==null||v===''?null:Number(v)/1e9;
const money=v=>v==null?'—':fmt(v)+' τ';
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const buttons=$('tz-revenue-periods');
function setText(id,value){const el=$(id);if(el)el.textContent=value??'—';}
function rowName(r){return r.meta?.display_name||r.display_name||r.name||r.subnet_name||('SN'+r.netuid);}
function buyTao(r){return rao(r.owner_pool_buys_30d_tao_rao??r.owner_buyback_30d_tao_rao);}
function burnTao(r){return rao(r.owner_buyback_burn_30d_tao_rao);}
function lifetimeTao(r){return rao(r.owner_pool_buys_lifetime_tao_rao??r.owner_buyback_lifetime_tao_rao);}
function values(r){return {buy:period==='all'?lifetimeTao(r):buyTao(r),burn:period==='all'?rao(r.owner_buyback_burn_lifetime_tao_rao):burnTao(r)};}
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
 const label=period==='all'?'Depuis le début du suivi':'30 derniers jours';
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
 setText('tr-flow-net7',money(sumKnown(rows,r=>flowValue(r,'net',7))));
 setText('tr-flow-net30',money(sumKnown(rows,r=>flowValue(r,'net',30))));
 setText('tr-flow-ownerbuy',money(sumKnown(rows,buyTao)));setText('tr-flow-ownerburn',money(sumKnown(rows,burnTao)));setText('tr-flow-registration',money(registrations));
 $('tz-revenue-updated').textContent=rows.length+' subnets · '+label+' · source Bittensor.ai · TAO/USD '+(meta.tao_usd??'n/d');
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
  window.tzRevenueDiagnostics={phase:'connected',connected:true,rows:rows.length,updatedAt:meta.at?.time||null,period,fields:Object.keys(rows[0]||{})};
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