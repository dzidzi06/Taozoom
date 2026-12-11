const BASE="https://api.backprop.finance/api";
async function get(url,headers={}){const r=await fetch(url,{headers:{Accept:"application/json",...headers},signal:AbortSignal.timeout(9000)});const raw=await r.text();let body=null;try{body=JSON.parse(raw)}catch{}return{status:r.status,body,raw:raw.slice(0,250)}}
async function page(url){const r=await fetch(url,{headers:{Accept:"text/html"},signal:AbortSignal.timeout(9000)});return{status:r.status,html:await r.text()}}
module.exports=async function(req,res){
 if(req.method!=="GET")return res.status(405).json({error:"Method not allowed"});
 const address=String(req.query?.address||"5HfzhnLuzVkKgCJNLshTpLpU2icAJrWtA9kYfsyJEBAm7NDv");
 const key=process.env.BACKPROP_API_KEY||"",auth=key?{Authorization:"Bearer "+key,"X-API-Key":key}:{};
 const p=await page("https://backprop.finance/dtao/profile/"+address);
 const plain=p.html.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<[^>]+>/g," ").replace(/\s+/g," ");
 const terms=["Realized PnL","realizedPnl","realized_pnl","realizedPnlTao","realized_pnl_tao","totalRealized","pnlRealized","Staked Assets"];
 const contexts=terms.map(term=>{const i=p.html.indexOf(term);return{term,index:i,context:i>=0?p.html.slice(Math.max(0,i-350),i+850):null}});
 const api={};
 for(const [name,path] of [
  ["summary","/wallets/"+address+"/summary"],
  ["stats","/wallets/"+address+"/stats"],
  ["balance","/wallets/"+address+"/balance"],
  ["pnl","/wallets/"+address+"/pnl?window=all"],
  ["positions","/wallets/"+address+"/positions"],
  ["leaderboard","/leaderboard?sort=realized_pnl&limit=100"]
 ]){
  try{const r=await get(BASE+path,auth);api[name]={status:r.status,keys:r.body&&typeof r.body==="object"?Object.keys(r.body).slice(0,30):[],body:Array.isArray(r.body)?r.body.slice(0,3):r.body&&typeof r.body==="object"?JSON.stringify(r.body).slice(0,1800):r.raw}}catch(e){api[name]={error:e?.name||"fetch_error"}}
 }
 const lb=await page("https://backprop.finance/leaderboard");
 const rows=[...lb.html.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(m=>m[0]).filter(row=>/5[1-9A-HJ-NP-Za-km-z]{47}/.test(row)).slice(0,12).map(row=>row.replace(/<[^>]+>/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim());
 res.setHeader("Cache-Control","no-store");return res.status(200).json({address,keyConfigured:!!key,profileStatus:p.status,plainProfile:plain.slice(0,1800),contexts,api,leaderboardStatus:lb.status,rows});
};
