async function fetchText(url){const r=await fetch(url,{headers:{Accept:"text/html,application/javascript"},signal:AbortSignal.timeout(9000)});return{status:r.status,text:await r.text()}}
module.exports=async function(req,res){
 if(req.method!=="GET")return res.status(405).json({error:"Method not allowed"});
 const urls=["https://backprop.finance/leaderboard","https://backprop.finance/screener"];
 const pages=[];
 for(const url of urls){try{const p=await fetchText(url);const addresses=[...new Set(p.text.match(/5[1-9A-HJ-NP-Za-km-z]{47}/g)||[])];const scripts=[...p.text.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]);pages.push({url,status:p.status,addresses:addresses.slice(0,8),count:addresses.length,scripts})}catch(e){pages.push({url,error:e?.name||"fetch_error"})}}
 const scripts=[...new Set(pages.flatMap(p=>p.scripts||[]))].map(s=>s.startsWith("http")?s:"https://backprop.finance"+s);
 const hits=[];
 const fetched=await Promise.all(scripts.map(async url=>{try{const r=await fetchText(url);const t=r.text;const terms=["realizedPnlRank","getNextPageParam","leaderboard","/api/","pageSize","page_size","cursor"];const found=[];for(const term of terms){const i=t.indexOf(term);if(i>=0)found.push({term,context:t.slice(Math.max(0,i-250),Math.min(t.length,i+650))})}if(found.length)hits.push({url,status:r.status,length:t.length,found})}catch(e){}}));
 res.setHeader("Cache-Control","no-store");return res.status(200).json({pages,scriptsFetched:fetched.length,chunkHits:hits.slice(0,20)});
};
