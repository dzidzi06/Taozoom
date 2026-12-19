/* Recovery du tableau Explorateur via les points d’entrée publics du moteur principal. */
(()=>{
 let running=false,lastAttempt=0,retries=0;
 const $=id=>document.getElementById(id);
 async function recover(force=false){
  const body=$("rows"),count=$("count");
  if(!body||running||(!force&&Date.now()-lastAttempt<5000))return;
  running=true;lastAttempt=Date.now();
  try{
   const status=window.tzGetExplorerStatus?.();
   if(force||!status||status.subnets===0||status.rows===0){
    if(typeof window.tzReloadExplorer==="function")await window.tzReloadExplorer();
   }
   let next=window.tzGetExplorerStatus?.();
   if(next?.subnets>0&&next.rows===0&&typeof window.tzRenderExplorer==="function"){
    window.tzRenderExplorer();
    next=window.tzGetExplorerStatus?.();
   }
   if(next?.subnets>0&&next.rows>0){
    retries=0;
    const sc=body.closest(".scroll");
    if(sc){sc.style.overflowX="auto";sc.style.webkitOverflowScrolling="touch";}
    return;
   }
   retries++;
   if(count)count.textContent="Chargement de l’Explorateur · nouvelle tentative "+retries+"…";
  }catch(error){
   console.error("TaoZoom Explorer recovery",error);
   if(count)count.textContent="Explorateur : "+String(error?.message||error);
  }finally{running=false}
 }
 window.addEventListener("load",()=>setTimeout(()=>recover(true),2500),{once:true});
 window.addEventListener("online",()=>setTimeout(()=>recover(true),500));
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")setTimeout(()=>recover(),700)});
 window.tzRecoverExplorer=()=>recover(true);
 setTimeout(()=>recover(),8000);
})();