const { gzipSync } = require("zlib");
const SUPABASE_URL = "https://pathzbfbsgztwgdhkvxp.supabase.co";
const SUPABASE_PUBLIC_KEY = "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";
async function latest(dataset) {
  const q = new URLSearchParams({select:"payload,captured_at,block_number,provider_count",dataset:"eq."+dataset,netuid:"eq.-1",provider_count:"gte.2",order:"captured_at.desc",limit:"1"});
  const r = await fetch(SUPABASE_URL+"/rest/v1/taozoom_chain_snapshots?"+q.toString(),{headers:{apikey:SUPABASE_PUBLIC_KEY,Authorization:"Bearer "+SUPABASE_PUBLIC_KEY,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw new Error("Supabase Root Basket HTTP "+r.status);
  const rows=await r.json();return Array.isArray(rows)?rows[0]||null:null;
}
module.exports=async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed"});}
 try{
  const [rootBasket,rootBasketFlows]=await Promise.all([latest("root_baskets"),latest("root_basket_flows")]);
  if(!rootBasket?.payload||!Array.isArray(rootBasket.payload.validators))throw new Error("verified_root_basket_snapshot_unavailable");
  if(!rootBasketFlows?.payload||!Array.isArray(rootBasketFlows.payload.alpha_positions))throw new Error("verified_root_basket_flows_unavailable");
  const body=JSON.stringify({rootBasket,rootBasketFlows});
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","public, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400");
  res.setHeader("Vary","Accept-Encoding");
  // Preserve the complete verified snapshot while reducing transfer size for browsers.
  if(/\bgzip\b/i.test(String(req.headers["accept-encoding"]||""))){
   const compressed=gzipSync(body,{level:6});
   res.setHeader("Content-Encoding","gzip");
   res.setHeader("Content-Length",String(compressed.length));
   return res.status(200).send(compressed);
  }
  return res.status(200).send(body);
 }catch(error){res.setHeader("Cache-Control","no-store");return res.status(503).json({error:"Root Basket snapshot unavailable",detail:error instanceof Error?error.message:"upstream error"});}
};
