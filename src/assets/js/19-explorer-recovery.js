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
   return '<span class="health-dot '+state+'" data-health="'+id+'-'+key+'" data-status="'+state+'" title="'+key.toUpperCase()+': '+safe+'">'+glyphs[key]+'</span>';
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
 window.addEventListener("load",()=>setTimeout(recover,9000),{once:true});
 setTimeout(recover,14000);
})();