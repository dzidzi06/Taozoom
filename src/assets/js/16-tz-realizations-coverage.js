(()=>{
"use strict";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dossier91={
 name:"Cascade",
 updated:"6 décembre 2026",
 items:[
  {title:"Cascade dépasse Salesforce Moirai 2.0 sur le score probabiliste GIFT-Eval",status:"Résultat de benchmark rapporté",date:"18 novembre 2026",body:"Cascade rapporte un CRPS de 0,511 sur GIFT-Eval, contre 0,5164 pour Moirai 2.0 de Salesforce. Le benchmark couvre 144 000 séries temporelles et 177 millions de points de données sur sept domaines.",facts:["Le résultat est rapporté par l'équipe Cascade et relayé dans l'article : il doit encore être reproduit ou confirmé indépendamment sur le classement officiel.","Un CRPS plus faible est meilleur : l'écart annoncé est réel mais reste étroit.","Cascade atteint également 86,2 % de la performance de Mistral Timestral sur MASE ; cela ne signifie pas qu'il le dépasse.","La compétition de formation a commencé le 30 octobre 2026."],url:"https://taodaily.io/cascade-sn91-just-beatsalesforces-ai-forecasting-model-it-took-19-days/",label:"Consulter le benchmark et ses limites"},
  {title:"Modèle mixture-of-experts d'environ 1,23 milliard de paramètres",status:"Développement technique rapporté",date:"octobre-novembre 2026",body:"La deuxième compétition Cascade entraîne un modèle mixture-of-experts d'environ 1,23 milliard de paramètres, avec approximativement 112 à 120 millions de paramètres actifs par token selon les présentations publiées.",facts:["Les miners produisent des données synthétiques évaluées sur des tâches de prévision.","Les évaluations citées incluent GIFT-Eval, TIME, BOOM et fev-bench.","La performance reste à suivre sur des tests reproductibles et des usages réels."],url:"https://taodaily.io/cascade-sn91s-road-from-miner-competition-to-commercial-ai-forecasting/",label:"Consulter le fonctionnement et la feuille de route"},
  {title:"Ephemeris : API de prévision avec sept modèles",status:"Produit disponible selon l'équipe",date:"novembre 2026",body:"Cascade présente Ephemeris comme une API donnant accès à sept modèles de prévision, dont Mistral Timestral, pour les développeurs et les entreprises.",facts:["C'est un produit commercialisable, mais les articles consultés ne publient pas de chiffre d'affaires vérifié ni de contrats clients chiffrés.","Alphacast propose des prévisions sur TAO et les tokens de subnets ; Gnomon fournit un environnement ouvert pour les agents et intégrations MCP."],url:"https://taodaily.io/cascade-sn91s-road-from-miner-competition-to-commercial-ai-forecasting/",label:"Consulter les produits et la feuille de route"},
  {title:"Soutien en crédits de calcul par Targon",status:"Soutien annoncé",date:"1 septembre 2026",body:"Targon a fourni des crédits de calcul à Cascade pour accélérer sa recherche. Le programme aurait permis 184 expériences d'entraînement réparties sur 24 groupes en neuf jours.",facts:["Soutien en nature : ce n'est pas un revenu commercial de Cascade.","La collaboration relie Bitstarter, Targon (SN4) et Cascade (SN91)."],url:"https://taodaily.io/targon-backs-cascade-with-compute-credits-for-bittensor-subnet-91-research/",label:"Consulter l'annonce du soutien"}
 ]
};
function addSearchLink(host,id){
 if(host.querySelector(".tz-realizations-source-search"))return;
 const box=document.createElement("div");
 box.className="tz-realizations-empty tz-realizations-source-search";
 box.innerHTML='<strong>Veille complémentaire du subnet SN'+id+'</strong><br>Consulter les publications et annonces associées à ce numéro de subnet. Les résultats externes doivent être vérifiés avant d’être considérés comme des réalisations confirmées.<br><a href="https://taodaily.io/?s=SN'+id+'" target="_blank" rel="noopener noreferrer">Explorer les publications ↗</a>';
 host.appendChild(box);
}
function render91(host){
 host.innerHTML='<div data-tz-coverage="91"><div class="tz-realizations-intro"><strong>Cascade · SN91</strong><br>Recherche, produits et avancées publiques. Les résultats d’équipe sont distingués des validations indépendantes ; aucun chiffre d’affaires n’est inventé.<br><span class="small">Dernière vérification éditoriale : '+esc(dossier91.updated)+'</span></div><div class="tz-realizations-list">'+dossier91.items.map(x=>'<article class="tz-realization-card"><div class="tz-realization-head"><h4>'+esc(x.title)+'</h4><span class="tz-realization-status reported">'+esc(x.status)+'</span></div><div class="small">'+esc(x.date)+'</div><p>'+esc(x.body)+'</p><ul>'+x.facts.map(f=>'<li>'+esc(f)+'</li>').join("")+'</ul><div class="tz-realization-foot"><span>Information publique · '+esc(x.date)+'</span><a href="'+esc(x.url)+'" target="_blank" rel="noopener noreferrer">'+esc(x.label)+' ↗</a></div></article>').join("")+'</div>';
}
function enhance(){
 const host=document.getElementById("tz-detail-panel-realisations");
 if(!host)return;
 const m=(document.getElementById("detailtitle")?.textContent||"").match(/SN\s*(\d+)/i);
 if(!m)return;
 const id=Number(m[1]);
 if(id===91){if(!host.querySelector('[data-tz-coverage="91"]'))render91(host);return}
 addSearchLink(host,id);
}
const start=()=>{
 const host=document.getElementById("tz-detail-panel-realisations");
 if(!host)return;
 new MutationObserver(()=>enhance()).observe(host,{childList:true,subtree:true});
 const title=document.getElementById("detailtitle");
 if(title)new MutationObserver(()=>enhance()).observe(title,{childList:true,characterData:true,subtree:true});
 document.querySelector("#tz-detail-tabs")?.addEventListener("click",e=>{if(e.target.closest('[data-tab="realisations"]'))setTimeout(enhance,0)});
 const modal=document.getElementById("modal");
 if(modal)new MutationObserver(()=>{if(modal.classList.contains("open"))enhance()}).observe(modal,{attributes:true,attributeFilter:["class"]});
 enhance();
};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();