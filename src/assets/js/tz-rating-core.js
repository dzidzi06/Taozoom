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
    const block=number(value.as_of_block);
    const basis=String(value.ratio_basis||'').toLowerCase();
    // Le critère porte exclusivement sur le lock du coldkey Owner du subnet.
    // La conviction agrégée du King ou les locks d'autres coldkeys ne sont jamais utilisés.
    if(value.locks_known!==true||!Number.isSafeInteger(block)||block<=0||!basis.includes('coldkey owner'))return null;
    const ratio=number(value.owner_locked_ratio_pct);
    const locked=number(value.owner_locked_alpha),ownerTotal=number(value.owner_total_alpha);
    const decaying=value.owner_lock_decaying===true||number(value.owner_decaying_locked_alpha_rao)>0;
    // Un lock Owner en décroissance vaut 0, même si les champs de ratio sont incohérents.
    if(decaying)return 0;
    const noOwnerAlphaConfirmed=ratio===null&&locked===0&&ownerTotal===0&&
      !!value.owner_coldkey&&value.owner_lock_decaying===false&&
      value.owner_cut_auto_lock_enabled===false&&value.owner_auto_lock_enabled!==true;
    if(noOwnerAlphaConfirmed)return 0;
    if(ratio===null||ownerTotal===null||ownerTotal<=0||locked===null||locked<0||locked>ownerTotal||ratio<0||ratio>100)return null;
    return threshold(ratio);
  }
  return Object.freeze({rootCapitalScore,convictionScore});
});
