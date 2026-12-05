(()=>{
 const $=id=>document.getElementById(id),body=$('tz-rb-rows'),status=$('tz-rb-status');
 if(!body||!status)return;
 const endpoint='/api/data?path=',cacheKey='tz-root-basket-btai-v1',ttl=4*60*60*1000,requestGap=2200;
 let lastRequestAt=0;
 const fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const setText=(id,v)=>{const e=$(id);if(e)e.textContent=v};
 let rows=[],names=new Map(),sortBy='capital',loading=false,complete=false,failed=0,loaded=0,totalSubnets=131,quotaBlocked=false,historyBySubnet=new Map(),validatorFlowBySubnet=new Map(),historyLoading=false;
 const readCache=()=>{try{return JSON.parse(localStorage.getItem(cacheKey)||'{}')}catch{return {}}};
 const writeCache=v=>{try{localStorage.setItem(cacheKey,JSON.stringify(v))}catch{}};
 let cache=readCache();
 window.tzRootFundsBySubnet=window.tzRootFundsBySubnet||{};
 rows=Object.keys(cache).map(id=>cachedRow(Number(id))).filter(Boolean);render();
 if(rows.length)status.textContent='Mode cache : '+rows.length+'/131 subnets affichés immédiatement · vérification de la source en cours…';
 for(const [id,x] of Object.entries(cache)){if(Array.isArray(x.funds))window.tzRootFundsBySubnet[id]={funds:x.funds,savedAt:x.savedAt||0};}
 async function getRootFunds(netuid){const url='https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-root-cache?netuid='+encodeURIComponent(netuid);const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});const payload=await response.json().catch(()=>({}));if(!response.ok){const e=Error(payload.detail||payload.error||('HTTP '+response.status));e.apiCode=response.status===429?'RATE_LIMITED':'';throw e;}return payload;}
 async function get(path){
  const elapsed=Date.now()-lastRequestAt;
  if(lastRequestAt&&elapsed<requestGap)await wait(requestGap-elapsed);
  lastRequestAt=Date.now();
  const r=await fetch(endpoint+encodeURIComponent('bittensor-ai/'+path),{headers:{Accept:'application/json'},cache:'default'});
  const j=await r.json().catch(()=>({}));
  if(!r.ok){const e=Error(j.detail||j.title||j.error||j.code||('HTTP '+r.status));e.apiCode=j.code||(r.status===429?'RATE_LIMITED':'');const reset=Number(r.headers.get('x-ratelimit-reset')||0);e.retryAfter=Number(j.retry_after_s||r.headers.get('retry-after')||0)||(reset>Date.now()/1000?reset-Date.now()/1000:0);throw e;}
  if(j&&j.error)throw Error(j.error);return j;
 }
 function cachedRow(id){const x=cache[id];if(!x)return null;if(Array.isArray(x.funds))window.tzRootFundsBySubnet[id]={funds:x.funds,savedAt:x.savedAt||0};if(x.row)return {...x.row,savedAt:x.savedAt||0};if(x.data)return normalize(id,x.data,x.savedAt||0);return null}
 function normalize(id,payload,savedAt){
  const data=payload.data||[],meta=payload.meta||{},funds=Array.isArray(data)?data:[];
  const capitalRaw=meta.totals?.realizable_tao_rao;
  const capital=capitalRaw==null?funds.reduce((s,f)=>s+Number(f.realizable_tao_rao||0),0)/1e9:Number(capitalRaw)/1e9;
  const anchor=funds.reduce((m,f)=>Math.max(m,Number(f.anchor_height||0)),0);
  return {netuid:Number(id),name:names.get(Number(id))||'Subnet',capital,funds:funds.filter(f=>Number(f.realizable_tao_rao||0)>0).length,validators:funds.filter(f=>f.hotkey).length,hotkeys:funds.map(f=>f.hotkey).filter(Boolean),anchor,savedAt};
 }
 function render(){
  const total=rows.reduce((s,r)=>s+(Number(r.capital)||0),0),unique=new Set(rows.flatMap(r=>r.hotkeys||[]));
  const sorted=[...rows].sort((a,b)=>(Number(b.capital)||0)-(Number(a.capital)||0));
  const deltaCell=(h,base)=>{if(!h||h[base]==null||h.latest_realizable_tao==null)return '<span class="unknown">Collecte…</span>';const before=Number(h[base]),after=Number(h.latest_realizable_tao),delta=after-before,pct=before?delta/before*100:null;return '<span class="'+(delta>=0?'positive':'negative')+'">'+(delta>=0?'+':'')+fmt(delta,2)+' τ</span><div class="small">'+(pct==null?'—':(pct>=0?'+':'')+fmt(pct,2)+' %')+'</div>';};
  const countCell=(v,key,matched)=>{if(!v||v[key]==null)return '<span class="unknown">Collecte…</span>';return '<span class="'+(key.includes('accumulators')?'positive':'negative')+'">'+fmt(v[key],0)+'</span><div class="small">'+fmt(v[matched],0)+' fonds comparés</div>';};
  body.innerHTML=sorted.map((r,i)=>{const h=historyBySubnet.get(Number(r.netuid)),v=validatorFlowBySubnet.get(Number(r.netuid));return '<tr><td>'+(i+1)+'</td><td><b>SN'+r.netuid+'</b><div class="small">'+esc(r.name)+'</div></td><td>'+fmt(r.capital,3)+' τ</td><td>'+fmt(r.validators,0)+'</td><td>'+(complete&&total>0?fmt(r.capital/total*100,2)+' %':'—')+'</td><td>'+deltaCell(h,'day1_realizable_tao')+'</td><td>'+deltaCell(h,'week1_realizable_tao')+'</td><td>'+countCell(v,'accumulators_24h','matched_24h')+'</td><td>'+countCell(v,'distributors_24h','matched_24h')+'</td><td>'+countCell(v,'accumulators_7d','matched_7d')+'</td><td>'+countCell(v,'distributors_7d','matched_7d')+'</td><td>'+(r.anchor?fmt(r.anchor,0):'—')+'</td></tr>';}).join('')||'<tr><td colspan="12">En attente des premières positions Root Basket.</td></tr>';
  setText('tz-rb-validators',complete?fmt(unique.size,0):fmt(unique.size,0)+' · partiel');
  setText('tz-rb-subnets',rows.length+' / '+(totalSubnets||131));
  setText('tz-rb-capital',(complete?'':'≥ ')+fmt(total,2)+' τ');
  const newest=Math.max(0,...rows.map(r=>Number(r.savedAt)||0));setText('tz-rb-updated',newest?new Date(newest).toLocaleString('fr-FR'):'—');
  setText('tz-updated','source principale · positions des fonds');
 }
 async function loadHistory(){
  if(historyLoading)return;historyLoading=true;
  const el=$('tz-rb-history-status');
  try{
   const response=await fetch('https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-root-cache?history=1&days=7',{headers:{Accept:'application/json'},cache:'no-store'});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(data.detail||data.error||('HTTP '+response.status));
   historyBySubnet=new Map((Array.isArray(data.history)?data.history:[]).map(x=>[Number(x.netuid),x]));
   validatorFlowBySubnet=new Map((Array.isArray(data.validators)?data.validators:[]).map(x=>[Number(x.netuid),x]));
   render();
   const ready24=[...historyBySubnet.values()].filter(x=>x.day1_realizable_tao!=null).length;
   const ready7=[...historyBySubnet.values()].filter(x=>x.week1_realizable_tao!=null).length;
   const validator24=[...validatorFlowBySubnet.values()].filter(x=>x.accumulators_24h!=null).length;
   const validator7=[...validatorFlowBySubnet.values()].filter(x=>x.accumulators_7d!=null).length;
   if(el)el.textContent='Historique : '+historyBySubnet.size+'/131 subnets · valeur comparable 24 h : '+ready24+' · 7 j : '+ready7+' · validateurs comparables 24 h : '+validator24+' · 7 j : '+validator7+'. Les compteurs comparent les quantités Alpha des mêmes fonds ; les fonds nouveaux ou absents sont exclus.';
  }catch(e){if(el)el.textContent='Historique temporairement indisponible : '+e.message+'. Les positions actuelles restent consultables.';}
  finally{historyLoading=false;}
 }
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function load(force=false){
  if(loading)return;loading=true;failed=0;loaded=0;complete=false;loadHistory();
  const refresh=$('tz-rb-refresh');if(refresh)refresh.disabled=true;
  try{
   status.textContent='Connexion sécurisée à source principale…';
   let subnetRows=[],directorySource='source principale';
   try{
    const directory=await get('subnets');
    subnetRows=Array.isArray(directory.data)?directory.data:[];
    if(!subnetRows.length)throw Error('Répertoire source principale vide');
   }catch(directoryError){
    const backup=await fetch('/api/data?path='+encodeURIComponent('subnets/latest'),{headers:{Accept:'application/hal+json, application/json'},cache:'default'});
    if(!backup.ok)throw directoryError;
    const backupPayload=await backup.json();
    subnetRows=Array.isArray(backupPayload._embedded?.subnets)?backupPayload._embedded.subnets:[];
    directorySource='source de secours';
   }
   const ids=subnetRows.map(x=>Number(x.netuid)).filter(n=>Number.isInteger(n)&&n>0&&n<=131).sort((a,b)=>a-b);
   totalSubnets=ids.length||131;
   for(const x of subnetRows){const n=Number(x.netuid);if(n>0)names.set(n,x.name||x.subnet_name||x.symbol||x.meta?.name||('Subnet '+n));}
   if(!ids.length)for(let n=1;n<=131;n++)ids.push(n);
   rows=ids.map(cachedRow).filter(Boolean);
   const fresh=new Set(rows.filter(r=>Date.now()-r.savedAt<ttl&&Array.isArray(cache[r.netuid]?.funds)).map(r=>r.netuid));
   const stale=ids.filter(id=>force||!fresh.has(id)).sort((a,b)=>(Number(cache[b]?.row?.capital)||0)-(Number(cache[a]?.row?.capital)||0));
   render();
   if(!stale.length){complete=rows.length===ids.length;render();status.textContent='Données source principale en cache · '+rows.length+'/'+ids.length+' subnets · actualisation possible après expiration du cache.';return;}
   status.textContent='Positions Root via cache de secours : '+rows.length+'/'+ids.length+' subnets déjà disponibles · répertoire '+directorySource+'. Actualisation progressive des positions.';
   for(let i=0;i<stale.length;i++){
    const id=stale[i];let row=null;
    for(let attempt=0;attempt<2;attempt++){
     try{
      const payload=await getRootFunds(id);
      const savedAt=Date.now(),funds=Array.isArray(payload.data)?payload.data:[];row=normalize(id,payload,savedAt);cache[id]={row,savedAt,funds};window.tzRootFundsBySubnet[id]={funds,savedAt};loaded++;break;
     }catch(e){
      if(e.apiCode==='RATE_LIMITED'&&attempt===0){if(e.retryAfter>3600){quotaBlocked=true;const h=Math.floor(e.retryAfter/3600),m=Math.ceil((e.retryAfter%3600)/60);status.textContent='Quota API épuisé. Mode cache activé : '+rows.length+'/'+ids.length+' subnets conservés. Réinitialisation estimée dans '+h+' h '+m+' min. Aucune nouvelle requête ne sera lancée.';break;}const pause=Math.max(65000,e.retryAfter*1000);status.textContent='Limite temporaire : pause de '+Math.ceil(pause/1000)+' s avant reprise…';await wait(pause);continue;}
      break;
     }
    }
    if(row){const ix=rows.findIndex(x=>x.netuid===id);if(ix>=0)rows[ix]=row;else rows.push(row);}else failed++;
    writeCache(cache);render();window.dispatchEvent(new Event('tz-root-funds-updated'));
    if(quotaBlocked)break;
    status.textContent='Positions Root Basket : '+rows.length+'/'+ids.length+' subnets chargés · '+loaded+' actualisés pendant cette session · '+failed+' erreurs · progression séquentielle.';
   }
   if(!quotaBlocked)await loadHistory();
   complete=rows.length===ids.length&&failed===0;render();
   if(quotaBlocked)return;
   status.textContent=complete?'Répartition complète : '+rows.length+' subnets · capital liquidable et nombre de fonds validés · répertoire '+directorySource+'. Les flux Root 24 h / 7 j nécessitent un historique de snapshots distinct.':'Couverture partielle : '+rows.length+'/'+ids.length+' subnets chargés · '+failed+' erreurs · répertoire '+directorySource+'. Les erreurs restantes sont conservées comme données manquantes, jamais comme zéro.';
  }catch(e){
   if(e.apiCode==='RATE_LIMITED'){const h=Math.floor(e.retryAfter/3600),m=Math.ceil((e.retryAfter%3600)/60);status.textContent='Quota API atteint. Mode cache : '+rows.length+'/'+(totalSubnets||131)+' subnets conservés. Réinitialisation estimée dans '+h+' h '+m+' min.';}else{status.textContent='API source principale indisponible : '+e.message+'. '+(rows.length?'Dernières positions conservées en cache.':'Aucune position locale disponible pour le moment.')+' Vérifier la clé et les droits data:read.';}
  }finally{loading=false;if(refresh)refresh.disabled=false;}
 }
 const sort=$('tz-rb-sort'),refresh=$('tz-rb-refresh'),tab=$('tz-root-tab');
 if(sort){sort.innerHTML='<option value="capital">Capital Root ↓</option>';sort.addEventListener('change',()=>{sortBy=sort.value;render()})}
 if(refresh)refresh.addEventListener('click',()=>load(true));
 if(tab)tab.addEventListener('click',()=>{if(!rows.length)load();loadHistory()});
 if(tab&&tab.classList.contains('active'))load();
 window.tzLoadRootBasketAnalytics=load;
})();