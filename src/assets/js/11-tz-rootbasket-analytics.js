(()=>{
 const $=id=>document.getElementById(id);
 const body=$('tz-rb-rows'),status=$('tz-rb-status');
 if(!body||!status)return;
 const endpoint='/api/data?path=taoswap/',windows={net1h:3600000,net24:86400000,net7d:604800000};
 const fmt=(n,d=2)=>Number.isFinite(Number(n))?Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d}):'—';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const now=()=>Date.now();let rows=[],sortBy='capital',lastLoaded=0,loading=false,flowState='pending';
 async function get(path){
  const r=await fetch(endpoint+encodeURIComponent(path),{headers:{Accept:'application/json'},cache:'no-store'});
  if(!r.ok){let detail='';try{const j=await r.json();detail=j.message||j.detail||j.code||''}catch{}throw Error('HTTP '+r.status+(detail?' · '+detail:''));}
  const j=await r.json();if(j&&j.error)throw Error(j.message||j.code||'Réponse API en erreur');return j;
 }
 function setText(id,value){const e=$(id);if(e)e.textContent=value}
 function flowCell(f,key,kind){
  if(flowState!=='ready')return '—';
  const x=f?.[key];if(!x)return '—';
  if(kind==='count')return x.accum+' / '+x.active;
  return (x.net>0?'+':'')+fmt(x.net,3)+' τ';
 }
 function render(){
  const sorted=[...rows].sort((a,b)=>{
   const av=sortBy==='capital'?a.capital:a.flows?.[sortBy]?.net;
   const bv=sortBy==='capital'?b.capital:b.flows?.[sortBy]?.net;
   return (Number.isFinite(Number(bv))?Number(bv):-Infinity)-(Number.isFinite(Number(av))?Number(av):-Infinity);
  });
  body.innerHTML=sorted.map((r,i)=>{
   const f=r.flows||{};
   return '<tr><td>'+(i+1)+'</td><td><b>SN'+r.netuid+'</b><div class="small">'+esc(r.name||'Subnet')+'</div></td><td>'+(r.capital==null?'—':fmt(r.capital,2)+' τ')+'</td><td>'+(r.funds==null?'—':fmt(r.funds,0))+'</td><td>'+(r.share==null?'—':fmt(r.share,2)+' %')+'</td><td>'+flowCell(f,'net1h','count')+'</td><td>'+flowCell(f,'net1h','net')+'</td><td>'+flowCell(f,'net24','count')+'</td><td>'+flowCell(f,'net24','net')+'</td><td>'+flowCell(f,'net7d','count')+'</td><td>'+flowCell(f,'net7d','net')+'</td></tr>';
  }).join('')||'<tr><td colspan="11">L’API Taoswap n’a retourné aucune position de subnet.</td></tr>';
 }
 async function allFunds(){
  let out=[],page=1,total=null,complete=true;
  for(;page<=10;page++){
   const d=await get('v1/beta-baskets/?page='+page+'&page_size=200&sort_by=nav_tao&sort_dir=desc');
   if(!Array.isArray(d.results))throw Error('Format inattendu pour la liste des fonds Beta');
   out.push(...d.results);total=Number(d.pagination?.total_count??total??out.length);
   if(!d.pagination?.has_next)break;
  }
  if(page>10||(total!==null&&out.length<total))complete=false;
  return {funds:out,total,complete};
 }
 async function mapLimit(items,limit,fn){
  let index=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
   while(index<items.length){const i=index++;await fn(items[i],i)}
  }));
 }
 function summarize(events,netuid){
  const out={};for(const [key,ms] of Object.entries(windows)){
   const perFund=new Map();let net=0;
   for(const e of events){
    const t=Date.parse(e.timestamp||'');if(!Number.isFinite(t))continue;
    const age=now()-t;if(age<0||age>ms)continue;
    const amount=Number(e.tao_mid);if(!Number.isFinite(amount)||amount<0)continue;
    let delta=0;if(Number(e.destination_netuid)===netuid)delta=amount;else if(Number(e.origin_netuid)===netuid)delta=-amount;else continue;
    net+=delta;perFund.set(e.__hotkey,(perFund.get(e.__hotkey)||0)+delta);
   }
   const values=[...perFund.values()];
   out[key]={net,active:values.length,accum:values.filter(v=>v>0).length,distrib:values.filter(v=>v<0).length};
  }return out;
 }
 async function load(force=false){
  if(loading||(!force&&now()-lastLoaded<300000))return;
  loading=true;flowState='pending';
  status.textContent='Chargement prioritaire du capital par subnet…';
  body.innerHTML='<tr><td colspan="11">Lecture des positions Beta Taoswap…</td></tr>';
  for(const id of ['tz-rb-refresh','tz-rb-sort'])if($(id))$(id).disabled=true;
  try{
   // Phase 1: the allocation table depends only on the aggregate subnet endpoint.
   const d=await get('v1/beta-baskets/subnets/');
   if(!Array.isArray(d.results))throw Error('Format inattendu pour les positions agrégées');
   const meta=d.meta||{};
   rows=d.results.filter(x=>Number(x.netuid)>0).map(x=>({
    netuid:Number(x.netuid),name:x.subnet_name||x.symbol||'',
    capital:x.realizable_tao==null?null:Number(x.realizable_tao),
    funds:x.funds==null?null:Number(x.funds),
    share:x.nav_pct==null?null:Number(x.nav_pct),flows:null
   }));
   const totalNav=meta.total_nav_tao==null?null:Number(meta.total_nav_tao);
   setText('tz-rb-validators',meta.funds==null?'—':fmt(meta.funds,0));
   setText('tz-rb-subnets',fmt(rows.length,0));
   setText('tz-rb-capital',totalNav==null?'—':fmt(totalNav,2)+' τ');
   setText('tz-rb-updated',new Date().toLocaleTimeString('fr-FR'));
   setText('tz-updated','Taoswap · bloc '+(meta.as_of_block??'—'));
   render();
   status.textContent='Capital chargé : '+rows.length+' subnets · '+(meta.funds??'—')+' fonds Beta · '+(meta.as_of_block?'bloc '+meta.as_of_block:'bloc non communiqué')+'. Calcul des flux en cours…';
   // Phase 2: movement history is supplementary and must never block the capital display.
   let fundPage;
   try{fundPage=await allFunds()}catch(e){
    flowState='unavailable';render();status.textContent='Capital Root affiché. Flux indisponibles : liste des fonds Beta inaccessible ('+e.message+').';lastLoaded=now();return;
   }
   const active=fundPage.funds.filter(f=>Number(f.swaps_7d)>0&&f.hotkey);
   const selected=active.slice(0,240),events=[];let failed=0,partial=!fundPage.complete||active.length>selected.length;
   await mapLimit(selected,3,async fund=>{
    try{
     let cursor='',pages=0;
     do{
      const url='v1/beta-baskets/'+encodeURIComponent(fund.hotkey)+'/swaps/?page=1&page_size=200'+(cursor?'&after='+encodeURIComponent(cursor):'');
      const page=await get(url);if(!Array.isArray(page.results))throw Error('Format swaps invalide');
      for(const e of page.results)events.push({...e,__hotkey:fund.hotkey});
      cursor=page.pagination?.next_cursor||'';pages++;
      if(pages>=3&&page.pagination?.has_next){partial=true;break;}
     }while(cursor);
    }catch(e){failed++;}
   });
   for(const r of rows)r.flows=summarize(events,r.netuid);
   flowState=failed>0?'partial':'ready';render();
   status.textContent='Capital Taoswap chargé · '+fundPage.funds.length+'/'+(fundPage.total??fundPage.funds.length)+' fonds lus · '+selected.length+'/'+active.length+' fonds actifs analysés · '+events.length+' rééquilibrages lus'+(partial||failed?' · couverture des flux partielle ('+failed+' erreurs).':' · flux complets sur les fonds retournés.');
   lastLoaded=now();
  }catch(e){
   if(rows.length){status.textContent='Capital déjà chargé ; actualisation impossible : '+e.message;flowState='unavailable';render();}
   else{status.textContent='Impossible de lire la répartition Taoswap : '+e.message;body.innerHTML='<tr><td colspan="11">Erreur de chargement : '+esc(e.message)+'</td></tr>';setText('tz-rb-validators','—');setText('tz-rb-subnets','—');setText('tz-rb-capital','—');setText('tz-rb-updated','—');}
  }finally{
   loading=false;for(const id of ['tz-rb-refresh','tz-rb-sort'])if($(id))$(id).disabled=false;
  }
 }
 const sort=$('tz-rb-sort'),refresh=$('tz-rb-refresh'),tab=$('tz-root-tab');
 if(sort)sort.addEventListener('change',()=>{sortBy=sort.value;render()});
 if(refresh)refresh.addEventListener('click',()=>load(true));
 if(tab)tab.addEventListener('click',()=>load());
 if(tab&&tab.classList.contains('active'))load();
 window.tzLoadRootBasketAnalytics=load;
})();