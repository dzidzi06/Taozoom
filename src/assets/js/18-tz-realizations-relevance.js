(()=>{"use strict";
const classify=card=>{
 const status=card.querySelector(".tz-realization-status");
 const statusText=(status?.textContent||"").toLowerCase();
 const existing=card.querySelector(".tz-relevance-badge");
 const feedHigh=existing?.classList.contains("high");
 const achievedStatus=/benchmark publié|benchmark rapporté par l'équipe|modèle publié|produit lancé|produit disponible|produit accessible|résultat rapporté|résultat de benchmark rapporté|résultat technique rapporté|usage mesuré|usage produit rapporté|changement on-chain rapporté|flux .*observé sur la chaîne|activité commerciale rapportée|revenus rapportés|déploiement présenté|mainnet lancé|classement public rapporté|traction commerciale rapportée|développement technique rapporté|produits présentés par l'équipe|vulnérabilités détectées/.test(statusText);
 const announced=/annonc|pipeline|en développement|à venir|objectif|prévu|envisage|compétition ouverte|pilote annoncé|soutien en nature/.test(statusText);
 const level=(feedHigh||achievedStatus)?"high":"medium";
 const label=level==="high"?"Réalisation accomplie":"À surveiller";
 const reason=level==="high"?"Jalon réalisé, résultat mesuré, modèle ou produit publié, usage constaté. Les limites restent précisées dans la fiche.":"Annonce ou information à confirmer : ne pas la confondre avec une réalisation livrée.";
 if(status){
  const wanted=level==="high"?"achieved":"reported";
  if(!status.classList.contains(wanted)||status.classList.contains("reported")&&wanted==="achieved"||status.classList.contains("achieved")&&wanted==="reported"){
   status.classList.remove("reported","low","achieved");
   status.classList.add(wanted);
  }
 }
 if(existing){
  const wantedClass="tz-relevance-badge "+level;
  if(existing.className!==wantedClass)existing.className=wantedClass;
  if(existing.title!==reason)existing.title=reason;
  const labelNode=[...existing.childNodes].find(n=>n.nodeType===3);
  if(labelNode){if(labelNode.nodeValue!==label)labelNode.nodeValue=label;}
  else existing.appendChild(document.createTextNode(label));
  return;
 }
 const badge=document.createElement("div");badge.className="tz-relevance-badge "+level;badge.title=reason;
 const dot=document.createElement("i");badge.append(dot,document.createTextNode(label));
 card.querySelector(".tz-realization-head")?.after(badge);
};
const processNode=node=>{
 if(node.nodeType!==1)return;
 if(node.matches(".tz-realization-card"))classify(node);
 node.querySelectorAll?.(".tz-realization-card").forEach(classify);
};
const start=()=>{
 const host=document.getElementById("tz-detail-panel-realisations");if(!host)return;
 host.querySelectorAll(".tz-realization-card").forEach(classify);
 const observer=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(processNode)));
 observer.observe(host,{childList:true,subtree:true});
};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();