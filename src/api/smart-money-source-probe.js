async function page(url){const r=await fetch(url,{headers:{Accept:"text/html"},signal:AbortSignal.timeout(9000)});return{status:r.status,html:await r.text()}}
function extract(html){const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);const out=[];for(const s of scripts){const m=s.match(/self\.__next_f\.push\((.*)\);?$/s);if(m){try{const a=JSON.parse(m[1]);if(typeof a?.[1]==="string")out.push(a[1])}catch{}}}return out.join("\n")}
module.exports=async function(req,res){
 const address=String(req.query?.address||"5HfzhnLuzVkKgCJNLshTpLpU2icAJrWtA9kYfsyJEBAm7NDv");
 const p=await page("https://backprop.finance/dtao/profile/"+address),s=extract(p.html);
 const terms=["realizedPnl","amountInTAO","subnetName","alphaPositions","subnetPositions","positions","balances"];
 const found=terms.map(t=>{const i=s.indexOf('"'+t+'"');return{term:t,index:i,context:i>=0?s.slice(Math.max(0,i-500),Math.min(s.length,i+1500)):null}});
 const keys=[...new Set([...s.matchAll(/"([A-Za-z0-9_]*[Pp]osition[A-Za-z0-9_]*)":/g)].map(m=>m[1]))];
 res.setHeader("Cache-Control","no-store");return res.status(200).json({address,status:p.status,streamLength:s.length,keys,found});
};
