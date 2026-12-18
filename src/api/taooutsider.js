module.exports = async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Method not allowed" }); }
  const query = req.query || {};
  const raw = String(query.netuid || new URL(req.url || "/", "https://taozoom.local").searchParams.get("netuid") || "");
  const netuid = Number(raw);
  if (!Number.isInteger(netuid) || netuid < 1 || netuid > 255) return res.status(400).json({ error: "Invalid netuid" });
  const name = String(query.name || "").replace(/[<>]/g, "").trim().slice(0, 80);
  const aliases = {
    3:["Teutonic"],4:["Targon"],9:["IOTA"],18:["Zeus"],22:["Desearch"],23:["Trishool"],
    25:["UR Network","URnetwork"],33:["ReadyAI"],41:["Almanac"],44:["Score","Manako"],
    50:["Synth"],51:["Lium"],53:["Engy"],54:["Yanez"],60:["Bitsec"],61:["RedTeam"],
    64:["Chutes"],66:["TorchLean","Conjectures"],67:["Harnyx"],75:["Hippius"],
    80:["OpenRoboto"],85:["Vidaio"],87:["Provenonce"],91:["Cascade"],92:["REAX"],
    93:["Bitcast"],97:["Ingot"],105:["Beam"],110:["Green Compute"],111:["Claims"],
    114:["Bitts","SOMA"],116:["Carbon"],118:["Ditto"],127:["Zils"]
  };
  const terms = [name, ...(aliases[netuid] || []), "SN" + netuid].filter(Boolean);
  const decode = value => String(value || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1")
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi,(_,v)=>{const n=v[0].toLowerCase()==="x"?parseInt(v.slice(1),16):parseInt(v,10);return Number.isFinite(n)?String.fromCodePoint(Math.min(n,0x10ffff)):_;})
    .replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'");
  const clean = value => decode(value).replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim();
  const normalize = value => " " + String(value || "").toLowerCase().replace(/[^a-z0-9]+/g," ").trim() + " ";
  const validLink = value => { try { const u=new URL(value); return ["taooutsider.com","www.taooutsider.com"].includes(u.hostname) && u.pathname.startsWith("/blog/"); } catch (_) { return false; } };
  const fetchText = async url => { const response=await fetch(url,{headers:{accept:"application/json, application/rss+xml, application/atom+xml, text/html;q=0.9, */*;q=0.8"},signal:AbortSignal.timeout(8000)}); if(!response.ok) throw new Error("HTTP "+response.status); return response.text(); };
  const items = new Map();
  const add = rawItem => {
    const title=clean(rawItem.title?.rendered || rawItem.title || "");
    const link=rawItem.link || rawItem.url || "";
    if(!title || !validLink(link)) return;
    const excerpt=clean(rawItem.excerpt?.rendered || rawItem.excerpt || rawItem.description || rawItem.summary || rawItem.content?.rendered || rawItem.content || "").slice(0,700);
    const date=rawItem.date || rawItem.pubDate || rawItem.isoDate || rawItem.published || rawItem.updated || "";
    const searchable=normalize(title+" "+excerpt+" "+link);
    const idMatch=[...searchable.matchAll(/\bsn\s*(\d{1,3})\b|\bsubnet\s*(\d{1,3})\b|\bnetuid\s*(\d{1,3})\b/g)]
      .some(match=>Number(match[1]||match[2]||match[3])===netuid);
    const aliasMatch=terms.some(term=>{
      const token=normalize(term).trim();
      if(token.length<3)return false;
      if(searchable.includes(" "+token+" "))return true;
      const parts=token.split(" ").filter(part=>part.length>=3);
      return parts.length>1 && parts.every(part=>searchable.includes(" "+part+" "));
    });
    if(!idMatch && !aliasMatch) return;
    items.set(link,{id:String(rawItem.id||link),title,link,date,excerpt,subnets:[netuid],source:"Tao Outsider"});
  };
  const classifyEvidence = item => {
    const text = (item.title + " " + item.excerpt).toLowerCase();
    const revenue = /\b(revenue|revenues|revenue stream|paying customer|paying customers|billing|billed|invoice|invoices|fees collected|sales volume|turnover|chiffre d affaires|revenu encaisse|clients payants|facturation)\b|paid inference/i.test(text);
    if (revenue) return { kind: "revenu évoqué", label: "Revenu mentionné · non vérifié", note: "La publication évoque un paiement ou un revenu, mais ne prouve pas un encaissement. Vérification financière ou on-chain indépendante nécessaire." };
    const technical = /benchmark|hugging face|decision index|score|ranked|ranking|latency|accuracy|open weights|apache-2\.0|model release|model version|inference performance|test result|résultat technique|classement/i.test(text);
    if (technical) return { kind: "résultat technique", label: "Résultat technique rapporté", note: "Résultat rapporté par Tao Outsider ; il n\u0027est pas vérifié indépendamment par cette intégration." };
    const announcement = /announc|launch|launched|introduces|introduce|partnership|partner|plans to|will start|adds |releases|release|collaboration|annonce|lancement|partenariat/i.test(text);
    if (announcement) return { kind: "annonce", label: "Annonce / évolution", note: "Annonce éditoriale : la réalisation effective et son impact restent à confirmer." };
    return { kind: "analyse", label: "Analyse / information", note: "Information éditoriale à recouper avec les données primaires du subnet." };
  };
  const translate = async value => {
    const input=String(value||"").trim().slice(0,850); if(!input)return "";
    try {
      const url="https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fr&dt=t&q="+encodeURIComponent(input);
      const response=await fetch(url,{signal:AbortSignal.timeout(3000)});
      if(response.ok){const data=await response.json();const translated=Array.isArray(data?.[0])?data[0].map(part=>part?.[0]||"").join("").trim():"";if(translated)return translated;}
    } catch (_) {}
    try {
      const url="https://api.mymemory.translated.net/get?q="+encodeURIComponent(input.slice(0,450))+"&langpair=en|fr";
      const response=await fetch(url,{signal:AbortSignal.timeout(5000)});
      if(response.ok){const data=await response.json();if(data.responseStatus===200 && data.responseData?.translatedText)return clean(data.responseData.translatedText);}
    } catch (_) {}
    return "";
  };
  try {
    const feeds=["https://www.taooutsider.com/feed/","https://taooutsider.com/feed/","https://www.taooutsider.com/rss.xml","https://www.taooutsider.com/feed.xml"];
    // Interroger les variantes RSS en parallèle pour éviter quatre délais réseau successifs.
    const feedResults = await Promise.allSettled(feeds.map(url => fetchText(url)));
    for (const result of feedResults) {
      if (result.status !== "fulfilled") continue;
      const xml = result.value;
      const blocks=[...xml.matchAll(/<(item|entry)(?:\\s[^>]*)?>([\\s\\S]*?)<\\/\\1>/gi)];
      for(const match of blocks){
        const block=match[2];
        const title=(block.match(/<title(?:\\s[^>]*)?>([\\s\\S]*?)<\\/title>/i)||[])[1]||"";
        const link=(block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i)||[])[1]||(block.match(/<link(?:\\s[^>]*)?>([\\s\\S]*?)<\\/link>/i)||[])[1]||"";
        const excerpt=(block.match(/<(?:description|summary|content:encoded)(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:description|summary|content:encoded)>/i)||[])[1]||"";
        const date=(block.match(/<(?:pubDate|published|updated|dc:date)>([\\s\\S]*?)<\\//i)||[])[1]||"";
        add({title,link:decode(link.trim()),excerpt,date:decode(date.trim())});
      }
    }
    if(!items.size){
      const base="https://www.taooutsider.com/wp-json/wp/v2/posts";
      for(const term of [...new Set(["SN"+netuid,"subnet "+netuid,...terms.slice(0,2)])]){
        try{
          const url=base+"?search="+encodeURIComponent(term)+"&per_page=30&orderby=date&order=desc&_fields=id,date,link,title,excerpt";
          const posts=JSON.parse(await fetchText(url)); if(Array.isArray(posts)) posts.forEach(add);
        }catch(_){}
      }
    }
    if(!items.size){
      for(const url of ["https://www.taooutsider.com/blog/","https://www.taooutsider.com/blog/?s="+encodeURIComponent("SN"+netuid)]){
        try{
          const html=await fetchText(url);
          const anchors=[...html.matchAll(/<a\b([^>]*href=["']([^"']*\/blog\/[^"']+)["'][^>]*)>([\s\S]*?)<\/a>/gi)];
          for(const match of anchors){
            const link=new URL(decode(match[2]),"https://www.taooutsider.com").href;
            const title=clean(match[3]); if(title.length<18)continue;
            const position=match.index||0;
            const context=html.slice(Math.max(0,position-1500),Math.min(html.length,position+2200));
            add({title,link,excerpt:context,date:""});
          }
        }catch(_){}
        if(items.size)break;
      }
    }
    const result=[...items.values()].sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)).slice(0,8);
    result.forEach(item => { item.evidence = classifyEvidence(item); });
    let cursor = 0;
    await Promise.all(Array.from({length: 8}, async () => {
      while (cursor < result.length) {
        const item = result[cursor++];
        const translated = await translate(item.title);
        item.titleFr = translated || item.title;
        item.translationStatus = translated ? "fr" : "original";
      }
    }));
    res.setHeader("Content-Type","application/json; charset=utf-8");
    res.setHeader("Cache-Control","s-maxage=1800, stale-while-revalidate=3600, stale-if-error=86400");
    return res.status(200).json({items:result,count:result.length,netuid,source:"Tao Outsider",fetchedAt:new Date().toISOString()});
  }catch(_){
    res.setHeader("Cache-Control","s-maxage=60, stale-while-revalidate=300");
    return res.status(502).json({error:"Tao Outsider temporarily unavailable",items:[],netuid});
  }
};
