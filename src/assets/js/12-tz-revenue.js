(()=>{
'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{minimumFractionDigits:0,maximumFractionDigits:d}):'—';
const rao=v=>v==null||v===''?null:(Number.isFinite(Number(v))?Number(v)/1e9:null);
const fmtTao=v=>v==null?'—':(window.tzFormatTao?window.tzFormatTao(v,2):fmt(v,2)+' τ');
const fmtUsd=v=>{if(v==null)return '—';if(window.__tzCurrencyMode==='tao'){const rate=Number(window.__tzTaoUsd||taoUsd);return rate>0?fmt(Number(v)/rate,4)+' τ':'—'}return new Intl.NumberFormat('fr-FR',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2}).format(v)};
const SOURCE_DATE='9 décembre 2026';
const COMPANY_REVENUE={
  51:{annualizedUsd:42200000,kind:'Rapporté'},
  4:{annualizedUsd:9600000,kind:'Rapporté'},
  53:{annualizedUsd:2700000,kind:'Rapporté'},
  93:{annualizedUsd:141000,kind:'Rapporté'},
  33:{annualizedUsd:99000,kind:'Rapporté'}
};
const CACHE_KEY='tz-revenue-gamma-v3';
const GAMMA_TTL=4*60*60*1000;
const GAMMA_INCOMPLETE_TTL=15*60*1000;
const WINDOW_MS=30*24*60*60*1000;
const ANNUAL_FACTOR=365/30;
const GAMMA_PAGE_SIZE=100;
const GAMMA_MAX_PAGES=25;
let rows=[],gammaByNetuid={},taoUsd=null,loading=false,loaded=false,loadPromise=null;
let requestQueue=Promise.resolve(),lastGammaRequest=0;
let sortMode='onchain',searchValue='';
function shell(){
 const root=$('tz-revenue');if(!root)return;
 root.innerHTML=
 '<div class="top tz-revenue-head"><div><div class="eyebrow">ÉCONOMIE BITTENSOR / CHIFFRE D’AFFAIRES</div><h2>Revenus des subnets</h2><p>Deux sources de valeur différentes. Les ventes aux clients sont réalisées par l’entreprise ; les flux on-chain sont des mouvements visibles sur Bittensor. Ils ne doivent jamais être confondus.</p></div></div>'+
 '<div class="tz-revenue-toolbar"><span class="tz-revenue-tag">Fenêtre : 30 jours · annualisation × 365 / 30</span><button class="btn" id="tz-revenue-refresh" type="button">↻ Actualiser</button><span id="tz-revenue-updated" class="tz-muted">En attente des données…</span></div>'+
 '<div class="tz-revenue-kpis" style="grid-template-columns:repeat(2,minmax(0,1fr))">'+
 '<article class="tz-revenue-kpi tz-revenue-kpi--external"><div class="tz-revenue-kpi-label"><i>01</i><small>HORS BLOCKCHAIN</small></div><h3>Ventes aux clients</h3><strong id="tr-company-total">—</strong><span id="tr-company-coverage">Chiffre d’affaires commercial déclaré par l’entreprise, en dehors de Bittensor.</span><footer>FACTURATION · CONTRATS · SERVICES</footer></article>'+
 '<article class="tz-revenue-kpi tz-revenue-kpi--chain"><div class="tz-revenue-kpi-label"><i>02</i><small>SUR LA BLOCKCHAIN</small></div><h3>Flux de valeur observés</h3><strong id="tr-onchain-total">—</strong><span id="tr-onchain-coverage">TAO dépensés en rachats owner suivis + TAO payés pour Gamma. Ce n’est pas le CA commercial.</span><footer>RACHATS OWNER + ACHATS GAMMA · ÉMISSIONS EXCLUES</footer></article>'+
 '</div>'+
 '<article class="tz-revenue-panel tz-revenue-wide"><div class="tz-revenue-panel-head"><div><h3>Comparaison par subnet — deux comptabilités distinctes</h3><p>À gauche : ventes de l’entreprise à ses clients. À droite : flux monétaires mesurés directement sur la blockchain. Une donnée absente n’est jamais interprétée comme zéro.</p></div><span class="tz-revenue-tag">USD annualisés</span></div>'+
 '<div class="tz-revenue-filters"><input id="tz-revenue-search" type="search" placeholder="Rechercher un subnet…"><select id="tz-revenue-sort"><option value="onchain">Flux on-chain observés ↓</option><option value="company">Ventes clients hors chaîne ↓</option><option value="name">Nom A → Z</option></select></div>'+
 '<div class="tz-revenue-table-wrap"><table class="tz-revenue-table" style="min-width:780px"><thead><tr><th>Subnet</th><th class="tz-col-external">① Ventes clients · hors chaîne</th><th class="tz-col-chain">② Flux observés · on-chain</th><th>Détail et couverture</th></tr></thead><tbody id="tz-revenue-rows"><tr><td colspan="4">Chargement des données…</td></tr></tbody></table></div></article>'+
 '<div class="tz-revenue-method"><b>Comment lire ces deux chiffres ?</b><p><strong>① Ventes clients — hors chaîne :</strong> chiffre d’affaires commercial publié par l’équipe du subnet. Les valeurs disponibles proviennent de TaoPill, sont annualisées sur 30 jours et ne sont pas auditées. Une case « Non publié » ne signifie pas zéro.</p><p><strong>② Flux observés — on-chain :</strong> rachats Alpha observés depuis le wallet owner suivi par Bittensor.ai, plus Gamma acheté directement avec du TAO. Les Gamma issus d’une mise en jeu ou d’émissions sont exclus. Le montant sur 30 jours est annualisé et converti au cours TAO/USD courant. La couverture des autres wallets d’équipe peut être incomplète.</p><p><strong>Attention :</strong> la colonne on-chain n’est pas un chiffre d’affaires comptable : un rachat est une dépense d’achat du propriétaire, tandis que Gamma est un achat de crédits payé en TAO. Ces flux peuvent être financés par les ventes commerciales déjà déclarées. Ne pas additionner les deux colonnes. Les émissions TAO, les dividendes, les variations de prix et la capitalisation ne sont pas du chiffre d’affaires.</p><div class="tz-revenue-sources"><a href="https://taopill.ai/" target="_blank" rel="noopener noreferrer">Source commerciale : TaoPill</a><a href="https://bittensor.ai/docs/reference/subnets/subnets-get" target="_blank" rel="noopener noreferrer">Données on-chain : Bittensor.ai</a><a href="https://taopill.ai/" target="_blank" rel="noopener noreferrer">Méthodologie de référence TaoPill</a></div></div>'+
 '<div id="tz-revenue-status" role="status">Chargement…</div>';
 $('tz-revenue-refresh')?.addEventListener('click',()=>load(true));
 $('tz-revenue-search')?.addEventListener('input',e=>{searchValue=e.target.value||'';render();});
 $('tz-revenue-sort')?.addEventListener('change',e=>{sortMode=e.target.value||'onchain';render();});
}
function rowName(r){return r.meta?.name||r.name||r.identity?.name||r.subnet_name||('Subnet '+r.netuid);}
function readGammaCache(){
 try{
  const c=JSON.parse(localStorage.getItem(CACHE_KEY)||'null');
  if(c&&c.byNetuid&&typeof c.byNetuid==='object')return c.byNetuid;
 }catch(e){}
 return {};
}
function saveGammaCache(){
 try{localStorage.setItem(CACHE_KEY,JSON.stringify({savedAt:Date.now(),byNetuid:gammaByNetuid}));}catch(e){}
}
function cacheFresh(item){
 if(!item||!Number.isFinite(Number(item.savedAt)))return false;
 const ttl=item.complete?GAMMA_TTL:GAMMA_INCOMPLETE_TTL;
 const age=Date.now()-Number(item.savedAt);return age>=0&&age<ttl;
}
async function gammaPace(){
 const next=requestQueue.then(async()=>{
  const wait=Math.max(0,260-(Date.now()-lastGammaRequest));
  if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
  lastGammaRequest=Date.now();
 });
 requestQueue=next.catch(()=>{});
 await next;
}
async function fetchGammaSubnet(netuid,force=false){
 const now=Date.now(),from=now-WINDOW_MS,eventsSeen=new Set();
 let page=1,hasNext=true,complete=false,malformedEvents=false,oldestTs=Infinity,paidTao=0,eventCount=0;
 while(hasNext&&page<=GAMMA_MAX_PAGES){
  const path='taoswap/v1/gamma/?netuid='+encodeURIComponent(netuid)+'&page_size='+GAMMA_PAGE_SIZE+'&page='+page;
  await gammaPace();
  const response=await fetch('/api/data?path='+encodeURIComponent(path),{headers:{accept:'application/json'},cache:force?'no-store':'no-cache',signal:AbortSignal.timeout(18000)});
  if(!response.ok){const error=new Error('Gamma SN'+netuid+' HTTP '+response.status);error.status=response.status;throw error;}
  const payload=await response.json();
  if(!payload||!Array.isArray(payload.results)||!payload.pagination||typeof payload.pagination.has_next!=='boolean')throw new Error('Réponse Gamma invalide pour SN'+netuid);
  const batch=payload.results;
  if(!batch.length){
   if(payload.pagination.has_next)throw new Error('Historique Gamma vide mais pagination inachevée pour SN'+netuid);
   complete=true;break;
  }
  for(const ev of batch){
   const rawTs=ev.timestamp,ts=typeof rawTs==='number'?rawTs:Date.parse(rawTs);
   if(!Number.isFinite(ts)){malformedEvents=true;continue;}
   oldestTs=Math.min(oldestTs,ts);
   const id=ev.id!=null?'id:'+ev.id:ev.block!=null&&ev.event_idx!=null?String(ev.block)+':'+String(ev.event_idx):JSON.stringify([ev.block,ev.timestamp,ev.kind,ev.netuid,ev.source_netuid,ev.coldkey,ev.hotkey,ev.tao_rao,ev.alpha_rao,ev.value_rao,ev.service,ev.reference,ev.destination]);
   if(eventsSeen.has(id))continue;
   eventsSeen.add(id);
   if(ts>=from&&ts<=now&&ev.kind==='mint'){
    if(ev.tao_rao==null||ev.tao_rao===''){malformedEvents=true;continue;}
    const amount=Number(ev.tao_rao);
    if(!Number.isFinite(amount)||amount<0){malformedEvents=true;continue;}
    if(amount>0){paidTao+=amount/1e9;eventCount++;}
   }
  }
  hasNext=payload.pagination.has_next;
  if(!hasNext){complete=true;break;}
  if(oldestTs<=from){complete=true;break;}
  page++;
 }
 return {paidTao,complete:complete&&!malformedEvents,oldestTs:Number.isFinite(oldestTs)?oldestTs:null,pages:Math.min(page,GAMMA_MAX_PAGES),eventCount,savedAt:Date.now()};
}
async function loadGamma(force=false){
 gammaByNetuid=force?{}:readGammaCache();
 const enabled=rows.filter(r=>Number(r.netuid)>0&&r.gamma_enabled===true);
 for(const r of rows){
  const id=String(r.netuid);
  if(Number(r.netuid)>0&&r.gamma_enabled===false&&!cacheFresh(gammaByNetuid[id])){
   gammaByNetuid[id]={paidTao:0,complete:true,pages:0,eventCount:0,savedAt:Date.now()};
  }
 }
 const pending=enabled.filter(r=>!cacheFresh(gammaByNetuid[String(r.netuid)]));
 let next=0,done=0,failed=0;
 const workers=Array.from({length:4},async()=>{
  while(next<pending.length){
   const item=pending[next++],id=String(item.netuid);
   try{gammaByNetuid[id]=await fetchGammaSubnet(Number(id),force);}
   catch(e){failed++;gammaByNetuid[id]={paidTao:null,complete:false,error:e.message,savedAt:Date.now()};}
   done++;saveGammaCache();
   const status=$('tz-revenue-updated');
   if(status)status.textContent='Lecture Gamma : '+done+'/'+pending.length+' subnets · '+failed+' indisponible(s)';
   render();
  }
 });
 await Promise.all(workers);
 saveGammaCache();
}
function onchainFor(r){
 const buyback=rao(r.owner_buyback_30d_tao_rao??r.owner_pool_buys_30d_tao_rao);
 const gamma=gammaByNetuid[String(r.netuid)];
 if(buyback===null)return {complete:false,buyback:null,gamma:gamma?.paidTao??null,total:null,error:'Rachats non fournis'};
 if(r.gamma_enabled===false)return {complete:true,buyback,gamma:0,total:buyback};
 if(r.gamma_enabled===true&&gamma?.complete&&Number.isFinite(Number(gamma.paidTao))){
  const paid=Number(gamma.paidTao);return {complete:true,buyback,gamma:paid,total:buyback+paid};
 }
 return {complete:false,buyback,gamma:gamma?.paidTao??null,total:null,error:gamma?.error||'Historique Gamma incomplet'};
}
function annualizedOnchain(r){
 const v=onchainFor(r);
 if(!v.complete||v.total===null)return {...v,annualizedTao:null,annualizedUsd:null};
 const annualizedTao=v.total*ANNUAL_FACTOR;
 return {...v,annualizedTao,annualizedUsd:taoUsd==null?null:annualizedTao*taoUsd};
}
function render(){
 const body=$('tz-revenue-rows');if(!body)return;
 const q=searchValue.trim().toLowerCase();
 const shown=rows.filter(r=>(rowName(r)+' SN'+r.netuid).toLowerCase().includes(q));
 shown.sort((a,b)=>{
  if(sortMode==='name')return rowName(a).localeCompare(rowName(b),'fr');
  if(sortMode==='company'){
   const av=COMPANY_REVENUE[Number(a.netuid)]?.annualizedUsd,bv=COMPANY_REVENUE[Number(b.netuid)]?.annualizedUsd;
   return (bv??-1)-(av??-1);
  }
  const av=annualizedOnchain(a).annualizedUsd,bv=annualizedOnchain(b).annualizedUsd;
  return (bv??-1)-(av??-1);
 });
 body.innerHTML=shown.length?shown.map(r=>{
  const id=Number(r.netuid),company=COMPANY_REVENUE[id],chain=annualizedOnchain(r);
  const companyHtml=company?
   '<strong>'+fmtUsd(company.annualizedUsd)+'</strong><small>≈ '+fmtUsd(company.annualizedUsd/ANNUAL_FACTOR)+' sur 30 jours · annualisé</small><small>'+company.kind+' · TaoPill</small>':
   '<strong>Non publié</strong><small>Aucun chiffre commercial daté retenu</small>';
  let chainHtml='',detail='';
  if(chain.complete){
   chainHtml='<strong>'+(chain.annualizedUsd==null?fmtTao(chain.annualizedTao)+'/an':fmtUsd(chain.annualizedUsd))+'</strong><small>≈ '+(chain.annualizedUsd==null?fmtTao(chain.total):fmtUsd(chain.annualizedUsd/ANNUAL_FACTOR))+' sur 30 jours</small><small>'+fmtTao(chain.total)+' réellement observés · 30 j</small>';
   detail='Rachats owner : '+fmtTao(chain.buyback)+' · Gamma payé en TAO : '+fmtTao(chain.gamma)+' · couverture complète sur les sources consultées.';
  }else{
   chainHtml='<strong>Données partielles</strong><small>'+(chain.buyback==null?'Rachats indisponibles':fmtTao(chain.buyback)+' de rachats observés')+'</small><small>Ne pas comparer à un CA complet</small>';
   detail=(chain.buyback==null?'Rachats non fournis':'Rachats owner : '+fmtTao(chain.buyback))+' · Gamma : '+(chain.gamma==null?'non confirmé':fmtTao(chain.gamma))+' · '+esc(chain.error||'couverture incomplète')+'.';
  }
  const offchainSource=company?'<a href="https://taopill.ai/" target="_blank" rel="noopener noreferrer">TaoPill</a> · donnée au '+SOURCE_DATE:'Hors chaîne : non communiqué';
  return '<tr><td><b>'+esc(rowName(r))+'</b><small>SN'+id+'</small></td><td>'+companyHtml+'</td><td>'+chainHtml+'</td><td><small>'+detail+'</small><small>'+offchainSource+'</small></td></tr>';
 }).join(''):(rows.length?'<tr><td colspan="4">Aucun subnet ne correspond à cette recherche.</td></tr>':'<tr><td colspan="4">Répertoire des subnets indisponible.</td></tr>');
 const companyEntries=Object.values(COMPANY_REVENUE),companyTotal=companyEntries.reduce((s,x)=>s+x.annualizedUsd,0);
 const chainRows=rows.map(r=>annualizedOnchain(r)).filter(x=>x.complete&&x.annualizedTao!==null);
 const chainTotalTao=chainRows.length?chainRows.reduce((s,x)=>s+x.annualizedTao,0):null;
 const chainTotalUsd=chainTotalTao===null||taoUsd==null?null:chainTotalTao*taoUsd;
 const companyTotalEl=$('tr-company-total'),companyCoverage=$('tr-company-coverage');
 if(companyTotalEl)companyTotalEl.textContent=fmtUsd(companyTotal);
 if(companyCoverage)companyCoverage.textContent=companyEntries.length+' subnets avec un chiffre publié · source TaoPill · données au '+SOURCE_DATE+' · non auditées.';
 const onchainTotalEl=$('tr-onchain-total'),onchainCoverage=$('tr-onchain-coverage');
 if(onchainTotalEl)onchainTotalEl.textContent=chainTotalTao===null?'Données indisponibles':(chainTotalUsd==null?fmtTao(chainTotalTao)+'/an':fmtUsd(chainTotalUsd));
 if(onchainCoverage)onchainCoverage.textContent=chainRows.length+'/'+rows.length+' subnets couverts · rachats owner suivis + Gamma acheté en TAO · cours TAO '+(taoUsd==null?'indisponible':fmtUsd(taoUsd))+' · estimation annualisée à partir des 30 derniers jours.';
 const status=$('tz-revenue-status');
 if(status)status.textContent='Répertoire : '+rows.length+' subnets · hors chaîne : '+companyEntries.length+' chiffres publiés (dernière donnée importée : '+SOURCE_DATE+') · on-chain : '+chainRows.length+' subnets avec couverture complète. Les valeurs hors chaîne sont un instantané TaoPill ; les valeurs on-chain sont recalculées depuis les données Bittensor.ai et TaoSwap, avec cache local de 4 h. Les données manquantes ne sont jamais remplacées par zéro.';
 const updated=$('tz-revenue-updated');
 if(updated)updated.textContent='TAO/USD : '+(taoUsd==null?'indisponible':fmtUsd(taoUsd))+' · ' +new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
 window.tzRevenueDiagnostics={phase:'rendered',loaded,loading,rows:rows.length,companyReported:companyEntries.length,onchainComplete:chainRows.length,onchainAnnualizedTao:chainTotalTao,onchainAnnualizedUsd:chainTotalUsd,gammaEnabled:rows.filter(r=>r.gamma_enabled===true).length,gammaCached:Object.keys(gammaByNetuid).length,taoUsd,companyDataDate:SOURCE_DATE};
}
async function load(force=false){
 if(loadPromise)return loadPromise;
 loading=true;
 const refreshButton=$('tz-revenue-refresh'),updated=$('tz-revenue-updated');
 if(refreshButton){refreshButton.disabled=true;refreshButton.setAttribute('aria-busy','true');refreshButton.textContent='↻ Mise à jour…';}
 if(updated)updated.textContent='Connexion aux sources…';
 window.tzRevenueDiagnostics={phase:'loading',loaded,loading:true,rows:rows.length};
 const task=(async()=>{
  const status=$('tz-revenue-status'),body=$('tz-revenue-rows');
  if(status)status.textContent='Chargement des chiffres commerciaux et des données on-chain…';
  if(body)body.innerHTML='<tr><td colspan="4">Lecture du répertoire des subnets…</td></tr>';
  try{
   if(force){gammaByNetuid={};try{localStorage.removeItem(CACHE_KEY);}catch(e){}}
   const cacheMode=force?'no-store':'no-cache';
   const [directory,price]=await Promise.all([
    fetch('/api/data?path='+encodeURIComponent('bittensor-ai/subnets?include=buyback,meta'),{cache:cacheMode,signal:AbortSignal.timeout(20000)}),
    fetch('/api/data?path='+encodeURIComponent('tao/price/latest'),{cache:cacheMode,signal:AbortSignal.timeout(12000)}).catch(()=>null)
   ]);
   if(!directory.ok)throw new Error('Répertoire des subnets HTTP '+directory.status);
   const payload=await directory.json();
   if(!payload||!Array.isArray(payload.data))throw new Error('Format du répertoire des subnets invalide.');
   const seen=new Set();
   rows=payload.data.filter(r=>{
    const id=Number(r?.netuid);
    if(!Number.isInteger(id)||id<=0||id>131||r.is_current_life===false||seen.has(id))return false;
    seen.add(id);return true;
   });
   if(!rows.length)throw new Error('Le répertoire ne contient aucun subnet exploitable.');
   taoUsd=null;
   if(price?.ok){try{const p=await price.json();const n=Number(p.price_usd);if(Number.isFinite(n)&&n>0)taoUsd=n;}catch(e){}}
   loaded=true;render();
   await loadGamma(force);
   render();
   const diag=window.tzRevenueDiagnostics||{};
   window.tzRevenueDiagnostics={...diag,phase:diag.onchainComplete===rows.length?'ready':'partial',loaded:true,loading:false,rows:rows.length,gammaCached:Object.keys(gammaByNetuid).length};
  }catch(e){
   if(rows.length)render();
   if(body)body.innerHTML='<tr><td colspan="4">Sources on-chain indisponibles : '+esc(e.message)+'. Les chiffres commerciaux publiés restent distincts des données manquantes.</td></tr>';
   if(status)status.textContent='Impossible de charger le répertoire ou les sources on-chain : '+e.message;
   window.tzRevenueDiagnostics={phase:'error',loaded,loading:false,rows:rows.length,error:e.message};
  }
 })();
 loadPromise=task;
 try{await task;}finally{
  loading=false;loadPromise=null;
  if(refreshButton){refreshButton.disabled=false;refreshButton.removeAttribute('aria-busy');refreshButton.textContent='↻ Actualiser';}
  const diag=window.tzRevenueDiagnostics||{};
  window.tzRevenueDiagnostics={...diag,loading:false};
 }
}
shell();
window.tzLoadRevenue=()=>{if(loadPromise)return loadPromise;if(!loaded)return load();render();return Promise.resolve();};if(typeof window.addEventListener==='function')window.addEventListener('tz-currency-changed',()=>{if(loaded)render()});
window.tzRevenueDiagnostics={phase:'waiting',loaded:false};
})();