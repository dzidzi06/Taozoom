(()=>{
 const previous=window.renderOwnerEventCards;
 if(typeof previous!=="function")return;
 const fmt=n=>Number(n||0).toLocaleString("fr-FR",{maximumFractionDigits:4});
 async function ensureOwnerChartLibrary(){
  if(window.Chart)return window.Chart;
  if(typeof window.ensureChartJs==="function")return window.ensureChartJs();
  if(window.__tzOwnerChartLibraryPromise)return window.__tzOwnerChartLibraryPromise;
  window.__tzOwnerChartLibraryPromise=new Promise((resolve,reject)=>{
   let script=document.querySelector('script[data-tz-owner-chartjs]');
   if(!script){script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js";script.async=true;script.dataset.tzOwnerChartjs="1";document.head.appendChild(script)}
   script.addEventListener("load",()=>window.Chart?resolve(window.Chart):reject(new Error("Chart.js non disponible après chargement")),{once:true});
   script.addEventListener("error",()=>reject(new Error("Impossible de charger la bibliothèque du graphique")),{once:true});
   if(window.Chart)resolve(window.Chart);
  }).catch(error=>{window.__tzOwnerChartLibraryPromise=null;throw error});
  return window.__tzOwnerChartLibraryPromise;
 }
 const colors={buy:"#35d6a5",sell:"#ff6478",funded_sell:"#61b6e8",transfer_in:"#65a8ff",transfer_out:"#c49bff"};
 const labels={buy:"Achats / mises en jeu Owner",sell:"Ventes / retraits Owner",funded_sell:"Ventes Funded · provisoire",transfer_in:"Transferts entrants",transfer_out:"Transferts sortants"};
 async function render(events,status){
  const host=document.getElementById("ownerbubbles");if(!host)return;
  const rows=Array.isArray(events)?events:[];
  host.querySelector(".owner-flow-stats")?.remove();
  const old=document.getElementById("tz-owner-flow-chart-wrap");if(old){const c=old.querySelector("canvas");if(c&&window.Chart){const ch=Chart.getChart(c);if(ch)ch.destroy()}old.remove()}
  const valid=rows.filter(e=>e&&e.time instanceof Date&&!Number.isNaN(e.time.getTime()));
  const buys=valid.filter(e=>e.direction==="buy"&&Number.isFinite(e.amountTao));
  const sells=valid.filter(e=>e.direction==="sell"&&Number.isFinite(e.amountTao));
  const funded=valid.filter(e=>e.direction==="funded_sell"&&Number.isFinite(e.amountTao));
  const tin=valid.filter(e=>e.direction==="transfer_in"&&Number.isFinite(e.amountAlpha));
  const tout=valid.filter(e=>e.direction==="transfer_out"&&Number.isFinite(e.amountAlpha));
  const sum=a=>a.reduce((s,e)=>s+(e.amountTao||0),0),sumA=a=>a.reduce((s,e)=>s+(e.amountAlpha||0),0);
  const fundedTotal=sum(funded);
  const net=sum(buys)-sum(sells);
  const wrap=document.createElement("section");wrap.id="tz-owner-flow-chart-wrap";
  wrap.innerHTML='<div class="tz-owner-flow-head"><div><div id="tz-owner-flow-chart-title">MOUVEMENTS DU PROPRIÉTAIRE · CHRONOLOGIE</div><div class="tz-owner-flow-subtitle">Opérations attribuées au propriétaire identifié par le protocole</div></div><span class="tz-owner-flow-count">'+valid.length+' opérations</span></div><div class="tz-owner-kpis"><div class="tz-owner-kpi"><span>Achats / mises en jeu</span><strong style="color:'+colors.buy+'">'+fmt(sum(buys))+' τ</strong><small>'+buys.length+' opérations</small></div><div class="tz-owner-kpi"><span>Ventes / retraits</span><strong style="color:'+colors.sell+'">'+fmt(sum(sells))+' τ</strong><small>'+sells.length+' opérations</small></div><div class="tz-owner-kpi"><span>Ventes Funded · provisoire</span><strong style="color:'+colors.funded_sell+'">'+fmt(fundedTotal)+' τ</strong><small>'+funded.length+' ventes observées</small></div><div class="tz-owner-kpi"><span>Solde net TAO</span><strong style="color:'+(net>=0?colors.buy:colors.sell)+'">'+(net>0?"+":"")+fmt(net)+' τ</strong><small>Achats moins ventes</small></div><div class="tz-owner-kpi"><span>Transferts Alpha</span><strong style="color:'+colors.transfer_in+'">'+fmt(sumA(tin))+' α</strong><small>Entrants · '+fmt(sumA(tout))+' α sortants</small></div></div><div class="tz-owner-flow-canvas"><canvas id="tz-owner-flow-chart" role="img" aria-label="Chronologie des achats, ventes et transferts du propriétaire"></canvas></div><div id="tz-owner-flow-chart-legend"></div><div id="tz-owner-flow-chart-note"></div>';
  host.insertBefore(wrap,host.firstChild);
  const groups=[
   {key:"buy",label:labels.buy,color:colors.buy,axis:"y",field:"amountTao"},
   {key:"sell",label:labels.sell,color:colors.sell,axis:"y",field:"amountTao"},
   {key:"funded_sell",label:labels.funded_sell,color:colors.funded_sell,axis:"y",field:"amountTao"},
   {key:"transfer_in",label:labels.transfer_in,color:colors.transfer_in,axis:"y1",field:"amountAlpha"},
   {key:"transfer_out",label:labels.transfer_out,color:colors.transfer_out,axis:"y1",field:"amountAlpha"}
  ];
  const datasets=groups.map(g=>({type:"scatter",label:g.label,yAxisID:g.axis,data:valid.filter(e=>e.direction===g.key&&Number.isFinite(e[g.field])&&e[g.field]>=0).map(e=>({x:e.time.getTime(),y:e[g.field],event:e})),backgroundColor:g.color,borderColor:g.color,borderWidth:1.5,pointRadius:c=>Math.max(4,Math.min(10,4+Math.sqrt(Math.max(0,c.raw?.y||0))*.8)),pointHoverRadius:12,pointHitRadius:16,hoverBorderWidth:3}));
  const canvas=wrap.querySelector("canvas");
  try{
   const ChartCtor=await ensureOwnerChartLibrary();
   if(canvas&&canvas.isConnected){
    const existing=ChartCtor.getChart?.(canvas);if(existing)existing.destroy();
    if(window.tzOwnerFlowChart){window.tzOwnerFlowChart.destroy();window.tzOwnerFlowChart=null}
    window.tzOwnerFlowChart=new ChartCtor(canvas.getContext("2d"),{type:"scatter",data:{datasets},options:{responsive:true,maintainAspectRatio:false,resizeDelay:120,animation:{duration:450,easing:"easeOutQuart"},layout:{padding:{top:12,right:12,bottom:4,left:8}},interaction:{mode:"nearest",intersect:true},plugins:{legend:{display:true,position:"bottom",labels:{color:"#d5dced",usePointStyle:true,pointStyle:"circle",boxWidth:9,padding:18,font:{size:11,weight:"600"}}},tooltip:{backgroundColor:"#101c2b",borderColor:"#3b536d",borderWidth:1,titleColor:"#f0f5fc",bodyColor:"#d0dced",padding:11,displayColors:true,callbacks:{title(items){const e=items[0]?.raw?.event;return e?e.time.toLocaleString("fr-FR"):"Opération"},label(c){const e=c.raw.event,transfer=e.direction.startsWith("transfer"),amount=transfer?(e.amountAlpha==null?"—":fmt(e.amountAlpha)+" α"):(e.amountTao==null?"—":fmt(e.amountTao)+" τ"),value=transfer&&e.valueTao!=null?" · estimation "+fmt(e.valueTao)+" τ":"";return c.dataset.label+" · "+amount+value},afterLabel(c){const e=c.raw.event;return "Bloc "+(e.block??"—")+(e.extrinsic?" · "+String(e.extrinsic).slice(0,20):"")}}}},scales:{x:{type:"linear",grid:{color:"rgba(137,155,184,.12)",drawBorder:false},ticks:{color:"#91a2b9",maxTicksLimit:7,callback:v=>new Date(v).toLocaleDateString("fr-FR",{day:"2-digit",month:"2-digit"})},title:{display:true,text:"Date",color:"#aebed2",font:{size:10,weight:"600"}}},y:{type:"linear",position:"left",beginAtZero:true,grid:{color:"rgba(83,108,137,.16)"},ticks:{color:"#91a2b9",callback:v=>fmt(v)},title:{display:true,text:"Achats / ventes · TAO",color:colors.buy,font:{size:10,weight:"600"}}},y1:{type:"linear",position:"right",beginAtZero:true,grid:{drawOnChartArea:false},ticks:{color:"#91a2b9",callback:v=>fmt(v)},title:{display:true,text:"Transferts · Alpha",color:colors.transfer_in,font:{size:10,weight:"600"}}}}}});
   }
  }catch(error){const note=document.getElementById("tz-owner-flow-chart-note");if(note)note.textContent="Graphique temporairement indisponible : "+(error?.message||"bibliothèque non chargée")+". Les indicateurs restent disponibles."}
  const note=document.getElementById("tz-owner-flow-chart-note");
  if(note)note.textContent=valid.length?"Chaque point correspond à une opération. Les ventes Funded sont affichées séparément et restent indicatives : une vente postérieure à un transfert ne prouve pas à elle seule que les tokens vendus proviennent de ce transfert. Les achats/ventes sont en TAO ; les transferts en Alpha. "+(status||"Survolez un point pour consulter sa date, son montant et son bloc."):"Aucune opération du propriétaire dans la période indexée. Cela ne prouve pas l’absence de mouvements hors de la période ou de la couverture de l’indexeur.";
  const legend=document.getElementById("tz-owner-flow-chart-legend");if(legend)legend.innerHTML=groups.map(g=>'<span><i style="background:'+g.color+'"></i>'+g.label+'</span>').join("");
 }
 window.renderOwnerEventCards=function(events,truncated=false){
  try{previous.call(window,events,truncated)}catch(e){console.error("Owner event list renderer",e)}
  render(events,truncated?"Historique partiel : limite de collecte atteinte.":"");
 };
 const host=document.getElementById("ownerbubbles");
 if(host){const observer=new MutationObserver(()=>{if(!document.getElementById("tz-owner-flow-chart-wrap")&&host.querySelector(".bubble-empty")){const msg=host.querySelector(".bubble-empty")?.textContent||"";if(/indisponible|non identifié|aucune opération/i.test(msg))render([],msg)}});observer.observe(host,{childList:true,subtree:true})}
})();