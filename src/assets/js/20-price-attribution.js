(()=> {
  const rootId = 'tz-price-attribution';
  const cache = new Map();
  let impactChart = null, activeNetuid = null, activeRequest = 0, activePeriod = '30d';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const n = value => { const x = Number(value); return Number.isFinite(x) ? x : 0; };
  const fmt = (value, digits=2) => Number(value).toLocaleString('fr-FR',{maximumFractionDigits:digits});
  const signed = (value, digits=2) => (Number(value)>0?'+':'')+fmt(value,digits);
  const taoRate=()=>window.__tzCurrencyMode==='usd'&&Number(window.__tzTaoUsd)>0?Number(window.__tzTaoUsd):1;
  const fmtTao=(value,digits=3)=>window.tzFormatTao?window.tzFormatTao(Number(value),digits):fmt(Number(value)*taoRate(),digits)+(window.__tzCurrencyMode==='usd'?' $':' τ');
  const periodConfig = {
    '24h': {ms:86400000, grain:'hour', label:'24 heures'},
    '7d': {ms:7*86400000, grain:'hour', label:'7 jours'},
    '30d': {ms:30*86400000, grain:'day', label:'30 jours'},
    '90d': {ms:90*86400000, grain:'day', label:'90 jours'}
  };
  function bounds(period) {
    const cfg=periodConfig[period]||periodConfig['30d'], now=new Date();
    const end=new Date(now);
    if(cfg.grain==='hour') end.setUTCMinutes(0,0,0); else end.setUTCHours(0,0,0,0);
    const start=new Date(end.getTime()-cfg.ms);
    return {start:start.toISOString(),end:end.toISOString(),grain:cfg.grain};
  }
  function bucketKey(value,grain) {
    const d=new Date(value); if(!Number.isFinite(d.getTime())) return null;
    if(grain==='hour') return d.toISOString().slice(0,13)+':00:00.000Z';
    return d.toISOString().slice(0,10)+'T00:00:00.000Z';
  }
  async function fetchJson(url,timeout=20000) {
    const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(timeout),cache:'no-store'});
    const body=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(body.error||body.message||('HTTP '+response.status));
    return body;
  }
  async function loadAttribution(netuid,period,requestId) {
    const range=bounds(period),key=netuid+'|'+period;
    let attribution=cache.get(key);
    if(!attribution) {
      const route='bittensor-ai/subnets/'+netuid+'/price-attribution?grain='+range.grain+'&from_time='+encodeURIComponent(range.start)+'&to_time='+encodeURIComponent(range.end);
      try{
        const outer=await fetchJson('/api/data?path='+encodeURIComponent(route));
        attribution=outer.data||outer;
        if(!Array.isArray(attribution.buckets))throw new Error('Format de décomposition non reconnu.');
        attribution.source='bittensor_ai_exact';
      }catch(exactError){
        const resolution=range.grain==='hour'?'60':'D',limit=period==='24h'?30:period==='7d'?168:period==='30d'?30:90;
        const params=new URLSearchParams({netuid:String(netuid),resolution,from:range.start,to:range.end,limit:String(limit)});
        const candles=await fetchJson('/api/data?path='+encodeURIComponent('taoswap/subnet-price-history/?'+params.toString()));
        const results=Array.isArray(candles.results)?candles.results:[];
        const buckets=results.map((row,index)=>{
          const open=Number(row.open),close=Number(row.close),valid=open>0&&close>0;
          const ret=valid?Math.log(close/open)*10000:0,firstOpen=Number(results[0]?.open),cumulative=valid&&firstOpen>0?Math.log(close/firstOpen)*10000:ret;
          return {start_time:new Date(Number(row.time)*1000).toISOString(),price_open:valid?open:null,price_close:valid?close:null,log_return_bps:cumulative,
            components_bps:{protocol_buy:0,protocol_sell:0,user_buy:0,user_sell:0,cross_subnet:0,residual:ret},
            coverage:{is_final:index<results.length-1,protocol_basis:'not_available_from_taoswap'}};
        }).filter(row=>row.price_open!==null&&row.price_close!==null);
        if(!buckets.length)throw exactError;
        attribution={grain:range.grain,buckets,source:'taoswap_ohlcv_fallback',source_detail:'TaoSwap OHLCV'};
      }
      cache.set(key,attribution);
    }
    if(requestId!==activeRequest||Number(window.__tzSelectedSubnet)!==netuid) return;
    await renderAttribution(attribution,netuid,period);
    // Owner history must cover the exact candles displayed, not the button's
    // nominal interval (W/M are candle resolutions, not necessarily 7/30 days).
    const visibleBuckets=Array.isArray(attribution.buckets)?attribution.buckets:[];
    const visibleStart=visibleBuckets[0]?.start_time;
    const lastBucket=visibleBuckets[visibleBuckets.length-1];
    const visibleGrain=attribution.grain||range.grain;
    const stepMs=visibleGrain==='hour'?3600000:visibleGrain==='week'?7*86400000:86400000;
    const visibleEnd=lastBucket?.start_time?new Date(new Date(lastBucket.start_time).getTime()+stepMs).toISOString():range.end;
    const ownerRange=visibleStart?{start:new Date(visibleStart).toISOString(),end:visibleEnd,grain:visibleGrain}:range;
    loadOwnerFlows(netuid,period,ownerRange,requestId,visibleGrain).catch(error=>{
      if(requestId===activeRequest) setOwnerStatus('Flux owner indisponible : '+error.message);
    });
  }
  async function renderAttribution(data,netuid,period) {
    const canvas=$('tz-price-attribution-chart'),status=$('tz-price-attribution-status');
    if(!canvas) return;
    const rows=data.buckets||[],cfg=periodConfig[period],grain=data.grain||cfg.grain;
    if(!rows.length) { status.textContent='Aucun intervalle disponible pour cette période.'; return; }
    const labels=rows.map(row=>{
      const d=new Date(row.start_time);
      return grain==='hour'?d.toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'UTC'}):d.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',timeZone:'UTC'});
    });
    const components=[
      ['protocol_buy','Achat de protocole','#5c9dff'],
      ['protocol_sell','Vente de la racine · réclamations de dividendes','#f0a35a'],
      ['user_buy','Achat utilisateur · staking','#55d6a0'],
      ['user_sell','Vente utilisateur · désengagement','#ff7185'],
      ['cross_subnet','Échange inter-sous-réseau','#a78bfa'],
      ['residual','Résiduel','#8994a5']
    ];
    const datasets=components.map(([key,label,color])=>({
      type:'bar',label,data:rows.map(row=>Number(row.components_bps?.[key]??0)),
      backgroundColor:color,borderColor:color,borderWidth:0,stack:'impact',yAxisID:'y',
      borderRadius:2,barPercentage:.82,categoryPercentage:.88
    }));
    datasets.push({
      type:'line',label:'Chemin de prix',data:rows.map(row=>Number(row.price_close)*taoRate()),
      yAxisID:'price',borderColor:'#eef3fb',backgroundColor:'#eef3fb',pointRadius:0,
      pointHoverRadius:3,borderWidth:1.8,tension:0,spanGaps:false,order:1
    });
    datasets.push({
      type:'line',label:'Prix Alpha de clôture',data:rows.map(row=>Number(row.price_close)),
      yAxisID:'price',showLine:false,borderColor:'#9fb5d3',backgroundColor:'#9fb5d3',
      pointRadius:2.8,pointHoverRadius:5,pointStyle:'circle',borderWidth:0,order:0
    });
    if(window.ensureChartJs) await window.ensureChartJs();
    if(impactChart) impactChart.destroy();
    impactChart=new window.Chart(canvas.getContext('2d'),{
      type:'bar',data:{labels,datasets},
      options:{
        responsive:true,maintainAspectRatio:false,resizeDelay:120,animation:{duration:420,easing:'easeOutQuart'},layout:{padding:{top:12,right:10,bottom:4,left:6}},interaction:{mode:'index',intersect:false},
        plugins:{
          legend:{position:'bottom',labels:{color:'#d5dced',usePointStyle:true,pointStyle:'rectRounded',boxWidth:9,padding:16,font:{size:11,weight:'600'}}},
          tooltip:{callbacks:{
            title:items=>{const raw=items[0]?.raw;if(raw?.operation?.time)return raw.operation.time.toLocaleString('fr-FR');return rows[items[0]?.dataIndex]?.start_time?new Date(rows[items[0].dataIndex].start_time).toLocaleString('fr-FR',{timeZone:'UTC'}):'';},
            label:item=>{if(!item.dataset.ownerAction)return item.dataset.yAxisID==='price'?'Prix Alpha : '+fmtTao(Number(item.parsed.y)/taoRate(),7):' '+item.dataset.label+' : '+signed(item.parsed.y,2)+' pb';const op=item.raw?.operation||{};const parts=[];if(op.amount!==null&&op.amount!==undefined)parts.push(fmt(op.amount,6)+' τ');if(op.alphaAmount!==null&&op.alphaAmount!==undefined)parts.push(fmt(op.alphaAmount,3)+' α');return item.dataset.label+' · '+(parts.join(' / ')||'volume non communiqué');}
          }}
        },
        scales:{
          x:{stacked:true,ticks:{color:'#91a2b9',maxTicksLimit:10,maxRotation:0},grid:{display:false}},
          y:{stacked:true,position:'left',ticks:{color:'#91a2b9',callback:v=>fmt(v,0)+' pb'},grid:{color:'rgba(137,155,184,.12)',drawBorder:false},title:{display:true,text:'Contribution au rendement logarithmique · points de base',color:'#aebed2',font:{size:10}}},
          price:{type:'linear',position:'right',grid:{drawOnChartArea:false},ticks:{color:'#d7dfeb',callback:v=>fmtTao(Number(v)/taoRate(),4)},title:{display:true,text:'Prix Alpha · '+(window.__tzCurrencyMode==='usd'?'USD':'TAO'),color:'#d7dfeb',font:{size:10}}}
        }
      }
    });
    const first=rows[0],last=rows[rows.length-1],change=Number(last.log_return_bps);
    const coverage=rows.filter(row=>row.coverage?.is_final).length;
    const residual=rows.reduce((sum,row)=>sum+Math.abs(Number(row.components_bps?.residual||0)),0);
    $('tz-price-attribution-stats').innerHTML=
      '<div class="tz-pa-stat"><span>Variation logarithmique cumulée</span><strong class="'+(change>=0?'pos':'neg')+'">'+signed(change,1)+' pb</strong></div>'+
      '<div class="tz-pa-stat"><span>Prix début → fin</span><strong>'+fmt(first.price_open,6)+' → '+fmt(last.price_close,6)+' τ</strong></div>'+
      '<div class="tz-pa-stat"><span>Intervalles finalisés</span><strong>'+coverage+' / '+rows.length+'</strong></div>'+
      '<div class="tz-pa-stat"><span>Résiduel absolu cumulé</span><strong>'+fmt(residual,1)+' pb</strong></div>';
    if(data.source==='taoswap_ohlcv_fallback'){
      $('tz-price-attribution-status').textContent='SN '+netuid+' · '+rows.length+' intervalles · prix et rendements observés par TaoSwap. L’attribution par acteur n’est pas publiée par cette source : le rendement reste donc intégralement dans « Résiduel ». ';
      $('tz-price-attribution-method').textContent='Source principale TaoSwap · bougies OHLCV. Aucune contribution protocole, utilisateur ou inter-subnet n’est inventée. L’attribution exacte Bittensor.ai n’a pas été disponible ; seuls le prix et son rendement vérifiés sont affichés.';
    }else{
      $('tz-price-attribution-status').textContent='SN '+netuid+' · '+rows.length+' intervalles · '+(grain==='hour'?'granularité horaire':'granularité quotidienne')+'. Les contributions sont exprimées en points de base logarithmiques et se réconcilient avec le rendement de chaque intervalle.';
      $('tz-price-attribution-method').textContent='Source Bittensor.ai · base protocole exacte par bloc : '+(rows.every(row=>row.coverage?.protocol_basis==='exact_per_block')?'confirmée':'couverture protocole partielle')+'. Les intervalles non finalisés ou résiduels restent visibles ; aucune contribution manquante n’est remplacée par zéro.';
    }
  }
  function setOwnerStatus(message) { const el=$('tz-owner-attribution-status'); if(el) el.textContent=message; }
  async function loadOwnerFlows(netuid,period,range,requestId,chartGrain) {
    const key='owner|'+netuid+'|'+period+'|'+range.start+'|'+range.end;
    let payload=cache.get(key);
    if(!payload) {
      let cursor=null,pages=0,events=[],fundedEvents=[],owner=null,hasMore=false,source=null,quality=null,coverageComplete=null,coverageFrom=null,fundedWalletsChecked=0,fundedWalletsLimited=false;
      const seenCursors=new Set();
      do {
        const params=new URLSearchParams({netuid:String(netuid),limit:'100',start:range.start,end:range.end});
        if(cursor) params.set('cursor',cursor);
        const page=await fetchJson('/api/owner-events?'+params.toString(),25000);
        if(requestId!==activeRequest||Number(window.__tzSelectedSubnet)!==netuid) return;
        if(page.owner&&owner&&page.owner!==owner) throw new Error('Changement d’identité owner pendant la pagination.');
        owner=page.owner||owner;source=page.source||source;quality=page.ownerDataQuality||quality;if(page.coverageComplete!==undefined)coverageComplete=page.coverageComplete;if(page.coverageFrom)coverageFrom=page.coverageFrom;
        events.push(...(Array.isArray(page.events)?page.events:[]));fundedEvents.push(...(Array.isArray(page.fundedEvents)?page.fundedEvents:[]));fundedWalletsChecked=Math.max(fundedWalletsChecked,Number(page.fundedWalletsChecked)||0);fundedWalletsLimited=fundedWalletsLimited||page.fundedWalletsLimited===true;
        const next=page.nextCursor||null;
        hasMore=!!page.hasMore;
        pages++;
        if(!next||seenCursors.has(next)){cursor=null;break;}
        seenCursors.add(next);cursor=next;
      } while(cursor&&pages<100);
      payload={owner,events,fundedEvents,source,quality,coverageComplete,coverageFrom,fundedWalletsChecked,fundedWalletsLimited,truncated:!!cursor||hasMore,pages};
      cache.set(key,payload);
    }
    if(requestId!==activeRequest||Number(window.__tzSelectedSubnet)!==netuid) return;
    const cfg=periodConfig[period],grain=chartGrain||cfg.grain;
    const buys=new Map(),sells=new Map(),transferIns=new Map(),transferOuts=new Map(),buyEvents=[],sellEvents=[],fundedSellEvents=[];let buyTotal=0,sellTotal=0,fundedSellTotal=0,transferInAlpha=0,transferOutAlpha=0,transfersIn=0,transfersOut=0,buyCount=0,sellCount=0,fundedSellCount=0;const buyCounts=new Map(),sellCounts=new Map();
    for(const event of payload.events||[]) {
      const action=String(event.action||event.category||'').toLowerCase();
      const direction=String(event.direction||'').toLowerCase();
      // TaoSwap alpha_swap_out is an Alpha sale through a swap, not a wallet transfer.
      // Keep alpha_move/alpha_transfer in the separate transfer counters.
      const isSwapSell=action==='swap'&&['outgoing','out','outbound','sent'].includes(direction);
      const isSwapBuy=action==='swap'&&['incoming','in','inbound','received'].includes(direction);
      if(action==='transfer'||action==='alpha_move'||action==='alpha_transfer') {
        const time=event.timestamp||event.time||event.created_at,keyAt=bucketKey(time,grain);
        const rawAlpha=event.alpha_amount_rao??event.amount_alpha_rao??event.alpha_rao;
        const alpha=rawAlpha!==null&&rawAlpha!==undefined?Number(rawAlpha)/1e9:Number(event.amount_alpha);
        if(direction==='incoming'){transfersIn++;if(Number.isFinite(alpha)&&alpha>0){transferInAlpha+=alpha;if(keyAt)transferIns.set(keyAt,(transferIns.get(keyAt)||0)+alpha);}}
        else if(direction==='outgoing'){transfersOut++;if(Number.isFinite(alpha)&&alpha>0){transferOutAlpha+=alpha;if(keyAt)transferOuts.set(keyAt,(transferOuts.get(keyAt)||0)+alpha);}}
        continue;
      }
      const isBuy=['buy','stake','alpha_buy'].includes(action)||isSwapBuy,isSell=['sell','unstake','alpha_sell'].includes(action)||isSwapSell;
      if(!isBuy&&!isSell) continue;
      const time=event.timestamp||event.time||event.created_at,keyAt=bucketKey(time,grain);if(!keyAt) continue;
      const raw=event.tao_amount_rao??event.amount_tao_rao??event.tao_rao;
      const amount=raw!==null&&raw!==undefined?Number(raw)/1e9:Number(event.value_tao??event.amount_tao??event.tao_amount);
      const rawAlpha=event.alpha_amount_rao??event.amount_alpha_rao??event.alpha_rao;
      const alphaAmount=rawAlpha!==null&&rawAlpha!==undefined?Number(rawAlpha)/1e9:Number(event.amount_alpha);
      // Keep every real buy/sell marker even when TaoSwap only supplies Alpha
      // volume and no TAO consideration for that ledger row.
      if((!Number.isFinite(amount)||amount<=0)&&(!Number.isFinite(alphaAmount)||alphaAmount<=0)) continue;
      const target=isBuy?buys:sells;const countTarget=isBuy?buyCounts:sellCounts;
      if(Number.isFinite(amount)&&amount>0){target.set(keyAt,(target.get(keyAt)||0)+amount);if(isBuy)buyTotal+=amount;else sellTotal+=amount;}
      countTarget.set(keyAt,(countTarget.get(keyAt)||0)+1);
      (isBuy?buyEvents:sellEvents).push({time:new Date(time),key:keyAt,amount:Number.isFinite(amount)&&amount>0?amount:null,alphaAmount:Number.isFinite(alphaAmount)&&alphaAmount>0?alphaAmount:null,event});
      if(isBuy)buyCount++;else sellCount++;
    }
    for(const event of payload.fundedEvents||[]){
      const time=event.timestamp||event.time||event.created_at,keyAt=bucketKey(time,grain);if(!keyAt)continue;
      const raw=event.tao_amount_rao??event.amount_tao_rao??event.tao_rao;
      const amount=raw!==null&&raw!==undefined?Number(raw)/1e9:Number(event.value_tao??event.amount_tao??event.tao_amount);
      const rawAlpha=event.alpha_amount_rao??event.amount_alpha_rao??event.alpha_rao;
      const alphaAmount=rawAlpha!==null&&rawAlpha!==undefined?Number(rawAlpha)/1e9:Number(event.amount_alpha);
      if((!Number.isFinite(amount)||amount<=0)&&(!Number.isFinite(alphaAmount)||alphaAmount<=0))continue;
      if(Number.isFinite(amount)&&amount>0)fundedSellTotal+=amount;
      fundedSellCount++;
      fundedSellEvents.push({time:new Date(time),key:keyAt,amount:Number.isFinite(amount)&&amount>0?amount:null,alphaAmount:Number.isFinite(alphaAmount)&&alphaAmount>0?alphaAmount:null,event});
    }
    const data=cache.get(netuid+'|'+period);
    const rows=data?.buckets||[];
    // Must match renderAttribution() labels byte-for-byte; Chart.js uses a
    // category axis, so an hour label without minutes does not match the candle.
    const labels=rows.map(row=>{const d=new Date(row.start_time);return grain==='hour'?d.toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'UTC'}):d.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',timeZone:'UTC'});});
    if(impactChart&&rows.length) {
      impactChart.data.datasets=impactChart.data.datasets.filter(dataset=>!dataset.ownerAction);
      const rowIndexByBucket=new Map(rows.map((row,index)=>[bucketKey(row.start_time,grain),index]));
      const addOwnerMarkers=(action,label,color,style,operations)=>({
        type:'line',label,
        // The chart uses a category x-axis. Use the actual category label,
        // not a numeric x coordinate (which Chart.js cannot place here).
        data:operations.map((operation,index)=>{
          const rowIndex=rowIndexByBucket.get(operation.key);
          if(rowIndex===undefined)return null;
          const basePrice=Number(rows[rowIndex].price_close);
          const stackOffset=((index%5)-2)*Math.max(Math.abs(basePrice)*0.0015,0.00000001);
          return {x:labels[rowIndex],y:basePrice+stackOffset,event:operation.event,operation};
        }).filter(Boolean),
        parsing:{xAxisKey:'x',yAxisKey:'y'},
        yAxisID:'price',showLine:false,borderColor:color,backgroundColor:color,
        pointRadius:6,pointHoverRadius:10,pointHitRadius:14,
        pointStyle:style,borderWidth:1.5,order:0,ownerAction:action
      });
      impactChart.data.datasets.push(
        addOwnerMarkers('buy','Achats Owner · une marque par opération','#e4c34d','triangle',buyEvents),
        addOwnerMarkers('sell','Ventes Owner · une marque par opération','#d66bb4','rectRot',sellEvents),\n        addOwnerMarkers('funded','Ventes portefeuilles financés · provisoire','#61b6e8','circle',fundedSellEvents)
      );
      impactChart.update('none');
    }
    const net=buyTotal-sellTotal;
    $('tz-owner-attribution-stats').innerHTML=
      '<div class="tz-pa-stat"><span>Owner Buy observé</span><strong style="color:#e4c34d">'+fmtTao(buyTotal,2)+' · '+buyCount+'</strong></div>'+
      '<div class="tz-pa-stat"><span>Owner Sell observé</span><strong style="color:#d66bb4">'+fmtTao(sellTotal,2)+' · '+sellCount+'</strong></div>'+
      '<div class="tz-pa-stat"><span>Funded · ventes observées</span><strong style="color:#61b6e8">'+fmtTao(fundedSellTotal,2)+' · '+fundedSellCount+'</strong></div>'+
      '<div class="tz-pa-stat"><span>Solde net owner</span><strong class="'+(net>=0?'pos':'neg')+'">'+signed(net,2)+' τ</strong></div>'+
      '<div class="tz-pa-stat"><span>Transferts Alpha · hors pool</span><strong>'+transfersIn+' entrées · '+fmt(transferInAlpha,2)+' α / '+transfersOut+' sorties · '+fmt(transferOutAlpha,2)+' α</strong></div>';
    setOwnerStatus((payload.owner?'Owner vérifié · ':'Owner non identifié · ')+(payload.source||'source non précisée')+(payload.coverageComplete===false?' · couverture historique incomplète':'')+(payload.coverageFrom?' · couverture depuis '+new Date(payload.coverageFrom).toLocaleDateString('fr-FR'):'')+(payload.truncated?' · pagination limitée':'')+'. '+(buyCount+sellCount?'Achats/ventes owner détectés.':'Aucun achat/vente owner détecté dans les événements retournés ; cela ne prouve pas une absence d’activité.')+' Les marqueurs Achat/Vente Owner sont placés sur le chemin de prix ; leur volume TAO et le nombre d’opérations sont visibles au survol. La source ne publie pas leur impact exact séparément en points de base : ils ne sont donc pas retranchés des achats/ventes utilisateurs et ne sont pas comptés deux fois. Les transferts Alpha restent hors pool. Les ventes Funded sont affichées séparément et restent indicatives : les distributions et airdrops doivent être exclus après validation de leur origine. Portefeuilles contrôlés : '+(payload.fundedWalletsChecked||0)+(payload.fundedWalletsLimited?' (liste limitée)':'')+'.');
  }
  async function selectPeriod(period) {
    if(!periodConfig[period]) return;
    activePeriod=period;activeRequest++;const requestId=activeRequest,netuid=Number(window.__tzSelectedSubnet);
    document.querySelectorAll('[data-tz-pa-period]').forEach(button=>button.classList.toggle('active',button.dataset.tzPaPeriod===period));
    if(!Number.isInteger(netuid)||netuid<1) return;
    $('tz-price-attribution-status').textContent='Chargement de la décomposition du prix…';
    $('tz-owner-attribution-status').textContent='Chargement des mouvements owner…';
    try { await loadAttribution(netuid,period,requestId); }
    catch(error) { if(requestId===activeRequest) $('tz-price-attribution-status').textContent='Décomposition indisponible : '+error.message; }
  }
  function init() {
    if(!$(rootId)) return;
    document.querySelectorAll('[data-tz-pa-period]').forEach(button=>button.addEventListener('click',()=>selectPeriod(button.dataset.tzPaPeriod)));
    window.addEventListener('tz-subnet-selected',()=>{activeNetuid=Number(window.__tzSelectedSubnet);selectPeriod(activePeriod);});
    const modal=$('modal');
    if(modal) modal.addEventListener('transitionend',()=>{if(modal.classList.contains('open')&&Number(window.__tzSelectedSubnet)!==activeNetuid){activeNetuid=Number(window.__tzSelectedSubnet);selectPeriod(activePeriod);}});
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
})();
