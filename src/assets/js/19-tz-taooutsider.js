(() => {
"use strict";
const endpoint="/api/taodaily";
const cache=new Map();
const esc=value=>String(value??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const title=()=>document.getElementById("detailtitle")?.textContent||"";
const currentSubnet=()=>{
 const match=title().match(/SN\s*#?\s*(\d{1,3})/i);
 const id=match?Number(match[1]):0;
 return id>=1&&id<=255?id:0;
};
const getFeed=async(id,name)=>{
 const key=id+":"+name;
 if(cache.has(key))return cache.get(key);
 const params=new URLSearchParams({netuid:"outsider:"+id,name});
 const promise=fetch(endpoint+"?"+params.toString(),{headers:{accept:"application/json"}})
  .then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.error||"Source indisponible");return data;})
  .catch(error=>{cache.delete(key);throw error;});
 cache.set(key,promise);return promise;
};
const date=value=>{
 if(!value)return "Date non précisée";
 const d=new Date(value);return Number.isNaN(d.getTime())?"Date non précisée":
  new Intl.DateTimeFormat("fr-FR",{day:"2-digit",month:"long",year:"numeric"}).format(d);
};
const render=async()=>{
 const host=document.getElementById("tz-detail-panel-realisations"),id=currentSubnet();
 if(!host||!id)return;
 host.querySelectorAll("[data-tz-outsider-subnet]").forEach(node=>{if(node.dataset.tzOutsiderSubnet!==String(id))node.remove();});
 let section=host.querySelector('[data-tz-outsider-subnet="'+id+'"]');
 if(!section){
  section=document.createElement("section");
  section.className="tz-realizations-source-search";
  section.dataset.tzOutsiderSubnet=String(id);
  section.innerHTML='<div class="tz-realizations-intro"><strong>Tao Outsider · source complémentaire · SN'+id+'</strong><br>Articles de recherche et d’actualité liés au subnet. Titres et résumés traduits en français ; la publication originale reste accessible pour vérifier les éléments et leur contexte.</div><div class="tz-realizations-list" data-tz-outsider-items><div class="tz-realizations-empty">Recherche des publications Tao Outsider…</div></div><div class="tz-realizations-foot"><a href="https://www.taooutsider.com/blog/" target="_blank" rel="noopener noreferrer">Consulter toutes les publications Tao Outsider ↗</a></div>';
  host.appendChild(section);
 }
 if(section.dataset.loaded==="1"||section.dataset.loading==="1")return;
 section.dataset.loading="1";
 const list=section.querySelector("[data-tz-outsider-items]");
 try{
  const subnetName=title().replace(/\bSN\s*#?\s*\d{1,3}\b/i,"").replace(/^[\s:·—–|/,-]+|[\s:·—–|/,-]+$/g,"").trim();
  const feed=await getFeed(id,subnetName);
  if(currentSubnet()!==id)return;
  const items=feed.items||[];
  if(!items.length){
   list.innerHTML='<div class="tz-realizations-empty">Aucune publication Tao Outsider reliée avec suffisamment de certitude à SN'+id+' n’a été trouvée dans la veille actuelle. Cela ne signifie pas que le subnet est inactif. <a href="https://www.taooutsider.com/blog/" target="_blank" rel="noopener noreferrer">Consulter les publications récentes ↗</a></div>';
  }else{
   list.innerHTML=items.map(item=>
    '<article class="tz-realization-card"><div class="tz-realization-head"><h4>'+esc(item.titleFr||item.title||"Titre indisponible")+'</h4><span class="tz-realization-status reported">'+esc(item.evidence?.label||"Publication externe")+'</span></div><div class="small">'+esc(date(item.date))+'</div>'+
    (item.excerptFr||item.excerpt?'<p class="tz-realization-summary">'+esc((item.excerptFr||item.excerpt||"")+(item.evidence?.note?" — "+item.evidence.note:""))+'</p>':'<p class="tz-realization-summary">Résumé non disponible. Consultez la publication originale pour le détail.</p>')+
    (item.translationStatus!=="fr"?'<p class="tz-translation-note">Traduction partielle : certains éléments peuvent rester dans la langue d’origine.</p>':'')+
    '<div class="tz-realization-foot"><span>Tao Outsider</span><a href="'+esc(item.link)+'" target="_blank" rel="noopener noreferrer">Lire l’article original ↗</a></div></article>'
   ).join("");
  }
  section.dataset.loaded="1";section.dataset.count=String(items.length);
 }catch(_){
  list.innerHTML='<div class="tz-realizations-empty">La source Tao Outsider est momentanément indisponible. Les autres réalisations restent consultables. <button type="button" data-tz-outsider-retry>Réessayer</button></div>';
 }finally{section.dataset.loading="";}
};
const start=()=>{
 const detailTitle=document.getElementById("detailtitle");
 if(detailTitle)new MutationObserver(render).observe(detailTitle,{childList:true,characterData:true,subtree:true});
 document.querySelector("#tz-detail-tabs")?.addEventListener("click",event=>{if(event.target.closest('[data-tab="realisations"]'))render();});
 document.getElementById("modal")?.addEventListener("click",event=>{
  if(!event.target.closest("[data-tz-outsider-retry]"))return;
  const section=document.querySelector("#tz-detail-panel-realisations [data-tz-outsider-subnet]");
  if(section){section.dataset.loaded="";section.dataset.loading="";const list=section.querySelector("[data-tz-outsider-items]");if(list)list.innerHTML='<div class="tz-realizations-empty">Actualisation…</div>';}
  cache.clear();render();
 });
 const modal=document.getElementById("modal");
 if(modal)new MutationObserver(()=>{if(modal.classList.contains("open"))render();}).observe(modal,{attributes:true,attributeFilter:["class"]});
 render();
};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();