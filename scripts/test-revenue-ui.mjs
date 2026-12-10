import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('src/assets/js/12-tz-revenue.js','utf8');
new Function(source);
class Element {
 constructor(id){this.id=id;this.innerHTML='';this.textContent='';this.value='';this.disabled=false;this.dataset={};this.attributes={};this.listeners={};this.classList={toggle(){},add(){},remove(){}};}
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
 setAttribute(k,v){this.attributes[k]=v;}
 removeAttribute(k){delete this.attributes[k];}
}
const elements=new Map(),getElementById=id=>{if(!elements.has(id))elements.set(id,new Element(id));return elements.get(id);};
const root=getElementById('tz-revenue'),store=new Map();
const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
const now=Date.now(),directory=[
 {netuid:51,is_current_life:true,gamma_enabled:true,owner_buyback_30d_tao_rao:'1000000000',meta:{name:'Lium'}},
 {netuid:4,is_current_life:true,gamma_enabled:false,owner_buyback_30d_tao_rao:'3000000000',meta:{name:'Targon'}},
 {netuid:5,is_current_life:true,gamma_enabled:true,owner_buyback_30d_tao_rao:'500000000',meta:{name:'Partial'}},
 {netuid:6,is_current_life:true,gamma_enabled:true,owner_buyback_30d_tao_rao:'1000000000',meta:{name:'Malformed'}},
 {netuid:51,is_current_life:true,gamma_enabled:true,owner_buyback_30d_tao_rao:'1000000000',meta:{name:'Duplicate'}}
];
const calls=[];
async function fetchMock(url,options={}){
 const parsed=new URL(url,'https://taozoom.test'),path=parsed.searchParams.get('path')||'';
 calls.push({path,cache:options.cache||'default'});
 if(path.startsWith('bittensor-ai/subnets'))return {ok:true,status:200,json:async()=>({data:directory})};
 if(path==='tao/price/latest')return {ok:true,status:200,json:async()=>({price_usd:'100'})};
 if(path.startsWith('taoswap/v1/gamma/')){
  const netuid=Number(new URLSearchParams(path.split('?')[1]||'').get('netuid'));
  if(netuid===5)throw new Error('test network outage');
  if(netuid===6)return {ok:true,status:200,json:async()=>({results:[{block:102,event_idx:3,timestamp:new Date(now-86400000).toISOString(),kind:'mint',tao_rao:null}],pagination:{has_next:false}})};
  return {ok:true,status:200,json:async()=>({results:[
   {block:100,event_idx:1,timestamp:new Date(now-86400000).toISOString(),kind:'mint',tao_rao:'2000000000'},
   {block:101,event_idx:2,timestamp:new Date(now-86400000).toISOString(),kind:'emission_mint',tao_rao:null}
  ],pagination:{has_next:false}})};
 }
 throw new Error('Unexpected API route: '+path);
}
const window={},document={getElementById};
const context={window,document,localStorage,fetch:fetchMock,AbortSignal,URL,URLSearchParams,Intl,Date,Number,Math,String,Object,Array,JSON,Promise,Error,Set,Map,console,setTimeout,clearTimeout};
vm.runInNewContext(source,context,{filename:'12-tz-revenue.js'});
assert.match(root.innerHTML,/Ventes aux clients/);
assert.match(root.innerHTML,/Flux de valeur observés/);
await window.tzLoadRevenue();
assert.equal(window.tzRevenueDiagnostics.phase,'partial');
assert.equal(window.tzRevenueDiagnostics.rows,4,'duplicate netuid must be removed');
assert.equal(window.tzRevenueDiagnostics.onchainComplete,2,'only fully covered subnets are aggregated');
assert.equal(window.tzRevenueDiagnostics.taoUsd,100);
assert.equal(window.tzRevenueDiagnostics.onchainAnnualizedTao,73);
assert.ok(getElementById('tr-company-total').textContent.includes('54,74'));
const table=getElementById('tz-revenue-rows').innerHTML;
assert.match(table,/Lium/);assert.match(table,/Targon/);assert.match(table,/Données partielles/);assert.doesNotMatch(table,/Duplicate/);assert.match(table,/Malformed/);
assert.ok(calls.some(c=>c.path.startsWith('taoswap/v1/gamma/')&&c.cache==='no-cache'));
const refresh=getElementById('tz-revenue-refresh');
await refresh.listeners.click[0]();
assert.ok(calls.some(c=>c.path.startsWith('taoswap/v1/gamma/')&&c.cache==='no-store'),'manual refresh must bypass browser cache');
assert.equal(refresh.disabled,false,'refresh button must be re-enabled');
assert.equal(window.tzRevenueDiagnostics.phase,'partial');
console.log('Revenue UI tests passed: loading, deduplication, annualization, Gamma mint filtering, malformed mint rejection, partial errors and forced refresh.');
