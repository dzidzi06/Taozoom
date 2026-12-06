(()=>{"use strict";
const classify=card=>{
 const text=(card.innerText||card.textContent||"").toLowerCase();
 if(card.querySelector(".tz-relevance-badge"))return;
 const verifiable=/benchmark indépendant|independent benchmark|transaction on-chain vérifiée|revenus encaissés confirmés|données auditées|audit indépendant|résultat reproduit indépendamment/.test(text);
 const weak=/rumeur|spéculation|pourrait|envisage|à venir|teaser|roadmap|discussion préliminaire|sans chiffre|aucun résultat|aucune preuve/.test(text);
 const concrete=/benchmark|résultat|score|mesure|factur|revenu|contrat|accord|partenariat|produit|api|déploiement|modèle|open-weight|poids ouverts/.test(text);
 let level,label,reason;
 if(verifiable){level="high";label="Pertinente";reason="Élément vérifiable ou corroboré indépendamment";}
 else if(weak||!concrete){level="low";label="Faible valeur";reason="Information vague ou sans impact concret démontré";}
 else{level="medium";label="À surveiller";reason="Élément intéressant, mais encore à confirmer ou à mesurer";}
 const badge=document.createElement("div");badge.className="tz-relevance-badge "+level;badge.title=reason;
 const dot=document.createElement("i");badge.append(dot,document.createTextNode(label));card.querySelector(".tz-realization-head")?.after(badge);
};
const scan=()=>document.querySelectorAll("#tz-detail-panel-realisations .tz-realization-card").forEach(classify);
const start=()=>{const host=document.getElementById("tz-detail-panel-realisations");if(!host)return;new MutationObserver(scan).observe(host,{childList:true,subtree:true});scan();};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();