import assert from 'node:assert/strict';
import test from 'node:test';
import {artwork,card} from './close-report.js';
test('fifteen closing scenes rotate per subscription and render on this host',async()=>{
 const seen=new Set();
 for(let sequence=1;sequence<=15;sequence++){
  seen.add(artwork({sequence}));
  const png=await card({sequence,symbol:'DEMO',usd:[null,59.19,-12,0,2.5,5,3,8,-7][(sequence-1)%9],started:1000,ended:1180});
  assert.equal(png.toString('ascii',1,4),'PNG');
  assert.equal(png.readUInt32BE(16),1120);
  assert.equal(png.readUInt32BE(20),560);
 }
 assert.equal(seen.size,15);
 assert.equal(artwork({sequence:16}),artwork({sequence:1}));
});
