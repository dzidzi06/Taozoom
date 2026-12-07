
(()=>{
 const original=window.renderOwnerEventCards;
 if(typeof original!=='function')return;
 window.renderOwnerEventCards=function(events,truncated=false){
  original(events,truncated);
  const host=document.getElementById('ownerbubbles');
  if(!host||!Array.isArray(events)||!events.length)return;
  const old=document.getElementById('tz-owner-flow-chart-wrap');if(old)old.remove();
  const wrap=document.createElement('section');wrap.id='tz-owner-flow-chart-wrap';
  wrap.innerHTML='<div id="tz-owner-flow-chart-title">TAOFLOW · MOUVEMENTS DU PROPRIÉTAIRE</div><canvas id="tz-owner-flow-chart" role="img" aria-label="Graphique chronologique des achats, ventes et transferts du propriétaire"></canvas><div id="tz-owner-flow-chart-note">Chaque point représente une opération. Achats et ventes en TAO ; transferts en Alpha, sur un axe distinct.</div>';
  host.insertBefore(wrap,host.firstChild);
  const groups=[
   {key:'buy',label:'Achats / mises en jeu',color:'#55d6a0',axis:'y',rows:events.filter(e=>e.direction==='buy'),field:'amountTao'},
   {key:'sell',label:'Ventes / retraits',color:'#ff7185',axis:'y',rows:events.filter(e=>e.direction==='sell'),field:'amountTao'},
   {key:'transfer_in',label:'Transferts entrants',color:'#65a8ff',axis:'y1',rows:events.filter(e=>e.direction==='transfer_in'),field:'amountAlpha'},
   {key:'transfer_out',label:'Transferts sortants',color:'#c49bff',axis:'y1',rows:events.filter(e=>e.direction==='transfer_out'),field:'amountAlpha'}
  ];
  const datasets=groups.map(g=>({type:'scatter',label:g.label,yAxisID:g.axis,data:g.rows.filter(e=>Number.isFinite(e[g.field])&&e[g.field]>=0).map(e=>({x:e.time.getTime(),y:e[g.field],event:e})),backgroundColor:g.color,borderColor:g.color,pointRadius:c=>{const v=c.raw?.y||0;return Math.max(4,Math.min(11,4+Math.sqrt(v)*1.5))},pointHoverRadius:10}));
  const ctx=document.getElementById('tz-owner-flow-chart').getContext('2d');
  if(window.tzOwnerFlowChart)window.tzOwnerFlowChart.destroy();
  window.tzOwnerFlowChart=new Chart(ctx,{type:'scatter',data:{datasets},options:{responsive:true,maintainAspectRatio:false,parsing:false,interaction:{mode:'nearest',intersect:true},plugins:{legend:{display:true,position:'bottom',labels:{color:'#b8c8dc',usePointStyle:true,boxWidth:8,font:{size:10}}},tooltip:{callbacks:{title(items){const e=items[0]?.raw?.event;return e?e.time.toLocaleString('fr-FR'):'Opération'},label(c){const e=c.raw.event;const isTransfer=e.direction.startsWith('transfer');const amount=isTransfer?(e.amountAlpha===null?'—':e.amountAlpha.toLocaleString('fr-FR',{maximumFractionDigits:6})+' α'):(e.amountTao===null?'—':e.amountTao.toLocaleString('fr-FR',{maximumFractionDigits:6})+' τ');const val=isTransfer&&e.valueTao!==null?' · valorisation indicative '+e.valueTao.toLocaleString('fr-FR',{maximumFractionDigits:5})+' τ':'';return c.dataset.label+' · '+amount+val+' · bloc '+(e.block??'—')}}}},scales:{x:{type:'linear',ticks:{color:'#91a2b9',maxTicksLimit:7,callback:v=>new Date(v).toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit'})},grid:{color:'#223248'},title:{display:true,text:'Date de l’opération',color:'#91a2b9'}},y:{type:'linear',position:'left',beginAtZero:true,ticks:{color:'#91a2b9'},grid:{color:'#223248'},title:{display:true,text:'Achats / ventes · TAO',color:'#91a2b9'}},y1:{type:'linear',position:'right',beginAtZero:true,ticks:{color:'#91a2b9'},grid:{drawOnChartArea:false},title:{display:true,text:'Transferts · Alpha',color:'#91a2b9'}}}}});
 };
})();
