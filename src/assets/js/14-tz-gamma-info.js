(()=>{'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const amount=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n/1e9:null};
const fmt=(v,d=3)=>v===null||v===undefined||!Number.isFinite(Number(v))?'Non publié':Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d});
const tao=v=>v===null?'Non publié':(window.tzFormatTao?window.tzFormatTao(v,4):fmt(v,4)+' τ');
const date=v=>{const d=v?new Date(v):null;return d&&!Number.isNaN(d.getTime())?d.toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'Date non indexée'};
const SUMMARY_TTL=4*60*60*1000,ACTIVITY_TTL=5*60*1000;
let taoUsd=null,taoUsdAt=0,taoUsdPromise=null;
async function loadTaoUsd(force=false){if(!force&&taoUsd>0&&Date.now()-taoUsdAt<10*60*1000)return taoUsd;if(taoUsdPromise)return taoUsdPromise;taoUsdPromise=request('tao/price/latest',force).then(p=>{const n=Number(p?.price_usd);if(Number.isFinite(n)&&n>0){taoUsd=n;taoUsdAt=Date.now();window.__tzGammaTaoUsd=n;}return taoUsd;}).finally(()=>{taoUsdPromise=null;});return taoUsdPromise;}
const cache=new Map();
let activeId=null,requestNo=0,emissionDirectory=null,emissionDirectoryAt=0,emissionDirectoryPromise=null;
function readCache(key){const item=cache.get(key);return item&&Date.now()-item.at<(key.endsWith(':activity')?ACTIVITY_TTL:SUMMARY_TTL)?item.data:null}
function saveCache(key,data){cache.set(key,{at:Date.now(),data})}
async function request(path,force){
 const response=await fetch('/api/data?path='+encodeURIComponent(path),{headers:{accept:'application/json'},cache:force?'no-store':'default',signal:AbortSignal.timeout(18000)});
 if(!response.ok)throw new Error('Source HTTP '+response.status);
 return response.json();
}
async function loadEmissionDirectory(force=false){
 if(!force&&Array.isArray(emissionDirectory)&&Date.now()-emissionDirectoryAt<4*60*60*1000)return emissionDirectory;
 if(emissionDirectoryPromise)return emissionDirectoryPromise;
 emissionDirectoryPromise=request('taoswap/v2/subnets',force).then(payload=>{
  const list=Array.isArray(payload)?payload:Array.isArray(payload?.results)?payload.results:Array.isArray(payload?.data?.results)?payload.data.results:Array.isArray(payload?.data)?payload.data:[];
  const normalized=list.filter(x=>x&&Number.isInteger(Number(x.id))&&Number(x.id)>0).map(x=>({...x,id:Number(x.id),gamma_emission_shares:Array.isArray(x.gamma_emission_shares)?x.gamma_emission_shares:[]}));
  if(!normalized.length)throw new Error('Aucun subnet reçu depuis le répertoire Gamma Taoswap');
  emissionDirectory=normalized;
  emissionDirectoryAt=Date.now();
  return emissionDirectory;
 }).finally(()=>{emissionDirectoryPromise=null;});
 return emissionDirectoryPromise;
}
function subnetName(row,id){
 const value=row?.name||row?.identity?.name;
 return value?String(value):'Subnet '+Number(id);
}
function emissionRows(rows,kind,names,taoUsd){
 if(!rows.length)return '<div class="small tz-gamma-empty">Aucune allocation Gamma '+(kind==='in'?'entrante':'sortante')+' active publiée pour ce subnet.</div>';
 return '<div class="tz-gamma-table-wrap"><table><thead><tr><th>Subnet '+(kind==='in'?'payeur':'cible')+'</th><th>Part de l’émission</th><th>TAO estimés / jour</th><th>Alpha cible</th></tr></thead><tbody>'+
 rows.map(row=>{
  const target=names.get(Number(row.id)),share=Number(row.share),daily=Number(row.tao_per_day);
  return '<tr><td><strong>'+esc(subnetName(target,row.id))+'</strong><small>SN'+Number(row.id)+'</small></td><td>'+(Number.isFinite(share)?fmt(share*100,2)+' %':'Non publié')+'</td><td>'+(Number.isFinite(daily)&&daily>=0?tao(daily)+' / j':'Non publié')+'</td><td>'+(target?.symbol?esc(target.symbol):'α SN'+Number(row.id))+'</td></tr>';
 }).join('')+
 '</tbody></table></div>';
}
function renderEmissionFlows(id,directory,taoUsd){
 const rows=Array.isArray(directory)?directory:[];
 if(!rows.length)return '<section class="tz-gamma-emission-flow"><strong>Circulation Gamma</strong><p class="small">Répertoire Taoswap indisponible : les allocations ne peuvent pas être vérifiées actuellement.</p></section>';
 const names=new Map(rows.map(row=>[Number(row.id),row]));
 const current=names.get(Number(id));
 if(!current)return '<div class="notice">Subnet SN'+Number(id)+' absent du répertoire Gamma Taoswap ('+rows.length+' subnets reçus).</div>';
 const outbound=current.gamma_emission_shares.map(x=>({id:Number(x.netuid),share:x.share,tao_per_day:x.tao_per_day})).filter(x=>Number.isInteger(x.id)&&x.id>0).sort((a,b)=>(Number(b.tao_per_day)||0)-(Number(a.tao_per_day)||0));
 const inbound=rows.flatMap(payer=>payer.gamma_emission_shares.filter(x=>Number(x.netuid)===Number(id)).map(x=>({id:Number(payer.id),share:x.share,tao_per_day:x.tao_per_day}))).sort((a,b)=>(Number(b.tao_per_day)||0)-(Number(a.tao_per_day)||0));
 const state=current.gamma_enabled===false||current.gamma_emission_whitelisted===false?'Gamma désactivé ou non autorisé pour ce subnet':(outbound.length?'Allocations sortantes actives · '+outbound.length+' cible(s)':'Aucune allocation sortante publiée actuellement');
 return '<section class="tz-gamma-emission-flow"><div class="tz-gamma-events-head"><strong>Circulation des émissions via Gamma</strong><span>Taoswap · '+rows.length+' subnets vérifiés</span></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px"><article class="tz-gamma-events"><strong>Émissions reçues · qui achète et brûle cet Alpha ?</strong><p class="small">Ces subnets vendent une part de leur propre émission pour acheter et brûler l’Alpha de SN'+Number(id)+'.</p>'+emissionRows(inbound,'in',names,taoUsd)+'</article><article class="tz-gamma-events"><strong>Émissions envoyées · quel Alpha ce subnet achète-t-il ?</strong><p class="small">'+esc(state)+'. Ce subnet vend une part de son émission pour acheter et brûler l’Alpha des cibles indiquées.</p>'+emissionRows(outbound,'out',names,taoUsd)+'</article></div><p class="tz-gamma-foot">La part est un pourcentage de l’émission Alpha du subnet payeur. Les TAO / jour correspondent à la valeur actuelle publiée par Taoswap, pas à un paiement au propriétaire. Les événements « Gamma reçu par émission » ci-dessous confirment les conversions effectivement indexées et précisent l’Alpha brûlé.</p></section>';
}
function metric(label,value,note=''){return '<article class="tz-gamma-metric"><span>'+label+'</span><strong>'+value+'</strong>'+(note?'<small>'+note+'</small>':'')+'</article>'}
function eventLabel(e){
 if(e.kind==='minted')return e.mint_source==='tao'?'Gamma créé avec TAO':e.mint_source==='stake'?'Gamma créé depuis le staking':'Gamma créé';
 if(e.kind==='emission_minted')return 'Gamma reçu par émission';
 if(e.kind==='spent')return 'Gamma dépensé pour un service';
 if(e.kind==='moved')return 'Transfert entre dépôts';
 if(e.kind==='transferred')return 'Gamma transféré';
 if(e.kind==='deposited')return 'Gamma déposé';
 if(e.kind==='withdrawn')return 'Gamma retiré du dépôt';
 if(e.kind==='deposit_closed')return 'Dépôt fermé';
 if(e.kind==='spender_set')return 'Dépensier modifié';
 if(e.kind==='daily_spend_cap_set')return 'Plafond quotidien modifié';
 if(e.kind==='spend_skipped')return 'Dépense non exécutée';
 return String(e.kind||'Événement Gamma');
}
function eventDetails(e){
 const parts=[];
 const gamma=amount(e.gamma_rao);if(gamma!==null)parts.push(fmt(gamma)+' Gamma');
 const paid=amount(e.paid_tao_rao);if(paid!==null&&paid>0)parts.push('TAO payé : '+tao(paid));
 const alpha=amount(e.burned_alpha_rao);if(alpha!==null)parts.push('Alpha brûlé : '+fmt(alpha)+' α');
 if(e.kind==='emission_minted'&&e.paying_netuid!==null&&e.paying_netuid!==undefined)parts.push('Émission payée par SN'+e.paying_netuid);
 const value=amount(e.value_tao_rao);if(value!==null)parts.push('Valeur indicative de l’Alpha : '+tao(value)+' (pas un paiement TAO)');
 if(e.service?.ss58)parts.push('Service : '+esc(e.service.ss58.slice(0,10))+'…');
 if(e.skip_reason)parts.push('Motif : '+esc(e.skip_reason));
 return parts.join(' · ')||'Détail non fourni';
}
function render(host,summary,activity,emissionDirectory){
 const data=summary?.data||{},life=data.current_life||data.lifetime||{},isCurrent=!!data.current_life;
 host.classList.add('tz-gamma-organized');
 if(!document.getElementById('tz-gamma-organized-style')){const st=document.createElement('style');st.id='tz-gamma-organized-style';st.textContent='.tz-gamma-organized{display:grid;gap:12px}.tz-gamma-category{display:flex;align-items:center;gap:10px;padding:4px 0}.tz-gamma-category>span{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:var(--surface);font-size:12px;font-weight:700}.tz-gamma-category strong,.tz-gamma-category small{display:block}.tz-gamma-category strong{font-size:14px}.tz-gamma-category small{font-size:11px;color:var(--muted);margin-top:2px}.tz-gamma-activity-chart{display:grid;gap:10px;padding:13px}.tz-gamma-activity-row{display:grid;grid-template-columns:110px minmax(50px,1fr) 82px;gap:9px;align-items:center;font-size:11px}.tz-gamma-activity-row>div{height:11px;border-radius:10px;background:var(--surface);overflow:hidden}.tz-gamma-activity-row i{display:block;height:100%;border-radius:10px}.tz-gamma-activity-row b{text-align:right;font-size:11px}@media(max-width:520px){.tz-gamma-activity-row{grid-template-columns:88px minmax(35px,1fr) 70px;gap:6px}}';document.head.appendChild(st);}

 const lifeLabel=isCurrent?'Vie actuelle':'Cumul historique (aucune vie actuelle documentée)';
 const metrics=[
  metric('Gamma créé avec TAO',fmt(amount(life.minted_from_tao_gamma_rao))+' Γ','Alpha acheté puis brûlé'),
  metric('Gamma créé depuis le staking',fmt(amount(life.minted_from_stake_gamma_rao))+' Γ','Alpha déjà staké puis brûlé'),
  metric('Gamma reçu par émission',fmt(amount(life.minted_from_emission_gamma_rao))+' Γ','Émission d’un autre subnet · sans TAO payé par le subnet receveur'),
  metric('Gamma dépensé',fmt(amount(life.spent_gamma_rao))+' Γ','Crédits consommés pour des services'),
  metric('TAO payé pour créer du Gamma',tao(amount(life.paid_tao_rao)),'TAO réellement prélevé aux minters pour les créations avec TAO'),
  metric('Alpha brûlé pour le Gamma',fmt(amount(life.burned_alpha_rao))+' α','Quantité Alpha brûlée lors des créations Gamma'),
  metric('Gamma restant dans les dépôts',fmt(amount(life.outstanding_gamma_rao))+' Γ','Solde agrégé des dépôts à la fin de la période')
 ];
 const gammaSources=[
  {label:'Créé avec TAO',value:amount(life.minted_from_tao_gamma_rao)},
  {label:'Créé depuis le staking',value:amount(life.minted_from_stake_gamma_rao)},
  {label:'Reçu par émission',value:amount(life.minted_from_emission_gamma_rao)}
 ].filter(x=>x.value!==null&&Number.isFinite(x.value)&&x.value>=0);
 const gammaCreated=gammaSources.reduce((sum,x)=>sum+x.value,0);
 const gammaBars=gammaCreated>0?'<section class="tz-gamma-events"><div class="tz-gamma-events-head"><strong>Origine des crédits Gamma</strong><span>'+fmt(gammaCreated)+' Γ créés</span></div><div style="display:grid;gap:10px;padding:12px">'+gammaSources.map((x,i)=>'<div style="display:grid;grid-template-columns:minmax(110px,1fr) minmax(60px,2fr) 52px;gap:8px;align-items:center;font-size:12px"><span>'+x.label+'</span><div style="height:10px;background:var(--surface);border-radius:8px;overflow:hidden"><i style="display:block;height:100%;width:'+Math.min(100,x.value/gammaCreated*100)+'%;background:'+['#4e9f91','#658ac8','#b38b4e'][i]+';border-radius:8px"></i></div><b style="text-align:right">'+fmt(x.value/gammaCreated*100,1)+' %</b></div>').join('')+'</div><p class="tz-gamma-foot">Répartition calculée uniquement sur les trois sources Gamma publiées pour ce subnet. Elle ne représente pas une répartition de revenus.</p></section>':'<section class="tz-gamma-events"><strong>Origine des crédits Gamma</strong><p class="small">Graphique indisponible : aucune quantité de création Gamma exploitable n’est publiée.</p></section>';
 const lifetime=data.lifetime||{};
 const historical=isCurrent?'<details class="tz-gamma-history"><summary>Voir le cumul historique de toutes les vies</summary><div class="tz-gamma-metrics">'+[
  metric('Gamma créé avec TAO',fmt(amount(lifetime.minted_from_tao_gamma_rao))+' Γ'),
  metric('Gamma créé depuis le staking',fmt(amount(lifetime.minted_from_stake_gamma_rao))+' Γ'),
  metric('Gamma reçu par émission',fmt(amount(lifetime.minted_from_emission_gamma_rao))+' Γ'),
  metric('Gamma dépensé',fmt(amount(lifetime.spent_gamma_rao))+' Γ'),
  metric('TAO payé',tao(amount(lifetime.paid_tao_rao))),
  metric('Alpha brûlé',fmt(amount(lifetime.burned_alpha_rao))+' α')
 ].join('')+'</div></details>':'';
 const events=Array.isArray(activity)?activity:(Array.isArray(activity?.data)?activity.data:[]);
 const eventRows=events.map(e=>'<tr><td>'+date(e.block_time)+'</td><td>'+esc(eventLabel(e))+'</td><td>'+eventDetails(e)+'</td></tr>').join('');
 const eventGroups=[
  {label:'Création',match:e=>['minted','emission_minted'].includes(e.kind),tone:'#4e9f91'},
  {label:'Dépense',match:e=>e.kind==='spent',tone:'#c65a62'},
  {label:'Transfert',match:e=>['moved','transferred'].includes(e.kind),tone:'#658ac8'},
  {label:'Dépôt / retrait',match:e=>['deposited','withdrawn','deposit_closed'].includes(e.kind),tone:'#b38b4e'},
  {label:'Paramètres',match:e=>['spender_set','daily_spend_cap_set','spend_skipped'].includes(e.kind),tone:'#9b83c9'}
 ].map(x=>({...x,count:events.filter(x.match).length})).filter(x=>x.count>0);
 const eventTotal=eventGroups.reduce((n,x)=>n+x.count,0);
 const eventChart=eventTotal?'<section class="tz-gamma-events"><div class="tz-gamma-events-head"><strong>Répartition des opérations observées</strong><span>'+events.length+' événements reçus</span></div><div class="tz-gamma-activity-chart">'+eventGroups.map(x=>'<div class="tz-gamma-activity-row"><span>'+x.label+'</span><div><i style="width:'+Math.max(2,x.count/eventTotal*100)+'%;background:'+x.tone+'"></i></div><b>'+x.count+' · '+fmt(x.count/eventTotal*100,0)+' %</b></div>').join('')+'</div><p class="tz-gamma-foot">Comptage des opérations retournées par la source, pas une estimation de l’activité totale du subnet.</p></section>':'<section class="tz-gamma-events"><strong>Répartition des opérations observées</strong><p class="small">Aucune opération classifiable dans la réponse de la source.</p></section>';
 const flows=renderEmissionFlows(activeId,emissionDirectory,taoUsd||null);
 host.innerHTML='<div class="tz-gamma-intro"><div><strong>'+lifeLabel+'</strong><span>Gamma est un crédit de service valorisé à 1 USD lors de sa création. Il ne constitue ni un solde TAO ni un revenu automatiquement encaissé par le subnet.</span></div><button class="btn" id="tz-gamma-refresh" type="button">↻ Actualiser Gamma</button></div>'+
 '<div class="tz-gamma-category"><span>03</span><div><strong>Circulation des émissions</strong><small>Quels subnets financent ou reçoivent des conversions Gamma.</small></div></div>'+flows+
 '<div class="tz-gamma-category"><span>04</span><div><strong>Origine des crédits</strong><small>Création par TAO, staking ou émission d’un autre subnet.</small></div></div>'+gammaBars+
 '<div class="tz-gamma-category"><span>05</span><div><strong>Solde et utilisation</strong><small>Crédits créés, consommés et encore présents dans les dépôts.</small></div></div>'+
 '<div class="tz-gamma-metrics">'+metrics.join('')+'</div>'+historical+
 '<div class="tz-gamma-category"><span>06</span><div><strong>Activité Gamma</strong><small>Nature des opérations effectivement retournées par la source.</small></div></div>'+eventChart+
 '<div class="tz-gamma-events"><div class="tz-gamma-events-head"><strong>Journal des opérations</strong><span>'+(events.length?events.length+' événements':'Aucun événement retourné')+'</span></div>'+(eventRows?'<div class="tz-gamma-table-wrap"><table><thead><tr><th>Date</th><th>Opération</th><th>Détail</th></tr></thead><tbody>'+eventRows+'</tbody></table></div>':'<div class="small">Aucun événement récent publié par la source.</div>')+'</div><div class="tz-gamma-foot">Les dépenses Gamma consomment des crédits : elles ne prouvent pas un versement on-chain au fournisseur. Les valeurs TAO indicatives ne sont pas des paiements reçus.</div>';
}
async function load(id,force=false){
 const host=$('tz-gamma-info');if(!host)return;
 const seq=++requestNo;activeId=Number(id);
 host.innerHTML='<div class="bubble-empty">Lecture des données Gamma du subnet…</div>';
 const summaryKey=String(id)+':summary',activityKey=String(id)+':activity';
 try{
  let summary=force?null:readCache(summaryKey),activity=force?null:readCache(activityKey),emissionRows=Array.isArray(emissionDirectory)&&Date.now()-emissionDirectoryAt<4*60*60*1000?emissionDirectory:null;
  const jobs=[];
  jobs.push(loadTaoUsd(force).catch(()=>null));
  if(!summary)jobs.push(request('bittensor-ai/subnets/'+id+'/gamma',force).then(v=>{summary=v;saveCache(summaryKey,v)}));
  if(!activity)jobs.push(request('bittensor-ai/subnets/'+id+'/gamma/activity?limit=20',force).then(v=>{activity=v;saveCache(activityKey,v)}));
  if(!emissionRows)jobs.push(loadEmissionDirectory(force).then(v=>{emissionRows=v;}));
  const settled=await Promise.allSettled(jobs);
  if(seq!==requestNo||Number(window.__tzSelectedSubnet)!==Number(id))return;
  const errors=settled.filter(x=>x.status==='rejected');
  if(!summary&&!activity)throw errors[0]?.reason||new Error('Données Gamma indisponibles');
  render(host,summary,activity,emissionRows);
  if(errors.length)host.insertAdjacentHTML('beforeend','<div class="small">Couverture partielle : '+esc(errors.map(x=>x.reason?.message||'source indisponible').join(' · '))+'.</div>');
 }catch(error){
  if(seq!==requestNo)return;
  host.innerHTML='<div class="notice">Informations Gamma indisponibles : '+esc(error.message||'erreur de lecture')+'. Les données Gamma ne sont pas assimilées à du revenu.</div>';
 }
}
document.addEventListener('click',e=>{const b=e.target.closest('#tz-gamma-refresh');if(b&&activeId!==null)load(activeId,true)});
function selectedSubnet(){const id=Number(window.__tzSelectedSubnet);return Number.isInteger(id)&&id>0?id:null;}
function onSubnetSelected(){const id=selectedSubnet();if(id!==null)load(id,false);}
window.addEventListener('tz-subnet-selected',onSubnetSelected);
const modal=document.getElementById('modal');
if(modal){
 const observer=new MutationObserver(()=>{
  if(modal.classList.contains('open'))onSubnetSelected();
  else{requestNo++;activeId=null;}
 });
 observer.observe(modal,{attributes:true,attributeFilter:['class']});
 if(modal.classList.contains('open'))onSubnetSelected();
}
})();