(()=>{const $=id=>document.getElementById(id);let snapshot=null;const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const pct=n=>(n>0?'+':'')+Number(n).toLocaleString('fr-FR',{maximumFractionDigits:2})+' %';function row(x,v){return '<button class="tz-home-row" type="button" data-netuid="'+x.netuid+'"><span class="tz-home-row-id">SN '+x.netuid+'</span><span class="tz-home-row-name">'+esc(x.name)+'</span><strong class="'+(v>=0?'positive':'negative')+'">'+pct(v)+'</strong></button>'}function render(){if(typeof window.tzGetHomeData!=='function')return; snapshot=window.tzGetHomeData();const a=snapshot.subnets||[];const up=a.filter(x=>Number.isFinite(Number(x.change24))&&x.change24>0),down=a.filter(x=>Number.isFinite(Number(x.change24))&&x.change24<0),flat=a.filter(x=>Number.isFinite(Number(x.change24))&&x.change24===0),valid=up.length+down.length+flat.length;const tao=snapshot.taoUsd;if(tao>0)$('tz-home-tao-price').textContent='$'+tao.toLocaleString('fr-FR',{maximumFractionDigits:2});$('tz-home-count').textContent=a.length.toLocaleString('fr-FR');$('tz-home-up').textContent=up.length;$('tz-home-down').textContent=down.length;$('tz-home-up-legend').textContent='Hausse '+up.length;$('tz-home-down-legend').textContent='Baisse '+down.length;$('tz-home-flat-legend').textContent='Stable '+flat.length;const upPct=valid?up.length/valid*100:0,downPct=valid?down.length/valid*100:0;$('tz-home-up-bar').style.width=upPct+'%';$('tz-home-down-bar').style.width=downPct+'%';$('tz-home-up-list').innerHTML=rank('change24',true);$('tz-home-down-list').innerHTML=rank('change24',false);$('tz-home-sentiment').textContent='N/D';loadRatingLeaderboard();}function rank(key,rising){const items=(snapshot?.subnets||[]).filter(x=>Number.isFinite(Number(x[key]))).sort((a,b)=>rising?Number(b[key])-Number(a[key]):Number(a[key])-Number(b[key])).slice(0,5);return items.length?items.map(x=>row(x,Number(x[key]))).join(''):'<p>Aucune variation vérifiée disponible pour cette période.</p>'}function updateRank(){if(!snapshot)return;const u=$('tz-home-up-period').value,d=$('tz-home-down-period').value;$('tz-home-up-list').innerHTML=rank(u,true);$('tz-home-down-list').innerHTML=rank(d,false)}
const ratingWeights={commits:12,owner:12,conviction:12,health:12,community:10,economy:10,miners:12};
const ratingCache={at:0,items:[]};
const n=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
const clamp=v=>Math.max(0,Math.min(100,v));
const commitScore=v=>v===0?0:v<=5?20:v<=10?40:v<=20?70:v<=29?90:100;
const communityScore=v=>v===0?0:v<=2?25:v<=5?50:v<=15?75:100;
const minerScore=v=>v===0?0:v<=4?20:v<=19?40:v<=49?60:v<=99?80:100;
function scoreSubnet(rows){
 const items=[],by=new Map(rows.map(r=>[r.indicator,r]));
 const valid=k=>{const r=by.get(k),age=Date.parse(r?.verified_at||'');if(!r||!['fresh','aging'].includes(String(r.freshness||''))||String(r.status)==='unknown'||!Number.isFinite(age)||Date.now()-age>48*3600000)return null;return r};
 const add=(key,score)=>{if(Number.isFinite(score))items.push({key,score:clamp(score),weight:ratingWeights[key]})};
 const gh=valid('github'),g=gh?.value||{},commits=n(g.commits_30d);if(gh&&commits!==null)add('commits',commitScore(commits));else if(gh&&!g.repository&&/aucun dépôt github officiel/i.test(String(g.detail||'')))add('commits',0);
 const ownerRow=valid('owner'),owner=ownerRow?.value||{},ownerPct=n(owner.owner_pct);if(ownerRow&&ownerPct!==null){const econ=valid('owner_economics')?.value||{},measured=econ.health_has_measured_owner_amount===true&&typeof econ.owner_extra_emission_detected==='boolean',extra=measured?(econ.owner_extra_emission_detected?0:100):null;add('owner',extra===null?clamp(100-2*ownerPct):clamp((100-2*ownerPct)*.7+extra*.3))}
 const lockRow=valid('lock'),lock=lockRow?.value||{},ratio=n(lock.owner_locked_ratio_pct);if(lockRow&&lock.locks_known===true&&ratio!==null){const decaying=lock.owner_lock_decaying===true||n(lock.owner_decaying_locked_alpha_rao)>0,auto=lock.owner_cut_auto_lock_enabled===true||lock.owner_auto_lock_enabled===true;add('conviction',decaying?0:clamp(ratio*.8+(auto?20:0)))}
 const apiRow=valid('api'),api=apiRow?.value||{},total=n(api.surfaces_total),ok=n(api.surfaces_ok),verified=n(api.surfaces_verified);if(apiRow&&total>0&&ok!==null&&verified!==null&&verified>=total)add('health',clamp(ok/total*100));
 const xRow=valid('x'),x=xRow?.value||{},posts=n(x.posts_30d);if(xRow&&x.account_verified===true&&posts!==null)add('community',communityScore(posts));else if(xRow&&x.absence_confirmed===true)add('community',0);
 const burnRow=valid('burn'),burn=burnRow?.value||{},coverage=burn.field_coverage||{},required=['alpha_burn_30d','buyback_tao_30d','buyback_alpha_30d','owner_pool_buys_tao_30d','owner_pool_buys_alpha_30d'],dataAt=Date.parse(burn.data_time||''),complete=!!burnRow&&burn.coverage==='complete'&&burn.stale!==true&&required.every(k=>coverage[k]===true)&&Number.isFinite(dataAt)&&Date.now()-dataAt<=45*86400000,alphaBurn=n(burn.alpha_burn_30d),buyback=n(burn.buyback_alpha_30d);if(complete&&alphaBurn!==null&&buyback!==null){const active=(alphaBurn>0?1:0)+(buyback>0?1:0);add('economy',active===2?100:active===1?75:50)}
 const minerRow=valid('miners'),miners=minerRow?.value||{},count=n(miners.coldkeys_with_positive_incentive??miners.rewarded_miners??miners.miner_count);if(minerRow&&miners.complete===true&&count!==null)add('miners',minerScore(count));
 const weight=items.reduce((s,x)=>s+x.weight,0);if(items.length<4||weight<50)return null;
 return {score:items.reduce((s,x)=>s+x.score*x.weight,0)/weight,coverage:weight,count:items.length};
}
async function loadRatingLeaderboard(force=false){
 const host=$('tz-home-rating-list'),tag=$('tz-home-rating-note');if(!host)return;
 if(!force&&ratingCache.items.length&&Date.now()-ratingCache.at<600000){renderRatingLeaderboard();return}
 host.innerHTML='<p>Calcul des notes à partir des indicateurs vérifiés…</p>';
 try{
  const response=await fetch('/api/health?detail=1',{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Registre santé HTTP '+response.status);
  const payload=await response.json();if(payload?.ok!==true||!Array.isArray(payload.data))throw Error('Registre santé incomplet');
  const grouped=new Map();for(const row of payload.data){const id=Number(row.netuid);if(!Number.isInteger(id)||id<1)continue;if(!grouped.has(id))grouped.set(id,[]);grouped.get(id).push(row)}
  const names=new Map((snapshot?.subnets||[]).map(x=>[Number(x.netuid),x.name]));
  ratingCache.items=[...grouped.entries()].map(([id,rows])=>{const score=scoreSubnet(rows);return score?{netuid:id,name:names.get(id)||'Subnet '+id,...score}:null}).filter(Boolean).sort((a,b)=>b.score-a.score).slice(0,5);
  ratingCache.at=Date.now();renderRatingLeaderboard();
 }catch(error){host.innerHTML='<p>Classement temporairement indisponible : '+esc(error.message||error)+'.</p>';if(tag)tag.textContent='Source de notation indisponible'}
}
function renderRatingLeaderboard(){
 const host=$('tz-home-rating-list'),tag=$('tz-home-rating-note');if(!host)return;
 if(!ratingCache.items.length){host.innerHTML='<p>Aucun subnet ne dispose actuellement d’une couverture suffisante pour une note fiable.</p>';if(tag)tag.textContent='Seuil : 4 critères vérifiés et 50 % du poids disponible';return}
 host.innerHTML=ratingCache.items.map((x,i)=>'<button class="tz-home-row" type="button" data-netuid="'+x.netuid+'"><span class="tz-home-row-id">#'+(i+1)+' · SN '+x.netuid+'</span><span class="tz-home-row-name">'+esc(x.name)+'<small class="tz-home-rating-coverage">'+x.count+'/7 critères · '+x.coverage+' % du poids</small></span><strong class="positive">'+x.score.toLocaleString('fr-FR',{maximumFractionDigits:1})+'/100</strong></button>').join('');
 if(tag)tag.textContent='Score pondéré des critères vérifiés · Root et Travaux exclus du classement global pour ne pas estimer leurs données';
}
async function loadFearGreed(){
 const value=$('tz-home-sentiment'),note=$('tz-home-sentiment-note');if(!value||!note)return;
 value.classList.remove('tz-fng-extreme-fear','tz-fng-fear','tz-fng-neutral','tz-fng-greed','tz-fng-extreme-greed');value.textContent='…';note.textContent='Récupération de l’indice…';
 try{
  let payload=null;try{const cached=JSON.parse(localStorage.getItem('tz-home-fng-v1')||'null');if(cached&&Date.now()-cached.savedAt<30*60000)payload=cached.data}catch{}
  if(!payload){
   const response=await fetch('/api/fear-greed',{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error('Source Fear & Greed HTTP '+response.status);
   payload=await response.json();
   if(!Array.isArray(payload?.data)||!payload.data[0])throw Error('Réponse Fear & Greed invalide');
   try{localStorage.setItem('tz-home-fng-v1',JSON.stringify({savedAt:Date.now(),data:payload}))}catch{}
  }
  const item=payload.data[0],score=Number(item.value),classification=String(item.value_classification||'');
  if(!Number.isFinite(score)||score<0||score>100)throw Error('Indice Fear & Greed invalide');
  value.textContent=score+'/100';
  const key=classification.toLowerCase();
  value.classList.add(key.includes('extreme fear')?'tz-fng-extreme-fear':key==='fear'?'tz-fng-fear':key==='neutral'?'tz-fng-neutral':key==='greed'?'tz-fng-greed':'tz-fng-extreme-greed');
  const stamp=Number(item.timestamp);note.textContent=(classification||'Indice crypto')+' · '+(Number.isFinite(stamp)?new Date(stamp*1000).toLocaleDateString('fr-FR'):'dernière mesure')+' · marché crypto global';
 }catch(error){value.textContent='N/D';note.textContent='Indice indisponible · '+String(error.message||error).slice(0,90)}
}
let reserveCharts={},reserveLoadPromise=null,reservesBusy=false;
async function ensureHomeChart(){
 if(window.Chart)return window.Chart;
 if(reserveLoadPromise)return reserveLoadPromise;
 reserveLoadPromise=new Promise((resolve,reject)=>{
  const sources=['https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js','https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.4/chart.umd.min.js','https://unpkg.com/chart.js@4.4.4/dist/chart.umd.min.js'];
  const trySource=index=>{if(index>=sources.length){reject(Error('Bibliothèque graphique indisponible'));return}
   const script=document.createElement('script');script.src=sources[index];script.async=true;
   const timer=setTimeout(()=>{script.remove();trySource(index+1)},9000);
   script.onload=()=>{clearTimeout(timer);window.Chart?resolve(window.Chart):trySource(index+1)};
   script.onerror=()=>{clearTimeout(timer);script.remove();trySource(index+1)};
   document.head.appendChild(script);
  };trySource(0);
 });
 try{return await reserveLoadPromise}catch(error){reserveLoadPromise=null;throw error}
}
const taoFmt=v=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:0}).format(v)+' τ';
async function loadTaoReserves(){
 if(reservesBusy)return;reservesBusy=true;
 const cacheKey='tz-home-tao-reserves-v1',now=Date.now();
 const renderRows=async rows=>{
  if(!Array.isArray(rows)||!rows.length)throw Error('Aucun historique de réserves disponible');
  await ensureHomeChart();
  const valid=rows.filter(r=>Number.isFinite(Date.parse(r.time))&&Number.isFinite(Number(r.subnets_stake_tao))&&Number.isFinite(Number(r.root_stake_tao)));
  if(!valid.length)throw Error('Les réserves TAO ne sont pas présentes dans les snapshots');
  const latest=valid[valid.length-1];
  $('tz-home-subnets-tao-value').textContent=taoFmt(Number(latest.subnets_stake_tao));
  $('tz-home-root-tao-value').textContent=taoFmt(Number(latest.root_stake_tao));
  const specs=[['tz-home-subnets-tao-chart','TAO dans les subnets','subnets_stake_tao','#55d6a0'],['tz-home-root-tao-chart','TAO sur Root','root_stake_tao','#b69cff']];
  for(const [id,label,key,color] of specs){
   const canvas=$(id);if(!canvas)continue;
   if(reserveCharts[id])reserveCharts[id].destroy();
   reserveCharts[id]=new Chart(canvas.getContext('2d'),{type:'line',data:{labels:valid.map(r=>r.time),datasets:[{label,data:valid.map(r=>Number(r[key])),borderColor:color,backgroundColor:color+'20',borderWidth:2,pointRadius:0,pointHoverRadius:4,tension:.2,fill:true}]},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:false},tooltip:{callbacks:{title:items=>items.length?new Date(valid[items[0].dataIndex].time).toLocaleString('fr-FR'): '',label:item=>label+' : '+taoFmt(item.parsed.y)}}},scales:{x:{ticks:{color:'#91a2b9',maxTicksLimit:7,maxRotation:0},grid:{display:false}},y:{ticks:{color:'#a9bad0',maxTicksLimit:5,callback:v=>new Intl.NumberFormat('fr-FR',{notation:'compact',maximumFractionDigits:1}).format(v)},grid:{color:'#34465d'}}}}});
  }
 };
 try{
  let saved=null;try{saved=JSON.parse(localStorage.getItem(cacheKey)||'null')}catch{}
  if(saved?.rows?.length&&now-Number(saved.savedAt)<15*60000)await renderRows(saved.rows);
  const from=new Date(now-30*86400000).toISOString(),to=new Date(now).toISOString();
  const url='/api/data?path='+encodeURIComponent('taoswap/network-metrics/history/?date_from='+encodeURIComponent(from)+'&date_to='+encodeURIComponent(to)+'&resolution=day');
  const response=await fetch(url,{headers:{Accept:'application/json'},cache:'default',signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw Error('Historique réseau HTTP '+response.status);
  const payload=await response.json(),rows=Array.isArray(payload?.results)?payload.results:[];
  if(!rows.length)throw Error('Historique réseau vide');
  try{localStorage.setItem(cacheKey,JSON.stringify({savedAt:Date.now(),rows}))}catch{}
  await renderRows(rows);
 }catch(error){
  if(!$('tz-home-subnets-tao-value').textContent||$('tz-home-subnets-tao-value').textContent==='—'){
   for(const id of ['tz-home-subnets-tao-value','tz-home-root-tao-value'])$(id).textContent='N/D';
  }
  for(const id of ['tz-home-subnets-tao-chart','tz-home-root-tao-chart']){const parent=$(id)?.parentElement;if(parent&&!parent.querySelector('.bubble-empty')){const p=document.createElement('p');p.className='bubble-empty';p.textContent='Historique temporairement indisponible';parent.appendChild(p)}}
 }finally{reservesBusy=false}
}
function open(id){if(Number.isInteger(id)&&typeof window.openDetail==='function')window.openDetail(id)}document.addEventListener('click',e=>{const b=e.target.closest('.tz-home-row');if(b)open(Number(b.dataset.netuid))});$('tz-header-search-form')?.addEventListener('submit',e=>{e.preventDefault();const q=$('tz-header-search').value.trim();const a=snapshot?.subnets||[];const m=q.match(/^(?:sn\s*)?(\d{1,3})$/i);const x=m?a.find(v=>Number(v.netuid)===Number(m[1])):a.find(v=>String(v.name||'').toLowerCase().includes(q.toLowerCase())||String(v.symbol||'').toLowerCase()===q.toLowerCase());if(x)open(Number(x.netuid));else $('tz-header-search').setCustomValidity('Subnet introuvable.');$('tz-header-search').reportValidity()});$('tz-header-search')?.addEventListener('input',()=> $('tz-header-search').setCustomValidity(''));$('tz-home-search-form')?.addEventListener('submit',e=>{e.preventDefault();const q=$('tz-home-search').value.trim();$('tz-home-search').setCustomValidity('');if(!q)return;const a=snapshot?.subnets||[];const numeric=q.match(/^(?:sn\s*)?(\d{1,3})$/i);const x=numeric?a.find(v=>Number(v.netuid)===Number(numeric[1])):a.find(v=>String(v.name||'').toLowerCase().includes(q.toLowerCase())||String(v.symbol||'').toLowerCase()===q.toLowerCase());if(x)open(Number(x.netuid));else $('tz-home-search').setCustomValidity('Subnet introuvable dans les données chargées.');$('tz-home-search').reportValidity();});$('tz-home-up-period')?.addEventListener('change',updateRank);$('tz-home-down-period')?.addEventListener('change',updateRank);window.addEventListener('tz-home-data-updated',render);window.addEventListener('tz-subnet-prices-updated',render);window.addEventListener('tz-currency-changed',render);setTimeout(()=>{loadFearGreed();loadTaoReserves()},250);setTimeout(render,300);setTimeout(render,1500);})();