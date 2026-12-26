'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const core=require('../src/assets/js/tz-rating-core.js');

test('Root Basket capital thresholds are shared and exact',()=>{
  assert.equal(core.rootCapitalScore(0),0);
  assert.equal(core.rootCapitalScore(299.99),0);
  assert.equal(core.rootCapitalScore(300),50);
  assert.equal(core.rootCapitalScore(800),50);
  assert.equal(core.rootCapitalScore(800.01),100);
  assert.equal(core.rootCapitalScore(null),null);
  assert.equal(core.rootCapitalScore(-1),null);
});

test('Conviction uses TaoSwap King share, not Owner lock ratio',()=>{
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:true,conviction_pct:80,as_of_block:123}}),100);
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:true,conviction_pct:40,as_of_block:123,owner_locked_ratio_pct:2}}),50);
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:true,conviction_pct:39.99,as_of_block:123}}),0);
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:true,conviction_pct:80,as_of_block:0}}),null);
});

test('Owner-lock fallback is explicit and unavailable data remains unknown',()=>{
  assert.equal(core.convictionScore({source:'Bittensor.ai owner positions',value:{locks_known:true,owner_locked_ratio_pct:50,owner_locked_alpha:50,owner_total_alpha:100,owner_auto_lock_enabled:false,ratio_basis:'coldkey owner Alpha balance'}}),40);
  assert.equal(core.convictionScore({source:'Bittensor.ai owner positions',value:{locks_known:true,owner_locked_ratio_pct:50,owner_locked_alpha:50,owner_total_alpha:100,owner_auto_lock_enabled:true,ratio_basis:'coldkey owner Alpha balance'}}),60);
  assert.equal(core.convictionScore({source:'Bittensor.ai owner positions',value:{locks_known:true,owner_locked_ratio_pct:50,owner_locked_alpha:50,owner_total_alpha:100,owner_lock_decaying:true,ratio_basis:'coldkey owner Alpha balance'}}),0);
  assert.equal(core.convictionScore({source:'Bittensor.ai owner positions',value:{locks_known:true,owner_locked_ratio_pct:50,owner_locked_alpha:110,owner_total_alpha:100,owner_auto_lock_enabled:false,ratio_basis:'coldkey owner Alpha balance'}}),null);
  assert.equal(core.convictionScore({source:'Bittensor.ai owner positions',value:{locks_known:true,owner_locked_ratio_pct:50,owner_locked_alpha:50,owner_total_alpha:100,owner_auto_lock_enabled:false}}),null);
  assert.equal(core.convictionScore({source:'Bittensor.ai owner positions',value:{locks_known:true,owner_locked_ratio_pct:null,owner_locked_alpha:0,owner_total_alpha:0,owner_coldkey:'5abc',owner_lock_decaying:null,owner_cut_auto_lock_enabled:false,owner_auto_lock_enabled:false}}),0);
  assert.equal(core.convictionScore({source:'unknown',value:{locks_known:true,owner_locked_ratio_pct:null}}),null);
  assert.equal(core.convictionScore({source:'Bittensor.ai',value:{locks_known:false,owner_locked_ratio_pct:90}}),null);
});
