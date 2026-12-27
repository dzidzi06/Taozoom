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
 querySelectorAll(){return [];}
}
const elements=new Map(),getElementById=id=>{if(!elements.has(id))elements.set(id,new Element(id));return elements.get(id);};
const root=getElementById('tz-revenue'),store=new Map();
const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
const directory=[
 {netuid:4,is_current_life:true,name:'Targon',gamma_enabled:true,owner_pool_buys_30d_tao_rao:'1000000000',owner_buyback_burn_30d_tao_rao:'2000000000',meta:{name:'Targon'}},
 {netuid:51,is_current_life:true,name:'Lium',gamma_enabled:true,owner_pool_buys_30d_tao_rao:'10000000000',owner_buyback_burn_30d_tao_rao:'0',meta:{name:'Lium'}},
 {netuid:132,is_current_life:true,name:'Subnet 132',gamma_enabled:false,owner_pool_buys_30d_tao_rao:'0',owner_buyback_burn_30d_tao_rao:'0',meta:{name:'Subnet 132'}}
];
const calls=[];
let gammaDirectoryFails=false;
const gammaDirectory=[
 {id:0,gamma_supply:null,gamma_deposits:null,gamma_enabled:null,gamma_emission_whitelisted:null,gamma_emission_shares:[]},
 {id:4,name:'Targon',gamma_supply:'1000000000',gamma_deposits:2,gamma_enabled:true,gamma_emission_whitelisted:true,gamma_emission_shares:[{netuid:51,share:0.05,tao_per_day:1}]},
 {id:51,name:'Lium',gamma_supply:'3000000000',gamma_deposits:1,gamma_enabled:true,gamma_emission_whitelisted:true,gamma_emission_shares:[]}
];
async function fetchMock(url,options={}){
 const parsed=new URL(url,'https://taozoom.test'),path=parsed.searchParams.get('path')||'';
 calls.push({path,cache:options.cache||'default'});
 if(path.startsWith('bittensor-ai/subnets?'))return{ok:true,status:200,json:async()=>({data:directory,meta:{tao_usd:'150',at:{height:9710000,time:'2026-12-13T10:00:00Z'}}})};
 if(path==='tao/price/latest')return{ok:true,status:200,json:async()=>({price_usd:150})};
 if(path==='taoswap/v2/subnets')return gammaDirectoryFails?{ok:false,status:503,json:async()=>({})}:{ok:true,status:200,json:async()=>({results:gammaDirectory})};
 throw new Error('Unexpected API route: '+path);
}
const window={addEventListener(){}},document={getElementById,querySelectorAll:()=>[]};
const context={window,document,localStorage,fetch:fetchMock,AbortSignal,URL,URLSearchParams,Intl,Date,Number,Math,String,Object,Array,JSON,Promise,Error,Set,Map,console,setTimeout,clearTimeout};
vm.runInNewContext(source,context,{filename:'12-tz-revenue.js'});
await window.tzLoadRevenue();

assert.match(root.innerHTML,/Revenue — revenus des subnets/);
assert.match(root.innerHTML,/HORS BLOCKCHAIN/);
assert.match(root.innerHTML,/SUR LA BLOCKCHAIN/);
assert.match(root.innerHTML,/TaoPill/);
assert.doesNotMatch(root.innerHTML,/Part owner distribuée|Dividendes validators|Émissions participants/);
assert.equal(window.tzRevenueDiagnostics.rows,3);
assert.equal(window.tzRevenueDiagnostics.companyReported,2);
assert.equal(window.tzRevenueDiagnostics.ownerCoverage,3);
assert.equal(window.tzRevenueDiagnostics.phase,'ready');
assert.equal(window.tzRevenueDiagnostics.gammaNetwork,true,'the mocked Gamma network aggregate must load');
assert.equal(calls.filter(x=>x.path.startsWith('bittensor-ai/subnets?')).length,1);
assert.equal(calls.filter(x=>x.path==='taoswap/v2/subnets').length,1,'Gamma uses the TaoSwap network subnet snapshot');
assert.match(getElementById('tr-gamma-minted').textContent,/4/,'Gamma supply must be summed from TaoSwap gamma_supply in rao');
assert.match(getElementById('tr-gamma-breakdown').textContent,/Dépôts : 3/,'Gamma deposits must be summed across subnets');
assert.match(getElementById('tz-revenue-gamma-chart').innerHTML,/Targon/,'Gamma emission allocations must be visible');
assert.match(getElementById('tz-revenue-rows').innerHTML,/Non publié/);
assert.match(getElementById('tz-revenue-rows').innerHTML,/Achats owner dans le pool/);
assert.match(getElementById('tz-revenue-company-chart').innerHTML,/SN51/);
assert.match(getElementById('tz-revenue-onchain-chart').innerHTML,/SN51/);
assert.match(getElementById('tr-company-total').textContent,/2 subnets documentés/);
assert.match(getElementById('tr-onchain-total').textContent,/158\s*τ\/an/,'owner purchases and buybacks must be visible without hiding them behind Gamma');

const sortHandler=getElementById('tz-revenue-sort').listeners.change[0];
sortHandler({target:{value:'company'}});
assert.equal(getElementById('tz-revenue-sort').value,'');
const searchHandler=getElementById('tz-revenue-search').listeners.input[0];
searchHandler({target:{value:'SN132'}});
assert.match(getElementById('tz-revenue-rows').innerHTML,/Subnet 132/);
assert.doesNotMatch(getElementById('tz-revenue-rows').innerHTML,/Lium/);

gammaDirectoryFails=true;
await getElementById('tz-revenue-refresh').listeners.click[0]();
assert.equal(window.tzRevenueDiagnostics.gammaNetwork,true,'last valid TaoSwap Gamma snapshot must survive a failed refresh');
assert.match(getElementById('tr-gamma-coverage').textContent,/dernière donnée valide conservée/,'the UI must disclose stale Gamma data instead of blanking it');
assert.match(getElementById('tr-gamma-minted').textContent,/4/,'the last valid Gamma supply must remain visible after HTTP 503');

console.log('Revenue UI tests passed: TaoSwap Gamma supply, deposits, emission allocations and stale-cache recovery after HTTP 503.');
