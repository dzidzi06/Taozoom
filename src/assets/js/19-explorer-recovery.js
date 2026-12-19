/* TaoZoom Explorer recovery.
   Reuses the primary loader and renderer; keeps subnet detail modules untouched. */
(()=>{
 const $=id=>document.getElementById(id);
 let running=false,lastAttempt=0;
 async function recover(force=false){
  const body=$("rows");
  if(!body||running||Date.now()-lastAttempt<3000)return;
  running=true;lastAttempt=Date.now();
  const count=$("count");
  const hasRows=()=>body.querySelectorAll("tr[data-id]").length>0;
  try{
   // Prefer the canonical application loader: it merges public API, local cache,
   // chain snapshot and TaoMarketCap fallback exactly as the other screens expect.
   if(typeof load==="function"&&(!Array.isArray(all)||!all.length||!hasRows()||force)){
    await load();
   }
   if(Array.isArray(all)&&all.length&&typeof render==="function"&&!hasRows()){
    render();
   }
   if(Array.isArray(all)&&all.length&&hasRows()){
    const scroll=body.closest(".scroll");
    if(scroll){scroll.style.overflowX="auto";scroll.style.overflowY="visible";scroll.style.webkitOverflowScrolling="touch";scroll.style.touchAction="pan-x pan-y";}
    if(count&&/Connexion|Source indisponible|Mise à jour|en attente/i.test(count.textContent||"")){
     count.textContent=all.length+" subnets chargés · sélectionnez un subnet pour ouvrir sa fiche";
    }
    return;
   }
   // Last independent recovery path uses the same API client and only fills
   // missing shared state; it does not duplicate table markup or detail panels.
   if(typeof get==="function"&&typeof embedded==="function"&&typeof normSub==="function"){
    const [s,p,e]=await Promise.allSettled([get("/subnets/latest"),get("/subnet-pools/latest"),get("/subnet-emissions/latest")]);
    const rows=s.status==="fulfilled"?embedded(s.value):[];
    if((!Array.isArray(all)||!all.length)&&rows.length)all=rows.map(normSub).filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1);
    if(p.status==="fulfilled"){const v=embedded(p.value);if(v.length)pools=v}
    if(e.status==="fulfilled"){const v=embedded(e.value);if(v.length)emissions=v}
    if(Array.isArray(all)&&all.length&&typeof render==="function")render();
    if(Array.isArray(all)&&all.length&&hasRows()&&count)count.textContent=all.length+" subnets chargés · données restaurées";
   }
  }catch(error){
   console.error("TaoZoom Explorer recovery failed",error);
   if(count)count.textContent="Explorateur indisponible · " + String(error?.message||error);
  }finally{running=false}
 }
 window.addEventListener("load",()=>setTimeout(()=>recover(true),1800),{once:true});
 window.addEventListener("online",()=>setTimeout(()=>recover(true),500));
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&!document.hidden)setTimeout(()=>recover(),700)});
 window.tzRecoverExplorer=()=>recover(true);
})();