(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.tzRatingCore=api;
})(typeof window!=='undefined'?window:null,function(){
  'use strict';
  function number(value){
    if(value===null||value===undefined||value==='')return null;
    const parsed=Number(value);
    return Number.isFinite(parsed)?parsed:null;
  }
  function clamp(value){return Math.max(0,Math.min(100,value));}
  function threshold(value){return value>=80?100:value>=40?50:0;}
  function rootCapitalScore(capital){
    const value=number(capital);
    if(value===null||value<0)return null;
    if(value>800)return 100;
    if(value>=300)return 50;
    return 0;
  }
  function convictionScore(row){
    if(!row||!row.value)return null;
    const value=row.value;
    const source=String(row.source||'');
    const isTaoSwap=source.includes('TaoSwap');
    if(isTaoSwap){
      const pct=number(value.conviction_pct),block=number(value.as_of_block);
      if(value.locks_known!==true||pct===null||pct<0||pct>100||!Number.isSafeInteger(block)||block<=0)return null;
      return threshold(pct);
    }
    if(value.locks_known!==true)return null;
    const ratio=number(value.owner_locked_ratio_pct);
    const locked=number(value.owner_locked_alpha),ownerTotal=number(value.owner_total_alpha);
    const auto=value.owner_cut_auto_lock_enabled===true||value.owner_auto_lock_enabled===true;
    const noOwnerAlphaConfirmed=ratio===null&&locked===0&&ownerTotal===0&&
      !!value.owner_coldkey&&value.owner_lock_decaying==null&&
      value.owner_cut_auto_lock_enabled===false&&value.owner_auto_lock_enabled!==true&&
      source.toLowerCase().includes('bittensor.ai');
    if(ratio===null&&!noOwnerAlphaConfirmed)return null;
    if(ratio!==null){
      const basis=String(value.ratio_basis||'').toLowerCase();
      if(!basis.includes('coldkey owner')||ownerTotal===null||ownerTotal<=0||locked===null||locked<0||locked>ownerTotal||ratio<0||ratio>100)return null;
    }
    const decaying=value.owner_lock_decaying===true||number(value.owner_decaying_locked_alpha_rao)>0;
    return decaying?0:noOwnerAlphaConfirmed?0:clamp(ratio*.8+(auto?20:0));
  }
  return Object.freeze({rootCapitalScore,convictionScore});
});
