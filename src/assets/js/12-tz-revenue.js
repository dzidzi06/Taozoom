(()=>{
'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';
const rao=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v)/1e9:null);
const fmtTao=v=>v===null||v===undefined?'Non publié':(window.tzFormatTao?window.tzFormatTao(v,0):fmt(v,0)+' τ');
const fmtGamma=v=>v===null||v===undefined||v===''?'Non publié':fmt(Number(v)/1e9,0)+' γ';
const fmtGammaTao=v=>{if(v===null||v===undefined||v===''||!Number.isFinite(Number(v)))return 'Non publié';const gamma=Number(v)/1e9,tao=taoUsd>0?gamma/taoUsd:null;return fmt(gamma,0)+' γ'+(tao===null?'':' · ≈ '+fmt(tao,2)+' τ');};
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
const CACHE_KEY='tz-revenue-gamma-network-v1';
const DIRECTORY_CACHE_KEY='tz-revenue-directory-v1';
const GAMMA_TTL=4*60*60*1000;
const GAMMA_INCOMPLETE_TTL=15*60*1000;
const WINDOW_MS=30*24*60*60*1000;
const ANNUAL_FACTOR=365/30;
const GAMMA_PAGE_SIZE=100;
const GAMMA_MAX_PAGES=40;
let rows=[],gammaNetwork=null,gammaEmissionNetwork=[],taoUsd=null,loaded=false,loading=false,loadPromise=null;
let requestQueue=Promise.resolve(),lastGammaRequest=0,sortMode='onchain',searchValue='',directoryMeta=null;
function shell(){
 const root=$('tz-revenue');if(!root)return;
 root.innerHTML=
 '<div class="top tz-revenue-head"><div><div class="eyebrow">ÉCONOMIE BITTENSOR / REVENUS RÉELS</div><h2>Revenue — revenus des subnets</h2><p>Deux mesures distinctes : le chiffre d’affaires commercial déclaré hors blockchain et la valeur observée sur la blockchain. Elles ne sont jamais additionnées.</p></div></div>'+
 '<div class="tz-revenue-toolbar"><span class="tz-revenue-tag">Fenêtre : 30 derniers jours · rythme annualisé × 365 / 30</span><button class="btn" id="tz-revenue-refresh" type="button">↻ Actualiser</button><span id="tz-revenue-updated" class="tz-muted">En attente des sources…</span></div>'+
 '<div class="tz-revenue-kpis">'+
 '<article class="tz-revenue-kpi tz-revenue-kpi--external"><div class="tz-revenue-kpi-label"><i>01</i><small>HORS BLOCKCHAIN</small></div><h3>Chiffre d’affaires commercial</h3><strong id="tr-company-total">—</strong><span id="tr-company-coverage">Ventes clients publiées par les équipes et reprises par TaoPill.</span><footer>VENTES · CONTRATS · SERVICES</footer></article>'+
 '<article class="tz-revenue-kpi tz-revenue-kpi--chain"><div class="tz-revenue-kpi-label"><i>02</i><small>SUR LA BLOCKCHAIN</small></div><h3>Flux owner et buybacks</h3><strong id="tr-onchain-total">—</strong><span id="tr-onchain-coverage">Achats Alpha de l’owner et buybacks observés sur 30 jours.</span><small id="tr-gamma-total" class="tz-revenue-kpi-sub">Gamma payé avec TAO : cumul de la vie actuelle du subnet.</small><footer>ACHATS OWNER + BUYBACKS · GAMMA SÉPARÉ</footer></article>'+
 '<article class="tz-revenue-kpi tz-revenue-kpi--gamma"><div class="tz-revenue-kpi-label"><i>03</i><small>GAMMA</small></div><h3>Crédits de service</h3><strong id="tr-gamma-minted">—</strong><span id="tr-gamma-coverage">Émissions Gamma agrégées · chargement du cache partagé.</span><small id="tr-gamma-breakdown" class="tz-revenue-kpi-sub">TAO · staking · émissions · dépenses</small><footer>CRÉDITS ÉMIS · UTILISÉS · RESTANTS</footer></article>'+
 '</div>'+
 '<div class="tz-revenue-grid">'+
 '<article class="tz-revenue-panel"><div class="tz-revenue-panel-head"><div><h3>Hors blockchain · CA annualisé</h3><p>Top subnets ayant publié un chiffre commercial sur les 30 derniers jours.</p></div></div><div id="tz-revenue-company-chart" class="tz-revenue-bars"><span class="tz-muted">Chargement…</span></div></article>'+
 '<article class="tz-revenue-panel"><div class="tz-revenue-panel-head"><div><h3>Sur la blockchain · achats owner et buybacks</h3><p>Achats Alpha dans le pool et buybacks add_stake_burn observés sur 30 jours, annualisés en USD. Gamma est détaillé séparément dans le tableau.</p></div></div><div id="tz-revenue-onchain-chart" class="tz-revenue-bars"><span class="tz-muted">Chargement…</span></div></article>'+
 '</div>'+
 '<article class="tz-revenue-panel tz-revenue-wide"><div class="tz-revenue-panel-head"><div><h3>Gamma · origine et utilisation des crédits</h3><p>Montants cumulés publiés par subnet : création avec TAO, depuis le staking ou via émission, crédits dépensés et crédits encore disponibles. Ce ne sont pas des revenus encaissés par le propriétaire.</p></div><span class="tz-revenue-tag">Données agrégées · cache 4 h</span></div><div id="tz-revenue-gamma-origin-chart" class="tz-revenue-bars"><span class="tz-muted">Chargement des statistiques Gamma…</span></div></article>'+
 '<article class="tz-revenue-panel tz-revenue-wide"><div class="tz-revenue-panel-head"><div><h3>Gamma payé avec TAO · cumul</h3><p>TAO réellement payé par les minters lors des créations Gamma avec TAO, sur la vie du subnet. Les créations depuis le staking et les émissions ne paient pas de TAO.</p></div><span class="tz-revenue-tag">TAO payé · séparé des buybacks</span></div><div id="tz-revenue-gamma-chart" class="tz-revenue-bars"><span class="tz-muted">Chargement des statistiques cumulées Gamma…</span></div></article>'+
 '<article class="tz-revenue-panel tz-revenue-wide"><div class="tz-revenue-panel-head"><div><h3>Classement · Alpha acheté et brûlé via Gamma</h3><p>Subnets qui reçoivent l’émission Alpha d’autres subnets : conversion en TAO estimée par jour, puis achat et brûlage de leur Alpha.</p></div><span class="tz-revenue-tag">Source : Taoswap · actualisation 4 h</span></div><div id="tz-revenue-gamma-emission-ranking" class="tz-gamma-table-wrap"><div class="tz-muted">Chargement des répartitions Gamma…</div></div></article>'+
 '<div class="tz-revenue-method"><b>Définitions et limites</b><p><strong>① Hors blockchain :</strong> chiffre d’affaires commercial publié par l’entreprise qui exploite le subnet. TaoPill reprend les dashboards publics des équipes ; ces chiffres ne sont pas audités. Le montant affiché est annualisé à partir des 30 derniers jours, pas un chiffre d’affaires annuel réalisé.</p><p><strong>② Sur la blockchain :</strong> TAO dépensés par la clé owner pour acheter de l’Alpha dans le pool, TAO engagés dans les buybacks owner via add_stake_burn, et TAO réellement payés par les minters pour créer du Gamma avec TAO. Les créations depuis le staking et les crédits reçus par émission sont exclus de ce flux TAO ; ils sont détaillés dans Informations du subnet. Le TAO payé pour le Gamma est un flux de pool, pas un chiffre d’affaires encaissé par le propriétaire. La couverture owner ne comprend pas automatiquement tous les wallets de l’équipe.</p><p><strong>Important :</strong> les deux colonnes ne sont jamais additionnées. Les achats de Gamma peuvent déjà correspondre à des ventes commerciales déclarées ; les buybacks sont des dépenses d’achat de tokens, pas un chiffre d’affaires de l’entreprise. Les émissions, dividendes, variations du prix Alpha, frais d’inscription et mouvements ordinaires de trésorerie sont exclus.</p><p>La source commerciale publie principalement une fenêtre de 30 jours annualisée. Les autres périodes ne sont pas affichées lorsqu’elles ne sont pas documentées. « Non publié » ne signifie pas zéro. Une couverture on-chain incomplète ne produit aucun total annualisé.</p><div class="tz-revenue-sources"><a href="https://taopill.ai/" target="_blank" rel="noopener noreferrer">Source commerciale : TaoPill</a><a href="https://bittensor.ai/docs/reference/subnets/subnets-list" target="_blank" rel="noopener noreferrer">Achats owner : Bittensor.ai</a><a href="https://taoswap.org/" target="_blank" rel="noopener noreferrer">Gamma : TaoSwap</a></div></div>'+
 '<div id="tz-revenue-status" role="status" class="tz-muted">Connexion aux sources Revenue…</div>';
 $('tz-revenue-refresh')?.addEventListener('click',()=>load(true));
 $('tz-revenue-search')?.addEventListener('input',e=>{searchValue=e.target.value||'';render();});
 $('tz-revenue-sort')?.addEventListener('change',e=>{sortMode=e.target.value||'onchain';render();});
}
function rowName(r){return r.meta?.name||r.name||r.identity?.name||r.subnet_name||('Subnet '+r.netuid);}
function readGammaCache(){try{const c=JSON.parse(localStorage.getItem(CACHE_KEY)||'null');return c&&c.data&&c.savedAt?c:null;}catch(e){return null;}}
function saveGammaCache(){try{if(gammaNetwork)localStorage.setItem(CACHE_KEY,JSON.stringify({savedAt:Date.now(),data:gammaNetwork}));}catch(e){}}
function readDirectoryCache(){try{const c=JSON.parse(localStorage.getItem(DIRECTORY_CACHE_KEY)||'null');return c&&Array.isArray(c.data)&&c.savedAt?c:null;}catch(e){return null;}}
function saveDirectoryCache(data){try{localStorage.setItem(DIRECTORY_CACHE_KEY,JSON.stringify({savedAt:Date.now(),data,taoUsd,directoryMeta}));}catch(e){}}
async function loadGamma(force=false){
 if(!force){const cached=readGammaCache();if(cached&&Date.now()-Number(cached.savedAt)<GAMMA_TTL){gammaNetwork=cached.data;return;}}
 const path='bittensor-ai/gamma?days=30',response=await fetch('/api/data?path='+encodeURIComponent(path),{headers:{accept:'application/json'},cache:force?'no-store':'default',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw new Error('Gamma réseau HTTP '+response.status);
 const envelope=await response.json(),data=envelope?.data&&typeof envelope.data==='object'?envelope.data:envelope;
 if(!data?.totals||!Array.isArray(data.daily))throw new Error('Format Gamma réseau invalide : totals/daily absents');
 gammaNetwork={totals:data.totals,daily:data.daily,meta:envelope.meta||data.meta||null};saveGammaCache();
}
function onchainFor(r){
 const poolBuys=rao(r.owner_pool_buys_30d_tao_rao),burnBuyback=rao(r.owner_buyback_burn_30d_tao_rao);
 const ownerComplete=poolBuys!==null&&burnBuyback!==null,ownerTotal=ownerComplete?poolBuys+burnBuyback:null;
 return {complete:ownerComplete,ownerComplete,gammaComplete:false,poolBuys,burnBuyback,gamma:null,ownerTotal,total:ownerTotal,gammaError:'Voir les statistiques Gamma agrégées du réseau',error:!ownerComplete?'Couverture des achats owner incomplète':null};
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
 const body=$('tz-revenue-rows');
 if(body){
 const q=searchValue.trim().toLowerCase(),shown=rows.filter(r=>(rowName(r)+' SN'+r.netuid).toLowerCase().includes(q));
 shown.sort((a,b)=>sortMode==='name'?rowName(a).localeCompare(rowName(b),'fr'):sortMode==='company'?(companyValue(b)?.annualizedUsd??-1)-(companyValue(a)?.annualizedUsd??-1):(annualizedOnchain(b).annualizedUsd??-1)-(annualizedOnchain(a).annualizedUsd??-1));
 body.innerHTML=shown.length?shown.map(r=>{
  const id=Number(r.netuid),company=companyValue(r),chain=annualizedOnchain(r);
  const companyHtml=company?'<strong>'+fmtUsd(company.annualizedUsd)+'/an</strong><small>≈ '+fmtUsd(company.annualizedUsd/ANNUAL_FACTOR)+' sur 30 jours</small><small>'+company.kind+' · TaoPill</small>':'<strong>Non publié</strong><small>Aucun chiffre commercial retenu dans la source</small>';
  const ownerHtml=chain.ownerComplete?'<strong>'+(chain.ownerAnnualizedUsd===null?fmtTao(chain.ownerAnnualizedTao)+'/an':fmtUsd(chain.ownerAnnualizedUsd)+'/an')+'</strong><small>Achats pool : '+fmtTao(chain.poolBuys)+' · Buybacks : '+fmtTao(chain.burnBuyback)+'</small>':'<strong>Achats owner indisponibles</strong><small>Achats pool : '+fmtTao(chain.poolBuys)+' · Buybacks : '+fmtTao(chain.burnBuyback)+'</small>';
  const detail='Achats owner dans le pool : '+fmtTao(chain.poolBuys)+' · Buybacks owner add_stake_burn : '+fmtTao(chain.burnBuyback)+'. Les statistiques Gamma sont regroupées dans la partie ③.';
  const source=company?'<a href="https://taopill.ai/" target="_blank" rel="noopener noreferrer">TaoPill · données au '+SOURCE_DATE+'</a>':'Hors chaîne : Non communiqué';
  return '<tr><td><b>'+esc(rowName(r))+'</b><small>SN'+id+'</small></td><td>'+companyHtml+'</td><td>'+ownerHtml+'<small class="tz-revenue-gamma-line">Gamma : consulter la partie ③ · agrégat réseau</small></td><td><small>'+detail+'</small><small>'+source+'</small></td></tr>';
 }).join(''):'<tr><td colspan="4">Aucun subnet ne correspond à cette recherche.</td></tr>';
 }
 const companyEntries=rows.filter(r=>companyValue(r)),chainRows=rows.map(r=>annualizedOnchain(r)).filter(x=>x.ownerComplete&&x.ownerAnnualizedTao!==null);
 const ownerTotalTao=chainRows.reduce((sum,x)=>sum+x.ownerAnnualizedTao,0),t=gammaNetwork?.totals||null;
 const val=k=>t&&t[k]!==null&&t[k]!==undefined&&t[k]!==''&&Number.isFinite(Number(t[k]))?Number(t[k])/1e9:null;
 if($('tr-company-total'))$('tr-company-total').textContent=companyEntries.length+' subnets documentés';
 if($('tr-company-coverage'))$('tr-company-coverage').textContent='Chiffres publiés dans TaoPill · '+SOURCE_DATE+' · non audités · couverture partielle du réseau.';
 if($('tr-onchain-total'))$('tr-onchain-total').textContent=fmtTao(ownerTotalTao)+'/an';
 if($('tr-onchain-coverage'))$('tr-onchain-coverage').textContent='Achats owner + buybacks annualisés · données disponibles sur '+chainRows.length+'/'+rows.length+' subnets.';
 if($('tr-gamma-total'))$('tr-gamma-total').textContent='Gamma payé avec TAO · réseau : '+(val('paid_tao_rao')===null?'Non publié':fmtTao(val('paid_tao_rao')))+' · cumul historique.';
 if($('tr-gamma-minted'))$('tr-gamma-minted').textContent=fmtGammaTao(t?.minted_gamma_rao);
 if($('tr-gamma-coverage'))$('tr-gamma-coverage').textContent=t?'Réseau entier · '+(t.mint_count??'—')+' créations · cache 4 h.':'Statistiques Gamma réseau indisponibles.';
 if($('tr-gamma-breakdown'))$('tr-gamma-breakdown').textContent=t?'Avec TAO : '+fmtGammaTao(t.minted_from_tao_gamma_rao)+' · staking : '+fmtGammaTao(t.minted_from_stake_gamma_rao)+' · émissions : '+fmtGammaTao(t.minted_from_emission_gamma_rao)+' · dépensés : '+fmtGammaTao(t.spent_gamma_rao)+' · restants : '+fmtGammaTao(t.outstanding_gamma_rao)+' · TAO réellement payé : '+(val('paid_tao_rao')===null?'Non publié':fmtTao(val('paid_tao_rao'))):'Origine et utilisation non publiées';
 renderGammaEmissionRanking();renderBars('company');renderBars('onchain');renderGammaBars();renderGammaOriginBars();
 const status=$('tz-revenue-status');if(status)status.textContent='Répertoire : '+rows.length+' subnets · CA hors chaîne publié : '+companyEntries.length+' · achats owner/buybacks disponibles : '+chainRows.length+'/'+rows.length+' · Gamma réseau : '+(t?'agrégat reçu':'indisponible')+'. Bloc Bittensor : '+(directoryMeta?.at?.height??'—')+' · '+(directoryMeta?.at?.time??'—')+' · TAO/USD : '+(taoUsd===null?'indisponible':fmtUsd(taoUsd))+'. Cache Gamma : 4 h.';
 const updated=$('tz-revenue-updated');if(updated)updated.textContent='Sources chargées · '+new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
 window.tzRevenueDiagnostics={phase:t?'ready':'partial',loaded,loading,rows:rows.length,companyReported:companyEntries.length,ownerCoverage:chainRows.length,gammaNetwork:!!t,taoUsd,companyDataDate:SOURCE_DATE};
}
function renderGammaEmissionRanking(){
 const host=$('tz-revenue-gamma-emission-ranking');if(!host)return;
 const directory=Array.isArray(gammaEmissionNetwork)?gammaEmissionNetwork:[];
 if(!directory.length){host.innerHTML='<div class="small">Répartition Gamma Taoswap non disponible. Aucune valeur n’est estimée.</div>';return;}
 const names=new Map(rows.map(r=>[Number(r.netuid),rowName(r)]));
 directory.forEach(r=>names.set(Number(r.id),r.name||r.identity?.name||names.get(Number(r.id))||('Subnet '+r.id)));
 const targets=new Map();
 rows.forEach(r=>{const id=Number(r.netuid);if(Number.isInteger(id)&&id>0)targets.set(id,{id,total:0,payers:[]});});
 directory.forEach(r=>{const id=Number(r.id);if(Number.isInteger(id)&&id>0&&!targets.has(id))targets.set(id,{id,total:0,payers:[]});});
 directory.forEach(payer=>{
  const payerId=Number(payer.id),payerName=payer.name||payer.identity?.name||('Subnet '+payerId);
  (Array.isArray(payer.gamma_emission_shares)?payer.gamma_emission_shares:[]).forEach(share=>{
   const targetId=Number(share.netuid),taoDay=Number(share.tao_per_day),pct=Number(share.share);
   if(!Number.isInteger(targetId)||targetId<1||!Number.isFinite(taoDay)||taoDay<0)return;
   if(!targets.has(targetId))targets.set(targetId,{id:targetId,total:0,payers:[]});
   const target=targets.get(targetId);target.total+=taoDay;
   target.payers.push({id:payerId,name:payerName,share:Number.isFinite(pct)?pct:null,taoDay});
  });
 });
 const ranked=[...targets.values()].sort((a,b)=>b.total-a.total||a.id-b.id);
 if(!ranked.length){host.innerHTML='<div class="small">Aucun subnet actif dans les répertoires consultés.</div>';return;}
 host.innerHTML='<div class="tz-muted" style="margin-bottom:10px">'+ranked.length+' subnets répertoriés · '+ranked.filter(x=>x.payers.length).length+' avec au moins une part Gamma active publiée.</div><table><thead><tr><th>Rang</th><th>Subnet cible</th><th>Gamma estimés / jour</th><th>TAO estimés / jour</th><th>Subnets payeurs et part d’émission</th></tr></thead><tbody>'+
 ranked.map((target,i)=>{
  const payers=target.payers.sort((a,b)=>b.taoDay-a.taoDay);
  const gammaDay=taoUsd>0?target.total*taoUsd:null;
  const detail=payers.length?payers.map(p=>'SN'+p.id+' · '+(p.share===null?'part non publiée':fmt(p.share*100,2)+' %')+' · '+(taoUsd>0?fmt(p.taoDay*taoUsd,2)+' Γ/j · ':'')+fmt(p.taoDay,2)+' τ/j').join('<br>'):'Aucune part Gamma active publiée';
  return '<tr><td><strong>'+(i+1)+'</strong></td><td><strong>'+esc(names.get(target.id)||('Subnet '+target.id))+'</strong><small>SN'+target.id+'</small></td><td><strong>'+(gammaDay===null?'Non publié':fmt(gammaDay,2)+' Γ/j')+'</strong></td><td><strong>'+fmt(target.total,2)+' τ/j</strong></td><td><small>'+detail+'</small></td></tr>';
 }).join('')+'</tbody></table><p class="tz-gamma-foot">Classement calculé sur tous les subnets actifs du répertoire Bittensor, complété par les cibles connues de Taoswap. Les subnets sans flux affichent 0 τ/j et « aucune part Gamma active publiée » : cela ne prouve pas une absence historique d’utilisation. Les valeurs positives sont la somme des estimations « tao_per_day » Taoswap pour les parts Gamma actives. La colonne Gamma/j est une équivalence estimée (TAO/j × cours TAO/USD), car 1 Gamma vaut 1 USD à la création ; la colonne TAO/j reste la valeur convertie estimée dans les pools. Ces valeurs ne sont pas des montants garantis ni du TAO versé au propriétaire. Chaque conversion achète puis brûle l’Alpha du subnet cible et crédite du Gamma à son propriétaire. Les montants évoluent avec l’émission et les prix des pools.</p>';
}
function renderGammaOriginBars(){
 const host=$('tz-revenue-gamma-origin-chart');if(!host)return;const t=gammaNetwork?.totals;
 if(!t){host.innerHTML='<span class="tz-muted">Statistiques Gamma réseau non disponibles.</span>';return;}
 const items=[{label:'Créés avec TAO',key:'minted_from_tao_gamma_rao',color:'#55a9ff'},{label:'Créés depuis le staking',key:'minted_from_stake_gamma_rao',color:'#43d5a2'},{label:'Créés via émissions',key:'minted_from_emission_gamma_rao',color:'#c49bff'},{label:'Crédits dépensés',key:'spent_gamma_rao',color:'#e4b45c'},{label:'Crédits restants',key:'outstanding_gamma_rao',color:'#7e9ab8'}];
 const vals=items.map(x=>t[x.key]===null||t[x.key]===undefined?null:Number(t[x.key])/1e9),max=Math.max(1,...vals.filter(v=>v!==null));
 host.innerHTML=items.map((x,i)=>{const v=vals[i],pct=v===null?0:Math.max(1,Math.min(100,v/max*100)),raw=t[x.key];return '<div class="tz-revenue-bar-row tz-gamma-origin-row"><span class="tz-revenue-bar-name">'+x.label+'</span><span class="tz-revenue-origin-track"><span style="display:block;width:'+pct.toFixed(2)+'%;height:100%;background:'+x.color+';border-radius:8px"></span></span><strong class="tz-revenue-bar-value">'+fmtGammaTao(raw)+'</strong></div>';}).join('')+'<p class="tz-gamma-unit-note">γ = crédit Gamma exprimé en USD à la création. τ = équivalent indicatif au cours TAO/USD actuel, pas du TAO réellement reçu. Le TAO réellement payé lors des créations est indiqué séparément.</p>';
}
function renderGammaBars(){
 const host=$('tz-revenue-gamma-chart');if(!host)return;const daily=Array.isArray(gammaNetwork?.daily)?gammaNetwork.daily:[];
 if(!daily.length){host.innerHTML='<span class="tz-muted">Historique quotidien Gamma non publié pour les 30 jours demandés.</span>';return;}
 const recent=daily.slice(-14),max=Math.max(1,...recent.map(x=>x.minted_gamma_rao===null||x.minted_gamma_rao===undefined?0:Number(x.minted_gamma_rao)/1e9));
 host.innerHTML=recent.map(x=>{const v=x.minted_gamma_rao===null||x.minted_gamma_rao===undefined?null:Number(x.minted_gamma_rao)/1e9,pct=v===null?0:Math.max(1,Math.min(100,v/max*100));return '<div class="tz-revenue-bar-row tz-gamma-origin-row"><span class="tz-revenue-bar-name">'+esc(x.day||'—')+'</span><span class="tz-revenue-origin-track"><span style="display:block;width:'+pct.toFixed(2)+'%;height:100%;background:#c49bff;border-radius:8px"></span></span><strong class="tz-revenue-bar-value">'+fmtGammaTao(x.minted_gamma_rao)+'</strong></div>';}).join('')+'<p class="tz-gamma-unit-note">Équivalent TAO calculé avec le cours TAO/USD actuel ; il ne représente pas un paiement en TAO.</p>';
}
async function load(force=false){
 if(loadPromise)return loadPromise;
 if(force){try{localStorage.removeItem(DIRECTORY_CACHE_KEY);localStorage.removeItem(CACHE_KEY);}catch(e){}}
 else if(!loaded){
  const saved=readDirectoryCache();
  if(saved){
   rows=saved.data.filter(r=>{const id=Number(r?.netuid);return Number.isInteger(id)&&id>0&&r.is_current_life!==false;}).sort((a,b)=>Number(a.netuid)-Number(b.netuid));
   taoUsd=Number(saved.taoUsd);if(!Number.isFinite(taoUsd)||taoUsd<=0)taoUsd=null;
   directoryMeta=saved.directoryMeta||null;loaded=rows.length>0;
   const gamma=readGammaCache();if(gamma?.data)gammaNetwork=gamma.data;
   if(loaded)render();
  }
 }
 loading=true;
 const refreshButton=$('tz-revenue-refresh'),updated=$('tz-revenue-updated');
 if(refreshButton){refreshButton.disabled=true;refreshButton.textContent='↻ Mise à jour…';}
 if(updated)updated.textContent='Connexion aux sources…';
 window.tzRevenueDiagnostics={phase:'loading',loaded,loading:true,rows:rows.length};
 const task=(async()=>{
  const status=$('tz-revenue-status'),body=$('tz-revenue-rows');
  // Start Gamma beside the subnet directory instead of waiting for the directory first.
  const gammaTask=loadGamma(force).catch(error=>{gammaNetwork=null;const note=$('tz-revenue-updated');if(note)note.textContent='Gamma réseau indisponible : '+error.message;});
  if(status)status.textContent='Chargement des revenus commerciaux et des flux on-chain…';
  if(body)body.innerHTML='<tr><td colspan="4">Lecture du répertoire des subnets…</td></tr>';
  try{
   if(force)gammaNetwork=null;
   const [directory,price,emissionDirectory]=await Promise.all([
    fetch('/api/data?path='+encodeURIComponent('bittensor-ai/subnets?include=buyback,meta'),{cache:force?'no-store':'default',signal:AbortSignal.timeout(20000)}),
    fetch('/api/data?path='+encodeURIComponent('tao/price/latest'),{cache:force?'no-store':'default',signal:AbortSignal.timeout(12000)}).catch(()=>null),
    fetch('/api/data?path='+encodeURIComponent('taoswap/v2/subnets'),{cache:force?'no-store':'default',signal:AbortSignal.timeout(20000)}).catch(()=>null)
   ]);
   let payload=null;
   if(directory.ok){
    payload=await directory.json();
    if(!payload||!Array.isArray(payload.data))throw new Error('Format du répertoire des subnets invalide');
    directoryMeta=payload.meta||null;
   }else{
    // Bittensor.ai peut être indisponible sur les previews sans clé dédiée.
    // Repli sur le répertoire public Tao.com déjà utilisé par l’Explorateur.
    const fallback=await fetch('/api/data?path='+encodeURIComponent('subnets/latest'),{cache:force?'no-store':'default',signal:AbortSignal.timeout(15000)});
    if(!fallback.ok)throw new Error('Répertoire principal HTTP '+directory.status+' · secours HTTP '+fallback.status);
    const fallbackPayload=await fallback.json();
    const fallbackRows=fallbackPayload?._embedded?.subnets||fallbackPayload?.data?._embedded?.subnets||fallbackPayload?.subnets;
    if(!Array.isArray(fallbackRows))throw new Error('Format du répertoire de secours invalide');
    payload={data:fallbackRows.map(row=>({...row,owner_pool_buys_30d_tao_rao:null,owner_buyback_burn_30d_tao_rao:null}))};
    directoryMeta={at:{height:fallbackRows[0]?.block_number??null,time:fallbackRows[0]?.updated_at??null},tao_usd:null,source:'Tao.com public subnet directory'};
   }
   gammaEmissionNetwork=[];
   if(emissionDirectory?.ok){try{const gammaPayload=await emissionDirectory.json();const list=Array.isArray(gammaPayload?.results)?gammaPayload.results:(Array.isArray(gammaPayload?.data?.results)?gammaPayload.data.results:[]);gammaEmissionNetwork=list.filter(x=>Number.isInteger(Number(x?.id))&&Number(x.id)>0);}catch(e){gammaEmissionNetwork=[];}}
   const seen=new Set();
   rows=payload.data.filter(r=>{
    const id=Number(r?.netuid);if(!Number.isInteger(id)||id<1||id>999||r.is_current_life===false||seen.has(id))return false;
    seen.add(id);return true;
   }).sort((a,b)=>Number(a.netuid)-Number(b.netuid));
   if(!rows.length)throw new Error('Aucun subnet exploitable dans le répertoire');
   taoUsd=Number(directoryMeta?.tao_usd);
   if(!Number.isFinite(taoUsd)||taoUsd<=0)taoUsd=null;
   if(taoUsd===null&&price?.ok){try{const p=await price.json(),v=Number(p.price_usd);if(Number.isFinite(v)&&v>0)taoUsd=v;}catch(e){}}
   loaded=true;saveDirectoryCache(rows);
   // Show the directory immediately; Gamma fills in as soon as its parallel request completes.
   render();
   await gammaTask;
   render();
  }catch(e){
   if(rows.length){
    render();
    if(status)status.textContent='Sources momentanément lentes ou indisponibles · dernier répertoire en cache affiché · '+e.message;
    window.tzRevenueDiagnostics={phase:'cached',loaded,loading:false,rows:rows.length,error:e.message};
   }else{
    if(body)body.innerHTML='<tr><td colspan="4">Impossible de charger les sources on-chain : '+esc(e.message)+'. Les données commerciales publiées restent affichées séparément si elles sont disponibles.</td></tr>';
    if(status)status.textContent='Erreur Revenue : '+e.message;
    window.tzRevenueDiagnostics={phase:'error',loaded,loading:false,rows:rows.length,error:e.message};
   }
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