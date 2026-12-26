import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {watcher,address,fill,profit} from './live-watch.js';
const wallet='11111111111111111111111111111111',mint='So11111111111111111111111111111111111111111';
const pump='6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const tx={blockTime:42,transaction:{message:{accountKeys:[{pubkey:wallet,signer:true},{pubkey:mint}]}},meta:{err:null,logMessages:['Program '+pump+' invoke [1]','Program log: Instruction: Buy','Program '+pump+' success'],preBalances:[2e9,0],postBalances:[1e9,0],preTokenBalances:[],postTokenBalances:[{owner:wallet,mint,accountIndex:1,uiTokenAmount:{uiAmountString:'10'}}]}};
test('trade filter, quote units and incomplete history',()=>{
 assert(address(wallet));assert(!address(wallet.repeat(2)));assert(!address('one two three'));assert(!address('1'.repeat(33)));
 const x=fill(tx,wallet);assert.equal(x.qty,10);assert.equal(x.cash,-1);
 assert.equal(fill({...tx,meta:{...tx.meta,logMessages:[]}},wallet),null);
 assert.equal(fill({...tx,meta:{...tx.meta,err:{}}},wallet),null);
 assert.deepEqual(profit([x],10,{sol:0.2}),{value:1,unit:'SOL'});assert.equal(profit([x],11,{sol:.2}),null);
 assert.equal(profit([x],10,{}),null);
});
test('new purchases only, retries delivery, isolates private links, restores cursor after restart',async()=>{
 const db=new DatabaseSync(':memory:');let latest='baseline',delivered=[],attempt=0;
 const rpc=async(method,[,opts])=>{
  if(method==='getSignaturesForAddress')return opts.until===latest?[]:[{signature:latest}];
  return tx;
 };
 const notify=async(chat,text)=>{if(!attempt++)throw Error('temporary');delivered.push({chat,text});};
 const create=()=>watcher(db,rpc,'https://example.com',notify);
 let w=create();await w.link('1',wallet);await w.tick();assert.equal(attempt,0);
 latest='buy';await w.tick();w=create();await w.tick();await w.tick();
 assert.equal(delivered.length,1);const token=delivered[0].text.split('#').at(-1);
 assert.equal(w.room(token).fills.length,1);assert.equal(w.room('wrong'),null);
 w.unlink('2');assert(w.room(token));w.unlink('1');assert.equal(w.room(token),null);db.close();
});
