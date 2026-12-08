(()=>{'use strict';
const KEY='tz-theme';
const button=document.getElementById('tz-theme-toggle');
const meta=document.querySelector('meta[name="theme-color"]');
function apply(theme){
 const light=theme==='light';
 document.documentElement.dataset.theme=light?'light':'dark';
 document.body.dataset.theme=light?'light':'dark';
 document.documentElement.style.colorScheme=light?'light':'dark';
 if(button){
  button.textContent=light?'☾ Mode sombre':'☀ Mode clair';
  button.setAttribute('aria-pressed',String(light));
  button.setAttribute('aria-label',light?'Passer en mode sombre':'Passer en mode clair');
 }
 if(meta)meta.content=light?'#f2f5f9':'#090e18';
 if(window.Chart){
  const fg=light?'#40536a':'#c7d2e3',muted=light?'#64748b':'#91a2b9',grid=light?'#dce4ed':'#34465d';
  try{
   window.Chart.defaults.color=fg;
   Object.values(window.Chart.instances||{}).forEach(chart=>{
    if(!chart||!chart.options)return;
    chart.options.color=fg;
    if(chart.options.plugins?.legend?.labels)chart.options.plugins.legend.labels.color=fg;
    if(chart.options.scales)Object.values(chart.options.scales).forEach(axis=>{
     if(axis?.ticks)axis.ticks.color=muted;
     if(axis?.grid)axis.grid.color=grid;
     if(axis?.title)axis.title.color=fg;
    });
    chart.update('none');
   });
  }catch(_){}
 }
}
let saved='dark';
try{saved=localStorage.getItem(KEY)==='light'?'light':'dark'}catch(_){}
apply(saved);
if(button)button.addEventListener('click',()=>{
 const next=document.body.dataset.theme==='light'?'dark':'light';
 try{localStorage.setItem(KEY,next)}catch(_){}
 apply(next);
});
const brands=/TaoSwap|TaoMarketCap|TAO Public Data API|Bittensor\.ai|tao\.eco|Taopill|Bittensor Revenue Index|SubnetRank|SubnetAtlas|GitHub public|taoswap\.org|taomarketcap\.com|bittensor\.ai|tao\.eco|taopill\.ai|bittensorrevenueindex\.com/gi;
const sourcePhrases=/\\b(?:sources?|données fournies par|données issues de|alimenté par)\\s*:?\\s*(?:(?:API|source)\\s*)?(?:publique\\s*)?(?:TaoSwap|TaoMarketCap|TAO Public Data API|Bittensor\\.ai|tao\\.eco|Taopill|Bittensor Revenue Index|SubnetRank|SubnetAtlas|GitHub public|TAO)[^.!?]*/gi;
const hosts=['taoswap.org','taomarketcap.com','bittensor.ai','tao.eco','taopill.ai','bittensorrevenueindex.com'];
function cleanText(node){
 if(!node||node.nodeType!==3)return;
 const p=node.parentElement;
 if(!p||p.closest('script,style,noscript,textarea,input,code,pre'))return;
 const value=(node.nodeValue||'').replace(sourcePhrases,'').replace(brands,'').replace(/\\s{2,}/g,' ').trim();
 if(value!==node.nodeValue)node.nodeValue=value;
}
function cleanElement(root){
 if(!root||root.nodeType!==1||root.matches('script,style,noscript'))return;
 root.querySelectorAll('a[href]').forEach(a=>{
  try{const host=new URL(a.href,location.href).hostname.toLowerCase();if(hosts.some(x=>host===x||host.endsWith('.'+x)))a.remove()}catch(_){}
 });
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{
  acceptNode(node){const p=node.parentElement;if(!p||p.closest('script,style,noscript,textarea,input,code,pre'))return NodeFilter.FILTER_REJECT;return NodeFilter.FILTER_ACCEPT}
 });
 while(walker.nextNode())cleanText(walker.currentNode);
}
cleanElement(document.body);
const observer=new MutationObserver(records=>{
 for(const record of records){
  if(record.type==='characterData'){cleanText(record.target);continue}
  record.addedNodes.forEach(node=>{
   if(node.nodeType===1)cleanElement(node);
   else if(node.nodeType===3)cleanText(node);
  });
 }
});
observer.observe(document.body,{subtree:true,childList:true,characterData:true});
})();