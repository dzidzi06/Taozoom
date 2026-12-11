async function json(url,headers={}){const r=await fetch(url,{headers:{Accept:"application/json",...headers},signal:AbortSignal.timeout(9000)});const t=await r.text();let b=null;try{b=JSON.parse(t)}catch{}return{status:r.status,body:b}}
async function pool(items,limit,fn){const out=new Array(items.length);let next=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const i=next++;if(i>=items.length)return;try{out[i]=await fn(items[i],i)}catch(e){out[i]={error:e?.name||"fetch_error"}}}}));return out}
module.exports=async function(req,res){
 const key=process.env.BACKPROP_API_KEY||"",auth=key?{Authorization:"Bearer "+key,"X-API-Key":key}:{};
 const lb=await json("https://backprop.finance/api/leaderboards?roles=trader&sortBy=realized&limit=20&page=1");
 const candidates=lb.body?.body?.leaderboards||[];
 const screened=await pool(candidates,5,async w=>{
  const [pr,tr]=await Promise.all([
   json("https://api.backprop.finance/api/wallets/"+w.address+"/positions",auth),
   json("https://api.backprop.finance/api/wallets/"+w.address+"/transactions?limit=100",auth)
  ]);
  const positions=Array.isArray(pr.body)?pr.body:[];
  const alpha=positions.filter(p=>Number(p.netuid)>0&&Number(p.alpha_held)>0&&Number(p.price)>0);
  const capital=alpha.reduce((s,p)=>s+Number(p.alpha_held)*Number(p.price),0);
  const tx=Array.isArray(tr.body?.items)?tr.body.items:[];
  const cutoff=Date.now()-7*86400000;
  const recent=tx.filter(x=>x.time&&Date.parse(x.time)>=cutoff&&Number(x.netuid)>0&&!["fee"].includes(String(x.kind).toLowerCase()));
  const valid=pr.status===200&&tr.status===200&&Array.isArray(pr.body)&&Array.isArray(tr.body?.items);
  const criteria={pnl:Number(w.realizedPnl)>=200,capital:capital>=50,subnets:alpha.length>=2,activity:recent.length>0};
  return{rank:w.realizedPnlRank,address:w.address,pnl:Number(w.realizedPnl),capital:Number(capital.toFixed(3)),subnets:alpha.length,netuids:alpha.map(x=>x.netuid),recent:recent.length,latest:recent[0]?.time||null,transactionsFetched:tx.length,hasMore:!!tr.body?.next,valid,eligible:valid&&Object.values(criteria).every(Boolean),criteria,errors:{positions:pr.status,transactions:tr.status}};
 });
 res.setHeader("Cache-Control","no-store");return res.status(200).json({keyConfigured:!!key,leaderboardStatus:lb.status,count:candidates.length,screened,eligible:screened.filter(x=>x.eligible).length,failed:screened.filter(x=>!x.eligible).length});
};
