const BACKPROP = "https://api.backprop.finance/api";
const AUTH_KEY = () => process.env.BACKPROP_API_KEY || "";
async function json(url) {
  const key = AUTH_KEY();
  const r = await fetch(url, { headers: { Accept: "application/json", ...(key ? {Authorization:"Bearer "+key,"X-API-Key":key} : {}) }, signal: AbortSignal.timeout(9000) });
  const raw = await r.text(); let body=null; try {body=JSON.parse(raw)}catch{}
  return {status:r.status,remaining:r.headers.get("x-ratelimit-remaining"),body,raw:raw.slice(0,200)};
}
async function html(url) {
  const r=await fetch(url,{headers:{Accept:"text/html"},signal:AbortSignal.timeout(9000)});
  return {status:r.status,body:await r.text()};
}
module.exports=async function(req,res){
 if(req.method!=="GET")return res.status(405).json({error:"Method not allowed"});
 const page=await html("https://backprop.finance/leaderboard");
 const addresses=[...new Set(page.body.match(/5[1-9A-HJ-NP-Za-km-z]{47}/g)||[])].slice(0,20);
 const wallets=[];
 for(const address of addresses){
  const row={address};
  for(const [name,url] of [
   ["positions",BACKPROP+"/wallets/"+address+"/positions"],
   ["pnl_all",BACKPROP+"/wallets/"+address+"/pnl?window=all"],
   ["transactions",BACKPROP+"/wallets/"+address+"/transactions?limit=10"]
  ]){
   try{
    const r=await json(url),b=r.body;
    row[name]={status:r.status,remaining:r.remaining,type:Array.isArray(b)?"array":typeof b,keys:b&&typeof b==="object"?Object.keys(b).slice(0,20):[],sample:Array.isArray(b)?b.slice(0,4):b?.items?.slice?.(0,3)||null,next:b?.next||null,error:b?.detail||b?.error||null};
   }catch(e){row[name]={error:e?.name||"fetch_error"}}
  }
  wallets.push(row);
 }
 const first=addresses[0];
 let profile=null;
 if(first){try{const p=await html("https://backprop.finance/dtao/profile/"+first);const txt=p.body.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<[^>]+>/g," ").replace(/\s+/g," ");const keys=["Current Balance","Unrealized PnL","Realized PnL","Staked Assets","Free TAO","Transactions","Positions"];profile={status:p.status,htmlLength:p.body.length,fields:keys.map(k=>{const i=txt.indexOf(k);return {key:k,context:i>=0?txt.slice(i,i+220):null}})}}catch(e){profile={error:e?.name||"fetch_error"}}}
 res.setHeader("Cache-Control","no-store");return res.status(200).json({checkedAt:new Date().toISOString(),keyConfigured:!!AUTH_KEY(),leaderboardStatus:page.status,addresses,wallets,profile});
};
