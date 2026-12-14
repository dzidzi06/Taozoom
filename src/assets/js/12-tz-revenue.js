(()=>{
'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';
const rao=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v)/1e9:null);
const fmtTao=v=>v===null||v===undefined?'Non publié':(window.tzFormatTao?window.tzFormatTao(v,2):fmt(v,2)+' τ');
const fmtUsd=v=>v===null||v===undefined||!Number.isFinite(Number(v))?'Non publié':new Intl.NumberFormat('fr-FR',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2}).format(v);
const SOURCE_DATE='12 décembre 2026';
const COMPANY_REVENUE={
  51:{annualizedUsd:42500000,kind:'Déclaré par l’équipe'},
  4:{annualizedUsd:9800000,kind:'Déclaré par l’équipe'},
  53:{annualizedUsd:2600000,kind:'Déclaré par l’équipe'},
  41:{annualizedUsd:843000,kind:'Déclaré par l’équipe'},
  93:{annualizedUsd:134000,kind:'Déclaré par l’équipe'},
  33:{annualizedUsd:89000,kind:'Déclaré par l’équipe'}
};
const CACHE_KEY='tz-revenue-gamma-v7';
const GAMMA_TTL=4*60*60*1000;
const GAMMA_INCOMPLETE_TTL=15*60*1000;
const WINDOW_MS=30*24*60*60*1000;
const ANNUAL_FACTOR=365/30;
const GAMMA_PAGE_SIZE=100;
const GAMMA_MAX_PAGES=40;
let rows=[],gammaByNetuid={},taoUsd=null,loaded=false,loading=false,loadPromise=null;
let requestQueue=Promise.resolve(),lastGammaRequest=0,sortMode='onchain',searchValue='',directoryMeta=null;
function shell(){
 const root=$('tz-revenue');if(!root)return;
 root.innerHTML=
 '<div class="top tz-revenue-head"><div><div class="eyebrow">ÉCONOMIE BITTENSOR / REVENUS RÉELS</div><h2>Revenue — revenus des subnets</h2><p>Deux mesures distinctes : le chiffre d’affaires commercial déclaré hors blockchain et la valeur observée sur la blockchain. Elles ne sont jamais additionnées.</p></div></div>'+
 '<div class="tz-revenue-toolbar"><span class="tz-revenue-tag">Fenêtre : 30 derniers jours · rythme annualisé × 365 / 30</span><button class="btn" id="tz-revenue-refresh" type="button">↻ Actualiser</button><span id="tz-revenue-updated" class="tz-muted">En attente des sources…</span></div>'+
 '<div class="tz-revenue-kpis">'+
 '<article class="tz-revenue-kpi tz-revenue-kpi--external"><div class="tz-revenue-kpi-label"><i>01</i><small>HORS BLOCKCHAIN</small></div><h3>Chiffre d’affaires commercial</h3><strong id="tr-company-total">—</strong><span id="tr-company-coverage">Ventes clients publiées par les équipes et reprises par TaoPill.</span><footer>VENTES · CONTRATS · SERVICES</footer></article>'+
 '<article class="tz-revenue-kpi tz-revenue-kpi--chain"><div class="tz-revenue-kpi-label"><i>02</i><small>SUR LA BLOCKCHAIN</small></div><h3>Flux owner et buybacks</h3><strong id="tr-onchain-total">—</strong><span id="tr-onchain-coverage">Achats Alpha de l’owner et buybacks observés sur 30 jours.</span><small id="tr-gamma-total" class="tz-revenue-kpi-sub">Gamma payé avec TAO : vérification en cours…</small><footer>ACHATS OWNER + BUYBACKS · GAMMA SÉPARÉ</footer></article>'+
 '<article class="tz-revenue-kpi tz-revenue-kpi--gamma"><div class="tz-revenue-kpi-label"><i>03</i><small>GAMMA</small></div><h3>Crédits de service</h3><strong id="tr-gamma-minted">—</strong><span id="tr-gamma-coverage">Émissions Gamma agrégées · chargement du cache partagé.</span><small id="tr-gamma-breakdown" class="tz-revenue-kpi-sub">TAO · staking · émissions · dépenses</small><footer>CRÉDITS ÉMIS · UTILISÉS · RESTANTS</footer></article>'+
 '</div>'+
 '<div class="tz-revenue-grid">'+
 '<article class="tz-revenue-panel"><div class="tz-revenue-panel-head"><div><h3>Hors blockchain · CA annualisé</h3><p>Top subnets ayant publié un chiffre commercial sur les 30 derniers jours.</p></div></div><div id="tz-revenue-company-chart" class="tz-revenue-bars"><span class="tz-muted">Chargement…</span></div></article>'+
 '<article class="tz-revenue-panel"><div class="tz-revenue-panel-head"><div><h3>Sur la blockchain · achats owner et buybacks</h3><p>Achats Alpha dans le pool et buybacks add_stake_burn observés sur 30 jours, annualisés en USD. Gamma est détaillé séparément dans le tableau.</p></div></div><div id="tz-revenue-onchain-chart" class="tz-revenue-bars"><span class="tz-muted">Chargement…</span></div></article>'+
 '</div>'+
 '<article class="tz-revenue-panel tz-revenue-wide"><div class="tz-revenue-panel-head"><div><h3>Gamma · origine et utilisation des crédits</h3><p>Montants cumulés publiés par subnet : création avec TAO, depuis le staking ou via émission, crédits dépensés et crédits encore disponibles. Ce ne sont pas des revenus encaissés par le propriétaire.</p></div><span class="tz-revenue-tag">Données agrégées · cache 4 h</span></div><div id="tz-revenue-gamma-origin-chart" class="tz-revenue-bars"><span class="tz-muted">Chargement des statistiques Gamma…</span></div></article>'+
 '<article class="tz-revenue-panel tz-revenue-wide"><div class="tz-revenue-panel-head"><div><h3>Gamma payé avec TAO · 30 jours</h3><p>TAO réellement payé lors des créations Gamma avec achat et burn d’Alpha. Les créations depuis le staking et les émissions d’un autre subnet sont exclues.</p></div><span class="tz-revenue-tag">TAO payé · séparé des buybacks</span></div><div id="tz-revenue-gamma-chart" class="tz-revenue-bars"><span class="tz-muted">Vérification des événements Gamma…</span></div></article>'+
 '<article class="tz-revenue-panel tz-revenue-wide"><div class="tz-revenue-panel-head"><div><h3>Comparaison de tous les subnets</h3><p>Montant observé sur 30 jours et rythme annualisé. Les valeurs absentes restent « Non publié » ou « Données partielles ».</p></div><span class="tz-revenue-tag">USD annualisés · détail en TAO</span></div>'+
 '<div class="tz-revenue-filters"><input id="tz-revenue-search" type="search" placeholder="Rechercher un subnet…"><select id="tz-revenue-sort"><option value="onchain">On-chain ↓</option><option value="company">Hors blockchain ↓</option><option value="name">Nom A → Z</option></select></div>'+
 '<div class="tz-revenue-table-wrap"><table class="tz-revenue-table" style="min-width:820px"><thead><tr><th>Subnet</th><th class="tz-col-external">① CA hors blockchain</th><th class="tz-col-chain">② Flux on-chain</th><th>Détail et couverture</th></tr></thead><tbody id="tz-revenue-rows"><tr><td colspan="4">Chargement des données…</td></tr></tbody></table></div></article>'+
 '<div class="tz-revenue-method"><b>Définitions et limites</b><p><strong>① Hors blockchain :</strong> chiffre d’affaires commercial publié par l’entreprise qui exploite le subnet. TaoPill reprend les dashboards publics des équipes ; ces chiffres ne sont pas audités. Le montant affiché est annualisé à partir des 30 derniers jours, pas un chiffre d’affaires annuel réalisé.</p><p><strong>② Sur la blockchain :</strong> TAO dépensés par la clé owner pour acheter de l’Alpha dans le pool, TAO engagés dans les buybacks owner via add_stake_burn, et TAO réellement payés par les minters pour créer du Gamma avec TAO. Les créations depuis le staking et les crédits reçus par émission sont exclus de ce flux TAO ; ils sont détaillés dans Informations du subnet. Le TAO payé pour le Gamma est un flux de pool, pas un chiffre d’affaires encaissé par le propriétaire. La couverture owner ne comprend pas automatiquement tous les wallets de l’équipe.</p><p><strong>Important :</strong> les deux colonnes ne sont jamais additionnées. Les achats de Gamma peuvent déjà correspondre à des ventes commerciales déclarées ; les buybacks sont des dépenses d’achat de tokens, pas un chiffre d’affaires de l’entreprise. Les émissions, dividendes, variations du prix Alpha, frais d’inscription et mouvements ordinaires de trésorerie sont exclus.</p><p>La source commerciale publie principalement une fenêtre de 30 jours annualisée. Les autres périodes ne sont pas affichées lorsqu’elles ne sont pas documentées. « Non publié » ne signifie pas zéro. Une couverture on-chain incomplète ne produit aucun total annualisé.</p><div class="tz-revenue-sources"><a href="https://taopill.ai/" target="_blank" rel="noopener noreferrer">Source commerciale : TaoPill</a><a href="https://bittensor.ai/docs/reference/subnets/subnets-list" target="_blank" rel="noopener noreferrer">Achats owner : Bittensor.ai</a><a href="https://taoswap.org/" target="_blank" rel="noopener noreferrer">Gamma : TaoSwap</a></div></div>'+
 '<div id="tz-revenue-status" role="status" class="tz-muted">Connexion aux sources Revenue…</div>';
 $('tz-revenue-refresh')?.addEventListener('click',()=>load(true));
 $('tz-revenue-search')?.addEventListener('input',e=>{searchValue=e.target.value||'';render();});
 $('tz-revenue-sort')?.addEventListener('change',e=>{sortMode=e.target.value||'onchain';render();});
}
function rowName(r){return r.meta?.name||r.name||r.identity?.name||r.subnet_name||('Subnet '+r.netuid);}
function readGammaCache(){
 try{const c=JSON.parse(localStorage.getItem(CACHE_KEY)||'null');if(c&&c.byNetuid&&typeof c.byNetuid==='object')return c.byNetuid;}catch(e){}
 return {};
}
function saveGammaCache(){try{localStorage.setItem(CACHE_KEY,JSON.stringify({savedAt:Date.now(),byNetuid:gammaByNetuid}));}catch(e){}}
function cacheFresh(item){
 if(!item||!Number.isFinite(Number(item.savedAt)))return false;
 const ttl=item.complete?GAMMA_TTL:GAMMA_INCOMPLETE_TTL,age=Date.now()-Number(item.savedAt);
 return age>=0&&age<ttl;
}
async function gammaPace(){
 const next=requestQueue.then(async()=>{const wait=Math.max(0,260-(Date.now()-lastGammaRequest));if(wait)await new Promise(resolve=>setTimeout(resolve,wait));lastGammaRequest=Date.now();});
 requestQueue=next.catch(()=>{});await next;
}
async function fetchGammaSubnet(netuid,force=false){
 const now=Date.now(),from=now-WINDOW_MS;let cursor=null,complete=false,malformed=false,oldestTs=Infinity,paidTao=0,eventCount=0,pages=0;
 let summary=null;
 try{
  const summaryPath='bittensor-ai/subnets/'+encodeURIComponent(netuid)+'/gamma';
  const summaryResponse=await fetch('/api/data?path='+encodeURIComponent(summaryPath),{headers:{accept:'application/json'},cache:force?'no-store':'default',signal:AbortSignal.timeout(12000)});
  if(summaryResponse.ok){const envelope=await summaryResponse.json();summary=envelope?.data&&typeof envelope.data==='object'?envelope.data:envelope;}
 }catch(e){summary=null;}
 while(pages<GAMMA_MAX_PAGES){
  const params=new URLSearchParams({kind:'minted',limit:String(GAMMA_PAGE_SIZE)});if(cursor)params.set('cursor',cursor);
  const path='bittensor-ai/subnets/'+encodeURIComponent(netuid)+'/gamma/activity?'+params.toString();
  await gammaPace();
  const response=await fetch('/api/data?path='+encodeURIComponent(path),{headers:{accept:'application/json'},cache:force?'no-store':'default',signal:AbortSignal.timeout(18000)});
  if(!response.ok)throw new Error('Gamma SN'+netuid+' HTTP '+response.status);
  const payload=await response.json();
  if(!payload||!Array.isArray(payload.data)||!payload.meta||!payload.meta.page)throw new Error('Réponse Gamma invalide pour SN'+netuid);
  if(!payload.data.length){complete=!payload.meta.page.next_cursor;break;}
  let olderThanWindow=false;
  for(const ev of payload.data){
   const ts=Date.parse(ev.block_time||'');
   if(!Number.isFinite(ts)){malformed=true;continue;}
   oldestTs=Math.min(oldestTs,ts);
   if(ts<from){olderThanWindow=true;continue;}
   if(ts>now)continue;
   if(ev.mint_source==='tao'){
    if(ev.paid_tao_rao===null||ev.paid_tao_rao===undefined||ev.paid_tao_rao===''){malformed=true;continue;}
    const amount=Number(ev.paid_tao_rao);if(!Number.isFinite(amount)||amount<0){malformed=true;continue;}
    paidTao+=amount/1e9;if(amount>0)eventCount++;
   }else if(ev.mint_source!=='stake'){malformed=true;}
  }
  if(olderThanWindow){complete=true;break;}
  cursor=payload.meta.page.next_cursor||null;
  if(!cursor){complete=true;break;}
  pages++;
 }
 return {paidTao,complete:complete&&!malformed,summary,summaryComplete:!!summary&&summary.minted_gamma_rao!==undefined,oldestTs:Number.isFinite(oldestTs)?oldestTs:null,pages:Math.max(1,pages),eventCount,savedAt:Date.now()};
}
async function loadGamma(force=false){
 gammaByNetuid=force?{}:readGammaCache();
 // Interroger chaque subnet : un Gamma désactivé n'est considéré nul que si l'API
 // confirme une page vide et une pagination terminée sur la fenêtre historique.
 const pending=rows.filter(r=>!cacheFresh(gammaByNetuid[String(r.netuid)]));
 let next=0,done=0,failed=0;
 const workers=Array.from({length:4},async()=>{
  while(next<pending.length){
   const item=pending[next++],id=String(item.netuid);
   try{gammaByNetuid[id]=await fetchGammaSubnet(Number(id),force);render();}
   catch(e){failed++;gammaByNetuid[id]={paidTao:null,complete:false,error:e.message,savedAt:Date.now()};}
   done++;
   const status=$('tz-revenue-updated');if(status)status.textContent='Lecture Gamma : '+done+'/'+pending.length+' subnets · '+failed+' erreur(s)';
  }
 });
 await Promise.all(workers);saveGammaCache();
}
function onchainFor(r){
 const poolBuys=rao(r.owner_pool_buys_30d_tao_rao);
 const burnBuyback=rao(r.owner_buyback_burn_30d_tao_rao);
 const gamma=gammaByNetuid[String(r.netuid)];
 const ownerComplete=poolBuys!==null&&burnBuyback!==null;
 const gammaComplete=!!gamma?.complete&&Number.isFinite(Number(gamma.paidTao));
 const ownerTotal=ownerComplete?poolBuys+burnBuyback:null;
 const paid=gammaComplete?Number(gamma.paidTao):null;
 return {complete:ownerComplete&&gammaComplete,ownerComplete,gammaComplete,poolBuys,burnBuyback,gamma:paid??gamma?.paidTao??null,ownerTotal,total:ownerComplete&&gammaComplete?ownerTotal+paid:null,gammaError:!gammaComplete?(gamma?.error||'Historique Gamma en cours de vérification'):null,error:!ownerComplete?'Couverture des achats owner incomplète':!gammaComplete?(gamma?.error||'Historique Gamma en cours de vérification'):null};
}
function annualizedOnchain(r){
 const v=onchainFor(r);
 const ownerAnnualizedTao=v.ownerComplete?v.ownerTotal*ANNUAL_FACTOR:null;
 const ownerAnnualizedUsd=ownerAnnualizedTao===null||taoUsd===null?null:ownerAnnualizedTao*taoUsd;
 const annualizedTao=v.complete?v.total*ANNUAL_FACTOR:null;
 return {...v,ownerAnnualizedTao,ownerAnnualizedUsd,annualizedTao,annualizedUsd:annualizedTao===null||taoUsd===null?null:annualizedTao*taoUsd};
}
function companyValue(r){return COMPANY_REVENUE[Number(r.netuid)]||null;}
function renderBars(kind){
 const host=$(kind==='company'?'tz-revenue-company-chart':'tz-revenue-onchain-chart');if(!host)return;
 let items=rows.map(r=>({r,company:companyValue(r),chain:annualizedOnchain(r)}));
 if(kind==='company')items=items.filter(x=>x.company).sort((a,b)=>b.company.annualizedUsd-a.company.annualizedUsd).slice(0,10);
 else items=items.filter(x=>x.chain.ownerComplete&&x.chain.ownerAnnualizedUsd!==null).sort((a,b)=>b.chain.ownerAnnualizedUsd-a.chain.ownerAnnualizedUsd).slice(0,10);
 if(!items.length){host.innerHTML='<span class="tz-muted">Aucune donnée complète publiée pour ce graphique.</span>';return;}
 const max=Math.max(...items.map(x=>kind==='company'?x.company.annualizedUsd:x.chain.ownerAnnualizedUsd),1);
 const color=kind==='company'?'#55a9ff':'#43d5a2';
 host.innerHTML=items.map(x=>{
  const value=kind==='company'?x.company.annualizedUsd:x.chain.ownerAnnualizedUsd;
  const pct=Math.max(1,Math.min(100,value/max*100));
  return '<div class="tz-revenue-bar-row"><span class="tz-revenue-bar-name">SN'+Number(x.r.netuid)+'</span><span style="height:10px;background:var(--line,rgba(128,128,128,.18));border-radius:8px;overflow:hidden"><span style="display:block;width:'+pct.toFixed(2)+'%;height:100%;background:'+color+';border-radius:8px"></span></span><strong style="font-size:12px;text-align:right">'+fmtUsd(value)+'</strong></div>';
 }).join('');
}
function render(){
 const body=$('tz-revenue-rows');if(!body)return;
 const q=searchValue.trim().toLowerCase();
 const shown=rows.filter(r=>(rowName(r)+' SN'+r.netuid).toLowerCase().includes(q));
 shown.sort((a,b)=>{
  if(sortMode==='name')return rowName(a).localeCompare(rowName(b),'fr');
  if(sortMode==='company')return (companyValue(b)?.annualizedUsd??-1)-(companyValue(a)?.annualizedUsd??-1);
  return (annualizedOnchain(b).annualizedUsd??-1)-(annualizedOnchain(a).annualizedUsd??-1);
 });
 body.innerHTML=shown.length?shown.map(r=>{
  const id=Number(r.netuid),company=companyValue(r),chain=annualizedOnchain(r);
  const companyHtml=company?'<strong>'+fmtUsd(company.annualizedUsd)+'/an</strong><small>≈ '+fmtUsd(company.annualizedUsd/ANNUAL_FACTOR)+' sur 30 jours</small><small>'+company.kind+' · TaoPill</small>':'<strong>Non publié</strong><small>Aucun chiffre commercial retenu dans la source</small>';
  const ownerHtml=chain.ownerComplete
   ?'<strong>'+(chain.ownerAnnualizedUsd===null?fmtTao(chain.ownerAnnualizedTao)+'/an':fmtUsd(chain.ownerAnnualizedUsd)+'/an')+'</strong><small>Achats pool : '+fmtTao(chain.poolBuys)+' · Buybacks : '+fmtTao(chain.burnBuyback)+'</small>'
   :'<strong>Achats owner indisponibles</strong><small>Achats pool : '+fmtTao(chain.poolBuys)+' · Buybacks : '+fmtTao(chain.burnBuyback)+'</small>';
  const gammaHtml=chain.gammaComplete
   ?'<small class="tz-revenue-gamma-line">Gamma payé avec TAO : <b>'+fmtTao(chain.gamma)+'</b> sur 30 jours · rythme annualisé '+fmtTao(chain.gamma*ANNUAL_FACTOR)+'/an</small>'
   :'<small class="tz-revenue-gamma-line">Gamma payé avec TAO : '+(chain.gammaError?esc(chain.gammaError):'vérification en cours')+'</small>';
  const detail='Achats owner dans le pool : '+fmtTao(chain.poolBuys)+' · Buybacks owner add_stake_burn : '+fmtTao(chain.burnBuyback)+'. '+(chain.gammaComplete?'TAO payé pour les créations Gamma : '+fmtTao(chain.gamma)+' sur 30 jours.':'Montant Gamma non confirmé ; aucune valeur n’est supposée nulle.');
  const companySource=company?'<a href="https://taopill.ai/" target="_blank" rel="noopener noreferrer">TaoPill · données au '+SOURCE_DATE+'</a>':'Hors chaîne : Non communiqué';
  return '<tr><td><b>'+esc(rowName(r))+'</b><small>SN'+id+'</small></td><td>'+companyHtml+'</td><td>'+ownerHtml+gammaHtml+'</td><td><small>'+detail+'</small><small>'+companySource+'</small></td></tr>';
 }).join(''):'<tr><td colspan="4">Aucun subnet ne correspond à cette recherche.</td></tr>';
 const companyEntries=rows.filter(r=>companyValue(r));
 const chainRows=rows.map(r=>annualizedOnchain(r)).filter(x=>x.ownerComplete&&x.ownerAnnualizedTao!==null);
 const gammaRows=rows.map(r=>annualizedOnchain(r)).filter(x=>x.gammaComplete);
 const ownerTotalTao=chainRows.reduce((sum,x)=>sum+x.ownerAnnualizedTao,0);
 const gammaTotal30d=gammaRows.reduce((sum,x)=>sum+x.gamma,0);
 const companyTotalEl=$('tr-company-total'),companyCoverage=$('tr-company-coverage');
 if(companyTotalEl)companyTotalEl.textContent=companyEntries.length+' subnets documentés';
 if(companyCoverage)companyCoverage.textContent='Chiffres publiés dans TaoPill · '+SOURCE_DATE+' · non audités · couverture partielle du réseau.';
 const onchainTotalEl=$('tr-onchain-total'),onchainCoverage=$('tr-onchain-coverage');
 if(onchainTotalEl)onchainTotalEl.textContent=fmtTao(ownerTotalTao)+'/an';
 if(onchainCoverage)onchainCoverage.textContent='Achats owner + buybacks annualisés · données disponibles sur '+chainRows.length+'/'+rows.length+' subnets.';
 const gammaTotalEl=$('tr-gamma-total');
 if(gammaTotalEl)gammaTotalEl.textContent='Gamma payé avec TAO : '+(gammaRows.length?fmtTao(gammaTotal30d):'Non publié')+' sur 30 jours · '+gammaRows.length+'/'+rows.length+' subnets vérifiés.';
 const summaries=rows.map(r=>gammaByNetuid[String(r.netuid)]).filter(x=>x?.summaryComplete).map(x=>x.summary);
 const sumField=k=>summaries.reduce((sum,s)=>sum+(s[k]!==null&&s[k]!==undefined&&s[k]!==''&&Number.isFinite(Number(s[k]))?Number(s[k])/1e9:0),0);
 const gammaMintedEl=$('tr-gamma-minted'),gammaCoverageEl=$('tr-gamma-coverage'),gammaBreakdownEl=$('tr-gamma-breakdown');
 if(gammaMintedEl)gammaMintedEl.textContent=summaries.length?fmt(sumField('minted_gamma_rao'),2)+' γ':'Non publié';
 if(gammaCoverageEl)gammaCoverageEl.textContent='Statistiques cumulées confirmées sur '+summaries.length+'/'+rows.length+' subnets · cache navigateur 4 h + cache partagé API.';
 if(gammaBreakdownEl)gammaBreakdownEl.textContent=summaries.length?'TAO : '+fmt(sumField('minted_from_tao_gamma_rao'),2)+' γ · staking : '+fmt(sumField('minted_from_stake_gamma_rao'),2)+' γ · émissions : '+fmt(sumField('minted_from_emission_gamma_rao'),2)+' γ · dépensés : '+fmt(sumField('spent_gamma_rao'),2)+' γ':'Origine et utilisation non publiées';
 renderBars('company');renderBars('onchain');renderGammaBars();renderGammaOriginBars();
 const status=$('tz-revenue-status');
 if(status)status.textContent='Répertoire : '+rows.length+' subnets · CA hors chaîne publié : '+companyEntries.length+' · achats owner/buybacks disponibles : '+chainRows.length+'/'+rows.length+' · Gamma payé avec TAO vérifié : '+gammaRows.length+'/'+rows.length+'. Bloc Bittensor : '+(directoryMeta?.at?.height??'—')+' · '+(directoryMeta?.at?.time??'—')+' · TAO/USD : '+(taoUsd===null?'indisponible':fmtUsd(taoUsd))+'. Cache Gamma : 4 h ; données manquantes non remplacées par zéro.';
 const updated=$('tz-revenue-updated');if(updated)updated.textContent='Sources chargées · '+new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
 window.tzRevenueDiagnostics={phase:gammaRows.length===rows.length?'ready':'partial',loaded,loading,rows:rows.length,companyReported:companyEntries.length,ownerCoverage:chainRows.length,gammaComplete:gammaRows.length,gammaCached:Object.keys(gammaByNetuid).length,taoUsd,companyDataDate:SOURCE_DATE};
}
function renderGammaOriginBars(){
 const host=$('tz-revenue-gamma-origin-chart');if(!host)return;
 const items=rows.map(r=>({r,s:gammaByNetuid[String(r.netuid)]?.summary})).filter(x=>x.r&&gammaByNetuid[String(x.r.netuid)]?.summaryComplete&&x.s?.minted_gamma_rao!==null&&x.s?.minted_gamma_rao!==undefined);
 if(!items.length){host.innerHTML='<span class="tz-muted">Statistiques Gamma non disponibles dans le cache pour le moment.</span>';return;}
 const totals=[
  {label:'Créés avec TAO',key:'minted_from_tao_gamma_rao',color:'#55a9ff'},
  {label:'Créés depuis le staking',key:'minted_from_stake_gamma_rao',color:'#43d5a2'},
  {label:'Créés via émissions',key:'minted_from_emission_gamma_rao',color:'#c49bff'},
  {label:'Crédits dépensés',key:'spent_gamma_rao',color:'#e4b45c'},
  {label:'Crédits restants',key:'outstanding_gamma_rao',color:'#7e9ab8'}
 ];
 host.innerHTML=totals.map(t=>{
  const value=items.reduce((sum,x)=>sum+(x.s[t.key]!==null&&x.s[t.key]!==undefined&&x.s[t.key]!==''&&Number.isFinite(Number(x.s[t.key]))?Number(x.s[t.key])/1e9:0),0);
  const max=Math.max(...totals.map(v=>items.reduce((sum,x)=>sum+(Number.isFinite(Number(x.s[v.key]))?Number(x.s[v.key])/1e9:0),0)),1);
  const pct=Math.max(1,Math.min(100,value/max*100));
  return '<div class="tz-revenue-bar-row"><span class="tz-revenue-bar-name">'+t.label+'</span><span style="height:10px;background:var(--line,rgba(128,128,128,.18));border-radius:8px;overflow:hidden"><span style="display:block;width:'+pct.toFixed(2)+'%;height:100%;background:'+t.color+';border-radius:8px"></span></span><strong style="font-size:12px;text-align:right">'+fmt(value,2)+' γ</strong></div>';
 }).join('');
}
function renderGammaBars(){
 const host=$('tz-revenue-gamma-chart');if(!host)return;
 const items=rows.map(r=>({r,chain:annualizedOnchain(r)})).filter(x=>x.chain.gammaComplete&&Number.isFinite(x.chain.gamma)&&x.chain.gamma>0).sort((a,b)=>b.chain.gamma-a.chain.gamma).slice(0,15);
 if(!items.length){host.innerHTML='<span class="tz-muted">Aucun paiement Gamma avec TAO confirmé sur les 30 derniers jours. Les données non vérifiées ne sont pas assimilées à zéro.</span>';return;}
 const max=Math.max(...items.map(x=>x.chain.gamma),1);
 host.innerHTML=items.map(x=>{
  const value=x.chain.gamma,pct=Math.max(1,Math.min(100,value/max*100));
  return '<div class="tz-revenue-bar-row"><span class="tz-revenue-bar-name">SN'+Number(x.r.netuid)+'</span><span style="height:10px;background:var(--line,rgba(128,128,128,.18));border-radius:8px;overflow:hidden"><span style="display:block;width:'+pct.toFixed(2)+'%;height:100%;background:#c49bff;border-radius:8px"></span></span><strong style="font-size:12px;text-align:right">'+fmtTao(value)+'</strong></div>';
 }).join('');
}
async function load(force=false){
 if(loadPromise)return loadPromise;
 loading=true;
 const refreshButton=$('tz-revenue-refresh'),updated=$('tz-revenue-updated');
 if(refreshButton){refreshButton.disabled=true;refreshButton.textContent='↻ Mise à jour…';}
 if(updated)updated.textContent='Connexion aux sources…';
 window.tzRevenueDiagnostics={phase:'loading',loaded,loading:true,rows:rows.length};
 const task=(async()=>{
  const status=$('tz-revenue-status'),body=$('tz-revenue-rows');
  if(status)status.textContent='Chargement des revenus commerciaux et des flux on-chain…';
  if(body)body.innerHTML='<tr><td colspan="4">Lecture du répertoire des subnets…</td></tr>';
  try{
   if(force){gammaByNetuid={};try{localStorage.removeItem(CACHE_KEY);}catch(e){}}
   const [directory,price]=await Promise.all([
    fetch('/api/data?path='+encodeURIComponent('bittensor-ai/subnets?include=buyback,meta'),{cache:force?'no-store':'default',signal:AbortSignal.timeout(20000)}),
    fetch('/api/data?path='+encodeURIComponent('tao/price/latest'),{cache:force?'no-store':'default',signal:AbortSignal.timeout(12000)}).catch(()=>null)
   ]);
   if(!directory.ok)throw new Error('Répertoire des subnets HTTP '+directory.status);
   const payload=await directory.json();
   if(!payload||!Array.isArray(payload.data))throw new Error('Format du répertoire des subnets invalide');
   directoryMeta=payload.meta||null;
   const seen=new Set();
   rows=payload.data.filter(r=>{
    const id=Number(r?.netuid);if(!Number.isInteger(id)||id<1||id>999||r.is_current_life===false||seen.has(id))return false;
    seen.add(id);return true;
   }).sort((a,b)=>Number(a.netuid)-Number(b.netuid));
   if(!rows.length)throw new Error('Aucun subnet exploitable dans le répertoire');
   taoUsd=Number(directoryMeta?.tao_usd);
   if(!Number.isFinite(taoUsd)||taoUsd<=0)taoUsd=null;
   if(taoUsd===null&&price?.ok){try{const p=await price.json(),v=Number(p.price_usd);if(Number.isFinite(v)&&v>0)taoUsd=v;}catch(e){}}
   loaded=true;render();
   await loadGamma(force);render();
  }catch(e){
   if(body)body.innerHTML='<tr><td colspan="4">Impossible de charger les sources on-chain : '+esc(e.message)+'. Les données commerciales publiées restent affichées séparément si elles sont disponibles.</td></tr>';
   if(status)status.textContent='Erreur Revenue : '+e.message;
   window.tzRevenueDiagnostics={phase:'error',loaded,loading:false,rows:rows.length,error:e.message};
  }
 })();
 loadPromise=task;try{await task;}finally{
  loading=false;loadPromise=null;
  if(refreshButton){refreshButton.disabled=false;refreshButton.textContent='↻ Actualiser';}
  const diag=window.tzRevenueDiagnostics||{};window.tzRevenueDiagnostics={...diag,loading:false};
 }
}
shell();
window.tzLoadRevenue=()=>{if(loadPromise)return loadPromise;if(!loaded)return load();render();return Promise.resolve();};
if(typeof window.addEventListener==='function')window.addEventListener('tz-currency-changed',()=>{if(loaded)render();});
window.tzRevenueDiagnostics={phase:'waiting',loaded:false};
})();