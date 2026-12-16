(()=>{
 const modal=document.getElementById("modal");
 if(!modal)return;
 const cache=new Map(),inflight=new Map();
 let activeNetuid=null,activePeriod=30,requestSeq=0;
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const fmt=(n,d=2)=>Number(n||0).toLocaleString("fr-FR",{maximumFractionDigits:d});
 const dateKey=d=>{const x=new Date(d);return x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0")};
 function host(){return document.getElementById("tz-detail-panel-overview")}
 function ensurePanel(){
  const panel=host();if(!panel)return null;
  let section=document.getElementById("tz-owner-overview");
  if(!section){section=document.createElement("section");section.id="tz-owner-overview";section.className="tz-owner-overview";section.innerHTML='<div class="tz-owner-overview-head"><div><div class="eyebrow">ACTIVITÉ ON-CHAIN DU PROPRIÉTAIRE</div><h3>Achats et ventes Owner</h3><p>Opérations du propriétaire protocolaire identifiées sur la blockchain.</p></div><div class="tz-owner-overview-period" role="group" aria-label="Période"><button type="button" data-days="7">7 j</button><button type="button" data-days="30" class="active">30 j</button><button type="button" data-days="90">90 j</button></div></div><div class="tz-owner-overview-kpis"><article><span>Achats / mises en jeu</span><strong class="buy" data-owner-buy>—</strong><small data-owner-buy-count>—</small></article><article><span>Ventes / retraits</span><strong class="sell" data-owner-sell>—</strong><small data-owner-sell-count>—</small></article><article><span>Solde net</span><strong data-owner-net>—</strong><small>Achats moins ventes · hors transferts</small></article></div><div class="tz-owner-overview-chart"><canvas id="tz-owner-overview-canvas" role="img" aria-label="Achats et ventes du propriétaire par jour"></canvas></div><div class="tz-owner-overview-legend"><span><i class="buy"></i> Achats / stakes</span><span><i class="sell"></i> Ventes / unstakes</span></div><div class="tz-owner-overview-note" id="tz-owner-overview-note">Chargement des opérations Owner…</div></section>';panel.appendChild(section);
   section.querySelectorAll("button[data-days]").forEach(b=>b.addEventListener("click",()=>{activePeriod=Number(b.dataset.days);section.querySelectorAll("button[data-days]").forEach(x=>x.classList.toggle("active",x===b));load(activeNetuid,true)}));
  }
  return section;
 }
 function current(id,seq){return Number(window.__tzSelectedSubnet)===id&&Number(requestSeq)===seq&&modal.classList.contains("open")}
 async function fetchEvents(id,days,seq){
  const key=id+"|"+days,hit=cache.get(key);if(hit&&Date.now()-hit.at<10*60*1000)return hit;
  if(inflight.has(key))return inflight.get(key);
  const task=(async()=>{
   const end=new Date(),start=new Date(end.getTime()-days*86400000),url=new URL("/api/owner-events",location.origin);
   url.searchParams.set("netuid",String(id));url.searchParams.set("limit","100");url.searchParams.set("start",start.toISOString());url.searchParams.set("end",end.toISOString());
   let cursor=null,page=0,all=[],owner=null,coverage="",status="",hasMore=false;
   do{
    if(!current(id,seq))return null;
    const u=new URL(url);if(cursor)u.searchParams.set("cursor",cursor);
    const r=await fetch(u.toString(),{headers:{Accept:"application/json"},signal:AbortSignal.timeout(18000)});
    const body=await r.json().catch(()=>({}));
    if(!r.ok)throw Error(body.message||body.error||"Source Owner indisponible");
    if(body.status==="owner_not_captured"||!body.owner)return {rows:[],owner:null,status:"Owner protocolaire non identifié pour ce subnet."};
    if(owner&&owner!==body.owner)throw Error("Identité Owner incohérente pendant la pagination");
    owner=body.owner;status=body.status||status;coverage=body.coverageFrom||coverage;
    if(!["measured","collecting"].includes(body.status)||!Array.isArray(body.events))throw Error(body.message||"Historique Owner non mesuré");
    all.push(...body.events);cursor=body.nextCursor||null;hasMore=!!body.hasMore;page++;
   }while(cursor&&page<3&&current(id,seq));
   const seen=new Set(),rows=[];
   for(const e of all){
    const action=String(e.action||e.category||"").toLowerCase();
    const direction=action==="buy"||action==="stake"?"buy":action==="sell"||action==="unstake"?"sell":"";
    if(!direction)continue;
    const rawTime=e.timestamp;let time;if(typeof rawTime==="number"||/^\\d+$/.test(String(rawTime??""))){let stamp=Number(rawTime);if(stamp<1e12)stamp*=1000;time=new Date(stamp)}else time=new Date(rawTime);if(!Number.isFinite(time.getTime()))continue;
    const amount=e.tao_amount_rao==null?null:Number(e.tao_amount_rao)/1e9;
    if(!Number.isFinite(amount))continue;
    const idKey=String(e.event_id||[e.block_number,e.extrinsic_index,e.event_index].join(":"));
    if(seen.has(idKey))continue;seen.add(idKey);
    rows.push({direction,time:time.toISOString(),amount,block:e.block_number});
   }
   rows.sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
   const result={at:Date.now(),rows,owner,status,coverage,truncated:!!cursor||hasMore};
   cache.set(key,result);
   try{localStorage.setItem("taozoom:owner-overview:v1:"+key,JSON.stringify(result))}catch(_){}
   return result;
  })().finally(()=>inflight.delete(key));
  inflight.set(key,task);return task;
 }
 function readLocal(id,days){try{const x=JSON.parse(localStorage.getItem("taozoom:owner-overview:v1:"+id+"|"+days)||"null");if(x&&Array.isArray(x.rows)&&Date.now()-Number(x.at||0)<10*60*1000){cache.set(id+"|"+days,x);return x}}catch(_){}return null}
 function draw(rows,days){
  const canvas=document.getElementById("tz-owner-overview-canvas");if(!canvas)return;
  const rect=canvas.getBoundingClientRect(),w=Math.max(300,Math.floor(rect.width)),h=230,dpr=Math.max(1,devicePixelRatio||1);
  canvas.width=w*dpr;canvas.height=h*dpr;canvas.style.height=h+"px";
  const c=canvas.getContext("2d");c.scale(dpr,dpr);c.clearRect(0,0,w,h);
  const pad={l:42,r:12,t:12,b:34},pw=w-pad.l-pad.r,ph=h-pad.t-pad.b;
  const buckets=new Map();for(let i=days-1;i>=0;i--){const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-i);buckets.set(dateKey(d),{buy:0,sell:0,date:d})}
  rows.forEach(e=>{const k=dateKey(e.time),b=buckets.get(k);if(b)b[e.direction]+=e.amount});
  const data=[...buckets.values()],max=Math.max(1,...data.flatMap(x=>[x.buy,x.sell]))*1.15;
  c.font="10px system-ui";c.textAlign="right";c.textBaseline="middle";
  for(let i=0;i<=4;i++){const y=pad.t+ph*i/4;c.strokeStyle="rgba(145,162,185,.18)";c.beginPath();c.moveTo(pad.l,y);c.lineTo(w-pad.r,y);c.stroke();c.fillStyle="#91a2b9";c.fillText(fmt(max*(1-i/4),1),pad.l-7,y)}
  const step=pw/data.length,bw=Math.max(1,Math.min(8,step*.3));
  data.forEach((b,i)=>{const x=pad.l+i*step+step/2,bh=b.buy/max*ph,sh=b.sell/max*ph;c.fillStyle="#25c98b";c.fillRect(x-bw-1,pad.t+ph-bh,bw,bh);c.fillStyle="#ed526b";c.fillRect(x+1,pad.t+ph-sh,bw,sh);});
  c.fillStyle="#91a2b9";c.textAlign="center";c.textBaseline="top";
  const stride=days<=7?1:days<=30?5:15;
  data.forEach((b,i)=>{if(i%stride===0||i===data.length-1)c.fillText(String(b.date.getDate()).padStart(2,"0")+"/"+String(b.date.getMonth()+1).padStart(2,"0"),pad.l+i*step+step/2,h-pad.b+9)});
 }
 function paint(result,id,days){
  const section=ensurePanel();if(!section)return;
  const rows=result?.rows||[],buys=rows.filter(x=>x.direction==="buy"),sells=rows.filter(x=>x.direction==="sell");
  const sum=a=>a.reduce((n,x)=>n+x.amount,0),buy=sum(buys),sell=sum(sells),net=buy-sell;
  section.querySelector("[data-owner-buy]").textContent=fmt(buy)+" τ";section.querySelector("[data-owner-buy-count]").textContent=buys.length+" opération(s)";
  section.querySelector("[data-owner-sell]").textContent=fmt(sell)+" τ";section.querySelector("[data-owner-sell-count]").textContent=sells.length+" opération(s)";
  const netEl=section.querySelector("[data-owner-net]");netEl.textContent=(net>0?"+":"")+fmt(net)+" τ";netEl.className=net>=0?"buy":"sell";
  draw(rows,days);
  const note=section.querySelector("#tz-owner-overview-note");
  note.textContent=result?.status==="owner_not_captured"?"Owner protocolaire non identifié. Aucun autre détenteur n'est utilisé à sa place.":!result?.owner?"Owner protocolaire non identifié pour ce subnet.":(result.truncated?"Historique partiel (limite de pagination atteinte). ":"")+"Achats/stakes et ventes/unstakes identifiés on-chain. Ils ne représentent pas automatiquement des swaps sur le pool ni une mesure de leur impact sur le prix."+(result.coverage?" Couverture depuis "+new Date(result.coverage).toLocaleDateString("fr-FR")+".":"");
 }
 async function load(id,force=false){
  if(!Number.isInteger(id)||id<1)return;
  activeNetuid=id;const section=ensurePanel();if(!section)return;
  const seq=++requestSeq,days=activePeriod;
  section.querySelector("#tz-owner-overview-note").textContent="Chargement des opérations Owner pour SN"+id+"…";
  const local=readLocal(id,days);if(local&&!force)paint(local,id,days);
  try{const result=await fetchEvents(id,days,seq);if(result&&current(id,seq))paint(result,id,days)}
  catch(e){if(current(id,seq))section.querySelector("#tz-owner-overview-note").textContent="Flux Owner indisponible : "+(e.message||"erreur source")+". Les autres données du subnet restent accessibles."}
 }
 function detect(){
  if(!modal.classList.contains("open"))return;
  const id=Number(window.__tzSelectedSubnet);if(!Number.isInteger(id)||id<1||id===activeNetuid)return;
  activePeriod=30;const section=ensurePanel();if(section)section.querySelectorAll("button[data-days]").forEach(b=>b.classList.toggle("active",Number(b.dataset.days)===30));
  load(id);
 }
 const observer=new MutationObserver(detect);observer.observe(modal,{attributes:true,attributeFilter:["class"],childList:true,subtree:true});
 document.addEventListener("click",e=>{if(e.target.closest('#tz-detail-tabs [data-tab="overview"]')){const id=Number(window.__tzSelectedSubnet);if(Number.isInteger(id)&&id>0&&id!==activeNetuid)load(id)}});
 window.addEventListener("resize",()=>{const hit=cache.get(activeNetuid+"|"+activePeriod);if(hit&&modal.classList.contains("open"))draw(hit.rows,activePeriod)});
 setTimeout(detect,0);
})();