(()=> {
"use strict";
const endpoint="/api/taodaily";
let feedPromise=null;
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
function getFeed(){
 if(!feedPromise)feedPromise=fetch(endpoint,{headers:{accept:"application/json"}}).then(r=>{if(!r.ok)throw new Error("RSS unavailable");return r.json()}).catch(()=>({items:[]}));
 return feedPromise;
}
function subnetId(){
 const m=(document.getElementById("detailtitle")?.textContent||"").match(/SN\s*(\d+)/i);
 const n=m?Number(m[1]):0;return n>=1&&n<=131?n:0;
}
function formatDate(value){
 if(!value)return "Date non précisée";
 const d=new Date(value);return Number.isNaN(d.getTime())?"Date non précisée":new Intl.DateTimeFormat("fr-FR",{day:"2-digit",month:"long",year:"numeric"}).format(d);
}
async function render(){
 const host=document.getElementById("tz-detail-panel-realisations"),id=subnetId();
 if(!host||!id)return;
 const feed=await getFeed(),items=(feed.items||[]).filter(x=>(x.subnets||[]).includes(id));
 let section=host.querySelector('[data-tz-rss-subnet="'+id+'"]');
 if(!section){section=document.createElement("section");section.className="tz-realizations-source-search";section.dataset.tzRssSubnet=String(id);section.innerHTML='<div class="tz-realizations-intro"><strong>Actualités récentes associées à SN'+id+'</strong><br>Articles repérés automatiquement dans le flux RSS. Une mention du subnet ne constitue pas une validation indépendante de l’annonce.</div><div class="tz-realizations-list" data-tz-rss-items></div><div class="tz-realizations-foot"><a href="https://taodaily.io/feed/" target="_blank" rel="noopener noreferrer">Ouvrir le flux d’actualités ↗</a></div>';host.appendChild(section);}
 const list=section.querySelector("[data-tz-rss-items]");
 if(!items.length){list.innerHTML='<div class="tz-realizations-empty">Aucun article récent du flux RSS n’a été associé automatiquement à ce subnet. Cela ne signifie pas qu’il est inactif.</div>';return;}
 list.innerHTML=items.slice(0,20).map(x=>'<article class="tz-realization-card"><div class="tz-realization-head"><h4>'+esc(x.title)+'</h4><span class="tz-realization-status reported">Actualité détectée</span></div><div class="small">'+esc(formatDate(x.date))+'</div>'+(x.excerpt?'<p>'+esc(x.excerpt)+'</p>':'')+'<div class="tz-realization-foot"><span>Article du flux RSS</span><a href="'+esc(x.link)+'" target="_blank" rel="noopener noreferrer">Lire l’article ↗</a></div></article>').join("");
}
function start(){
 const host=document.getElementById("tz-detail-panel-realisations");if(!host)return;
 const title=document.getElementById("detailtitle");
 if(title)new MutationObserver(()=>{render()}).observe(title,{childList:true,characterData:true,subtree:true});
 new MutationObserver(()=>{if(subnetId())render()}).observe(host,{childList:true,subtree:true});
 document.querySelector("#tz-detail-tabs")?.addEventListener("click",e=>{if(e.target.closest('[data-tab="realisations"]'))render()});
 document.getElementById("modal")&&new MutationObserver(()=>{if(document.getElementById("modal").classList.contains("open"))render()}).observe(document.getElementById("modal"),{attributes:true,attributeFilter:["class"]});
 render();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();