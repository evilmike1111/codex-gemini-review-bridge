const {readFileSync} = require('node:fs');
const {createHash} = require('node:crypto');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const ctx = vm.createContext({});
vm.runInContext(readFileSync('Code.gs','utf8'),ctx);
const sha = v => createHash('sha256').update(v).digest('hex');
const manifest = JSON.stringify({schema:1,id:'orchard-r1',items:{A01:'date',A02:'rain'}});
const review = 'REVIEW orchard-r1 '+sha(manifest)+'\nA01: PASS — Oct 12\nA02: FAIL — no rain plan';
const check = r => ctx.validatePacket(manifest,r,sha);
assert.equal(check(review),'orchard-r1-'+sha(review)+'.txt');
for(const bad of [review.replace('r1','r2'),review.replace('A01','A02'),
  review.replace('A01','B01'),review.split('\n').slice(0,2).join('\n'),review+' extra\njunk'])
  assert.throws(()=>check(bad));
console.log('Sheet parser: 6 checks OK');
