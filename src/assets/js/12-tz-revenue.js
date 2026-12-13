(()=>{
'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';
const rao=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v)/1e9:null);
const PERIODS=[{id:'1d',label:'1 J',days:1},{id:'7d',label:'7 J',days:7},{id:'30d',label:'30 J',days:30},{id:'90d',label:'90 J',days:90},{id:'365d',label:'1 AN',days:365}];
const CACHE_PREFIX='tz-revenue-daily-v1:',CACHE_TTL=4*60*60*1000;
let subnets=[],selectedNetuid=null,period='30d',historyCache=new Map(),history=null,meta=null,loading=false,requestToken=0;
const metrics=[
 {key:'ownerAlpha',title:'Part owner distribuée',unit:'α',field:'owner_cut_alpha_rao',desc:'Quantité d’Alpha attribuée à l’owner par le protocole. Ce n’est pas du chiffre d’affaires commercial.',color:'#55a9ff'},
 {key:'owner',title:'Valeur spot de la part owner',unit:'τ',field:'owner_cut_spot_tao_rao',desc:'Valorisation quotidienne de la part owner au cours spot du jour. Séparée de la quantité Alpha.',color:'#6db9ff'},
 {key:'validators',title:'Dividendes validators',unit:'τ',field:'owner_validator_dividends_spot_tao_rao',desc:'Dividendes versés au validateur associé à l’owner. Séparés de la part owner.',color:'#43d5a2'},
 {key:'recycled',title:'TAO recyclé par inscriptions',unit:'τ',field:'recycled_registration_tao_rao',desc:'TAO recyclé par les inscriptions. Ce n’est pas un revenu de l’équipe.',color:'#c0a3ff'},
 {key:'emissions',title:'Émissions participants',unit:'α',field:'participant_emission_alpha_rao',desc:'Émissions Alpha quotidiennes des participants. Distribution de tokens, pas chiffre d’affaires.',color:'#e4b85e'},
 {key:'price',title:'Prix Alpha de clôture',unit:'τ / α',field:'close_price_tao',raw:true,aggregate:'last',desc:'Prix de clôture journalier du token Alpha en TAO.',color:'#8ca8c8'}
];
function utcDay(date){return date.toISOString().slice(0,10)}
function shiftDay(day,delta){const d=new Date(day+'T00:00:00.000Z');d.setUTCDate(d.getUTCDate()+delta);return utcDay(d)}
function todayUtc(){return utcDay(new Date())}
function lastClosedDay(){return shiftDay(todayUtc(),-1)}
function periodStart(days){return shiftDay(lastClosedDay(),-(days-1))}
function activePeriod(){return PERIODS.find(p=>p.id===period)||PERIODS[2]}
function parseNumber(row,metric){const value=row?.[metric.field];if(value===null||value===undefined||value==='')return null;const n=Number(value);if(!Number.isFinite(n))return null;return metric.raw?n:rao(n)}
function fmtValue(value,unit){if(value===null||!Number.isFinite(value))return '—';return fmt(value,unit==='τ / α'?8:4)+' '+unit}
function readCache(netuid){
 try{const item=JSON.parse(localStorage.getItem(CACHE_PREFIX+netuid)||'null');if(item&&Array.isArray(item.data)&&item.to===lastClosedDay()&&Date.now()-Number(item.savedAt)<CACHE_TTL)return item;}catch(e){}
 return null;
}
function writeCache(netuid,item){try{localStorage.setItem(CACHE_PREFIX+netuid,JSON.stringify({...item,savedAt:Date.now()}));}catch(e){}}
function shell(){
 const root=$('tz-revenue');if(!root)return;
 root.innerHTML=
 '<div class="top tz-revenue-head"><div><div class="eyebrow">ÉCONOMIE BITTENSOR / DONNÉES QUOTIDIENNES</div><h2>Revenue — historique économique</h2><p>Graphiques basés sur les journées UTC clôturées. Les distributions protocolaires, dividendes, recyclage et émissions restent séparés : aucun n’est assimilé à un chiffre d’affaires commercial.</p></div></div>'+
 '<div class="tz-revenue-toolbar"><label class="tz-revenue-select-label" for="tz-revenue-subnet">Subnet</label><select id="tz-revenue-subnet" aria-label="Choisir un subnet"><option value="">Chargement du répertoire…</option></select><div class="tz-revenue-periods" id="tz-revenue-periods" role="group" aria-label="Période des graphiques">'+PERIODS.map(p=>'<button type="button" data-period="'+p.id+'" aria-pressed="'+(p.id===period)+'" class="'+(p.id===period?'is-active':'')+'">'+p.label+'</button>').join('')+'</div><button class="btn" id="tz-revenue-refresh" type="button">↻ Actualiser</button></div>'+
 '<div id="tz-revenue-summary" class="tz-revenue-summary"><span>Choisissez un subnet pour afficher son historique.</span></div>'+
 '<div class="tz-revenue-chart-grid" id="tz-revenue-charts">'+metrics.map(m=>'<article class="tz-revenue-panel tz-revenue-chart-card" data-metric="'+m.key+'"><div class="tz-revenue-panel-head"><div><h3>'+m.title+'</h3><p>'+m.desc+'</p></div><strong class="tz-revenue-chart-total" id="tz-revenue-total-'+m.key+'">—</strong></div><div class="tz-revenue-chart" id="tz-revenue-chart-'+m.key+'"><span class="tz-muted">En attente des données…</span></div><div class="tz-revenue-chart-foot" id="tz-revenue-foot-'+m.key+'">—</div></article>').join('')+'</div>'+
 '<div class="tz-revenue-method"><b>Définitions et limites</b><p><strong>Part owner :</strong> composante d’émission attribuée à l’owner, exprimée en TAO spot du jour et en Alpha par le protocole. Ce n’est pas un revenu commercial audité.</p><p><strong>Dividendes validators :</strong> montant attribué au validateur lié à l’owner. Il reste séparé de l’owner cut.</p><p><strong>Recyclage :</strong> TAO recyclé par les inscriptions de neurons. Il s’agit d’un flux réseau, pas d’un revenu de l’équipe.</p><p><strong>Émissions participants :</strong> quantité d’Alpha distribuée aux participants. Ce n’est ni du TAO encaissé ni du chiffre d’affaires.</p><p>Les montants des périodes sont additionnés uniquement si chaque journée attendue est présente. Les valeurs manquantes ne sont jamais remplacées par zéro. La période 1 J correspond au dernier jour UTC clôturé, pas aux dernières 24 heures glissantes. L’historique est conservé en cache navigateur pendant 4 heures ; un changement de période ne relance pas d’appel API.</p></div>'+
 '<div id="tz-revenue-status" role="status" class="tz-muted">Connexion aux données historiques…</div>';
 $('tz-revenue-periods')?.addEventListener('click',e=>{const b=e.target.closest('button[data-period]');if(!b)return;period=b.dataset.period;updatePeriodButtons();renderHistory();});
 $('tz-revenue-subnet')?.addEventListener('change',e=>{const id=Number(e.target.value);if(Number.isInteger(id)&&id>0)return selectSubnet(id);});
 $('tz-revenue-refresh')?.addEventListener('click',()=>selectSubnet(Number(selectedNetuid),true));
}
function updatePeriodButtons(){document.querySelectorAll('#tz-revenue-periods button[data-period]').forEach(b=>{const active=b.dataset.period===period;b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',String(active));});}
function subnetName(r){return r?.meta?.name||r?.name||r?.identity?.name||r?.subnet_name||('Subnet '+r.netuid)}
async function loadDirectory(){
 const response=await fetch('/api/data?path='+encodeURIComponent('bittensor-ai/subnets?include=meta'),{headers:{accept:'application/json'},signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw new Error('Répertoire des subnets HTTP '+response.status);
 const payload=await response.json();if(!Array.isArray(payload?.data))throw new Error('Réponse du répertoire invalide');
 const seen=new Set();subnets=payload.data.filter(r=>{const id=Number(r?.netuid);if(!Number.isInteger(id)||id<1||id>999||r.is_current_life===false||seen.has(id))return false;seen.add(id);return true;}).sort((a,b)=>Number(a.netuid)-Number(b.netuid));
 const select=$('tz-revenue-subnet');if(!select) return;
 select.innerHTML=subnets.map(r=>'<option value="'+Number(r.netuid)+'">SN'+Number(r.netuid)+' · '+esc(subnetName(r))+'</option>').join('');
 if(!subnets.length)throw new Error('Aucun subnet exploitable dans le répertoire');
 if(!selectedNetuid||!subnets.some(r=>Number(r.netuid)===Number(selectedNetuid)))selectedNetuid=Number(subnets[0].netuid);
 select.value=String(selectedNetuid);
}
async function fetchHistory(netuid,force=false){
 const cached=!force?readCache(netuid):null;if(cached)return cached;
 const to=lastClosedDay(),from=shiftDay(to,-364);
 const path='bittensor-ai/subnets/'+encodeURIComponent(netuid)+'/revenue?from_day='+from+'&to_day='+to;
 const response=await fetch('/api/data?path='+encodeURIComponent(path),{headers:{accept:'application/json'},cache:force?'no-store':'default',signal:AbortSignal.timeout(25000)});
 if(!response.ok)throw new Error('Historique SN'+netuid+' HTTP '+response.status);
 const payload=await response.json();
 if(!Array.isArray(payload?.data)||!payload?.meta)throw new Error('Format de l’historique SN'+netuid+' invalide');
 const item={data:payload.data,meta:payload.meta,from,to,savedAt:Date.now()};
 writeCache(netuid,item);return item;
}
function drawChart(metric,points){
 const host=$('tz-revenue-chart-'+metric.key);if(!host)return;
 const valid=points.map((p,i)=>({x:i,y:parseNumber(p,metric),day:p.day})).filter(p=>p.y!==null);
 if(!valid.length){host.innerHTML='<span class="tz-muted">Aucune valeur publiée pour cette période.</span>';return;}
 const width=720,height=190,left=58,right=12,top=14,bottom=32,plotW=width-left-right,plotH=height-top-bottom;
 let min=Math.min(...valid.map(p=>p.y)),max=Math.max(...valid.map(p=>p.y));if(min===max){const pad=Math.abs(min)*.08||1;min-=pad;max+=pad;}else{const pad=(max-min)*.12;min-=pad;max+=pad;}
 const x=i=>left+(valid.length===1?plotW/2:(i/(Math.max(1,points.length-1)))*plotW),y=v=>top+(max-v)/(max-min)*plotH;
 let d='',active=false;points.forEach((point,i)=>{const value=parseNumber(point,metric);if(value===null){active=false;return;}d+=(active?'L':'M')+x(i).toFixed(1)+' '+y(value).toFixed(1)+' ';active=true;});
 const grid=[0,1,2,3].map(i=>{const gy=top+i*plotH/3,gv=max-i*(max-min)/3;return '<line x1="'+left+'" y1="'+gy.toFixed(1)+'" x2="'+(width-right)+'" y2="'+gy.toFixed(1)+'" class="tz-revenue-gridline"/><text x="'+(left-8)+'" y="'+(gy+4).toFixed(1)+'" text-anchor="end" class="tz-revenue-axis">'+fmt(gv,metric.unit==='τ / α'?6:2)+'</text>';}).join('');
 const labels=[0,Math.floor((points.length-1)/2),points.length-1].filter((v,i,a)=>a.indexOf(v)===i&&points[v]).map(i=>'<text x="'+x(i).toFixed(1)+'" y="'+(height-8)+'" text-anchor="'+(i===0?'start':i===points.length-1?'end':'middle')+'" class="tz-revenue-axis">'+esc(points[i].day.slice(5))+'</text>').join('');
 const dots=valid.map(p=>'<circle cx="'+x(p.x).toFixed(1)+'" cy="'+y(p.y).toFixed(1)+'" r="3" fill="'+metric.color+'"><title>'+esc(p.day)+' · '+fmtValue(p.y,metric.unit)+'</title></circle>').join('');
 host.innerHTML='<svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+esc(metric.title)+' sur '+points.length+' jours">'+grid+'<path d="'+d+'" fill="none" stroke="'+metric.color+'" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>'+dots+labels+'</svg>';
}
function renderHistory(){
 if(!history||!meta)return;
 const p=activePeriod(),from=periodStart(p.days),to=lastClosedDay();
 const selected=history.data.filter(r=>typeof r.day==='string'&&r.day>=from&&r.day<=to).sort((a,b)=>a.day.localeCompare(b.day));
 const lifeStart=String(meta.life_first_day||from),expectedStart=lifeStart>from?lifeStart:from;
 const expected=Math.max(0,Math.floor((Date.parse(to+'T00:00:00Z')-Date.parse(expectedStart+'T00:00:00Z'))/86400000)+1);
 const receivedDays=new Set(selected.map(r=>r.day)).size;
 const complete=expected>0&&receivedDays===expected;
 const subnet=subnets.find(r=>Number(r.netuid)===Number(selectedNetuid));
 const summary=$('tz-revenue-summary');
 if(summary)summary.innerHTML='<div><small>SUBNET</small><strong>SN'+selectedNetuid+' · '+esc(subnet?subnetName(subnet):'Subnet '+selectedNetuid)+'</strong></div><div><small>PÉRIODE</small><strong>'+p.label+' · '+from+' → '+to+'</strong></div><div><small>COUVERTURE</small><strong class="'+(complete?'tz-revenue-good':'tz-revenue-warning')+'">'+receivedDays+' / '+expected+' jours'+(complete?' · complète':' · partielle')+'</strong></div><div><small>DERNIÈRE JOURNÉE SOURCE</small><strong>'+esc(selected.length?selected[selected.length-1].day:'—')+'</strong></div>';
 for(const metric of metrics){
  const values=selected.map(r=>parseNumber(r,metric)).filter(v=>v!==null);
  const total=values.length===receivedDays&&complete?(metric.aggregate==='last'?(values.length?values[values.length-1]:null):values.reduce((s,v)=>s+v,0)):null;
  const totalEl=$('tz-revenue-total-'+metric.key),foot=$('tz-revenue-foot-'+metric.key);
  if(totalEl)totalEl.textContent=total===null?'Couverture incomplète':(metric.aggregate==='last'?'Dernière clôture : ':'Total période : ')+fmtValue(total,metric.unit);
  if(foot)foot.textContent=values.length+' / '+expected+' jours avec valeur · '+(total===null?'donnée non consolidée':metric.aggregate==='last'?'cours de clôture':'total de la période');
  drawChart(metric,selected);
 }
 const status=$('tz-revenue-status');
 if(status)status.textContent='Source : endpoint historique Bittensor.ai · SN'+selectedNetuid+' · dernière clôture UTC disponible '+to+'. Historique en cache 4 h. Le jour courant est volontairement exclu.';
 window.tzRevenueDiagnostics={phase:complete?'ready':'partial',netuid:selectedNetuid,period:p.id,days:receivedDays,expectedDays:expected,from,to,source:meta.data_version||null};
}
async function selectSubnet(netuid,force=false){
 if(!Number.isInteger(netuid)||netuid<1)return;
 selectedNetuid=netuid;const select=$('tz-revenue-subnet');if(select)select.value=String(netuid);
 const token=++requestToken;loading=true;
 const status=$('tz-revenue-status'),charts=$('tz-revenue-charts'),refresh=$('tz-revenue-refresh');
 if(refresh){refresh.disabled=true;refresh.textContent='Chargement…';}
 if(status)status.textContent='Chargement de l’historique quotidien du subnet '+netuid+'…';
 if(charts)charts.querySelectorAll('.tz-revenue-chart').forEach(el=>el.innerHTML='<span class="tz-muted">Lecture des données historiques…</span>');
 try{
  const item=await fetchHistory(netuid,force);if(token!==requestToken)return;
  history=item;meta=item.meta;renderHistory();
 }catch(error){
  if(token!==requestToken)return;
  if(status)status.textContent='Historique indisponible : '+String(error?.message||error);
  if(charts)charts.querySelectorAll('.tz-revenue-chart').forEach(el=>el.innerHTML='<span class="tz-muted">Impossible de charger cette série.</span>');
  window.tzRevenueDiagnostics={phase:'error',netuid,error:String(error?.message||error)};
 }finally{
  if(token===requestToken){loading=false;if(refresh){refresh.disabled=false;refresh.textContent='↻ Actualiser';}}
 }
}
let loadPromise=null;
async function load(){
 if(loadPromise)return loadPromise;
 shell();const status=$('tz-revenue-status');
 const task=(async()=>{try{await loadDirectory();if(selectedNetuid)await selectSubnet(selectedNetuid);}
 catch(error){if(status)status.textContent='Initialisation Revenue impossible : '+String(error?.message||error);window.tzRevenueDiagnostics={phase:'error',error:String(error?.message||error)};}})();
 loadPromise=task;try{return await task;}finally{loadPromise=null;}
}
window.tzLoadRevenue=()=>history?Promise.resolve(renderHistory()):load();
window.tzRevenueDiagnostics={phase:'waiting'};
if(typeof window.addEventListener==='function')window.addEventListener('tz-currency-changed',()=>{if(history)renderHistory();});
load();
})();