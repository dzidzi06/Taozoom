async function get(url,headers={}){const r=await fetch(url,{headers:{Accept:"application/json",...headers},signal:AbortSignal.timeout(9000)});const raw=await r.text();let body=null;try{body=JSON.parse(raw)}catch{}return{status:r.status,remaining:r.headers.get("x-ratelimit-remaining"),body,raw:raw.slice(0,350)}}
module.exports=async function(req,res){
 const key=process.env.BACKPROP_API_KEY||"",auth=key?{Authorization:"Bearer "+key,"X-API-Key":key}:{};
 const bases=["https://backprop.finance","https://api.backprop.finance","https://api.backprop.finance/v1","https://backprop.finance/api"];
 const tests=[];
 for(const base of bases){const url=base+"/api/leaderboards?roles=trader&sortBy=realized&limit=20&page=1";try{const r=await get(url,auth);const b=r.body||{};const rows=b.body?.leaderboards||b.leaderboards||[];tests.push({url,status:r.status,remaining:r.remaining,keys:Object.keys(b),count:rows.length,first:rows.slice(0,2),error:b.error||b.detail||null,raw:r.body?null:r.raw})}catch(e){tests.push({url,error:e?.name||"fetch_error"})}}
 res.setHeader("Cache-Control","no-store");return res.status(200).json({keyConfigured:!!key,tests});
};
