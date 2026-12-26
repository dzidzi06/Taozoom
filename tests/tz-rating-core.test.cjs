const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('src/assets/js/00-tz-rating-core.js', 'utf8');
const window = {};
vm.runInNewContext(source, { window, Number, Math, Object });
const core = window.tzRatingCore;

test('TaoSwap King conviction uses the shared 80/40 thresholds', () => {
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:true,conviction_pct:78.53,as_of_block:123}}),50);
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:true,conviction_pct:80,as_of_block:123}}),100);
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:true,conviction_pct:39.99,as_of_block:123}}),0);
});

test('TaoSwap conviction refuses unknown, stale or blockless values', () => {
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:false,conviction_pct:90,as_of_block:123}}),null);
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:true,stale:true,conviction_pct:90,as_of_block:123}}),null);
  assert.equal(core.convictionScore({source:'TaoSwap API',value:{locks_known:true,conviction_pct:90,as_of_block:0}}),null);
});

test('Owner-lock fallback remains distinct and preserves its formula', () => {
  assert.equal(core.convictionScore({source:'Bittensor.ai fallback',value:{locks_known:true,owner_locked_ratio_pct:78.53,owner_locked_alpha:78.53,owner_total_alpha:100,owner_coldkey:'owner',owner_auto_lock_enabled:false}}),62.824);
  assert.equal(core.convictionScore({source:'Bittensor.ai fallback',value:{locks_known:true,owner_locked_ratio_pct:78.53,owner_locked_alpha:78.53,owner_total_alpha:100,owner_coldkey:'owner',owner_auto_lock_enabled:true}}),82.824);
  assert.equal(core.convictionScore({source:'Bittensor.ai fallback',value:{locks_known:true,owner_locked_alpha:0,owner_total_alpha:0,owner_coldkey:'owner',owner_lock_decaying:null,owner_auto_lock_enabled:false}}),0);
});

test('Root Basket capital thresholds are consistent across views', () => {
  assert.equal(core.rootCapitalScore(801),100);
  assert.equal(core.rootCapitalScore(800),50);
  assert.equal(core.rootCapitalScore(300),50);
  assert.equal(core.rootCapitalScore(299.99),0);
  assert.equal(core.rootCapitalScore(null),null);
});
