/* TaoZoom — shared rating rules.
 * Loaded before the application, Explorer and subnet detail scripts.
 * Keep every cross-view conversion here so a subnet receives one score everywhere.
 */
(()=> {
 'use strict';
 const number=value=>{
  if(value===null||value===undefined||value==='')return null;
  const parsed=Number(value);
  return Number.isFinite(parsed)?parsed:null;
 };
 const clamp=value=>Math.max(0,Math.min(100,value));
 const isBlock=value=>Number.isSafeInteger(value)&&value>0;

 function convictionScore(row){
  if(!row||typeof row!=='object')return null;
  const value=row.value&&typeof row.value==='object'?row.value:{};
  if(value.locks_known!==true||value.stale===true)return null;
  const source=String(row.source||'').toLowerCase();
  const taoSwap=source.includes('taoswap');
  if(taoSwap){
   const pct=number(value.conviction_pct),block=number(value.as_of_block);
   if(pct===null||pct<0||pct>100||!isBlock(block))return null;
   return pct>=80?100:pct>=40?50:0;
  }
  const ratio=number(value.owner_locked_ratio_pct);
  const locked=number(value.owner_locked_alpha),total=number(value.owner_total_alpha);
  const auto=value.owner_cut_auto_lock_enabled===true||value.owner_auto_lock_enabled===true;
  const decaying=value.owner_lock_decaying===true||number(value.owner_decaying_locked_alpha_rao)>0;
  const noOwnerAlpha=ratio===null&&locked===0&&total===0&&
   value.owner_lock_decaying==null&&auto===false&&!!value.owner_coldkey;
  if(noOwnerAlpha)return 0;
  if(ratio===null||ratio<0||ratio>100||locked===null||total===null||total<=0||locked<0||locked>total)return null;
  if(decaying)return 0;
  return clamp(ratio*.8+(auto?20:0));
 }

 function rootCapitalScore(capital){
  const value=number(capital);
  if(value===null||value<0)return null;
  return value>800?100:value>=300?50:0;
 }

 const api=Object.freeze({
  version:'1.0.0',
  convictionScore,
  rootCapitalScore
 });
 window.tzRatingCore=api;
})();
