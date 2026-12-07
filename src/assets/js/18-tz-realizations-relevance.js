(()=>{"use strict";
const classify=card=>{
 const status=card.querySelector(".tz-realization-status");
 const statusText=(status?.textContent||"").toLowerCase();
 const existing=card.querySelector(".tz-relevance-badge");
 const feedHigh=existing?.classList.contains("high");
 const achievedStatus=/benchmark publié|benchmark rapporté par l'équipe|modèle publié|produit lancé|produit disponible|produit accessible|résultat rapporté|résultat de benchmark rapporté|résultat technique rapporté|usage mesuré|usage produit rapporté|changement on-chain rapporté|flux .*observé sur la chaîne|activité commerciale rapportée|revenus rapportés|déploiement présenté|mainnet lancé|classement public rapporté|traction commerciale rapportée|développement technique rapporté|produits présentés par l'équipe|vulnérabilités détectées/.test(statusText);
 const announced=/annonc|pipeline|en développement|à venir|objectif|prévu|envisage|compétition ouverte|pilote annoncé|soutien en nature/.test(statusText);
 let level,label,reason;
 if(feedHigh||achievedStatus){level="high";label="Réalisation accomplie";reason="Jalon réalisé, résultat mesuré, modèle ou produit publié, usage constaté. Les limites restent précisées dans la fiche.";}
 else if(announced){level="medium";label="À surveiller";reason="Annonce ou étape en cours : ne pas confondre avec une réalisation livrée.";}
 else{level="medium";label="À surveiller";reason="Information intéressante, mais accomplissement final à confirmer.";}
 if(status){status.classList.remove("reported","low","achieved");status.classList.add(level==="high"?"achieved":"reported");}
 if(existing){existing.classList.remove("high","medium","low");existing.classList.add(level);existing.title=reason;existing.innerHTML="<i></i>"+label;return;}
 const badge=document.createElement("div");badge.className="tz-relevance-badge "+level;badge.title=reason;
 const dot=document.createElement("i");badge.append(dot,document.createTextNode(label));card.querySelector(".tz-realization-head")?.after(badge);
};
const scan=()=>document.querySelectorAll("#tz-detail-panel-realisations .tz-realization-card").forEach(classify);
const start=()=>{const host=document.getElementById("tz-detail-panel-realisations");if(!host)return;new MutationObserver(scan).observe(host,{childList:true,subtree:true});scan();};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();