(()=>{ 
const modal=document.getElementById('modal'),dialog=modal?.querySelector('.dialog'),nav=document.getElementById('tz-detail-tabs'),panels=document.getElementById('tz-detail-panels');
if(!dialog||!nav||!panels||nav.querySelector('[data-tab="notation"]'))return;
const labels={commits:'Activité du projet (commits)',owner:'Comportement de l’Owner',conviction:'Conviction et capital verrouillé',root:'Exposition Root Basket',health:'Santé du réseau',community:'Communauté',delivery:'Réalisations et intégrations',economy:'Économie · Burn & Gamma'};
const weights={commits:15,owner:15,conviction:15,root:10,health:15,community:10,delivery:10,economy:10};
const rules={commits:'0 commit = 0 · 1–5 = 20 · 6–10 = 40 · 11–20 = 70 · 21–29 = 90 · 30 ou plus = 100',owner:'Indicateur de statut publié dans le registre santé. Ce n’est pas encore un calcul du flux net d’achats et de ventes de l’Owner.',conviction:'Statut du verrouillage publié dans le registre santé. Le pourcentage exact d’Alpha verrouillée n’est pas recalculé dans cette note.',root:'Indicateur expérimental de largeur et de concentration des positions Root Basket observées ; il ne mesure pas la qualité globale du subnet.',health:'Statut de santé publié dans le registre santé TaoZoom ; indisponible si aucune mesure correspondante n’est publiée.',community:'Statut de présence communautaire publié dans le registre santé ; ce n’est pas un décompte exhaustif des interactions.',delivery:'Publications TAO Daily et Tao Outsider classées par thème sur 90 jours. Une publication ne prouve pas qu’un livrable ou partenariat est exécuté.',economy:'Statut Burn publié dans le registre santé ; ne constitue pas à lui seul une mesure complète du burn, du buyback ou de l’utilisation de Gamma.'};
const navButton=document.createElement('button');navButton.type='button';navButton.textContent='Notation';navButton.dataset.tab='notation';navButton.setAttribute('aria-selected','false');nav.appendChild(navButton);
const panel=document.createElement('section');panel.className='tz-detail-panel';panel.id='tz-detail-panel-notation';panels.appendChild(panel);
const fmt=n=>Number(n).toLocaleString('fr-FR',{maximumFractionDigits:1});
let seq=0;
panel.innerHTML='<div class="tz-rating-head"><div><div class="eyebrow">ÉVALUATION DU SUBNET</div><h2>Notation globale</h2><p>Évaluation sur huit axes, fondée sur les données observables des 30 derniers jours.</p></div><div class="tz-rating-total"><strong id="tz-rating-score">—</strong><span>/ 100</span><small id="tz-rating-status">Collecte des données</small></div></div><div class="tz-rating-coverage"><div><span>Couverture des données</span><strong id="tz-rating-coverage">0 %</strong></div><div class="tz-rating-track"><i id="tz-rating-coverage-bar"></i></div><p id="tz-rating-coverage-note">Les critères non disponibles sont exclus du calcul et signalés séparément.</p></div><div class="tz-rating-grid"><article class="tz-rating-card"><h3>Profil de notation</h3><div id="tz-rating-radar" class="tz-rating-radar"></div><p class="tz-rating-note">Le radar affiche uniquement les critères disposant d’une mesure fiable.</p></article><article class="tz-rating-card"><h3>Méthode de notation</h3><div id="tz-rating-method"></div></article></div><article class="tz-rating-card tz-rating-detail"><h3>Détail des scores</h3><div id="tz-rating-rows"></div></article><article class="tz-rating-card"><h3>Règles de conversion</h3><div id="tz-rating-rules"></div></article><article class="tz-rating-card"><h3>Évolution de la notation</h3><p id="tz-rating-history">L’historique commencera dès que les premières notes fiables auront été calculées. Il sera conservé localement sur cet appareil.</p><div id="tz-rating-history-chart"></div></article><article class="tz-rating-card"><h3>Comprendre la note</h3><p>La note globale est la moyenne pondérée des critères disponibles. Les poids des critères connus sont renormalisés pour éviter de pénaliser un subnet parce qu’une source externe est indisponible.</p><p><strong>90–100 :</strong> Excellent · <strong>70–89 :</strong> Sain · <strong>50–69 :</strong> Moyen · <strong>30–49 :</strong> Fragile · <strong>0–29 :</strong> Critique.</p><p>Une note élevée décrit les indicateurs observés ; elle ne garantit ni la qualité future du projet ni un rendement financier.</p></article>';
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function commitScore(n){return n===0?0:n<=5?20:n<=10?40:n<=20?70:n<=29?90:100}
function radar(items){const valid=items.filter(x=>x.score!==null);if(valid.length<3)return '<p class="tz-rating-empty">Radar disponible lorsque trois critères au minimum disposent de données vérifiées.</p>';const cx=180,cy=165,r=112,N=valid.length,pt=(v,i,scale=1)=>{const a=-Math.PI/2+2*Math.PI*i/N,rr=r*v/100*scale;return (cx+rr*Math.cos(a)).toFixed(1)+','+(cy+rr*Math.sin(a)).toFixed(1)};let rings=[25,50,75,100].map(v=>'<polygon points="'+valid.map((_,i)=>pt(v,i)).join(' ')+'"/>').join('');let axes=valid.map((x,i)=>'<line x1="'+cx+'" y1="'+cy+'" x2="'+pt(100,i)+'"/>').join('');let poly='<polygon class="tz-rating-area" points="'+valid.map((x,i)=>pt(x.score,i)).join(' ')+'"/>';let dots=valid.map((x,i)=>'<circle cx="'+pt(x.score,i).replace(',','" cy="')+'" r="4"/>').join('');let names=valid.map((x,i)=>{const a=-Math.PI/2+2*Math.PI*i/N,rr=145;return '<text x="'+(cx+rr*Math.cos(a)).toFixed(1)+'" y="'+(cy+rr*Math.sin(a)).toFixed(1)+'" text-anchor="middle">'+esc(x.short)+'</text>'}).join('');return '<svg viewBox="0 0 360 330" role="img" aria-label="Radar des scores">'+rings+axes+poly+dots+names+'</svg>'}
async function repoCommits(id,request){const links=[...document.querySelectorAll('#repoarea a[href*="github.com/"]')];const url=links.map(a=>a.href).find(h=>/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(?:\/|$)/.test(h));if(!url)return null;const m=url.match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)/);if(!m)return null;if(typeof window.tzGetGithubCommitCount==='function')return window.tzGetGithubCommitCount(m[1]+'/'+m[2],30);const since=new Date(Date.now()-30*86400000).toISOString();const api='https://api.github.com/repos/'+m[1]+'/'+m[2]+'/commits?since='+encodeURIComponent(since)+'&per_page=100';const res=await fetch(api,{headers:{accept:'application/vnd.github+json'},cache:'no-store',signal:AbortSignal.timeout(9000)});if(!res.ok)throw Error('GitHub '+res.status);const rows=await res.json();if(!Array.isArray(rows))throw Error('Réponse GitHub invalide');return rows.length}
function historyKey(id){return 'taozoom:rating-history:'+id}
function renderHistory(id){try{const rows=JSON.parse(localStorage.getItem(historyKey(id))||'[]').slice(-30);if(rows.length<2)return;const max=Math.max(100,...rows.map(x=>x.score));document.getElementById('tz-rating-history-chart').innerHTML='<div class="tz-rating-history-bars">'+rows.map(x=>'<span title="'+esc(new Date(x.at).toLocaleDateString('fr-FR')+' · '+fmt(x.score)+'/100')+'" style="height:'+Math.max(3,x.score/max*100)+'%"></span>').join('')+'</div><small>'+rows.length+' relevés enregistrés sur cet appareil</small>'}catch(e){}}
const healthCache={at:0,rows:null,promise:null};
async function getHealthRows(){
 if(healthCache.rows&&Date.now()-healthCache.at<300000)return healthCache.rows;
 if(healthCache.promise)return healthCache.promise;
 healthCache.promise=fetch('/api/health',{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(9000)}).then(async response=>{
  if(!response.ok)throw Error('Registre santé HTTP '+response.status);
  const payload=await response.json(),rows=Array.isArray(payload.data)?payload.data:[];
  healthCache.rows=rows;healthCache.at=Date.now();return rows;
 }).finally(()=>{healthCache.promise=null});
 return healthCache.promise;
}
function statusResult(row){
 if(!row)return null;
 const raw=String(row.status||'').toLowerCase();
 const score=raw==='green'?100:raw==='yellow'?50:raw==='red'?0:null;
 if(score===null)return null;
 const value=row.value&&typeof row.value==='object'?row.value:{};
 const when=row.verified_at||row.updated_at||row.observed_at||'';
 const age=when?Math.max(0,Date.now()-Date.parse(when)):null;
 return {score,detail:String(value.detail||'Mesure de santé publiée'),source:String(row.source||'Registre santé TaoZoom'),at:when,ageMs:Number.isFinite(age)?age:null,status:raw};
}
async function load(){
 const id=Number(window.__tzSelectedSubnet);if(!Number.isInteger(id)||id<1)return;
 const run=++seq;
 const items=Object.keys(weights).map(k=>({key:k,label:labels[k],short:({commits:'Commits',owner:'Owner',conviction:'Conviction',root:'Root',health:'Santé',community:'Communauté',delivery:'Réalisations',economy:'Économie'})[k],weight:weights[k],score:null,detail:'Aucune mesure vérifiée disponible',source:'—',at:'',status:'unknown'}));
 const rows=document.getElementById('tz-rating-rows');
 const renderRows=()=>{rows.innerHTML=items.map(x=>'<div class="tz-rating-row"><div><strong>'+esc(x.label)+'</strong><small>'+x.weight+' % du score</small></div><b>'+(x.score===null?'Non disponible':fmt(x.score)+'/100')+'</b><span>'+esc(x.detail)+' · '+esc(x.source)+(x.at?' · '+esc(new Date(x.at).toLocaleString('fr-FR')):'')+'</span></div>').join('')};
 document.getElementById('tz-rating-method').innerHTML='<p>Chaque critère mesuré est converti sur 100 puis pondéré. Pour les indicateurs du registre santé, vert = 100, jaune = 50, rouge = 0. Cette première version est une notation par paliers, pas une mesure de performance financière.</p><p><strong>Score global = somme (score × poids) / somme des poids réellement disponibles.</strong> Les critères sans donnée vérifiable sont exclus et affichés comme indisponibles.</p>';
 document.getElementById('tz-rating-rules').innerHTML=Object.keys(weights).map(k=>'<div class="tz-rating-rule"><strong>'+esc(labels[k])+' · '+weights[k]+' %</strong><p>'+esc(rules[k])+'</p></div>').join('');
 renderRows();
 const tasks=[];
 tasks.push((async()=>{try{const n=await repoCommits(id,run);if(run!==seq)return;if(n!==null){const x=items.find(v=>v.key==='commits');x.score=commitScore(n);x.detail=n+' commit(s) public(s) sur 30 jours';x.source='GitHub API · commits';x.at=new Date().toISOString();x.status='measured'}}catch(e){}})());
 tasks.push((async()=>{try{
  const health=await getHealthRows();if(run!==seq)return;
  const byIndicator=new Map(health.filter(row=>Number(row.netuid)===id).map(row=>[String(row.indicator),row]));
  const map={owner:'owner',conviction:'lock',health:'api',community:'x',economy:'burn'};
  for(const [key,indicator] of Object.entries(map)){
   const row=byIndicator.get(indicator),result=statusResult(row);if(!result)continue;
   const x=items.find(v=>v.key===key);x.score=result.score;x.detail=result.detail;x.source=result.source;x.at=result.at;x.status=result.status;
  }
 }catch(e){}})());
 tasks.push((async()=>{try{
  if(typeof window.tzReadRootBasketSnapshotData!=='function')return;
  const chain=await window.tzReadRootBasketSnapshotData();if(run!==seq)return;
  const snapshot=chain?.rootBasket,payload=snapshot?.payload;
  const aggregate=(payload?.subnet_aggregates||[]).find(x=>Number(x.netuid)===id);
  const holders=(payload?.validators||[]).map(v=>({hotkey:v.hotkey,holding:(v.holdings||[]).find(h=>Number(h.netuid)===id)})).filter(x=>x.holding);
  const providers=Number(snapshot?.provider_count??snapshot?.providers??0);
  const captured=snapshot?.captured_at||'';
  if(!payload||!captured||providers<2||!holders.length)return;
  const amounts=holders.map(x=>Number(x.holding.realizable_tao??x.holding.spot_tao??0)).filter(x=>Number.isFinite(x)&&x>0);
  const fallbackCapital=amounts.reduce((s,x)=>s+x,0),aggregateCapital=Number(aggregate?.realizable_tao),capital=Number.isFinite(aggregateCapital)&&aggregateCapital>0?aggregateCapital:fallbackCapital,count=Number(aggregate?.validators_count??holders.length);
  if(!(capital>0)||!Number.isFinite(count)||count<1)return;
  const hhi=amounts.reduce((s,x)=>s+(x/capital)**2,0);
  const breadth=Math.min(100,count>=16?100:count>=8?80:count>=4?60:count>=2?40:20);
  const dispersion=Math.max(0,Math.min(100,(1-hhi)*100));
  const score=Math.round(breadth*.7+dispersion*.3);
  const x=items.find(v=>v.key==='root');x.score=score;x.detail=count+' validateur(s) · '+fmt(capital)+' τ de capital estimé · concentration HHI '+fmt(hhi*100)+' %';x.source='Snapshot Root Basket on-chain · '+providers+' fournisseurs';x.at=captured;x.status='measured';
 }catch(e){}})());
 tasks.push((async()=>{try{
  if(typeof window.tzGetRealizationSummary!=='function')return;
  const data=await window.tzGetRealizationSummary(id);if(run!==seq||!data?.complete)return;
  const points=Number(data.launches||0)+Number(data.partnerships||0)*2;
  const x=items.find(v=>v.key==='delivery');x.score=Math.round(Math.min(6,points)/6*100);x.detail=data.launches+' publication(s) classée(s) développement/lancement et '+data.partnerships+' publication(s) classée(s) partenariat sur 90 jours';x.source=data.source;x.at=data.at;x.status='measured';
 }catch(e){}})());
 await Promise.allSettled(tasks);
 if(run!==seq||id!==Number(window.__tzSelectedSubnet))return;
 const available=items.filter(x=>x.score!==null),weight=available.reduce((a,x)=>a+x.weight,0),score=weight?available.reduce((a,x)=>a+x.score*x.weight,0)/weight:null,coverage=weight;
 document.getElementById('tz-rating-score').textContent=score===null?'—':fmt(score);
 document.getElementById('tz-rating-status').textContent=score===null?'Données insuffisantes':coverage<60?'Partielle · '+available.length+'/8 critères':score>=90?'Excellent':score>=70?'Sain':score>=50?'Moyen':score>=30?'Fragile':'Critique';
 document.getElementById('tz-rating-coverage').textContent=coverage+' % des poids';
 document.getElementById('tz-rating-coverage-bar').style.width=coverage+'%';
 document.getElementById('tz-rating-coverage-note').textContent=available.length+' critère(s) mesuré(s) sur 8. Root Basket exige un snapshot confirmé par au moins deux fournisseurs. Réalisations agrège les publications uniques sur 90 jours ; les partenariats comptent double, sans prouver qu’un contrat est exécuté.';
 renderRows();document.getElementById('tz-rating-radar').innerHTML=radar(items);
 if(score!==null){try{const key=historyKey(id),hist=JSON.parse(localStorage.getItem(key)||'[]'),last=hist[hist.length-1];if(!last||Date.now()-last.at>6*3600000){hist.push({at:Date.now(),score,coverage});localStorage.setItem(key,JSON.stringify(hist.slice(-90)))}}catch(e){}renderHistory(id)}
}
nav.addEventListener('click',e=>{if(e.target.closest('[data-tab="notation"]'))load()});
const obs=new MutationObserver(()=>{if(modal?.classList.contains('open')&&panel.classList.contains('active'))load()});obs.observe(modal,{attributes:true,attributeFilter:['class']});
})();
