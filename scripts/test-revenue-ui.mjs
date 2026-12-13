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
const today=new Date(),end=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-1));
const day=d=>d.toISOString().slice(0,10),start=new Date(end);start.setUTCDate(start.getUTCDate()-364);
const history=[];
for(let i=0;i<365;i++){
 const d=new Date(start);d.setUTCDate(d.getUTCDate()+i);
 history.push({
  day:day(d),owner_cut_alpha_rao:'1000000000',owner_cut_spot_tao_rao:'2000000000',
  owner_validator_dividends_spot_tao_rao:'3000000000',
  recycled_registration_tao_rao:i<100?null:'1000000000',
  participant_emission_alpha_rao:'7000000000000',close_price_tao:'0.00123456'
 });
}
const directory=[
 {netuid:51,is_current_life:true,meta:{name:'Lium'}},
 {netuid:132,is_current_life:true,meta:{name:'Subnet 132'}}
];
const calls=[];
async function fetchMock(url,options={}){
 const parsed=new URL(url,'https://taozoom.test'),path=parsed.searchParams.get('path')||'';
 calls.push({path,cache:options.cache||'default'});
 if(path.startsWith('bittensor-ai/subnets?'))return{ok:true,status:200,json:async()=>({data:directory})};
 if(path.startsWith('bittensor-ai/subnets/')){
  const netuid=Number(path.split('/')[2]);
  return{ok:true,status:200,json:async()=>({data:history,meta:{netuid,life_first_day:history[0].day,data_version:'test'}})};
 }
 throw new Error('Unexpected API route: '+path);
}
const window={},document={getElementById,querySelectorAll:()=>[]};
const context={window,document,localStorage,fetch:fetchMock,AbortSignal,URL,URLSearchParams,Intl,Date,Number,Math,String,Object,Array,JSON,Promise,Error,Set,Map,console,setTimeout,clearTimeout};
vm.runInNewContext(source,context,{filename:'12-tz-revenue.js'});
await window.tzLoadRevenue();

assert.match(root.innerHTML,/Revenue — historique économique/);
assert.match(root.innerHTML,/1 AN/);
assert.equal(calls.length,2,'initial load must make one directory call and one selected-subnet history call');
assert.equal(window.tzRevenueDiagnostics.phase,'ready');
assert.equal(window.tzRevenueDiagnostics.days,30);
assert.equal(window.tzRevenueDiagnostics.expectedDays,30);
assert.match(getElementById('tz-revenue-summary').innerHTML,/30 \/ 30 jours/);
assert.match(getElementById('tz-revenue-chart-ownerAlpha').innerHTML,/<svg/);
assert.match(getElementById('tz-revenue-total-ownerAlpha').textContent,/30/);
assert.match(getElementById('tz-revenue-total-price').textContent,/Dernière clôture/);

const periodHandler=getElementById('tz-revenue-periods').listeners.click[0];
periodHandler({target:{closest:()=>({dataset:{period:'7d'}})}});
assert.equal(window.tzRevenueDiagnostics.period,'7d');
assert.equal(window.tzRevenueDiagnostics.expectedDays,7);
assert.equal(calls.length,2,'period changes must be client-side and make no extra API request');

periodHandler({target:{closest:()=>({dataset:{period:'365d'}})}});
assert.equal(window.tzRevenueDiagnostics.period,'365d');
assert.match(getElementById('tz-revenue-total-recycled').textContent,/Couverture incomplète/);
assert.equal(calls.length,2,'one-year chart reuses the same cached history');

await getElementById('tz-revenue-subnet').listeners.change[0]({target:{value:'132'}});
assert.equal(window.tzRevenueDiagnostics.netuid,132,'subnets above 131 must remain selectable');
assert.equal(calls.length,3,'selecting another subnet makes exactly one history request');
assert.match(getElementById('tz-revenue-summary').innerHTML,/SN132/);

console.log('Revenue UI tests passed: daily data, all periods, coverage handling, chart rendering, local period switching, cache reuse and subnet IDs above 131.');
