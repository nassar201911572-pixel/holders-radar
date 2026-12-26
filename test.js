import test from 'node:test';import assert from 'node:assert/strict';
import {isMint,summarize,loadToken} from './lib.js';
const acc=(owner,amount)=>({owner,amount});
test('address validation',()=>{assert(isMint('So11111111111111111111111111111111111111112'));assert(!isMint('<script>'))});
test('merges wallets, ignores zero, marks pools',()=>{const r=summarize([acc('a',10),acc('b',50),acc('a',20),acc('c',0)],'100',['b']);assert.equal(r.holders,2);assert.equal(r.top10,30);assert.equal(r.bubbles[0].pool,true)});
test('partial data gives no concentration',()=>assert.equal(summarize([acc('a',1)],'10',[],false).top10,null));
test('paginates; DexScreener failure is not zero',async()=>{
  const f=async(url,o)=>{if(url.includes('dexscreener'))return{ok:false,status:500};const{method,params}=JSON.parse(o.body);
    const result=method==='getTokenSupply'?{value:{amount:'2000'}}:{token_accounts:Array.from({length:params.page===1?1000:1},(_,i)=>acc(params.page+'-'+i,1))};
    return{ok:true,json:async()=>({result})}};
  const r=await loadToken('x',{key:'k',f});assert.equal(r.holders,1001);assert.equal(r.trades.h24,null);assert.equal(r.complete,true)});

import {spawn} from 'node:child_process';
test('private routes are disabled; public page stays available',{timeout:15000},async t=>{
  const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0',DB_PATH:':memory:',HELIUS_API_KEY:'',TELEGRAM_BOT_TOKEN:''},stdio:['ignore','pipe','pipe']});
  t.after(()=>child.kill());
  const port=await new Promise((resolve,reject)=>{
    let s='';child.stdout.on('data',d=>{s+=d;const m=s.match(/localhost:(\d+)/);if(m)resolve(m[1])});
    child.on('error',reject);child.on('exit',code=>reject(Error('server exited '+code)));
    t.signal.addEventListener('abort',()=>reject(Error('server startup timed out')),{once:true});
  });
  const base='http://127.0.0.1:'+port;
  for(const path of ['/me','/api/pnl/example','/api/room/example']){
    const r=await fetch(base+path);assert.equal(r.status,404);await r.text();
  }
  const r=await fetch(base+'/');assert.equal(r.status,200);
  assert(!(await r.text()).includes('/api/pnl/'));
});
