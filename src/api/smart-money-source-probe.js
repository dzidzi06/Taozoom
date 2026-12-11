async function page(url,headers={}){const r=await fetch(url,{headers,signal:AbortSignal.timeout(9000)});return{status:r.status,body:await r.text()}}
function extract(html){const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);const out=[];for(const s of scripts){const m=s.match(/self\.__next_f\.push\((.*)\);?$/s);if(m){try{const a=JSON.parse(m[1]);if(typeof a?.[1]==="string")out.push(a[1])}catch{}}}return out.join("\n")}
function arrayAt(s,key){const i=s.indexOf('"'+key+'":');if(i<0)return null;let start=s.indexOf("[",i);if(start<0)return null;let d=0,q=false,e=false;for(let j=start;j<s.length;j++){const c=s[j];if(q){if(e)e=false;else if(c==="\\")e=true;else if(c==='"')q=false;continue;}if(c==='"'){q=true;continue;}if(c==="[")d++;if(c==="]"&&--d===0){try{return JSON.parse(s.slice(start,j+1))}catch{return null}}}return null}
function profileData(html){
 const s=extract(html),arr=arrayAt(s,"alphaBySubnet")||[];
 const global=[...s.matchAll(/"realizedPnl":"?(-?[0-9.]+)"?/g)].map(m=>Number(m[1])).filter(Number.isFinite);
 const current=[...s.matchAll(/"totalBalanceIncludingAlphaInTAO":"?([0-9.]+)"?/g)].map(m=>Number(m[1]));
 const alpha=arr.filter(x=>Number(x.netuid)>0&&Number(x.amountInTAO)>0);
 return{realizedPnl:global.length?global[global.length-1]:null,alphaValueTao:alpha.reduce((a,x)=>a+(Number(x.amountInTAO)||0),0),subnetCount:alpha.length,subnets:alpha.map(x=>({netuid:x.netuid,name:x.subnetName,valueTao:x.amountInTAO,realizedPnl:Number(x.realizedPnl)||0})),totalBalanceTao:current.length?current[current.length-1]:null};
}
module.exports=async function(req,res){
 if(req.method!=="GET")return res.status(405).json({error:"Method not allowed"});
 const address=String(req.query?.address||"5HfzhnLuzVkKgCJNLshTpLpU2icAJrWtA9kYfsyJEBAm7NDv");
 const key=process.env.BACKPROP_API_KEY||"",auth=key?{Authorization:"Bearer "+key,"X-API-Key":key}:{};
 const p=await page("https://backprop.finance/dtao/profile/"+address,{Accept:"text/html"});
 const data=profileData(p.body);
 const tx=await page("https://api.backprop.finance/api/wallets/"+address+"/transactions?limit=100",auth);
 let t=null;try{t=JSON.parse(tx.body)}catch{}
 const rows=Array.isArray(t?.items)?t.items:[];
 const recent=rows.filter(x=>x.time&&new Date(x.time)>=new Date(Date.now()-7*86400000));
 const alphaActivity=recent.filter(x=>Number(x.netuid)>0&&["buy","sell","transfer_external","transfer_internal","stake","unstake","add_stake","remove_stake"].includes(String(x.kind).toLowerCase()));
 res.setHeader("Cache-Control","no-store");return res.status(200).json({address,keyConfigured:!!key,profileStatus:p.status,profile:data,transactionStatus:tx.status,transactionRows:rows.length,next:!!t?.next,latest:rows[0]?.time||null,recentRows:recent.length,alphaActivityCount:alphaActivity.length,alphaActivity:alphaActivity.slice(0,8).map(x=>({time:x.time,kind:x.kind,netuid:x.netuid,tao:x.tao_amount}))});
};
