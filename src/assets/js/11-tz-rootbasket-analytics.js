(()=>{
 const $=id=>document.getElementById(id);
 const body=$('tz-rb-rows'),status=$('tz-rb-status');
 if(!body||!status)return;
 const endpoint='/taoswap-api/',fmt=(n,d=2)=>Number.isFinite(n)?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const now=()=>Date.now(),windows={net1h:3600000,net24:86400000,net7d:604800000};
 let rows=[],sortBy='capital',lastLoaded=0,loading=false;
 const setText=(id,value)=>{const e=$(id);if(e)e.textContent=value};
 async function get(path){
  const r=await fetch(endpoint+path,{cache:'no-store'});
  if(!r.ok)throw Error('Taoswap '+r.status);
  return r.json();
 }
 async function allFunds(){
  let out=[],page=1,total=null,complete=true;
  for(;page<=10;page++){
   const data=await get('v1/beta-baskets/?page='+page+'&page_size=200&sort_by=nav_tao&sort_dir=desc');
   out.push(...(Array.isArray(data.results)?data.results:[]));
   total=Number(data.pagination?.total_count??total??out.length);
   if(!data.pagination?.has_next)break;
  }
  if(page>10|| (total!==null&&out.length<total))complete=false;
  return {funds:out,total,complete};
 }
 async function mapLimit(items,limit,fn){
  let index=0;
  const workers=Array.from({length:Math.min(limit,items.length)},async()=>{
   while(index<items.length){const i=index++;await fn(items[i],i)}
  });
  await Promise.all(workers);
 }
 function aggregate(events,netuid){
  const byWindow={net1h:{net:0,active:0,accum:0,distrib:0},net24:{net:0,active:0,accum:0,distrib:0},net7d:{net:0,active:0,accum:0,distrib:0}};
  const perFund=new Map();
  for(const ev of events){
   const t=Date.parse(ev.timestamp||'');
   if(!Number.isFinite(t))continue;
   const amount=Number(ev.tao_mid);
   if(!Number.isFinite(amount)||amount<=0)continue;
   let sign=0;
   if(Number(ev.destination_netuid)===netuid)sign=1;
   else if(Number(ev.origin_netuid)===netuid)sign=-1;
   if(!sign)continue;
   const delta=sign*amount,hotkey=ev.__hotkey;
   if(!perFund.has(hotkey))perFund.set(hotkey,[]);
   perFund.get(hotkey).push({t,delta});
   const age=now()-t;
   for(const [key,ms] of Object.entries(windows))if(age<=ms&&age>=0)byWindow[key].net+=delta;
  }
  for(const [key,ms] of Object.entries(windows)){
   let accum=0,distrib=0,active=0;
   for(const arr of perFund.values()){
    const net=arr.filter(x=>now()-x.t<=ms&&now()-x.t>=0).reduce((s,x)=>s+x.delta,0);
    if(arr.some(x=>now()-x.t<=ms&&now()-x.t>=0))active++;
    if(net>0)accum++;else if(net<0)distrib++;
   }
   byWindow[key].accum=accum;byWindow[key].distrib=distrib;byWindow[key].active=active;
  }
  return byWindow;
 }
 function render(){
  const sorted=[...rows].sort((a,b)=>{
   const av=sortBy==='capital'?a.capital: a.flows?.[sortBy]?.net;
   const bv=sortBy==='capital'?b.capital: b.flows?.[sortBy]?.net;
   return (Number.isFinite(bv)?bv:-Infinity)-(Number.isFinite(av)?av:-Infinity);
  });
  const total=rows.reduce((s,r)=>s+(Number.isFinite(r.capital)?r.capital:0),0);
  body.innerHTML=sorted.map((r,i)=>{
   const f=r.flows||{};
   const cell=k=>r.flowError?'—':(f[k]?.accum??0)+' / '+(f[k]?.active??0);
   const net=k=>r.flowError?'—':(Number.isFinite(f[k]?.net)?(f[k].net>0?'+':'')+fmt(f[k].net,3)+' τ':'—');
   return '<tr><td>'+(i+1)+'</td><td><b>SN'+r.netuid+'</b><div class="small">'+esc(r.name||'Subnet')+'</div></td><td>'+(Number.isFinite(r.capital)?fmt(r.capital,2)+' τ':'—')+'</td><td>'+fmt(r.funds,0)+'</td><td>'+(Number.isFinite(r.share)?fmt(r.share,2)+' %':'—')+'</td><td>'+cell('net1h')+'</td><td>'+net('net1h')+'</td><td>'+cell('net24')+'</td><td>'+net('net24')+'</td><td>'+cell('net7d')+'</td><td>'+net('net7d')+'</td></tr>';
  }).join('')||'<tr><td colspan="11">Aucune position Beta disponible dans la réponse de Taoswap.</td></tr>';
  const totalFunds=rows.reduce((m,r)=>Math.max(m,r.funds||0),0);
  setText('tz-rb-subnets',fmt(rows.length,0));
  setText('tz-rb-capital',fmt(total,2)+' τ');
 }
 async function load(force=false){
  if(loading||(!force&&now()-lastLoaded<300000))return;
  loading=true;
  status.textContent='Lecture des véritables fonds Beta et de leurs positions…';
  body.innerHTML='<tr><td colspan="11">Chargement des fonds Root Beta…</td></tr>';
  for(const id of ['tz-rb-refresh','tz-rb-sort'])if($(id))$(id).disabled=true;
  try{
   const [subnets,fundPage]=await Promise.all([get('v1/beta-baskets/subnets/'),allFunds()]);
   const funds=fundPage.funds,totalFunds=fundPage.total??funds.length;
   const active=funds.filter(f=>Number(f.swaps_7d)>0);
   const maxActive=240,selected=active.slice(0,maxActive);
   let failed=0,partial=!fundPage.complete||active.length>maxActive;
   const events=[];
   status.textContent='Positions reçues. Analyse des rééquilibrages de '+selected.length+' fonds actifs…';
   await mapLimit(selected,3,async fund=>{
    try{
     let after='',pages=0;
     do{
      const suffix=after?'&after='+encodeURIComponent(after):'';
      const data=await get('v1/beta-baskets/'+encodeURIComponent(fund.hotkey)+'/swaps/?page=1&page_size=200'+suffix);
      for(const ev of (data.results||[]))events.push({...ev,__hotkey:fund.hotkey});
      after=data.pagination?.next_cursor||'';
      pages++;
      if(pages>=3&&data.pagination?.has_next){partial=true;break;}
     }while(after);
    }catch(e){failed++;}
   });
   const subRows=Array.isArray(subnets.results)?subnets.results:[];
   const meta=subnets.meta||{};
   rows=subRows.filter(x=>Number(x.netuid)>0).map(x=>{
    const f=aggregate(events,Number(x.netuid));
    return {netuid:Number(x.netuid),name:x.subnet_name||x.symbol||'',capital:x.realizable_tao==null?NaN:Number(x.realizable_tao),funds:x.funds==null?0:Number(x.funds),share:x.nav_pct==null?NaN:Number(x.nav_pct),flows:f,flowError:failed>0};
   });
   setText('tz-rb-validators',fmt(totalFunds,0));
   setText('tz-rb-updated',new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',second:'2-digit'}));
   setText('tz-updated','Taoswap · bloc '+(meta.as_of_block??'—'));
   const totalNav=meta.total_nav_tao==null?NaN:Number(meta.total_nav_tao);
   if(Number.isFinite(totalNav))setText('tz-rb-capital',fmt(totalNav,2)+' τ');
   const missing=failed>0||partial;
   status.textContent='Source : Taoswap Beta Baskets · '+funds.length+'/'+totalFunds+' fonds chargés · '+selected.length+'/'+active.length+' fonds avec rééquilibrages interrogés · '+events.length+' mouvements lus'+(missing?' · couverture partielle : certains flux peuvent manquer.':' · couverture complète sur les fonds retournés.');
   render();
   lastLoaded=now();
  }catch(e){
   status.textContent='Impossible de charger les fonds Beta Taoswap : '+e.message+'. Les chiffres ne sont pas remplacés par des zéros.';
   body.innerHTML='<tr><td colspan="11">Données indisponibles. Réessayez plus tard.</td></tr>';
   setText('tz-rb-validators','—');setText('tz-rb-subnets','—');setText('tz-rb-capital','—');setText('tz-rb-updated','—');
  }finally{
   loading=false;
   for(const id of ['tz-rb-refresh','tz-rb-sort'])if($(id))$(id).disabled=false;
  }
 }
 const sort=$('tz-rb-sort'),refresh=$('tz-rb-refresh');
 if(sort)sort.addEventListener('change',()=>{sortBy=sort.value;render()});
 if(refresh)refresh.addEventListener('click',()=>load(true));
 const tab=$('tz-root-tab');
 if(tab)tab.addEventListener('click',()=>load());
 if(tab&&tab.classList.contains('active'))load();
 window.tzLoadRootBasketAnalytics=load;
})();