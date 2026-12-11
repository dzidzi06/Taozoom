async function get(url,headers={}){const r=await fetch(url,{headers:{Accept:"application/json",...headers},signal:AbortSignal.timeout(9000)});const raw=await r.text();let body=null;try{body=JSON.parse(raw)}catch{}return{status:r.status,remaining:r.headers.get("x-ratelimit-remaining"),body,raw:raw.slice(0,200)}}
module.exports=async function(req,res){
 const key=process.env.BACKPROP_API_KEY||"",auth=key?{Authorization:"Bearer "+key,"X-API-Key":key}:{};
 const tests=[];
 for(const limit of [20,50,100,200])for(const page of [1,2]){
  const url="https://backprop.finance/api/leaderboards?roles=trader&sortBy=realized&limit="+limit+"&page="+page;
  try{const r=await get(url,auth);const b=r.body||{};const rows=b.body?.leaderboards||[];tests.push({limit,page,status:r.status,count:rows.length,first:rows[0]?{address:rows[0].address,realizedPnl:rows[0].realizedPnl,rank:rows[0].realizedPnlRank}:null,last:rows.at(-1)?{address:rows.at(-1).address,realizedPnl:rows.at(-1).realizedPnl,rank:rows.at(-1).realizedPnlRank}:null,error:b.error||b.detail||null})}catch(e){tests.push({limit,page,error:e?.name||"fetch_error"})}
 }
 res.setHeader("Cache-Control","no-store");return res.status(200).json({keyConfigured:!!key,tests});
};
