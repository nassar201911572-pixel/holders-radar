import test from 'node:test';
import assert from 'node:assert/strict';
import {basisQueue,reconstruct} from './basis.js';
import {markPosition} from './usdc.js';
import {loadToken} from './lib.js';
const owner='11111111111111111111111111111111',mint='So11111111111111111111111111111111111111111',account='So11111111111111111111111111111111111111112';
const pump='6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const h={owner,account,balance:6};
function tx(sig,a,b,sol,signer=true){
 const entry=n=>({owner,mint,accountIndex:1,uiTokenAmount:{uiAmountString:String(n)}});
 return {transaction:{signatures:[sig],message:{accountKeys:[{pubkey:owner,signer},{pubkey:account}]}},
 meta:{logMessages:['Program '+pump+' invoke [1]','Program log: Instruction: '+(b>a?'Buy':'Sell'),'Program '+pump+' success'],
 preBalances:[2e9,0],postBalances:[2e9+sol*1e9,0],preTokenBalances:[entry(a)],postTokenBalances:[entry(b)]}};
}
const list=async()=>[{signature:'b'},{signature:'a'}];
const read=async sig=>sig==='b'?tx('b',10,6,.5):tx('a',0,10,-1);
test('older holder, partial sale, mixed currencies and missing prices',async()=>{
 const c=await reconstruct(list,mint,h,read);
 assert.deepEqual(c,{balance:6,sol:-.5,usdc:0});
 const fx={rate:60,at:1000};
 assert.equal(markPosition(c,[{sol:.125,at:1000}],fx,1000).value,15);
 assert.equal(markPosition({...c,usdc:-2},[{usdc:4,at:1000}],fx,1000).value,-8);
 assert.equal(markPosition(c,[{sol:.125,at:1000}],fx,100000),null);
 assert.equal(markPosition(c,[{sol:.125,at:1000}],null,1000),null);
 assert.equal(markPosition({balance:6,sol:0,usdc:-1},[{usdc:1,at:1000}],null,1000).value,5);
});
test('transfer, gaps and mismatched balances do not invent profit',async()=>{
 assert.equal((await reconstruct(list,mint,h,async sig=>tx(sig,0,6,0,false))).reason,'transfer');
 assert.equal((await reconstruct(list,mint,{...h,balance:7},read)).reason,'history');
 assert.equal((await reconstruct(async()=>[{signature:'b'}],mint,h,read)).reason,'history');
 assert.equal((await reconstruct(list,mint,{...h,pool:true},read)).reason,'pool');
});
test('queue shares active jobs and rejects wallets outside the snapshot',async()=>{
 let calls=0;
 const queue=basisQueue(async(method,[sig])=>{calls++;return method==='getTransaction'?read(sig):list()});
 assert.deepEqual(queue(mint,[h],[mint]),[]);
 assert.equal(queue(mint,[h],[owner])[0].reason,'loading');
 queue(mint,[h],[owner]);
 for(let i=0;i<30;i++){
  await new Promise(r=>setTimeout(r,100));
  if(queue(mint,[h],[owner])[0].sol===-.5)break;
 }
 assert.equal(queue(mint,[h],[owner])[0].sol,-.5);assert.equal(calls,3);
});
test('snapshot preserves UI balance and token account',async()=>{
 const f=async(url,o)=>({ok:true,json:async()=>o.body?{result:JSON.parse(o.body).method==='getTokenSupply'?{value:{amount:'100000000',decimals:6}}:{token_accounts:[{owner,address:account,amount:'6000000'}]}}:[]});
 const result=await loadToken(mint,{f});
 assert.equal(result.bubbles[0].balance,6);assert.equal(result.bubbles[0].account,account);
});
test('multiple accounts reconcile independently, overlapping transfers are not counted twice',async()=>{
 const another='So11111111111111111111111111111111111111113';
 const holder={owner,balance:10,parts:[{account,balance:6},{account:another,balance:4}]};
 const signatures=async(_, [id])=>[{signature:id}];
 const one=async id=>{
  const t=tx(id,0,id===account?6:4,id===account?-.5:-.25);
  t.transaction.message.accountKeys[1].pubkey=id;
  return t;
 };
 assert.deepEqual(await reconstruct(signatures,mint,holder,one),{balance:10,usdc:0,sol:-.75});
 assert.equal((await reconstruct(async()=>[{signature:account}],mint,holder,one)).reason,'history');
});
