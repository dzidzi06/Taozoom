(()=>{'use strict';
const $=id=>document.getElementById(id);
let period='30d',rows=[],meta={},loading=false;
const fmt=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('fr-FR',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const rao=v=>v==null?null:Number(v)/1e9;
const money=v=>v==null?'—':fmt(v)+' τ';
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const buttons=$('tz-revenue-periods');
function setPeriod(next){period=next;buttons?.querySelectorAll('[data-period]').forEach(b=>{const on=b.dataset.period===period;b.classList.toggle('is-active',on);b.setAttribute('aria-pressed',on?'true':'false')});render();}
function rowName(r){return r.meta?.display_name||r.display_name||r.name||r.subnet_name||('SN'+r.netuid);}
function buyTao(r){return rao(r.owner_pool_buys_30d_tao_rao??r.owner_buyback_30d_tao_rao);}
function burnTao(r){return rao(r.owner_buyback_burn_30d_tao_rao);}
function lifetimeTao(r){return rao(r.owner_pool_buys_lifetime_tao_rao??r.owner_buyback_lifetime_tao_rao);}
function values(r){return {buy:period==='all'?lifetimeTao(r):buyTao(r),burn:period==='all'?rao(r.owner_buyback_burn_lifetime_tao_rao):burnTao(r)};}
function render(){
 const q=($('tz-revenue-search')?.value||'').trim().toLowerCase();
 const sort=$('tz-revenue-sort')?.value||'buyback';
 let shown=rows.filter(r=>(rowName(r)+' '+r.netuid).toLowerCase().includes(q));
 shown.sort((a,b)=>{const av=values(a),bv=values(b);if(sort==='coverage')return Number(bv.buy!=null)-Number(av.buy!=null);if(sort==='company')return 0;const aa=(av.buy||0)+(av.burn||0),bb=(bv.buy||0)+(bv.burn||0);return bb-aa;});
 const label=period==='all'?'Depuis le début du suivi':'30 derniers jours';
 $('tz-revenue-rows').innerHTML=shown.length?shown.map(r=>{const v=values(r),total=v.buy==null&&v.burn==null?null:(v.buy||0)+(v.burn||0),ratio=r.owner_pool_buys_share_of_owner_cut_30d_ratio;return '<tr><td><b>'+safe(rowName(r))+'</b><small>SN'+safe(r.netuid)+'</small></td><td>'+money(total)+'</td><td>'+money(v.buy)+'</td><td>'+money(v.burn)+'</td><td>Non publié</td><td>—</td><td>'+(ratio==null?'—':fmt(Number(ratio)*100,1)+' %')+'</td><td><span class="tz-revenue-tag">On-chain · API</span></td></tr>'}).join(''):'<tr><td colspan="8">Aucune donnée disponible pour ce filtre. Les valeurs inconnues ne sont pas remplacées par zéro.</td></tr>';
 const totals=rows.reduce((a,r)=>{const v=values(r);if(v.buy!=null)a.buy+=v.buy;if(v.burn!=null)a.burn+=v.burn;if(v.buy!=null||v.burn!=null)a.count++;return a;},{buy:0,burn:0,count:0});
 const sum=totals.buy+totals.burn;
 $('tr-onchain').textContent=totals.count?money(sum):'—';
 $('tr-buybacks').textContent=totals.count?money(sum):'—';
 $('tr-company').textContent='Non publié';
 $('tr-emission-ratio').textContent='Non calculé';
 const breakdown=$('tz-revenue')?.querySelectorAll('.tz-revenue-breakdown');
 if(breakdown?.[0]){const vals=[money(totals.buy), '—','—',money(totals.buy),money(totals.burn),'—','—'];breakdown[0].querySelectorAll('b').forEach((el,i)=>el.textContent=vals[i]||'—');}
 if(breakdown?.[1])breakdown[1].querySelectorAll('b').forEach(el=>el.textContent='Non disponible via cette source');
 $('tz-revenue-updated').textContent=rows.length+' subnets · '+label+' · source Bittensor.ai · TAO/USD '+(meta.tao_usd??'n/d');
 $('tz-revenue-status').textContent='Source active : API Bittensor.ai. Données disponibles : achats bruts du owner via pool et buybacks owner par burn. Cela ne couvre pas tous les portefeuilles de buyback des équipes ni le chiffre d’affaires hors chaîne. Les émissions ne sont pas comptées comme revenus.';
}
async function load(){
 if(loading)return;loading=true;
 $('tz-revenue-status').textContent='Chargement des données on-chain Bittensor.ai…';
 $('tz-revenue-rows').innerHTML='<tr><td colspan="8">Récupération des données vérifiées…</td></tr>';
 try{
  const path='bittensor-ai/subnets?include=buyback,meta';
  const res=await fetch('/api/data?path='+encodeURIComponent(path),{cache:'no-store'});
  if(!res.ok)throw new Error('API '+res.status);
  const payload=await res.json();
  rows=Array.isArray(payload.data)?payload.data:[];
  meta=payload.meta||{};
  if(!rows.length)throw new Error('La source a répondu sans lignes de données.');
  $('tz-revenue-status').textContent='Données chargées. Vérification des champs…';
  render();
  window.tzRevenueDiagnostics={phase:'connected',connected:true,rows:rows.length,updatedAt:meta.at?.time||null,period};
 }catch(err){
  $('tz-revenue-rows').innerHTML='<tr><td colspan="8">Source indisponible : '+safe(err.message)+'. Réessayez plus tard ; aucune valeur fictive ne sera affichée.</td></tr>';
  $('tz-revenue-status').textContent='Échec de connexion à Bittensor.ai. Les données restent indisponibles, sans remplacement par des zéros.';
  $('tz-revenue-updated').textContent='API indisponible';
  window.tzRevenueDiagnostics={phase:'error',connected:false,error:err.message};
 }finally{loading=false;}
}
buttons?.addEventListener('click',e=>{const b=e.target.closest('[data-period]');if(b)setPeriod(b.dataset.period)});
$('tz-revenue-refresh')?.addEventListener('click',load);
$('tz-revenue-search')?.addEventListener('input',render);
$('tz-revenue-sort')?.addEventListener('change',render);
window.tzLoadRevenue=()=>{if(!$('tz-revenue'))return;if(!rows.length)load();else render()};
window.tzRevenueDiagnostics={phase:'waiting',connected:false};
})();