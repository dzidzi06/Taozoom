(()=>{const $=x=>document.getElementById(x),api='/api/data?path=',fmt=(n,d=1)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—',short=s=>s?String(s).slice(0,7)+'…'+String(s).slice(-5):'—',esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let rows=[],lim=10,selected=null,cache=new Map();const get=async p=>{let r=await fetch(api+encodeURIComponent(p),{cache:'no-store'});if(!r.ok)throw Error('API '+r.status);return r.json()};
function tab(which){$('tz-overview-view').style.display=which==='overview'?'':'none';$('tz-root').style.display=which==='root'?'block':'none';$('tz-metrics').style.display=which==='metrics'?'block':'none';$('tz-overview').classList.toggle('active',which==='overview');$('tz-root-tab').classList.toggle('active',which==='root');$('tz-metrics-tab').classList.toggle('active',which==='metrics');if(which==='root'&&!rows.length)load();if(which==='metrics')window.tzLoadTaoswapMetrics?.()}
window.tzSetMainTab=tab;$('tz-overview').onclick=()=>tab('overview');$('tz-root-tab').onclick=()=>tab('root');$('tz-metrics-tab').onclick=()=>tab('metrics');
function render(){let q=$('tz-search').value.toLowerCase(),a=rows.filter(v=>(v.name||'').toLowerCase().includes(q)||(v.hotkey||'').toLowerCase().includes(q)).slice(0,lim);$('tz-validators').innerHTML=a.map(v=>'<tr data-hk="'+esc(v.hotkey)+'" class="'+(selected===v.hotkey?'sel':'')+'"><td>'+v.rank+'</td><td><b>'+esc(v.name||short(v.hotkey))+'</b><div class="tz-muted">'+esc(short(v.hotkey))+'</div></td><td>'+fmt(v.tao,2)+' τ</td><td>'+fmt(v.share,2)+' %</td><td>'+fmt(v.nominator_count??v.nominators,0)+'</td></tr>').join('')||'<tr><td colspan="5">Aucun résultat</td></tr>';document.querySelectorAll('#tz-validators tr[data-hk]').forEach(x=>x.onclick=()=>select(x.dataset.hk))}
async function load(){
 $('tz-status').textContent='Récupération du classement et des mouvements Root…';
 const [vr,tr]=await Promise.allSettled([get('subnets/0/validators/latest'),get('bittensor/subnets/0/trades?limit=100')]);
 if(vr.status==='rejected'){
  $('tz-status').textContent='Classement Root indisponible : '+vr.reason.message+'. Les autres sections restent accessibles.';
  return;
 }
 const v=vr.value;
 rows=(v._embedded?.validators||[]).map(x=>({...x,tao:Number(x.total_hotkey_alpha??x.stake_alpha??0)/1e9})).sort((a,b)=>b.tao-a.tao);
 let total=rows.reduce((s,x)=>s+x.tao,0);
 rows.forEach((x,i)=>{x.rank=i+1;x.share=total?x.tao/total*100:0});
 $('tz-total').textContent=fmt(total,0)+' τ';
 $('tz-count').textContent=fmt(rows.length,0);
 $('tz-updated').textContent='Bloc '+(v.block_number||v.as_of_block||'—');
 render();
 if(tr.status==='rejected'){
  $('tz-buy').textContent='—';$('tz-sell').textContent='—';
  $('tz-trades').innerHTML='<tr><td colspan="6">Historique des mouvements temporairement indisponible</td></tr>';
  $('tz-status').textContent='Classement chargé · '+rows.length+' validateurs. Mouvements indisponibles : '+tr.reason.message;
  return;
 }
 const t=tr.value,trades=t._embedded?.trades||t.data||[];
 const recent=trades.filter(x=>Date.now()-Date.parse(x.timestamp||x.time)<86400000);
 let buy=0,sell=0;
 recent.forEach(x=>{let a=(x.action||x.side||'').toLowerCase(),n=Number(x.value_tao??(x.tao_rao?Number(x.tao_rao)/1e9:0));if(['buy','stake'].includes(a))buy+=n;if(['sell','unstake'].includes(a))sell+=n});
 $('tz-buy').textContent=fmt(buy,1)+' τ';$('tz-sell').textContent=fmt(sell,1)+' τ';
 $('tz-trades').innerHTML=trades.slice(0,50).map(x=>'<tr><td>'+esc(x.timestamp||x.time?new Date(x.timestamp||x.time).toLocaleString('fr-FR'):'—')+'</td><td>'+esc(x.action||x.side||'—')+'</td><td>'+fmt(x.value_tao??(x.tao_rao?Number(x.tao_rao)/1e9:NaN),4)+' τ</td><td>'+esc(short(x.wallet||x.coldkey||x.signer))+'</td><td>'+esc(short(x.validator||x.hotkey))+'</td><td>'+fmt(x.block_number||x.height,0)+'</td></tr>').join('')||'<tr><td colspan="6">Aucun mouvement</td></tr>';
 $('tz-status').textContent='Données chargées · '+rows.length+' validateurs · '+trades.length+' événements Root.';
}
async function select(hk){selected=hk;render();let v=rows.find(x=>x.hotkey===hk);$('tz-detail-title').textContent='Basket · '+(v?.name||short(hk));$('tz-detail-note').textContent='Recherche des positions des fonds sur les 131 subnets…';$('tz-positions').innerHTML='';if(cache.has(hk)){draw(cache.get(hk));return}try{let d=await get('bittensor-ai/subnets'),ids=(d.data||[]).map(x=>Number(x.netuid)).filter(n=>n>0&&n<=131),names=new Map((d.data||[]).map(x=>[Number(x.netuid),x.name||x.symbol||'SN'+x.netuid])),i=0,found=[],failed=0,seen=0;async function worker(){while(i<ids.length){let n=ids[i++];try{let p=await get('bittensor-ai/subnets/'+n+'/funds'),funds=p.data||[],x=funds.find(y=>y.hotkey===hk);if(x){let value=Number(x.realizable_tao_rao);found.push({n,name:names.get(n)||'SN'+n,tao:Number.isFinite(value)?value/1e9:null,anchor:x.anchor_height||p.meta?.at?.height||null})}seen++}catch(e){failed++}}}await Promise.all(Array.from({length:3},worker));found.sort((a,b)=>(b.tao??-1)-(a.tao??-1));let data={found,failed,requested:ids.length,seen};cache.set(hk,data);draw(data)}catch(e){$('tz-detail-note').textContent='Erreur de calcul : '+e.message}}
function draw(d){let total=d.found.reduce((s,x)=>s+(x.tao||0),0),a=d.found.filter(x=>x.tao!=null).slice(0,20),max=Math.max(1,...a.map(x=>x.tao));$('tz-detail-note').textContent=a.length+' positions identifiées · exposition spot estimée '+fmt(total,1)+' τ · '+d.seen+'/'+d.requested+' subnets vérifiés · '+d.failed+' erreurs API.';$('tz-positions').innerHTML=a.map(x=>'<div class="tz-bar"><span>SN'+x.n+'</span><div class="tz-track"><div class="tz-fill" style="width:'+Math.max(1,x.tao/max*100)+'%"></div></div><b>'+fmt(x.tao,1)+' τ</b></div>').join('')||'<span class="tz-muted">Aucune position exploitable.</span>'}
document.querySelectorAll('[data-lim]').forEach(b=>b.onclick=()=>{lim=+b.dataset.lim;document.querySelectorAll('[data-lim]').forEach(x=>x.classList.toggle('active',x===b));render()});$('tz-search').oninput=render;
})();