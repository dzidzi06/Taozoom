/* TaoZoom Explorer recovery.
   Reuse the main application's API/cache/state and renderer; never duplicate market requests or table markup. */
(()=>{
 const $=id=>document.getElementById(id);
 let running=false;
 async function recover(){
  const body=$("rows");
  if(!body||running)return;
  // The primary renderer is the source of truth. If its data already exists,
  // simply restore its complete 15-column table.
  if(typeof render==="function"&&Array.isArray(all)&&all.length){
   if(body.querySelectorAll("tr[data-id]").length===0)render();
   const scroll=body.closest(".scroll");
   if(scroll){scroll.style.overflowX="auto";scroll.style.overflowY="visible";scroll.style.webkitOverflowScrolling="touch";scroll.style.touchAction="pan-x pan-y";}
   return;
  }
  if(typeof get!=="function"||typeof embedded!=="function"||typeof normSub!=="function"||typeof render!=="function")return;
  running=true;
  const count=$("count");
  try{
   // Use the exact same API client as the rest of TaoZoom: browser memory,
   // persisted snapshots, shared Vercel cache, and chain fallback.
   const [subnetsResult,poolsResult,emissionsResult]=await Promise.allSettled([
    get("/subnets/latest"),
    get("/subnet-pools/latest"),
    get("/subnet-emissions/latest")
   ]);
   const unwrap=(result)=>result.status==="fulfilled"?result.value:null;
   const subnetRows=embedded(unwrap(subnetsResult));
   const poolRows=embedded(unwrap(poolsResult));
   const emissionRows=embedded(unwrap(emissionsResult));
   if(!Array.isArray(all)||!all.length){
    all=subnetRows.map(normSub).filter(x=>Number.isInteger(x.netuid)&&x.netuid>=1);
   }
   if(poolRows.length)pools=poolRows;
   if(emissionRows.length)emissions=emissionRows;
   if(!all.length)throw Error("Aucune donnée subnet disponible dans les caches existants");
   const byPool=new Map(pools.map(row=>[normPool(row),row]));
   all.forEach(subnet=>{
    const pool=byPool.get(subnet.netuid)||{};
    for(const [key,field] of [["change24","price_change_percent_24h"],["change7","price_change_percent_1w"],["change30","price_change_percent_30d"]]){
     const value=pool[field];
     if(value!==null&&value!==undefined&&Number.isFinite(Number(value)))subnet[key]=Number(value);
    }
   });
   if(typeof loadVolumes==="function")await loadVolumes();
   render();
   const scroll=body.closest(".scroll");
   if(scroll){scroll.style.overflowX="auto";scroll.style.overflowY="visible";scroll.style.webkitOverflowScrolling="touch";scroll.style.touchAction="pan-x pan-y";}
   if(count)count.textContent=all.length+" / "+all.length+" subnets · données centralisées restaurées";
  }catch(error){
   console.warn("Récupération Explorateur via API centrale impossible",error);
   if(count)count.textContent="Données de l’Explorateur en attente · "+String(error.message||error);
  }finally{running=false}
 }
 window.addEventListener("load",()=>setTimeout(recover,5000),{once:true});
})();