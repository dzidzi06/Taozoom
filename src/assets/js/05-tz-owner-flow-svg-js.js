
(()=>{
 const previous=window.renderOwnerEventCards;
 const colors={buy:'#55d6a0',sell:'#ff7185',transfer_in:'#65a8ff',transfer_out:'#c49bff'};
 const labels={buy:'Achats / stakes',sell:'Ventes / unstakes',transfer_in:'Transferts entrants',transfer_out:'Transferts sortants'};
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function draw(events,status){
   const host=document.getElementById('ownerbubbles');if(!host)return;
   const old=document.getElementById('tz-owner-flow-chart-wrap');if(old)old.remove();
   const rows=Array.isArray(events)?events:[];
   const wrap=document.createElement('section');wrap.id='tz-owner-flow-chart-wrap';
   const W=900,H=300,L=68,R=68,T=22,B=44,PW=W-L-R,PH=H-T-B;
   const valid=rows.filter(e=>e&&e.time instanceof Date&&!Number.isNaN(e.time.getTime()));
   const now=Date.now(),periodBtn=document.querySelector('[data-chart].active'),period=periodBtn?.dataset.chart||'30d';
   const fallbackSpan=period==='24h'?86400000:period==='7d'?604800000:2592000000;
   let minX=valid.length?Math.min(...valid.map(e=>e.time.getTime())):now-fallbackSpan;
   let maxX=valid.length?Math.max(...valid.map(e=>e.time.getTime())):now;
   if(maxX<=minX){minX-=fallbackSpan/2;maxX+=fallbackSpan/2}
   const tao=valid.filter(e=>(e.direction==='buy'||e.direction==='sell')&&Number.isFinite(e.amountTao)&&e.amountTao>=0);
   const alpha=valid.filter(e=>(e.direction==='transfer_in'||e.direction==='transfer_out')&&Number.isFinite(e.amountAlpha)&&e.amountAlpha>=0);
   const maxT=Math.max(1,...tao.map(e=>e.amountTao))*1.12,maxA=Math.max(1,...alpha.map(e=>e.amountAlpha))*1.12;
   const x=t=>L+(t-minX)/(maxX-minX)*PW;
   const yT=v=>T+PH-(v/maxT)*PH,yA=v=>T+PH-(v/maxA)*PH;
   let svg='<svg id="tz-owner-flow-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Graphique chronologique des opérations owner">';
   for(let i=0;i<=4;i++){const yy=T+PH*i/4,vt=(maxT*(1-i/4)),va=(maxA*(1-i/4));svg+='<line class="grid" x1="'+L+'" y1="'+yy+'" x2="'+(W-R)+'" y2="'+yy+'"/><text x="'+(L-9)+'" y="'+(yy+4)+'" text-anchor="end">'+vt.toLocaleString('fr-FR',{maximumFractionDigits:2})+'</text><text x="'+(W-R+9)+'" y="'+(yy+4)+'">'+va.toLocaleString('fr-FR',{maximumFractionDigits:2})+'</text>'}
   svg+='<line class="axis" x1="'+L+'" y1="'+T+'" x2="'+L+'" y2="'+(T+PH)+'"/><line class="axis" x1="'+(W-R)+'" y1="'+T+'" x2="'+(W-R)+'" y2="'+(T+PH)+'"/><line class="axis" x1="'+L+'" y1="'+(T+PH)+'" x2="'+(W-R)+'" y2="'+(T+PH)+'"/>';
   for(let i=0;i<=4;i++){const ts=minX+(maxX-minX)*i/4,xx=x(ts);svg+='<line class="grid" x1="'+xx+'" y1="'+(T+PH)+'" x2="'+xx+'" y2="'+(T+PH+4)+'"/><text x="'+xx+'" y="'+(H-13)+'" text-anchor="middle">'+new Date(ts).toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit'})+'</text>'}
   svg+='<text class="axis-title" transform="translate(15 '+(T+PH/2)+') rotate(-90)" text-anchor="middle">Achats / ventes · TAO</text><text class="axis-title" transform="translate('+(W-12)+' '+(T+PH/2)+') rotate(90)" text-anchor="middle">Transferts · Alpha</text>';
   for(const e of valid){const transfer=e.direction==='transfer_in'||e.direction==='transfer_out',v=transfer?e.amountAlpha:e.amountTao;if(!Number.isFinite(v)||v<0)continue;const cx=x(e.time.getTime()),cy=transfer?yA(v):yT(v),color=colors[e.direction],amt=transfer?(v.toLocaleString('fr-FR',{maximumFractionDigits:6})+' α'):(v.toLocaleString('fr-FR',{maximumFractionDigits:6})+' τ'),title=labels[e.direction]+' · '+e.time.toLocaleString('fr-FR')+' · '+amt+' · bloc '+(e.block??'—')+(transfer&&e.valueTao!=null?' · valorisation indicative '+e.valueTao+' τ':'');svg+='<circle cx="'+cx+'" cy="'+cy+'" r="5.5" fill="'+color+'" stroke="#09111d" stroke-width="1.5"><title>'+esc(title)+'</title></circle>'}
   if(!valid.length)svg+='<text x="'+(W/2)+'" y="'+(T+PH/2)+'" text-anchor="middle">Aucune opération owner dans la période indexée</text>';
   svg+='</svg>';
   const legend=Object.keys(labels).map(k=>'<span><i style="background:'+colors[k]+'"></i>'+labels[k]+'</span>').join('');
   wrap.innerHTML='<div id="tz-owner-flow-chart-title">TAOFLOW · MOUVEMENTS DE L’OWNER</div>'+svg+'<div id="tz-owner-flow-chart-legend">'+legend+'</div><div id="tz-owner-flow-chart-note">'+(status||'Chaque point représente une opération. Les axes sont séparés : TAO à gauche, Alpha à droite. Survolez un point pour afficher les détails.')+'</div>';
   host.insertBefore(wrap,host.firstChild);
 }
 if(typeof previous==='function'){
   window.renderOwnerEventCards=function(events,truncated=false){
     try{previous.call(window,events,truncated)}catch(e){console.error('Owner flow renderer fallback',e)}
     draw(events,'Chaque point représente une opération. Achats et ventes en TAO ; transferts en Alpha. Survolez un point pour voir les détails.');
   };
 }
 const host=document.getElementById('ownerbubbles');
 if(host){
   const observer=new MutationObserver(()=>{
     if(!document.getElementById('tz-owner-flow-chart-wrap')&&host.querySelector('.bubble-empty')){
       const msg=host.querySelector('.bubble-empty')?.textContent||'';
       if(/indisponible|non identifié|aucune opération/i.test(msg))draw([],msg);
     }
   });
   observer.observe(host,{childList:true,subtree:true});
 }
})();
