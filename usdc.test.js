import test from 'node:test';
import assert from 'node:assert/strict';
import {asUsdc,formatUsdc} from './usdc.js';
import {rateSource} from './rates.js';
test('profit and loss at SOL/USDC spot, USDC never converted twice',()=>{
 const q={rate:60,at:1000};
 for(const n of [-.25,0,.25]){
  const out=asUsdc({value:n,unit:'SOL'},q,2000);
  assert.deepEqual(out,{value:n*60,unit:'USDC'});
  assert.deepEqual(asUsdc(out,null),out);
 }
 assert.equal(formatUsdc(-.002),'−0.002');
 assert.equal(formatUsdc(2),'+2.00');
});
test('reject stale or absent price, preserve missing basis',()=>{
 const sol={value:1,unit:'SOL'};
 for(const fx of [null,{rate:2,at:0},{rate:-3,at:90000}])assert.equal(asUsdc(sol,fx,90000),null);
 assert.equal(asUsdc({reason:'missing'}).reason,'missing');
});
test('use second venue on failure and coalesce requests',async()=>{
 let n=0;
 const source=rateSource(async()=>{if(++n===1)throw Error();return {ok:true,json:async()=>({result:{SOLUSDC:[['60','1',Date.now()/1000]]}})}});
 const values=await Promise.all([source(),source(),source()]);
 assert.equal(values[0].rate,60);
 assert.equal(n,2);
});
