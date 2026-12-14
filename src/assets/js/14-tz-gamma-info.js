(()=>{'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const amount=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n/1e9:null};
const fmt=(v,d=3)=>v===null||v===undefined||!Number.isFinite(Number(v))?'Non publié':Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d});
const tao=v=>v===null?'Non publié':(window.tzFormatTao?window.tzFormatTao(v,4):fmt(v,4)+' τ');
const date=v=>{const d=v?new Date(v):null;return d&&!Number.isNaN(d.getTime())?d.toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'Date non indexée'};
const SUMMARY_TTL=4*60*60*1000,ACTIVITY_TTL=5*60*1000;
const cache=new Map();
let activeId=null,requestNo=0;
function readCache(key){const item=cache.get(key);return item&&Date.now()-item.at<(key.endsWith(':activity')?ACTIVITY_TTL:SUMMARY_TTL)?item.data:null}
function saveCache(key,data){cache.set(key,{at:Date.now(),data})}
async function request(path,force){
 const response=await fetch('/api/data?path='+encodeURIComponent(path),{headers:{accept:'application/json'},cache:force?'no-store':'default',signal:AbortSignal.timeout(18000)});
 if(!response.ok)throw new Error('Bittensor.ai HTTP '+response.status);
 return response.json();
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
function render(host,summary,activity){
 const data=summary?.data||{},life=data.current_life||data.lifetime||{},isCurrent=!!data.current_life;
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
 const lifetime=data.lifetime||{};
 const historical=isCurrent?'<details class="tz-gamma-history"><summary>Voir le cumul historique de toutes les vies</summary><div class="tz-gamma-metrics">'+[
  metric('Gamma créé avec TAO',fmt(amount(lifetime.minted_from_tao_gamma_rao))+' Γ'),
  metric('Gamma créé depuis le staking',fmt(amount(lifetime.minted_from_stake_gamma_rao))+' Γ'),
  metric('Gamma reçu par émission',fmt(amount(lifetime.minted_from_emission_gamma_rao))+' Γ'),
  metric('Gamma dépensé',fmt(amount(lifetime.spent_gamma_rao))+' Γ'),
  metric('TAO payé',tao(amount(lifetime.paid_tao_rao))),
  metric('Alpha brûlé',fmt(amount(lifetime.burned_alpha_rao))+' α')
 ].join('')+'</div></details>':'';
 const events=Array.isArray(activity?.data)?activity.data:[];
 const eventRows=events.map(e=>'<tr><td>'+date(e.block_time)+'</td><td>'+esc(eventLabel(e))+'</td><td>'+eventDetails(e)+'</td></tr>').join('');
 host.innerHTML='<div class="tz-gamma-intro"><div><strong>'+lifeLabel+'</strong><span>Gamma est un crédit de service valorisé à 1 USD lors de sa création. Ce n’est ni un solde TAO ni un revenu automatiquement encaissé par le subnet.</span></div><button class="btn" id="tz-gamma-refresh" type="button">↻ Actualiser Gamma</button></div><div class="tz-gamma-metrics">'+metrics.join('')+'</div>'+historical+'<div class="tz-gamma-events"><div class="tz-gamma-events-head"><strong>Dernières opérations Gamma</strong><span>'+(events.length?events.length+' événements':'Aucun événement retourné')+'</span></div>'+(eventRows?'<div class="tz-gamma-table-wrap"><table><thead><tr><th>Date</th><th>Opération</th><th>Détail</th></tr></thead><tbody>'+eventRows+'</tbody></table></div>':'<div class="small">Aucun événement récent publié par la source.</div>')+'</div><div class="tz-gamma-foot">La valeur « Alpha brûlé » est une quantité de tokens ; la valeur TAO indicative d’un événement d’émission n’est pas un paiement reçu. Les dépenses Gamma brûlent des crédits : elles ne constituent pas une preuve de versement on-chain au fournisseur de service.</div>';
}
async function load(id,force=false){
 const host=$('tz-gamma-info');if(!host)return;
 const seq=++requestNo;activeId=Number(id);
 host.innerHTML='<div class="bubble-empty">Lecture des données Gamma du subnet…</div>';
 const summaryKey=String(id)+':summary',activityKey=String(id)+':activity';
 try{
  let summary=force?null:readCache(summaryKey),activity=force?null:readCache(activityKey);
  const jobs=[];
  if(!summary)jobs.push(request('bittensor-ai/subnets/'+id+'/gamma',force).then(v=>{summary=v;saveCache(summaryKey,v)}));
  if(!activity)jobs.push(request('bittensor-ai/subnets/'+id+'/gamma/activity?limit=20',force).then(v=>{activity=v;saveCache(activityKey,v)}));
  const settled=await Promise.allSettled(jobs);
  if(seq!==requestNo||Number(window.__tzSelectedSubnet)!==Number(id))return;
  const errors=settled.filter(x=>x.status==='rejected');
  if(!summary&&!activity)throw errors[0]?.reason||new Error('Données Gamma indisponibles');
  render(host,summary,activity);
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