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
test('recovery replays recent buy without repeating the alert',async()=>{
 const db=new DatabaseSync(':memory:');
 const record={signature:'recent',blockTime:Math.floor(Date.now()/1000)-5*3600};
 const rpc=async(method,[,opts])=>{
  if(method==='getTransaction'){assert.equal(opts.maxSupportedTransactionVersion,1);return tx;}
  return opts.until?[]:[record];
 };
 const alerts=[];
 const w=watcher(db,rpc,'https://example.com',async(_,text)=>alerts.push(text));
 for(let i=0;i<2;i++){await w.recover('1',wallet);await w.tick();}
 assert.equal(alerts.length,1);
 db.close();
});
test('RPC switches sources when confirmed transaction is temporarily missing',async()=>{
 const {rpcClient}=await import('./live-watch.js');let calls=0;
 const rpc=rpcClient(null,async()=>++calls===1?{result:null}:{result:tx});
 assert.equal(await rpc('getTransaction',[]),tx);assert.equal(calls,2);
});

test('launch alert with or without initial purchase, including recovery replay',async()=>{
 for(const [prefix,index,bought] of [['181ec828051c0777',7,false],['d6904cec5f8b31b4',5,true]]){
  const db=new DatabaseSync(':memory:');
  let n=BigInt('0x'+prefix+'0000'),encoded='';
  while(n){encoded='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[Number(n%58n)]+encoded;n/=58n;}
  const event=structuredClone(tx);
  const accounts=Array(index+1).fill(mint);accounts[index]=wallet;
  event.transaction.message.instructions=[{programId:pump,accounts,data:encoded}];
  if(!bought)event.meta.logMessages=[];
  const rec={signature:'launch',blockTime:Date.now()/1000};
  const rpc=async(method,[,opts])=>method==='getTransaction'?event:opts.until?[]:[rec];
  const alerts=[],w=watcher(db,rpc,'https://example.com',async(_,msg)=>alerts.push(msg));
  for(let i=0;i<2;i++){await w.recover('1',wallet);await w.tick();}
  assert.equal(alerts.length,1);assert.match(alerts[0],/إطلاق/);
  assert.equal(w.room(alerts[0].split('#').at(-1)).fills.length,bought?1:0);
  db.close();
 }
});

test('full exits only, mixed cash legs, partial sells, reopening and retry',async()=>{
 const db=new DatabaseSync(':memory:'), records=new Map(), alerts=[];
 let latest='baseline',balance=0,fail=true;
 const rpc=async(method,[id,options])=>{
  if(method==='getSignaturesForAddress')return options.until===latest?[]:[{signature:latest}];
  if(method==='getTokenAccountsByOwner')return {value:[]};
  return records.get(id);
 };
 const notify=async(_,text,x)=>{if(x){if(fail){fail=false;throw Error('offline');}alerts.push({text,x});}};
 const w=watcher(db,rpc,'https://example.com',notify,async()=>({symbol:'TEST',rate:100}));
 await w.link('a',wallet);
 async function swap(q,cash,usdc=0){
  const e=structuredClone(tx),side=q>0?'Buy':'Sell';
  e.slot=records.size+1;e.blockTime=1700000000+e.slot*60;
  e.meta.logMessages[1]='Program log: Instruction: '+side;
  const bal=(n,token)=>({owner:wallet,mint:token,accountIndex:1,uiTokenAmount:{amount:String(n),uiAmountString:String(n)}});
  e.meta.preTokenBalances=[bal(balance,mint)];balance+=q;e.meta.postTokenBalances=[bal(balance,mint)];
  if(usdc)e.meta.postTokenBalances.push(bal(usdc,'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'));
  e.meta.postBalances[0]=e.meta.preBalances[0]+cash*1e9;
  latest='swap'+e.slot;records.set(latest,e);await w.tick();
 }
 await swap(10,-1);await swap(-4,.4);assert.equal(alerts.length,0);
 await swap(-6,-.001,64);await w.tick();await w.tick();
 assert.equal(alerts.length,1);assert(Math.abs(alerts[0].x.usd-3.9)<1e-8);
 await swap(10,-1);await swap(-10,.8);assert.equal(alerts.length,2);
 assert.match(alerts[1].text,/🔁 2/);db.close();
});

test('Pump V2 instructions still require a matching trade direction',()=>{
 for(const name of ['BuyV2','BuyExactQuoteInV2','SellV2']){
  const event=structuredClone(tx);
  event.meta.logMessages[1]='Program log: Instruction: '+name;
  if(name==='SellV2'){
   assert.equal(fill(event,wallet),null);
   [event.meta.preBalances,event.meta.postBalances]=[event.meta.postBalances,event.meta.preBalances];
   [event.meta.preTokenBalances,event.meta.postTokenBalances]=[event.meta.postTokenBalances,event.meta.preTokenBalances];
  }
  assert.equal(fill(event,wallet)?.side,name==='SellV2'?'sell':'buy');
 }
});

test('position price fallback values both swap directions and excludes stale executions',async()=>{
 const {priceFallback}=await import('./live-watch.js');
 const sol='So11111111111111111111111111111111111111112';
 const pool={attributes:{address:wallet},relationships:{base_token:{data:{id:'solana_'+mint}},quote_token:{data:{id:'solana_'+sol}}}};
 const trade={block_timestamp:new Date().toISOString(),from_token_address:mint,to_token_address:sol,from_token_amount:'50',to_token_amount:'1'};
 const request=async url=>({data:url.endsWith('/trades')?[{attributes:trade}]:[pool]});
 assert.equal(await priceFallback(mint,'SOL',request),.02);
 Object.assign(trade,{from_token_address:sol,to_token_address:mint,from_token_amount:'1',to_token_amount:'50'});
 assert.equal(await priceFallback(mint,'SOL',request),.02);
 trade.block_timestamp=new Date(Date.now()-180000).toISOString();
 assert.equal(await priceFallback(mint,'SOL',request),null);
});
