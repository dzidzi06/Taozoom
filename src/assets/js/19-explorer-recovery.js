/* Récupération autonome de l'Explorateur : ne dépend pas des variables lexicales de 01-app.js. */
(()=>{
 let running=false,lastAttempt=0,retries=0;
 const $=id=>document.getElementById(id);
 const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const num=value=>{const n=Number(value);return Number.isFinite(n)?n:null};
 const fmt=(value,d=4)=>{const n=num(value);return n===null?"—":n.toLocaleString("fr-FR",{maximumFractionDigits:d})};
 const price=row=>num(row.price_tao??row.alpha_price_tao??row.price);
 const change=row=>num(row.price_change_24h??row.change_24h??row.price_change_24h_percent??row.change_24h_percent);
 function icon(label,tip){return '<span class="health-dot unknown" style="display:inline-flex;align-items:center;justify-content:center;width:23px;height:23px;margin:2px;border-radius:50%;font-size:10px;font-weight:700;background:#102e49;border:1px solid #4f8dff;color:#d4e5ff" title="'+esc(tip)+'">'+label+'</span>'}
 function fallbackRows(items){
  const body=$("rows"),count=$("count");if(!body)return;
  const rows=items.filter(x=>Number(x.netuid)>=1&&Number(x.netuid)<=140).sort((a,b)=>Number(a.netuid)-Number(b.netuid));
  body.innerHTML=rows.map(row=>{
   const id=Number(row.netuid),p=price(row),c=change(row),vol=num(row.volume_24h_tao);
   const health='<div class="health-icons">'+icon("GH","GitHub · état chargé dans le panneau santé")+
    icon("𝕏","X · état chargé dans le panneau santé")+icon("API","API · état chargé dans le panneau santé")+
    icon("♛","Owner · état chargé dans le panneau santé")+icon("🔒","Conviction · état chargé dans le panneau santé")+
    icon("⛏","Mineurs · état chargé dans le panneau santé")+icon("◆","Burn · état chargé dans le panneau santé")+
    icon("⚒","Travaux · état chargé dans le panneau santé")+'</div>';
   return '<tr data-id="'+id+'" tabindex="0" role="button"><td><strong>SN '+id+'</strong><br><span class="muted">'+esc(row.name||row.symbol||"Subnet")+'</span></td><td>'+health+'</td><td>'+(p===null?"—":fmt(p,8)+" τ")+'</td><td class="'+(c===null?"muted":c>=0?"pos":"neg")+'">'+(c===null?"—":(c>0?"+":"")+fmt(c,2)+"%")+'</td><td>—</td><td>—</td><td>'+(vol===null?"—":fmt(vol,2)+" τ")+'</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>';
  }).join("")||'<tr><td colspan="15" class="muted">Aucun subnet reçu de l’API.</td></tr>';
  body.querySelectorAll("tr[data-id]").forEach(tr=>{
   const open=()=>window.tzOpenSubnetDetail?.(Number(tr.dataset.id));
   tr.addEventListener("click",open);tr.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open()}});
  });
  if(count)count.textContent=rows.length+" / "+rows.length+" subnets · mode de récupération";
  const sc=body.closest(".scroll");if(sc){sc.style.overflowX="auto";sc.style.webkitOverflowScrolling="touch"}
 }
 async function directRecovery(){
  const url="/api/data?"+new URLSearchParams({path:"/subnets/latest"}).toString();
  const response=await fetch(url,{headers:{accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error("API subnets HTTP "+response.status);
  const payload=await response.json();
  let items=Array.isArray(payload)?payload:[];
  if(!items.length&&payload?._embedded)for(const value of Object.values(payload._embedded)){if(Array.isArray(value)){items=value;break}}
  if(!items.length&&Array.isArray(payload?.data))items=payload.data;
  if(!items.length)throw Error("Réponse API reçue sans liste de subnets");
  fallbackRows(items);
  return items.length;
 }
 async function recover(force=false){
  const body=$("rows"),count=$("count");
  if(!body||running||(!force&&Date.now()-lastAttempt<5000))return;
  running=true;lastAttempt=Date.now();
  try{
   let status=window.tzGetExplorerStatus?.();
   if(force||!status||status.subnets===0||status.rows===0){
    if(typeof window.tzReloadExplorer==="function")await window.tzReloadExplorer();
   }
   status=window.tzGetExplorerStatus?.();
   if(status?.subnets>0&&status.rows===0&&typeof window.tzRenderExplorer==="function"){
    window.tzRenderExplorer();status=window.tzGetExplorerStatus?.();
   }
   if(status?.subnets>0&&status.rows>0){retries=0;return}
   const shown=await directRecovery();
   retries=0;
   if(count)count.textContent=shown+" subnets · affichage de secours actif";
  }catch(error){
   retries++;
   console.error("TaoZoom Explorer recovery",error);
   if(count)count.textContent="Explorateur indisponible · tentative "+retries+" · "+String(error?.message||error);
  }finally{running=false}
 }
 window.addEventListener("load",()=>setTimeout(()=>recover(true),2500),{once:true});
 window.addEventListener("online",()=>setTimeout(()=>recover(true),500));
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")setTimeout(()=>recover(),700)});
 window.tzRecoverExplorer=()=>recover(true);
 setTimeout(()=>recover(),8000);
})();