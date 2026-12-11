async function page(url){const r=await fetch(url,{headers:{Accept:"text/html"},signal:AbortSignal.timeout(9000)});return{status:r.status,html:await r.text()}}
function extract(html){const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);const out=[];for(const s of scripts){const m=s.match(/self\.__next_f\.push\((.*)\);?$/s);if(m){try{const a=JSON.parse(m[1]);if(typeof a?.[1]==="string")out.push(a[1])}catch{}}}return out.join("\n")}
module.exports=async function(req,res){
 const variants=["https://backprop.finance/leaderboard","https://backprop.finance/leaderboard?page=2","https://backprop.finance/leaderboard?offset=20","https://backprop.finance/leaderboard?limit=100","https://backprop.finance/leaderboard?sort=realizedPnl&order=desc","https://backprop.finance/leaderboard?tab=realized"];
 const results=[];
 for(const url of variants){try{const p=await page(url);const addresses=[...new Set(p.html.match(/5[1-9A-HJ-NP-Za-km-z]{47}/g)||[])];const rows=[...p.html.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(m=>m[0]).filter(row=>/5[1-9A-HJ-NP-Za-km-z]{47}/.test(row)).length;results.push({url,status:p.status,addresses:addresses.slice(0,5),count:addresses.length,rows})}catch(e){results.push({url,error:e?.name||"fetch_error"})}}
 const p=await page("https://backprop.finance/leaderboard"),s=extract(p.html);
 const terms=["leaderboard","realizedPnl","items","pagination","nextCursor","pageSize","totalCount"];
 const contexts=terms.map(t=>{const i=s.indexOf('"'+t+'"');return{term:t,index:i,context:i>=0?s.slice(Math.max(0,i-500),Math.min(s.length,i+1800)):null}});
 const keys=[...new Set([...s.matchAll(/"([A-Za-z0-9_]*(?:leaderboard|Leaderboard|pagination|Pagination|cursor|Cursor|page|Page)[A-Za-z0-9_]*)":/g)].map(m=>m[1]))];
 res.setHeader("Cache-Control","no-store");return res.status(200).json({variants:results,streamLength:s.length,keys,contexts});
};
