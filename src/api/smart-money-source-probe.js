async function page(url){const r=await fetch(url,{headers:{Accept:"text/html"},signal:AbortSignal.timeout(9000)});return{status:r.status,html:await r.text()}}
function extractPayload(html){
 const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
 const decoded=[];
 for(const script of scripts){
  const m=script.match(/self\.__next_f\.push\((.*)\);?$/s);
  if(!m)continue;
  try{const a=JSON.parse(m[1]);if(Array.isArray(a)&&typeof a[1]==="string")decoded.push(a[1])}catch{}
 }
 return decoded.join("\n");
}
function balancedArray(s,start){
 let depth=0,inString=false,escape=false;
 for(let i=start;i<s.length;i++){
  const ch=s[i];
  if(inString){if(escape)escape=false;else if(ch==="\\")escape=true;else if(ch==='"')inString=false;continue;}
  if(ch==='"'){inString=true;continue;}
  if(ch==="[")depth++;
  if(ch==="]"){depth--;if(depth===0)return s.slice(start,i+1);}
 }
 return null;
}
function readProfile(html){
 const stream=extractPayload(html);
 const pos=stream.indexOf('"alphaPositions":');
 let positions=[];
 if(pos>=0){const start=stream.indexOf("[",pos);const raw=balancedArray(stream,start);if(raw){try{positions=JSON.parse(raw)}catch{}}}
 const realized=[...stream.matchAll(/"realizedPnl":"?(-?[0-9.]+)"?/g)].map(m=>Number(m[1])).filter(Number.isFinite);
 const current=[...stream.matchAll(/"totalBalanceIncludingAlphaInTAO":"?([0-9.]+)"?/g)].map(m=>Number(m[1]));
 const root=[...stream.matchAll(/"taoBalanceAbs":"?([0-9.]+)"?/g)].map(m=>Number(m[1]));
 const alpha=positions.filter(p=>Number(p.netuid)>0);
 const value=alpha.reduce((s,p)=>s+(Number(p.amountInTAO)||0),0);
 return {
  streamLength:stream.length,
  hasAlphaPositions:pos>=0,
  positions:alpha.map(p=>({netuid:p.netuid,subnetName:p.subnetName,amountInTAO:p.amountInTAO,realizedPnl:p.realizedPnl,unrealizedPnl:p.unrealizedPnl,last24HoursEmission:p.last24HoursEmission})),
  subnetCount:alpha.filter(p=>Number(p.amountInTAO)>0).length,
  alphaValueTao:value,
  realizedPnlSummary:realized.length?realized[realized.length-1]:null,
  currentBalanceTao:current.length?current[current.length-1]:null,
  rootTao:root.length?root[root.length-1]:null,
  rawRealizedSamples:realized.slice(-8)
 };
}
module.exports=async function(req,res){
 if(req.method!=="GET")return res.status(405).json({error:"Method not allowed"});
 const address=String(req.query?.address||"5HfzhnLuzVkKgCJNLshTpLpU2icAJrWtA9kYfsyJEBAm7NDv");
 const p=await page("https://backprop.finance/dtao/profile/"+address);
 const profile=readProfile(p.html);
 const plain=p.html.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<[^>]+>/g," ").replace(/\s+/g," ");
 const i=plain.indexOf("Realized PnL");
 res.setHeader("Cache-Control","no-store");return res.status(200).json({address,status:p.status,profile,visibleRealized:i>=0?plain.slice(i,i+90):null,htmlLength:p.html.length});
};
