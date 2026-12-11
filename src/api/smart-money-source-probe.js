async function get(url,headers={}){const r=await fetch(url,{headers:{Accept:"application/json",...headers},signal:AbortSignal.timeout(9000)});const raw=await r.text();let body=null;try{body=JSON.parse(raw)}catch{}return{status:r.status,remaining:r.headers.get("x-ratelimit-remaining"),body,raw:raw.slice(0,250)}}
module.exports=async function(req,res){
 const key=process.env.BACKPROP_API_KEY||"",auth=key?{Authorization:"Bearer "+key,"X-API-Key":key}:{};
 const out={keyConfigured:!!key,tests:{}};
 for(const [name,url] of [
  ["limit20","https://api.backprop.finance/api/leaderboards?roles=trader&sortBy=realized&limit=20&page=1"],
  ["limit100","https://api.backprop.finance/api/leaderboards?roles=trader&sortBy=realized&limit=100&page=1"],
  ["limit200","https://api.backprop.finance/api/leaderboards?roles=trader&sortBy=realized&limit=200&page=1"],
  ["page2","https://api.backprop.finance/api/leaderboards?roles=trader&sortBy=realized&limit=20&page=2"]
 ]){
  try{const r=await get(url,auth);const b=r.body||{};const rows=b.body?.leaderboards||b.leaderboards||[];out.tests[name]={status:r.status,remaining:r.remaining,success:b.success,keys:Object.keys(b),bodyKeys:Object.keys(b.body||{}),count:rows.length,first:rows.slice(0,3),last:rows.slice(-1),error:b.error||b.detail||null}}catch(e){out.tests[name]={error:e?.name||"fetch_error"}}
 }
 res.setHeader("Cache-Control","no-store");return res.status(200).json(out);
};
