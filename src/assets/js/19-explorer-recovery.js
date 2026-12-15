/* TaoZoom Explorer recovery: restore complete table rows and health bubbles when primary renderer fails. */
(()=>{
 const $=id=>document.getElementById(id);
 const number=(v,d=4)=>{if(v===null||v===undefined||v==="")return "—";const n=Number(v);return Number.isFinite(n)?n.toLocaleString("fr-FR",{maximumFractionDigits:d}):"—"};
 const pct=v=>v===null||v===undefined||v===""?"—":number(v,2)+"%";
 const workStatus={4:"good",18:"good",23:"good",44:"good",66:"good",85:"good",92:"good",9:"warn",25:"warn",41:"warn",51:"warn",53:"warn",54:"warn",60:"warn",61:"warn",64:"warn",65:"warn",75:"warn",80:"warn",91:"warn",93:"warn",99:"warn",116:"warn",127:"warn"};
 const glyphs={github:"GH",x:"X",api:"API",owner:"OWN",lock:"LOCK",miners:"MIN",burn:"BURN",works:"TRAV"};
 const healthMap=new Map();
 function healthCell(id){
  const keys=["github","x","api","owner","lock","miners","burn","works"];
  return '<td><div class="health-icons">'+keys.map(key=>{
   const item=key==="works"?null:healthMap.get(id+"|"+key);
   const state=key==="works"?(workStatus[id]||"bad"):({green:"good",yellow:"warn",red:"bad",unknown:"unknown"}[item?.status]||"unknown");
   const detail=key==="works"?(state==="good"?"Réalisation documentée":state==="warn"?"Travaux ou progression à suivre":"Aucune réalisation suffisamment documentée"):(item?.value?.detail||"État non vérifié");
   const safe=String(detail).replace(/[&<>"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));
   const paths={github:'<path d="M12 .8a11.2 11.2 0 0 0-3.54 21.83c.56.1.76-.24.76-.54v-2.1c-3.1.67-3.76-1.32-3.76-1.32-.5-1.28-1.23-1.62-1.23-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15 1 .1.75 2.01 3.2 1.53.1-.72.39-1.21.7-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.21 1.15-2.99-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.08 1.14a10.7 10.7 0 0 1 5.61 0c2.14-1.44 3.08-1.14 3.08-1.14.61 1.54.23 2.68.11 2.96.72.78 1.15 1.77 1.15 2.99 0 4.29-2.61 5.23-5.1 5.51.4.35.75 1.03.75 2.08v3.08c0 .3.2.65.77.54A11.2 11.2 0 0 0 12 .8Z"/>',x:'<path d="M18.9 2H22l-6.78 7.75L23.2 22h-6.25l-4.9-7.4L5.57 22H2.44l7.25-8.28L1.8 2h6.4l4.43 6.76L18.9 2Zm-1.1 18h1.73L7.27 3.9H5.4L17.8 20Z"/>',api:'<path d="m8 5-7 7 7 7 1.8-1.8L4.6 12l5.2-5.2L8 5Zm8 0-1.8 1.8 5.2 5.2-5.2 5.2L16 19l7-7-7-7Z"/>',owner:'<path d="M12 12a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4Zm0 2c-4.5 0-8 2.3-8 5.2V21h16v-1.8c0-2.9-3.5-5.2-8-5.2Z"/>',lock:'<path d="M6 10V7a6 6 0 0 1 12 0v3h1.5A1.5 1.5 0 0 1 21 11.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 20.5v-9A1.5 1.5 0 0 1 4.5 10H6Zm2 0h8V7a4 4 0 0 0-8 0v3Z"/>',miners:'<path d="m3 5 18 5-1 3L2 8l1-3Zm5 5 2 1-4 9-2-1 4-9Z"/>',burn:'<path d="M13.2 2.2c.5 3.4-1.3 4.8-2.8 6.5-1.4 1.6-2.3 3-2.3 5.2a4 4 0 0 0 8 0c0-1.3-.5-2.4-1.5-3.5.1 2-1 2.9-2 3.3.8-3.6-.4-7.7-3.1-11.5Z"/>',works:'<path d="m22.7 19.3-9.1-9.1a6 6 0 0 1-7.8-7.8l3.5 3.5 2.8-2.8-3.5-3.5a6 6 0 0 1 7.8 7.8l9.1 9.1a2 2 0 0 1-2.8 2.8Z"/>'};const svg='<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor">'+(paths[key]||paths.api)+'</g></svg>';return '<span class="health-dot '+state+'" data-health="'+id+'-'+key+'" data-status="'+state+'" title="'+key.toUpperCase()+': '+safe+'">'+svg+'</span>';
  }).join("")+'</div></td>';
 }
 async function recover(){
  const body=$("rows"),count=$("count");
  if(!body||body.querySelectorAll("tr[data-id]").length>0)return;
  try{
   const [response,healthResponse]=await Promise.all([
    fetch("/api/data?path="+encodeURIComponent("/subnets/latest"),{headers:{accept:"application/json"},cache:"no-store"}),
    fetch("/api/health",{headers:{accept:"application/json"},cache:"no-store"})
   ]);
   if(!response.ok)throw Error("HTTP "+response.status);
   const payload=await response.json();
   if(healthResponse.ok){const outer=await healthResponse.json();const health=outer.text?JSON.parse(outer.text):outer;(health.data||[]).forEach(item=>healthMap.set(Number(item.netuid)+"|"+item.indicator,item));}
   let rows=[];
   if(Array.isArray(payload))rows=payload;
   else if(payload&&payload._embedded)rows=Object.values(payload._embedded).find(Array.isArray)||[];
   else if(Array.isArray(payload?.data))rows=payload.data;
   rows=rows.filter(x=>Number.isInteger(Number(x.netuid))&&Number(x.netuid)>0).sort((a,b)=>Number(a.netuid)-Number(b.netuid));
   if(!rows.length)throw Error("Aucun subnet reçu");
   // Reconstituer aussi l'état métier utilisé par openDetail(); le tableau de secours seul ne suffit pas.
   if(typeof normSub==="function"){
    const recovered=rows.map(normSub).filter(x=>Number.isInteger(x.netuid)&&x.netuid>0);
    if(recovered.length)all=recovered;
   }
   body.innerHTML=rows.map(x=>{
    const id=Number(x.netuid),name=String(x.name||x.subnet_name||("Subnet "+id)),symbol=String(x.token_symbol||x.symbol||"α");
    const vol=x.volume_24h_tao!==undefined&&x.volume_24h_tao!==null?Number(x.volume_24h_tao):(x.buy_volume_24h_tao!==undefined&&x.sell_volume_24h_tao!==undefined?Number(x.buy_volume_24h_tao||0)+Number(x.sell_volume_24h_tao||0):null);
    const buy=x.buy_volume_24h_tao??null,sell=x.sell_volume_24h_tao??null,net=buy!==null&&sell!==null?Number(buy)-Number(sell):null;
    const cell=(v,cls="")=>'<td class="'+cls+'">'+v+'</td>';
    const safeName=name.replace(/[&<>"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));
    return '<tr data-id="'+id+'">'+
      '<td><div class="subnet-identity"><span class="subnet-mark-fallback">'+id+'</span><span class="subnet-identity-copy"><span class="name">SN '+id+'</span><span class="ticker">'+safeName+' · '+symbol+'</span></span></div></td>'+
      healthCell(id)+cell(number(x.price_tao,8))+cell(pct(x.price_change_percent_24h))+cell(pct(x.price_change_percent_1w))+cell(pct(x.price_change_percent_30d))+cell(number(vol,2))+cell(number(buy,2),"pos")+cell(number(sell,2),"neg")+cell(number(net,2),net>0?"pos":net<0?"neg":"")+cell("—")+cell("—")+cell("—")+cell("—")+cell(number(x.tao_in_tao,2))+"</tr>";
   }).join("");
   if(count)count.textContent=rows.length+" / "+rows.length+" subnets · bulles santé restaurées · affichage de secours";
   body.querySelectorAll("tr[data-id]").forEach(tr=>tr.addEventListener("click",()=>{if(typeof window.openDetail==="function")window.openDetail(Number(tr.dataset.id))}));
   const label=$("tz-live-label");if(label)label.textContent="TABLEAU DE SECOURS · DONNÉES API";
  }catch(error){if(count)count.textContent="Explorateur indisponible : "+String(error.message||error)}
 }
 window.addEventListener("load",()=>setTimeout(recover,5000),{once:true});
})();