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
 // Repaint Chart.js text, axes and grid when switching themes.
 if(window.Chart){
  const fg=light?'#40536a':'#c7d2e3';
  const muted=light?'#64748b':'#91a2b9';
  const grid=light?'#dce4ed':'#34465d';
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
const sourcePhrases=/\b(?:sources?|données fournies par|données issues de|alimenté par)\s*:?\s*(?:(?:API|source)\s*)?(?:publique\s*)?(?:TaoSwap|TaoMarketCap|TAO Public Data API|Bittensor\.ai|tao\.eco|Taopill|Bittensor Revenue Index|SubnetRank|SubnetAtlas|GitHub public|TAO)[^.!?]*/gi;
const hosts=['taoswap.org','taomarketcap.com','bittensor.ai','tao.eco','taopill.ai','bittensorrevenueindex.com','subnetrank.com','subnetatlas.com'];
function clean(root){
 if(!root)return;
 if(root.nodeType===1&&root.matches('script,style,noscript'))return;
 const scope=root.nodeType===1?root:root.parentElement;
 if(!scope)return;
 scope.querySelectorAll('a[href]').forEach(a=>{
  try{const host=new URL(a.href,location.href).hostname.toLowerCase();if(hosts.some(x=>host===x||host.endsWith('.'+x)))a.remove()}catch(_){}
 });
 const walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT,{
  acceptNode(node){
   const p=node.parentElement;
   if(!p||p.closest('script,style,noscript,textarea,input,code,pre'))return NodeFilter.FILTER_REJECT;
   return NodeFilter.FILTER_ACCEPT;
  }
 });
 const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
 for(const node of nodes){
  let value=node.nodeValue||'';
  value=value.replace(sourcePhrases,'').replace(brands,'').replace(/\s{2,}/g,' ').trim();
  if(value!==node.nodeValue)node.nodeValue=value;
 }
 scope.querySelectorAll('[title],[aria-label]').forEach(el=>{
  for(const attr of ['title','aria-label']){
   const v=el.getAttribute(attr);if(v)el.setAttribute(attr,v.replace(sourcePhrases,'').replace(brands,'').trim());
  }
 });
}
clean(document.body);
const observer=new MutationObserver(records=>{
 for(const record of records){
  if(record.type==='childList')record.addedNodes.forEach(n=>{if(n.nodeType===1&&!n.matches('script,style,noscript'))clean(n);else if(n.nodeType===3)clean(n)});
  else if(record.type==='characterData')clean(record.target);
 }
});
observer.observe(document.body,{subtree:true,childList:true,characterData:true});
})();