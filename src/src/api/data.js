module.exports = async function handler(req,res){
 let raw=String((req.query&&req.query.path)||'');
 while(raw.startsWith('/'))raw=raw.slice(1);
 let upstream,authHeaders={accept:'application/json'},cacheHeader='s-maxage=20, stale-while-revalidate=60',keySlot=0;
 try{
  if(raw.startsWith('bittensor-ai/')){
   const route=raw.slice('bittensor-ai/'.length);
   const parsed=new URL('https://api.bittensor.ai/api/v2/'+route);
   const p=parsed.pathname.slice('/api/v2/'.length).split('/').filter(Boolean);
   const isDirectory=p.length===1&&p[0]==='subnets';
   const isFunds=p.length===3&&p[0]==='subnets'&&/^\d+$/.test(p[1])&&Number(p[1])>0&&p[2]==='funds';
   if(!isDirectory&&!isFunds){res.status(404).json({error:'Not found'});return;}
   if(!process.env.BITTENSOR_AI_API_KEY&&!process.env.BITTENSOR_AI_API_KEY_2&&!process.env.BITTENSOR_AI_API_KEY_3){res.status(503).json({error:'No Bittensor.ai API key is configured'});return;}
   const allowed=isDirectory?['include','sort','order','limit','cursor','key_slot']:['sort','key_slot'];
   const requestedSlot=parsed.searchParams.get('key_slot');
   if(requestedSlot!==null){if(!['0','1','2'].includes(requestedSlot)){res.status(400).json({error:'Invalid key slot'});return;}keySlot=Number(requestedSlot);parsed.searchParams.delete('key_slot');}
   for(const key of parsed.searchParams.keys())if(!allowed.includes(key)){res.status(400).json({error:'Invalid query parameter'});return;}
   authHeaders.authorization='Bearer '+(process.env.BITTENSOR_AI_API_KEY||process.env.BITTENSOR_AI_API_KEY_2);
   upstream=parsed;
   cacheHeader=isFunds?'s-maxage=28800, stale-while-revalidate=3600':'s-maxage=1800, stale-while-revalidate=300';
  }else if(raw.startsWith('taoswap/')){
   const route=raw.slice('taoswap/'.length);
   const parsed=new URL('https://api.taoswap.org/'+route);
   const parts=parsed.pathname.split('/').filter(Boolean);
   const isList=parts.length===2&&parts[0]==='v1'&&parts[1]==='beta-baskets';
   const isSubnets=parts.length===3&&parts[0]==='v1'&&parts[1]==='beta-baskets'&&parts[2]==='subnets';
   const isSwaps=parts.length===4&&parts[0]==='v1'&&parts[1]==='beta-baskets'&&/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(parts[2])&&parts[3]==='swaps';
   const isMetrics=parts.length===1&&parts[0]==='network-metrics';
   const isMetricsHistory=parts.length===2&&parts[0]==='network-metrics'&&parts[1]==='history';
   if(!isList&&!isSubnets&&!isSwaps&&!isMetrics&&!isMetricsHistory){res.status(404).json({error:'Not found'});return;}
   if(isMetricsHistory){for(const key of parsed.searchParams.keys())if(!['date_from','date_to','resolution'].includes(key)){res.status(400).json({error:'Invalid query parameter'});return;}}
   upstream=parsed;
   if(isMetrics||isMetricsHistory)cacheHeader='s-maxage=60, stale-while-revalidate=300';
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
  }
 }catch(e){res.status(400).json({error:'Invalid path'});return;}
 const configuredKeys=[process.env.BITTENSOR_AI_API_KEY,process.env.BITTENSOR_AI_API_KEY_2,process.env.BITTENSOR_AI_API_KEY_3].filter(Boolean);
 const keys=raw.startsWith('bittensor-ai/')?configuredKeys.map((_,i)=>configuredKeys[(keySlot+i)%configuredKeys.length]):[];
 let response;
 try{
  if(keys.length){
   for(let i=0;i<keys.length;i++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
     response=await fetch(upstream.toString(),{headers:{...authHeaders,authorization:'Bearer '+keys[i]},signal:controller.signal});
    }finally{clearTimeout(timer);}
    if(response.status!==429||i===keys.length-1)break;
   }
  }else{
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
   try{response=await fetch(upstream.toString(),{headers:authHeaders,signal:controller.signal});}
   finally{clearTimeout(timer);}
  }
  const body=await response.text();
  res.setHeader('Content-Type',response.headers.get('content-type')||'application/json');
  res.setHeader('Cache-Control',response.ok?cacheHeader:'no-store');
  for(const name of ['retry-after','x-ratelimit-limit','x-ratelimit-remaining','x-ratelimit-reset','ratelimit']){const value=response.headers.get(name);if(value)res.setHeader(name,value);}
  res.status(response.status).send(body);
 }catch(e){res.setHeader('Cache-Control','no-store');res.status(502).json({error:'Upstream API unavailable',detail:e.name==='AbortError'?'upstream timeout':'upstream network error'});}
};