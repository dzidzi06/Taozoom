const keyCooldownUntil = new Map();
module.exports = async function handler(req,res){
 let raw=String((req.query&&req.query.path)||'');
 // Vercel peut transmettre le paramètre path encore percent-encodé : normaliser avant le routage.
 for(let i=0;i<3;i++){try{const decoded=decodeURIComponent(raw);if(decoded===raw)break;raw=decoded}catch(_){break}}
 while(raw.startsWith('/'))raw=raw.slice(1);
 let upstream,authHeaders={accept:'application/json'},cacheHeader='s-maxage=20, stale-while-revalidate=60, stale-if-error=604800',keySlot=0;
 try{
  if(raw.startsWith('bittensor-ai/')){
   const route=raw.slice('bittensor-ai/'.length);
   const parsed=new URL('https://api.bittensor.ai/api/v2/'+route);
   const p=parsed.pathname.slice('/api/v2/'.length).split('/').filter(Boolean);
   const isDirectory=p.length===1&&p[0]==='subnets';
   const isFunds=p.length===3&&p[0]==='subnets'&&/^\d+$/.test(p[1])&&Number(p[1])>0&&p[2]==='funds';
   const isRevenue=p.length===3&&p[0]==='subnets'&&/^\d+$/.test(p[1])&&Number(p[1])>0&&p[2]==='revenue';
   const isGammaNetwork=p.length===1&&p[0]==='gamma';
   const isGammaSummary=p.length===3&&p[0]==='subnets'&&/^\d+$/.test(p[1])&&Number(p[1])>0&&p[2]==='gamma';
   const isGammaActivity=p.length===4&&p[0]==='subnets'&&/^\d+$/.test(p[1])&&Number(p[1])>0&&p[2]==='gamma'&&p[3]==='activity';
   const isHolderDaily=p.length===4&&p[0]==='subnets'&&/^\d+$/.test(p[1])&&Number(p[1])>0&&p[2]==='holders'&&p[3]==='daily';
   const isPriceAttribution=p.length===3&&p[0]==='subnets'&&/^\d+$/.test(p[1])&&Number(p[1])>0&&p[2]==='price-attribution';
   if(!isDirectory&&!isFunds&&!isRevenue&&!isGammaNetwork&&!isGammaSummary&&!isGammaActivity&&!isHolderDaily&&!isPriceAttribution){res.status(404).json({error:'Not found'});return;}
   if(!process.env.BITTENSOR_AI_API_KEY&&!process.env.BITTENSOR_AI_API_KEY_2&&!process.env.BITTENSOR_AI_API_KEY_3){res.status(503).json({error:'No Bittensor.ai API key is configured'});return;}
   const allowed=isDirectory?['include','sort','order','limit','cursor']:isRevenue?['from_day','to_day']:isGammaNetwork?['days','from_day','to_day']:isGammaActivity?['kind','limit','cursor']:isHolderDaily?['days']:isPriceAttribution?['grain','from_time','to_time']:['sort'];
   if(isRevenue||isGammaNetwork){for(const key of ['from_day','to_day']){const value=parsed.searchParams.get(key);if(value&&!/^\d{4}-\d{2}-\d{2}$/.test(value)){res.status(400).json({error:'Invalid date parameter'});return;}}}
   if(isGammaNetwork){const days=parsed.searchParams.get('days');if(days&&(!/^\d+$/.test(days)||Number(days)<1||Number(days)>367)){res.status(400).json({error:'Invalid Gamma days parameter'});return;}if(parsed.searchParams.has('from_day')&&parsed.searchParams.has('days')){res.status(400).json({error:'Use days or from_day, not both'});return;}}
   if(isHolderDaily){const days=parsed.searchParams.get('days');if(days&&(!/^\d+$/.test(days)||Number(days)<1||Number(days)>366)){res.status(400).json({error:'Invalid holders history days'});return;}}
   if(isPriceAttribution){const grain=parsed.searchParams.get('grain')||'day';if(!['day','hour'].includes(grain)){res.status(400).json({error:'Invalid price attribution grain'});return;}for(const key of ['from_time','to_time']){const value=parsed.searchParams.get(key);if(!value)continue;if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)){res.status(400).json({error:'Invalid price attribution time'});return;}const d=new Date(value);if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,19)!==value.slice(0,19)||(grain==='day'&&(d.getUTCHours()||d.getUTCMinutes()||d.getUTCSeconds()||d.getUTCMilliseconds()))||(grain==='hour'&&(d.getUTCMinutes()||d.getUTCSeconds()||d.getUTCMilliseconds()))){res.status(400).json({error:'Price attribution time must align with its grain in UTC'});return;}}}
   if(isGammaActivity){
    const kind=parsed.searchParams.get('kind'),limit=parsed.searchParams.get('limit'),cursor=parsed.searchParams.get('cursor');
    if(kind&&!['minted','emission_minted','spent','spend_skipped','moved','deposit_closed','spender_set','daily_spend_cap_set','transferred','withdrawn','deposited'].includes(kind)){res.status(400).json({error:'Invalid Gamma activity kind'});return;}
    if(limit&&(!/^\d+$/.test(limit)||Number(limit)<1||Number(limit)>100)){res.status(400).json({error:'Invalid Gamma activity limit'});return;}
    if(cursor&&cursor.length>400){res.status(400).json({error:'Invalid Gamma activity cursor'});return;}
   }
   for(const key of parsed.searchParams.keys())if(!allowed.includes(key)){res.status(400).json({error:'Invalid query parameter'});return;}
   // Stable key assignment by subnet keeps one canonical CDN cache key across all visitors.
   keySlot=(isFunds||isRevenue||isGammaSummary||isGammaActivity||isHolderDaily||isPriceAttribution)?Number(p[1])%3:0;
   authHeaders.authorization='Bearer '+(process.env.BITTENSOR_AI_API_KEY||process.env.BITTENSOR_AI_API_KEY_2);
   upstream=parsed;
   const includes=parsed.searchParams.get('include')?.split(',')||[];
   const hasBuyback=includes.includes('buyback'),hasEmission=includes.includes('emission');
   cacheHeader=isGammaNetwork?'s-maxage=14400, stale-while-revalidate=1800, stale-if-error=604800':(isGammaActivity||isHolderDaily)?'s-maxage=14400, stale-while-revalidate=1800, stale-if-error=604800':isPriceAttribution?'s-maxage=900, stale-while-revalidate=1800, stale-if-error=86400':isGammaSummary?'s-maxage=14400, stale-while-revalidate=1800, stale-if-error=604800':(isFunds||isRevenue||hasBuyback||hasEmission)?'s-maxage=14400, stale-while-revalidate=1800, stale-if-error=604800':'s-maxage=1800, stale-while-revalidate=300, stale-if-error=604800';
  }else if(raw.startsWith('taomarketcap/')){
   const route=raw.slice('taomarketcap/'.length);
   const parsed=new URL('https://api.taomarketcap.com/public/v1/'+route);
   const parts=parsed.pathname.slice('/public/v1/'.length).split('/').filter(Boolean);
    const isTable=parts.length===2&&parts[0]==='subnets'&&parts[1]==='table';
   const isNeurons=parts.length===3&&parts[0]==='subnets'&&parts[1]==='neurons'&&/^\d+$/.test(parts[2]);
   const isHolders=parts.length===3&&parts[0]==='accounts'&&parts[1]==='subnet-holders'&&/^\d+$/.test(parts[2]);
   if(!isTable&&!isNeurons&&!isHolders){res.status(404).json({error:'Not found'});return;}
   if((isTable||isNeurons)&&parsed.searchParams.size){res.status(400).json({error:'Invalid neurons query'});return;}
   if(isHolders){
    const limit=parsed.searchParams.get('limit'),offset=parsed.searchParams.get('offset'),orderBy=parsed.searchParams.get('order_by'),sort=parsed.searchParams.get('sort');
    if(limit&&(!/^\d+$/.test(limit)||Number(limit)<1||Number(limit)>100)||offset&&(!/^\d+$/.test(offset)||Number(offset)>100000)||orderBy&&orderBy!=='rank'||sort&&!['asc','desc'].includes(sort)){res.status(400).json({error:'Invalid holders query'});return;}
    for(const key of parsed.searchParams.keys())if(!['limit','offset','order_by','sort'].includes(key)){res.status(400).json({error:'Invalid holders query parameter'});return;}
   }
   upstream=parsed;
   cacheHeader=(isTable||isSubnetValidators)?'s-maxage=900, stale-while-revalidate=1800, stale-if-error=604800':'s-maxage=300, stale-while-revalidate=1800, stale-if-error=604800';
}else if(raw.startsWith('taoswap/')){
   const route=raw.slice('taoswap/'.length);
   const parsed=new URL('https://api.taoswap.org/'+route);
   const parts=parsed.pathname.split('/').filter(Boolean);
   const isList=parts.length===2&&parts[0]==='v1'&&parts[1]==='beta-baskets';
   const isSubnets=parts.length===3&&parts[0]==='v1'&&parts[1]==='beta-baskets'&&parts[2]==='subnets';
   const isSwaps=parts.length===4&&parts[0]==='v1'&&parts[1]==='beta-baskets'&&/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(parts[2])&&parts[3]==='swaps';
   const isMetrics=parts.length===1&&parts[0]==='network-metrics';
   const isMetricsHistory=parts.length===2&&parts[0]==='network-metrics'&&parts[1]==='history';
   const isGamma=parts.length===2&&parts[0]==='v1'&&parts[1]==='gamma';
   const isGammaServices=parts.length===3&&parts[0]==='v1'&&parts[1]==='gamma'&&parts[2]==='services';
    const isSubnetDetails=parts.length===3&&parts[0]==='v2'&&parts[1]==='subnets'&&/^\d+$/.test(parts[2]);
    const isSubnetHistory=parts.length===4&&parts[0]==='v2'&&parts[1]==='subnets'&&/^\d+$/.test(parts[2])&&parts[3]==='history';
    const isSubnetList=parts.length===2&&parts[0]==='v2'&&parts[1]==='subnets';
    const isSubnetPriceHistory=parts.length===1&&parts[0]==='subnet-price-history';
    const isTrades=parts.length===1&&parts[0]==='trades';
    const isSubnetRegistrations=parts.length===4&&parts[0]==='v2'&&parts[1]==='subnets'&&/^\d+$/.test(parts[2])&&parts[3]==='registrations';
    const isSubnetValidators=parts.length===4&&parts[0]==='v2'&&parts[1]==='subnets'&&/^\d+$/.test(parts[2])&&parts[3]==='validators';
    const isEvents=parts.length===1&&parts[0]==='events';
    if(isSubnetDetails){
     const allowed=['account','after','delegators','group_by','mechid','omit','page','page_size','parents','search','sort_by','sort_dir'];
     for(const key of parsed.searchParams.keys())if(!allowed.includes(key)){res.status(400).json({error:'Invalid subnet detail query parameter'});return;}
     const page=parsed.searchParams.get('page'),size=parsed.searchParams.get('page_size'),mechid=parsed.searchParams.get('mechid');
     if(page&&(!/^\d+$/.test(page)||Number(page)<1)||size&&(!/^\d+$/.test(size)||Number(size)<1||Number(size)>500)||mechid&&!/^\d+$/.test(mechid)){res.status(400).json({error:'Invalid subnet pagination or mechanism parameter'});return;}
     const omit=parsed.searchParams.get('omit');
     if(omit&&omit.split(',').some(item=>!['neurons','conviction','hyperparameters'].includes(item))){res.status(400).json({error:'Invalid subnet detail omit parameter'});return;}
    }
    if(isSubnetHistory){for(const key of parsed.searchParams.keys())if(!['date_from','date_to','days'].includes(key)){res.status(400).json({error:'Invalid subnet history query parameter'});return;}const days=parsed.searchParams.get('days');if(days&&days!=='all'&&(!/^\d+$/.test(days)||Number(days)<1||Number(days)>730)){res.status(400).json({error:'Invalid subnet history days'});return;}}
   if(isSubnetPriceHistory){for(const key of parsed.searchParams.keys())if(!['from','to','netuid','resolution','limit'].includes(key)){res.status(400).json({error:'Invalid subnet price history query parameter'});return;}const netuid=parsed.searchParams.get('netuid'),resolution=parsed.searchParams.get('resolution'),limit=parsed.searchParams.get('limit');if(!netuid||!/^\d+$/.test(netuid)||resolution&&!['1','5','15','30','60','240','D','W'].includes(resolution)||limit&&(!/^\d+$/.test(limit)||Number(limit)<1||Number(limit)>10000)){res.status(400).json({error:'Invalid subnet price history parameters'});return;}}
   if(isTrades){const allowed=['before','coldkey','date_from','date_to','hotkey','max_value_rao','min_value_rao','moves','netuid','operation','page','page_size','previous_subnets','side','validator'];for(const key of parsed.searchParams.keys())if(!allowed.includes(key)){res.status(400).json({error:'Invalid trades query parameter'});return;}const page=parsed.searchParams.get('page'),size=parsed.searchParams.get('page_size'),netuid=parsed.searchParams.get('netuid');if(page&&(!/^\d+$/.test(page)||Number(page)<1)||size&&(!/^\d+$/.test(size)||Number(size)<1||Number(size)>200)||netuid&&!/^\d+$/.test(netuid)){res.status(400).json({error:'Invalid trades pagination or netuid'});return;}}
   if(isSubnetRegistrations&&parsed.searchParams.size){res.status(400).json({error:'Invalid subnet registrations query parameter'});return;}
    if(isSubnetValidators){
     const allowed=['mechid','page','page_size','parents','sort_by','sort_dir'];
     for(const key of parsed.searchParams.keys())if(!allowed.includes(key)){res.status(400).json({error:'Invalid subnet validators query parameter'});return;}
     const page=parsed.searchParams.get('page'),size=parsed.searchParams.get('page_size'),mechid=parsed.searchParams.get('mechid');
     if(page&&(!/^\d+$/.test(page)||Number(page)<1)||size&&(!/^\d+$/.test(size)||Number(size)<1||Number(size)>500)||mechid&&!/^\d+$/.test(mechid)){res.status(400).json({error:'Invalid subnet validators pagination'});return;}
     const dir=parsed.searchParams.get('sort_dir');
     if(dir&&!['asc','desc'].includes(dir)){res.status(400).json({error:'Invalid subnet validators sort direction'});return;}
    }
   if(!isList&&!isSubnets&&!isSwaps&&!isMetrics&&!isMetricsHistory&&!isGamma&&!isGammaServices&&!isSubnetDetails&&!isSubnetHistory&&!isSubnetPriceHistory&&!isTrades&&!isSubnetList&&!isSubnetRegistrations&&!isSubnetValidators&&!isEvents){res.status(404).json({error:'Not found'});return;}
   if(isMetricsHistory){for(const key of parsed.searchParams.keys())if(!['date_from','date_to','resolution'].includes(key)){res.status(400).json({error:'Invalid query parameter'});return;}}
   if(isGamma){
    const allowed=['account','changes','hotkey','netuid','page','page_size','search','service','transfers'];
    for(const key of parsed.searchParams.keys())if(!allowed.includes(key)){res.status(400).json({error:'Invalid Gamma query parameter'});return;}
    const netuid=parsed.searchParams.get('netuid'),page=parsed.searchParams.get('page'),size=parsed.searchParams.get('page_size');
    if(!netuid||!/^\d+$/.test(netuid)||Number(netuid)<1||page&&(!/^\d+$/.test(page)||Number(page)<1)||size&&(!/^\d+$/.test(size)||Number(size)<1||Number(size)>100)){res.status(400).json({error:'Invalid Gamma query parameter'});return;}
    for(const key of ['changes']){const value=parsed.searchParams.get(key);if(value!==null&&value!=='true'&&value!=='false'){res.status(400).json({error:'Invalid Gamma changes parameter'});return;}}
   }
   if(isEvents){
    const allowed=['block','from_block','method','page','page_size','section','to_block'];
    for(const key of parsed.searchParams.keys())if(!allowed.includes(key)){res.status(400).json({error:'Invalid chain events query parameter'});return;}
    for(const key of ['block','from_block','page','page_size','to_block']){
     const value=parsed.searchParams.get(key);
     if(value!==null&&(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||(key==='page'&&Number(value)<1)||(key==='page_size'&&(Number(value)<1||Number(value)>100)))){res.status(400).json({error:'Invalid chain events '+key+' parameter'});return;}
    }
    for(const key of ['method','section']){const value=parsed.searchParams.get(key);if(value!==null&&!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value)){res.status(400).json({error:'Invalid chain events '+key+' parameter'});return;}}
   }
   upstream=parsed;
   if(isList||isSubnets)cacheHeader='s-maxage=900, stale-while-revalidate=1800, stale-if-error=604800';
   else if(isGamma||isGammaServices)cacheHeader='s-maxage=600, stale-while-revalidate=1800, stale-if-error=604800';
    else if(isSubnetDetails||isSubnetList||isSubnetValidators||isSubnetRegistrations)cacheHeader='s-maxage=900, stale-while-revalidate=1800, stale-if-error=604800';
   else if(isSubnetHistory)cacheHeader='s-maxage=1800, stale-while-revalidate=3600, stale-if-error=604800';
   else if(isSubnetPriceHistory)cacheHeader='s-maxage=900, stale-while-revalidate=1800, stale-if-error=604800';
   else if(isTrades)cacheHeader='s-maxage=60, stale-while-revalidate=300, stale-if-error=604800';
   else if(isEvents)cacheHeader='s-maxage=300, stale-while-revalidate=900, stale-if-error=604800';
   else if(isMetrics||isMetricsHistory)cacheHeader='s-maxage=60, stale-while-revalidate=300, stale-if-error=604800';
  }else{
   const route=raw.startsWith('data/v1/')?raw.slice(8):raw;
   const parsed=new URL('https://api.tao.com/data/v1/'+route);
   const p=parsed.pathname.slice('/data/v1/'.length).split('/').filter(Boolean);
   const isNetwork=(p.length===2&&p[0]==='subnets'&&p[1]==='latest')
    ||(p.length===2&&p[0]==='subnet-pools'&&p[1]==='latest')
    ||(p.length===3&&p[0]==='tao'&&p[1]==='price'&&p[2]==='latest')
    ||(p.length===2&&p[0]==='subnet-emissions'&&p[1]==='latest');
   const validNetuid=p[0]==='subnets'&&/^\d+$/.test(p[1]);
   const isSubnet=validNetuid&&((p.length===3&&p[2]==='metagraph')||(p.length===4&&p[2]==='validators'&&p[3]==='latest')||(p.length===4&&p[2]==='holders'&&p[3]==='top'));
   const isBittensor=p.length===4&&p[0]==='bittensor'&&p[1]==='subnets'&&/^\d+$/.test(p[2])&&['trades','trading-volume','economics','conviction','prices'].includes(p[3]);
   if(!isNetwork&&!isSubnet&&!isBittensor){res.status(404).json({error:'Not found'});return;}
   upstream=parsed;
   // Shared CDN cache: stale-while-revalidate keeps the 4h refresh window; stale-if-error preserves the last successful response for up to 7 days during origin failures.
   cacheHeader=isNetwork?'s-maxage=60, stale-while-revalidate=14400, stale-if-error=604800':isSubnet?'s-maxage=30, stale-while-revalidate=3600, stale-if-error=604800':'s-maxage=60, stale-while-revalidate=14400, stale-if-error=604800';
  }
 }catch(e){res.status(400).json({error:'Invalid path'});return;}
 // Durable Plan A: serve scheduled market snapshots from TaoZoom's own Supabase store.
 // If a snapshot is aging, try the live provider; retain it as Plan C for provider outages.
 const snapshotRoute = (() => {
  if(raw==='subnets/latest') return {dataset:'subnet_metrics',freshSeconds:5*60*60,cacheSeconds:3600};
  if(raw==='subnet-pools/latest') return {dataset:'subnet_pools',freshSeconds:5*60*60,cacheSeconds:3600};
  if(raw==='subnet-emissions/latest') return {dataset:'subnet_emissions',freshSeconds:5*60*60,cacheSeconds:3600};
  if(raw==='tao/price/latest') return {dataset:'tao_price',freshSeconds:30*60,cacheSeconds:900};
  if(raw==='taoswap/network-metrics'||raw==='taoswap/network-metrics/') return {dataset:'taoswap_network_metrics',freshSeconds:30*60,cacheSeconds:600};
  if(raw==='taoswap/v2/subnets/'||raw==='taoswap/v2/subnets') return {dataset:'taoswap_subnets',freshSeconds:5*60*60,cacheSeconds:3600};
  // This 30-day history is refreshed daily and is about 815 KB. A six-hour
  // shared cache avoids repeatedly transferring the same large payload.
  if(raw.startsWith('taoswap/network-metrics/history/')){
   const requested=new URL('https://api.taoswap.org/'+raw.slice('taoswap/'.length));
   const requestedFrom=Date.parse(requested.searchParams.get('date_from')||'');
   const requestedTo=Date.parse(requested.searchParams.get('date_to')||'');
   const span=requestedTo-requestedFrom;
   // Short windows need live hourly data; the durable snapshot is daily and only spans 30 days.
   if(Number.isFinite(span)&&span<=7*86400000)return null;
   if(Number.isFinite(requestedFrom)&&requestedFrom<Date.now()-30*86400000)return null;
   return {dataset:'taoswap_network_history_30d',freshSeconds:26*60*60,cacheSeconds:6*60*60};
  }
  return null;
 })();
 let durableSnapshot=null;
 async function readDurableSnapshot(){
  if(!snapshotRoute) return false;
  const supabaseUrlRaw=process.env.SUPABASE_URL||'https://pathzbfbsgztwgdhkvxp.supabase.co';
  const supabaseUrl=supabaseUrlRaw.endsWith('/')?supabaseUrlRaw.slice(0,-1):supabaseUrlRaw;
  // This is a public Supabase publishable key; RLS still controls all table access.
  let publicKey='sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen';
  try{
   const parsed=JSON.parse(process.env.SUPABASE_PUBLISHABLE_KEYS||'{}');
   publicKey=parsed.default||publicKey;
  }catch(_){}
  if(!supabaseUrl||!publicKey) return false;
  const query=new URLSearchParams({
   select:'payload,captured_at,snapshot_slot',
   dataset:'eq.'+snapshotRoute.dataset,
   order:'snapshot_slot.desc',
   limit:'1'
  });
  const response=await fetch(supabaseUrl+'/rest/v1/taozoom_market_snapshots?'+query.toString(),{
   headers:{apikey:publicKey,Authorization:'Bearer '+publicKey,Accept:'application/json'},
   signal:AbortSignal.timeout(4500)
  });
  if(!response.ok) throw new Error('Supabase snapshot HTTP '+response.status);
  const rows=await response.json();
  const row=Array.isArray(rows)?rows[0]:null;
  if(!row||!row.payload||typeof row.payload!=='object') return false;
  const captured=Date.parse(row.captured_at||row.snapshot_slot||'');
  if(!Number.isFinite(captured)) return false;
  const ageSeconds=Math.max(0,Math.floor((Date.now()-captured)/1000));
  durableSnapshot={payload:row.payload,capturedAt:new Date(captured).toISOString(),ageSeconds};
  if(ageSeconds<=snapshotRoute.freshSeconds){
   res.setHeader('Content-Type','application/json; charset=utf-8');
   const sharedCacheSeconds=snapshotRoute.cacheSeconds||300;
   res.setHeader('Cache-Control','s-maxage='+sharedCacheSeconds+', stale-while-revalidate=300, stale-if-error=604800');
   res.setHeader('X-TaoZoom-Data-Source','supabase-snapshot');
   res.setHeader('X-TaoZoom-Snapshot-At',durableSnapshot.capturedAt);
   res.setHeader('X-TaoZoom-Snapshot-Age-Seconds',String(ageSeconds));
   res.status(200).send(JSON.stringify(row.payload));
   return true;
  }
  return false;
 }
 try{if(await readDurableSnapshot()) return;}catch(_){/* Live provider remains Plan B. */}
 const configuredKeys=[process.env.BITTENSOR_AI_API_KEY,process.env.BITTENSOR_AI_API_KEY_2,process.env.BITTENSOR_AI_API_KEY_3].filter(Boolean);
 const keys=raw.startsWith('bittensor-ai/')?configuredKeys.map((_,i)=>configuredKeys[(keySlot+i)%configuredKeys.length]):[];
 let response,lastError=null,selectedKey=null;
 try{
  if(keys.length){
   const now=Date.now();
   const ordered=keys.map((key,i)=>({key,index:i})).sort((a,b)=>{
    const ac=keyCooldownUntil.get(a.key)||0,bc=keyCooldownUntil.get(b.key)||0;
    return (ac>now?1:0)-(bc>now?1:0);
   });
   for(let i=0;i<ordered.length;i++){
    const item=ordered[i],key=item.key;
    if((keyCooldownUntil.get(key)||0)>Date.now()&&i<ordered.length-1)continue;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
     response=await fetch(upstream.toString(),{headers:{...authHeaders,authorization:'Bearer '+key},signal:controller.signal});
     selectedKey=key;
    }catch(error){
     lastError=error;
     keyCooldownUntil.set(key,Date.now()+15000);
     continue;
    }finally{clearTimeout(timer);}
    if(response.ok){keyCooldownUntil.delete(key);break;}
    if([401,403].includes(response.status)){
     keyCooldownUntil.set(key,Date.now()+10*60*1000);
     continue;
    }
    if(response.status===429){
     const retry=Number(response.headers.get('retry-after'));
     keyCooldownUntil.set(key,Date.now()+Math.min(15*60*1000,Math.max(60*1000,Number.isFinite(retry)&&retry>0?retry*1000:60*1000)));
     continue;
    }
    if(response.status>=500){
     keyCooldownUntil.set(key,Date.now()+15000);
     continue;
    }
    break;
   }
   if(!response&&lastError)throw lastError;
  }else{
   // Retry transient failures on public market-data origins. Never retry permanent 4xx responses.
   const isCriticalSubnetDirectory=raw==='subnets/latest';
   for(let attempt=0;attempt<(isCriticalSubnetDirectory?1:3);attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),isCriticalSubnetDirectory?8000:12000);
    try{
     response=await fetch(upstream.toString(),{headers:authHeaders,signal:controller.signal});
    }catch(error){
     lastError=error;
     if(attempt===2)throw error;
     await new Promise(resolve=>setTimeout(resolve,400*(attempt+1)));
     continue;
    }finally{clearTimeout(timer);}
    if(response.ok||![429,500,502,503,504].includes(response.status)||attempt===2)break;
    const retryAfter=Number(response.headers.get('retry-after'));
    const pause=Number.isFinite(retryAfter)&&retryAfter>0?Math.min(2500,retryAfter*1000):500*(attempt+1);
    await new Promise(resolve=>setTimeout(resolve,pause));
   }
  }
  if(!response.ok&&durableSnapshot&&durableSnapshot.ageSeconds<=7*86400){
   res.setHeader('Content-Type','application/json; charset=utf-8');
   res.setHeader('Cache-Control','s-maxage=30, stale-while-revalidate=120, stale-if-error=604800');
   res.setHeader('X-TaoZoom-Data-Source','supabase-stale-fallback');
   res.setHeader('X-TaoZoom-Snapshot-At',durableSnapshot.capturedAt);
   res.setHeader('X-TaoZoom-Snapshot-Age-Seconds',String(durableSnapshot.ageSeconds));
   res.status(200).send(JSON.stringify(durableSnapshot.payload));
   return;
  }
  const body=await response.text();
  res.setHeader('Content-Type',response.headers.get('content-type')||'application/json');
  res.setHeader('Cache-Control',response.ok?cacheHeader:'no-store');
  for(const name of ['retry-after','x-ratelimit-limit','x-ratelimit-remaining','x-ratelimit-reset','ratelimit']){const value=response.headers.get(name);if(value)res.setHeader(name,value);}
  res.status(response.status).send(body);
 }catch(e){if(durableSnapshot&&durableSnapshot.ageSeconds<=7*86400){res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','s-maxage=30, stale-while-revalidate=120, stale-if-error=604800');res.setHeader('X-TaoZoom-Data-Source','supabase-stale-fallback');res.setHeader('X-TaoZoom-Snapshot-At',durableSnapshot.capturedAt);res.setHeader('X-TaoZoom-Snapshot-Age-Seconds',String(durableSnapshot.ageSeconds));res.status(200).send(JSON.stringify(durableSnapshot.payload));return;}res.setHeader('Cache-Control','no-store');res.status(502).json({error:'Upstream API unavailable',detail:e.name==='AbortError'||e.name==='TimeoutError'?'upstream timeout':'upstream network error'});}
};