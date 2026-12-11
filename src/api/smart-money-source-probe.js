async function json(url,headers={}){const r=await fetch(url,{headers:{Accept:"application/json",...headers},signal:AbortSignal.timeout(9000)});const t=await r.text();let b=null;try{b=JSON.parse(t)}catch{}return{status:r.status,remaining:r.headers.get("x-ratelimit-remaining"),body:b}}
module.exports=async function(req,res){
 const a="5HfzhnLuzVkKgCJNLshTpLpU2icAJrWtA9kYfsyJEBAm7NDv",key=process.env.BACKPROP_API_KEY||"",auth=key?{Authorization:"Bearer "+key,"X-API-Key":key}:{};
 const out={keyConfigured:!!key};
 for(const [name,headers] of [["noauth",{}],["auth",auth]]){
  const [p,t]=await Promise.all([
   json("https://api.backprop.finance/api/wallets/"+a+"/positions",headers),
   json("https://api.backprop.finance/api/wallets/"+a+"/transactions?limit=10",headers)
  ]);
  out[name]={positions:p.status,positionsRemaining:p.remaining,transactions:t.status,transactionsRemaining:t.remaining};
 }
 res.setHeader("Cache-Control","no-store");return res.status(200).json(out);
};
