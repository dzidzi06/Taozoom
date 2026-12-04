(()=>{'use strict';
const KEY='tz-theme';
const button=document.getElementById('tz-theme-toggle');
const meta=document.querySelector('meta[name="theme-color"]');
function apply(theme){
 const light=theme==='light';
 document.body.dataset.theme=light?'light':'dark';
 if(button){button.textContent=light?'☾ Mode sombre':'☀ Mode clair';button.setAttribute('aria-pressed',String(light));button.setAttribute('aria-label',light?'Passer en mode sombre':'Passer en mode clair')}
 if(meta)meta.content=light?'#f3f6fa':'#090e18';
}
let saved='dark';try{saved=localStorage.getItem(KEY)||'dark'}catch(_){}
apply(saved);
if(button)button.addEventListener('click',()=>{const next=document.body.dataset.theme==='light'?'dark':'light';try{localStorage.setItem(KEY,next)}catch(_){}apply(next)});
const brands=/TaoSwap|TaoMarketCap|TAO Public Data API|Bittensor\.ai|tao\.eco|Taopill|Bittensor Revenue Index|GitHub public/gi;
const sourceLabel=/\bSources?\s*:\s*[^.!?]*(?:[.!?]|$)/gi;
const blockedHosts=['taoswap.org','taomarketcap.com','bittensor.ai','tao.eco','taopill.ai','bittensorrevenueindex.com'];
function clean(root){
 if(!root)return;
 root.querySelectorAll('a[href]').forEach(a=>{try{const host=new URL(a.href,location.href).hostname.toLowerCase();if(blockedHosts.some(x=>host===x||host.endsWith('.'+x)))a.remove()}catch(_){}});
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
 for(const node of nodes){let value=node.nodeValue||'';value=value.replace(sourceLabel,'').replace(brands,'').replace(/\s{2,}/g,' ').trim();if(value!==node.nodeValue)node.nodeValue=value}
 root.querySelectorAll('[title],[aria-label]').forEach(el=>{for(const attr of ['title','aria-label']){const v=el.getAttribute(attr);if(v)el.setAttribute(attr,v.replace(brands,'').replace(sourceLabel,'').trim())}});
}
clean(document.body);
const observer=new MutationObserver(records=>{for(const record of records){if(record.type==='childList'){record.addedNodes.forEach(n=>{if(n.nodeType===1)clean(n.parentElement||n);else if(n.nodeType===3){const p=n.parentElement;if(p)clean(p)}})}else if(record.type==='characterData'){clean(record.target.parentElement)}}});
observer.observe(document.body,{subtree:true,childList:true,characterData:true});
})();