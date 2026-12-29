(()=>{'use strict';
const $=id=>document.getElementById(id),fmt=(v,d=2)=>Number.isFinite(Number(v))?Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—',pct=(v,d=2)=>Number.isFinite(Number(v))?fmt(v,d)+' %':'—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data=[],emaFilter='all',flowFilter='all',busy=false;
const cacheKey='tz-emissions-general-v1';
function readCache(){try{const x=JSON.parse(sessionStorage.getItem(cacheKey)||'null');return x&&Date.now()-x.at<600000?x.data:null}catch{return null}}
function saveCache(v){try{sessionStorage.setItem(cacheKey,JSON.stringify({at:Date.now(),data:v}))}catch{}}
async function fetchRows(force=false){
 if(busy)return;busy=true;$('tz-emissions-state').textContent='Récupération des données publiques TaoSwap…';
 try{
  if(!force){const cached=readCache();if(cached){data=cached;render();$('tz-emissions-state').textContent='Données issues du cache local · '+new Date().toLocaleTimeString('fr-FR');busy=false;return}}
  const r=await fetch('/api/data?path='+encodeURIComponent('taoswap/v2/subnets/'),{headers:{Accept:'application/json'},cache:'default'});
  if(!r.ok)throw Error('TaoSwap HTTP '+r.status);
  const payload=await r.json();if(!Array.isArray(payload?.results))throw Error('Format TaoSwap inattendu');
  data=payload.results.filter(x=>Number(x.id)>0);saveCache(data);render();
  $('tz-emissions-state').textContent='Source TaoSwap · '+data.length+' subnets reçus · relevé '+new Date().toLocaleTimeString('fr-FR');
 }catch(e){$('tz-emissions-state').textContent='Données indisponibles : '+(e?.message||'erreur inconnue')+'. Réessayez plus tard.'}
 finally{busy=false}
}
function valid(x,k){return x[k]!==null&&x[k]!==undefined&&Number.isFinite(Number(x[k]))}
function active(x){return x.emission_is_enabled===true&&valid(x,'price')&&valid(x,'moving_price')&&Number(x.price)>0&&Number(x.moving_price)>0}
function projectionRows(){
 const eligible=data.filter(active),weights=eligible.map(x=>({x,w:Number(x.price)*Math.max(0,1-Math.max(0,Math.min(1,Number(x.emission_miner_burn)||0)))})),total=weights.reduce((s,x)=>s+x.w,0);
 return weights.map(({x,w})=>{const current=valid(x,'emission_percent')?Number(x.emission_percent):null,projected=total>0?w/total*100:null,gap=(Number(x.price)/Number(x.moving_price)-1)*100;return{...x,current,projected,gap,delta:current===null||projected===null?null:projected-current}});
}
function flowRows(){return data.filter(x=>valid(x,'flow_gate_off_percent')&&valid(x,'flow_gate_on_percent')).map(x=>({...x,off:Number(x.flow_gate_off_percent),on:Number(x.flow_gate_on_percent),delta:Number(x.flow_gate_on_percent)-Number(x.flow_gate_off_percent)}))}
function rowHTML(x,mode){
 const name=x.name||x.symbol||('Subnet '+x.id),id=Number(x.id);
 if(mode==='ema'){const d=x.delta,cls=d===null?'':d>=0?'up':'down';return '<tr><td><b>'+esc(name)+'</b><small>SN'+id+'</small></td><td class="'+(x.gap>=0?'up':'down')+'">'+(x.gap>=0?'+':'')+pct(x.gap,1)+'</td><td>'+pct(x.current,3)+'</td><td>'+pct(x.projected,3)+'</td><td class="'+cls+'">'+(d===null?'—':(d>=0?'+':'')+fmt(d,3)+' pp')+'</td></tr>'}
 const d=x.delta,cls=d>=0?'up':'down';return '<tr><td><b>'+esc(name)+'</b><small>SN'+id+'</small></td><td class="'+(Number(x.flow_credited_tao)>=0?'up':'down')+'">'+fmt(x.flow_credited_tao,2)+' τ</td><td>'+fmt(x.flow_rank,0)+'</td><td>'+pct(x.off,3)+'</td><td>'+pct(x.on,3)+'</td><td class="'+cls+'">'+(d>=0?'+':'')+fmt(d,3)+' pp</td></tr>';
}
function renderFlowChart(){
 const rows=flowRows(),query=($('tz-emissions-flow-search').value||'').trim().toLowerCase();
 const filtered=rows.filter(x=>(!query||(x.name||'').toLowerCase().includes(query)||String(x.id).includes(query))&&(flowFilter==='all'||(flowFilter==='up'?x.delta>0:x.delta<0))).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
 const max=Math.max(1,...filtered.flatMap(x=>[x.off,x.on]));
 $('tz-emissions-flow-rows').innerHTML=filtered.map(x=>{
  const name=esc(x.name||x.symbol||('Subnet '+x.id)),id=Number(x.id),up=x.delta>=0,cls=up?'up':'down';
  const w1=Math.max(0,x.off)/max*100,w2=Math.max(0,x.on)/max*100;
  return '<div class="tz-flow-row"><div class="tz-flow-name">'+name+'<small>SN'+id+'</small></div><div class="tz-flow-bars"><div class="tz-flow-barline"><span class="tz-flow-bar off" style="width:'+w1.toFixed(2)+'%"></span><span class="tz-flow-value">'+pct(x.off,2)+'</span></div><div class="tz-flow-barline"><span class="tz-flow-bar on '+cls+'" style="width:'+w2.toFixed(2)+'%"></span><span class="tz-flow-value '+cls+'">'+pct(x.on,2)+'</span></div></div></div>';
 }).join('')||'<p class="tz-muted">Aucun subnet avec données Flow Gate disponibles pour ce filtre.</p>';
}
function renderTable(mode){
 if(mode==='flow'){renderFlowChart();return}
 const rows=projectionRows(),query=($('tz-emissions-search').value||'').trim().toLowerCase();
 const filtered=rows.filter(x=>(!query||(x.name||'').toLowerCase().includes(query)||String(x.id).includes(query))&&(emaFilter==='all'||(emaFilter==='up'?x.delta>0:x.delta<0))).sort((a,b)=>(b.delta??-Infinity)-(a.delta??-Infinity));
 $('tz-emissions-ema-rows').innerHTML=filtered.map(x=>rowHTML(x,'ema')).join('')||'<tr><td colspan="5">Aucun subnet pour ce filtre ou données insuffisantes.</td></tr>';
}
function render(){
 const flow=flowRows(),gate=data.find(x=>x.flow_context)?.flow_context||{},moved=flow.reduce((s,x)=>s+Math.abs(x.delta),0)/2;
 $('tz-emissions-gate-state').textContent=gate.flow_gate_enabled===true?'Activé':gate.flow_gate_enabled===false?'Désactivé':'Inconnu';
 $('tz-emissions-gate-params').textContent='Rang pivot '+fmt(gate.flow_gate_rank,0)+' · température '+fmt(gate.flow_gate_temperature,1);
 $('tz-emissions-flow-impact').textContent=pct(moved,2);$('tz-emissions-active-count').textContent=fmt(data.filter(x=>x.emission_is_enabled===true).length,0);
 renderTable('ema');renderTable('flow');
}
async function forecastOne(netuid,resolution,from,to,limit,steps,minRows){
 const params=new URLSearchParams({netuid:String(netuid),resolution,from,to,limit:String(limit)});
 const response=await fetch('/api/data?path='+encodeURIComponent('taoswap/subnet-price-history/?'+params.toString()),{headers:{Accept:'application/json'},cache:'default'});
 if(!response.ok)throw Error('TaoSwap HTTP '+response.status);
 const payload=await response.json(),rows=(Array.isArray(payload.results)?payload.results:[]).map(r=>({time:Number(r.time),open:Number(r.open),close:Number(r.close)})).filter(r=>r.time>0&&r.open>0&&r.close>0).sort((a,b)=>a.time-b.time);
 if(rows.length<minRows)throw Error('Historique insuffisant ('+rows.length+'/'+minRows+' bougies).');
 const returns=[];for(let i=1;i<rows.length;i++){const a=rows[i-1].close,b=rows[i].close;if(a>0&&b>0)returns.push(Math.log(b/a));}
 if(returns.length<minRows-1)throw Error('Historique exploitable insuffisant.');
 const mean=returns.reduce((s,x)=>s+x,0)/returns.length;
 const variance=returns.reduce((s,x)=>s+(x-mean)**2,0)/Math.max(1,returns.length-1);
 const sigma=Math.sqrt(variance),spot=rows[rows.length-1].close;
 const center=spot*Math.exp(mean*steps),spread=1.28*sigma*Math.sqrt(steps);
 return {spot,low:spot*Math.exp(mean*steps-spread),base:center,high:spot*Math.exp(mean*steps+spread),count:rows.length,from:rows[0].time,to:rows[rows.length-1].time};
}
async function runForecast(){
 const netuid=Number($('tz-forecast-netuid')?.value),status=$('tz-forecast-status'),out=$('tz-forecast-results');
 if(!Number.isInteger(netuid)||netuid<1||netuid>255){status.textContent='Saisissez un numéro de subnet valide (1 à 255).';return;}
 status.textContent='Analyse de l’historique TaoSwap pour SN'+netuid+'…';out.innerHTML='';
 out.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px;margin-top:14px';
 const now=Date.now(),end=new Date(now).toISOString();
 const configs=[
  {label:'24 heures',resolution:'60',from:new Date(now-24*3600000).toISOString(),limit:24,steps:24,min:18},
  {label:'7 jours',resolution:'60',from:new Date(now-7*86400000).toISOString(),limit:168,steps:168,min:72},
  {label:'30 jours',resolution:'D',from:new Date(now-35*86400000).toISOString(),limit:30,steps:30,min:30}
 ];
 const money=v=>Number(v).toLocaleString('fr-FR',{maximumFractionDigits:8})+' τ';
 const cards=await Promise.all(configs.map(async c=>{
  try{
   const r=await forecastOne(netuid,c.resolution,c.from,end,c.limit,c.steps,c.min);
   const variation=v=>(v/r.spot-1)*100,sign=v=>(v>0?'+':'')+fmt(v,2)+' %';
   return '<article class="tz-emissions-card tz-forecast-card" style="min-width:0"><small>'+c.label+'</small><strong>'+money(r.spot)+'</strong><span>Prix spot de référence</span><div class="tz-forecast-scenarios"><div class="down"><small>Baissier</small><b>'+money(r.low)+'</b><small>'+sign(variation(r.low))+'</small></div><div><small>Central</small><b>'+money(r.base)+'</b><small>'+sign(variation(r.base))+'</small></div><div class="up"><small>Haussier</small><b>'+money(r.high)+'</b><small>'+sign(variation(r.high))+'</small></div></div><span>Historique utilisé : '+r.count+' bougies</span></article>';
  }catch(error){
   return '<article class="tz-emissions-card tz-forecast-card" style="min-width:0"><small>'+c.label+'</small><strong>Indisponible</strong><span>'+esc(error.message)+'</span><span>Les autres horizons restent calculés indépendamment.</span></article>';
  }
 }));
 out.innerHTML=cards.join('');
 const failed=cards.filter(x=>x.includes('Indisponible')).length;
 status.textContent='SN'+netuid+' · '+(3-failed)+'/3 horizons calculés avec les données TaoSwap. Les scénarios sont statistiques et ne constituent pas des objectifs de prix.';
}
function bind(){
 document.querySelectorAll('[data-ema-filter]').forEach(b=>b.addEventListener('click',()=>{emaFilter=b.dataset.emaFilter;document.querySelectorAll('[data-ema-filter]').forEach(x=>x.classList.toggle('is-active',x===b));renderTable('ema')}));
 document.querySelectorAll('[data-flow-filter]').forEach(b=>b.addEventListener('click',()=>{flowFilter=b.dataset.flowFilter;document.querySelectorAll('[data-flow-filter]').forEach(x=>x.classList.toggle('is-active',x===b));renderTable('flow')}));
 ['tz-emissions-search','tz-emissions-flow-search'].forEach(id=>$(id)?.addEventListener('input',()=>renderTable(id.includes('flow')?'flow':'ema')));
 $('tz-emissions-refresh')?.addEventListener('click',()=>fetchRows(true));
 $('tz-forecast-run')?.addEventListener('click',runForecast);
 $('tz-forecast-netuid')?.addEventListener('keydown',e=>{if(e.key==='Enter')runForecast()});
}
window.tzLoadEmissionsGeneral=()=>{if(!data.length)fetchRows(false);else render()};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind,{once:true});else bind();
})();