/* TaoZoom Explorer recovery: keep the subnet table visible if the main app fails to initialize. */
(()=>{
 const $=id=>document.getElementById(id);
 const number=(v,d=4)=>{if(v===null||v===undefined||v==="")return "—";const n=Number(v);return Number.isFinite(n)?n.toLocaleString("fr-FR",{maximumFractionDigits:d}):"—"};
 const pct=v=>v===null||v===undefined||v===""?"—":number(v,2)+"%";
 async function recover(){
  const body=$("rows"),count=$("count");
  if(!body)return;
  const hasRows=body.querySelectorAll("tr[data-id]").length>0;
  if(hasRows)return;
  try{
   const response=await fetch("/api/data?path="+encodeURIComponent("/subnets/latest"),{headers:{accept:"application/json"},cache:"no-store"});
   if(!response.ok)throw Error("HTTP "+response.status);
   const payload=await response.json();
   let rows=[];
   if(Array.isArray(payload))rows=payload;
   else if(payload&&payload._embedded)rows=Object.values(payload._embedded).find(Array.isArray)||[];
   else if(Array.isArray(payload?.data))rows=payload.data;
   rows=rows.filter(x=>Number.isInteger(Number(x.netuid))&&Number(x.netuid)>0).sort((a,b)=>Number(a.netuid)-Number(b.netuid));
   if(!rows.length)throw Error("Aucun subnet reçu");
   body.innerHTML=rows.map(x=>{
    const id=Number(x.netuid),name=String(x.name||x.subnet_name||("Subnet "+id)),symbol=String(x.token_symbol||x.symbol||"α");
    const vol=x.volume_24h_tao!==undefined&&x.volume_24h_tao!==null?Number(x.volume_24h_tao):(x.buy_volume_24h_tao!==undefined&&x.sell_volume_24h_tao!==undefined?Number(x.buy_volume_24h_tao||0)+Number(x.sell_volume_24h_tao||0):null);
    const buy=x.buy_volume_24h_tao??null,sell=x.sell_volume_24h_tao??null;
    const net=buy!==null&&sell!==null?Number(buy)-Number(sell):null;
    const cell=(v,cls="")=>'<td class="'+cls+'">'+v+'</td>';
    return '<tr data-id="'+id+'">'+
      '<td><div class="subnet-identity"><span class="subnet-mark-fallback">'+id+'</span><span class="subnet-identity-copy"><span class="name">SN '+id+'</span><span class="ticker">'+name.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))+' · '+symbol+'</span></span></div></td>'+
      cell("—")+cell(number(x.price_tao,8))+cell(pct(x.price_change_percent_24h))+cell(pct(x.price_change_percent_1w))+cell(pct(x.price_change_percent_30d))+cell(number(vol,2))+cell(number(buy,2),"pos")+cell(number(sell,2),"neg")+cell(number(net,2),net>0?"pos":net<0?"neg":"")+cell("—")+cell("—")+cell("—")+cell("—")+cell(number(x.tao_in_tao,2))+"</tr>";
   }).join("");
   if(count)count.textContent=rows.length+" / "+rows.length+" subnets · affichage de secours";
   body.querySelectorAll("tr[data-id]").forEach(tr=>tr.addEventListener("click",()=>{if(typeof window.openDetail==="function")window.openDetail(Number(tr.dataset.id))}));
   const status=document.querySelector("header .status");
   if(status){const label=$("tz-live-label");if(label)label.textContent="TABLEAU DE SECOURS · DONNÉES API";status.style.color="#e7b45b"}
  }catch(error){if(count)count.textContent="Explorateur indisponible : "+String(error.message||error)}
 }
 window.addEventListener("load",()=>setTimeout(recover,9000),{once:true});
 setTimeout(recover,14000);
})();
