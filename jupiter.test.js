import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {watcher,fill} from './live-watch.js';
import {dump,restore,durableRuntime} from './durable.js';

const wallet='11111111111111111111111111111111',mint='So11111111111111111111111111111111111111111';
const sol='So11111111111111111111111111111111111111112';
const usdc='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const router='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
function swap(before,after,quote=sol,route='RouteWithAttestation'){
  const buy=after>before;
  const accountKeys=[{pubkey:wallet,signer:true},{pubkey:'asset'},{pubkey:'quote'}];
  const legs=buy?['quote','asset',quote,mint]:['asset','quote',mint,quote];
  const accounts=[wallet,...legs];
  const balances=(n,c)=>[[1,mint,n],...(quote===usdc?[[2,usdc,c]]:[])].map(([accountIndex,mint,v])=>
    ({accountIndex,mint,owner:wallet,uiTokenAmount:{amount:String(v),uiAmountString:String(v)}}));
  const logMessages=['Program '+router+' invoke [1]','Program log: Instruction: '+route,
    'Program Pool invoke [2]','Program log: Instruction: SwapBaseInput','Program Pool success','Program '+router+' success'];
  return {slot:100,blockTime:1700000000,transaction:{message:{accountKeys,instructions:[{programId:router,accounts}]}},
    meta:{err:null,logMessages,preBalances:[4e9],postBalances:[quote===usdc?4e9-5000:buy?3e9:5e9],
      preTokenBalances:balances(before,50),postTokenBalances:balances(after,buy?40:60)}};
}

test('Jupiter routes match the owned asset account and SOL or USDC in both directions',()=>{
  for(const quote of [sol,usdc])for(const [before,after] of [[0,5],[5,0]]){
    for(const route of ['RouteWithAttestation','RouteV2','ExactOutRouteV2','SharedAccountsRouteWithAttestation','SharedAccountsRouteV2','SharedAccountsRoute','ExactOutRoute']){
      const tx=swap(before,after,quote,route),ix=tx.transaction.message.instructions[0];
      const [user,src,dst,input,output]=ix.accounts;
      if(route.startsWith('Shared'))ix.accounts=[...(route==='SharedAccountsRoute'?['token']:[]),'authority',user,src,'a','b',dst,input,output];
      if(route==='ExactOutRoute')ix.accounts=['token',user,src,dst,'unused',input,output];
      const x=fill(tx,wallet);
      assert.equal(x?.venue,'Jupiter',route);
      assert.equal(x.side,after?'buy':'sell');
      assert.equal(x.unit,quote===sol?'SOL':'USDC');
      assert.equal(x.cash,(after?-1:1)*(quote===sol?1:10));
    }
  }
  const old=swap(0,10,usdc,'Route');
  old.transaction.message.instructions[0].accounts=['token',wallet,'quote','asset','unused',mint];
  assert.equal(fill(old,wallet).cash,-10);
  old.meta.preTokenBalances.pop();
  assert.equal(fill(old,wallet),null);
});

test('ignore unrelated transfers, wrong authorities, missing routes, failed swaps and conflicting balances',()=>{
  for(const change of [
    (m)=>m.err={InstructionError:[1,'fail']},
    (m,a)=>a.accountKeys[0].signer=false,
    (m,a)=>a.instructions[0].accounts[0]='another',
    (m,a)=>a.instructions[0].accounts[2]='other-account',
    (m,a)=>a.instructions[0].accounts[3]=usdc,
    (m,a)=>a.instructions[0].accounts[4]=sol,
    (m,a)=>a.instructions=[],
    (m,a)=>a.instructions.push(a.instructions[0]),
    (m,a)=>a.instructions[0].programId='other',
    m=>m.logMessages[0]='Program Pool invoke [1]',
    m=>m.logMessages[1]='Program log: Instruction: Transfer',
    m=>m.postBalances=[5e9],
    m=>m.postTokenBalances.push({...m.postTokenBalances[0],mint:wallet}),
  ]){
    const tx=swap(0,5);change(tx.meta,tx.transaction.message);
    assert.equal(fill(tx,wallet),null);
  }
});

test('resume an old subscription, deliver two entries and full exits on a repeated mint once across restarts',async()=>{
  let latest=0;
  const events=[null,swap(0,5),swap(5,0),swap(0,8),swap(8,4),swap(4,0)];
  const history=[];
  const rpc=async(method,[id,options])=>{
    if(method==='getSignaturesForAddress')return options.until===String(latest)?[]:[{signature:String(latest)}];
    if(method==='getTokenAccountsByOwner')return {value:[]};
    return events[Number(id)];
  };
  function fresh(snapshot){
    const db=new DatabaseSync(':memory:');
    const w=watcher(db,rpc,'https://example.com',async(chat,text,closed)=>{
      assert.equal(chat,'chat');
      if(closed)assert.equal(closed.venue,'Jupiter');
      else assert.match(text,/Jupiter.*[\s\S]*position#/);
      history.push(closed?'closed':'buy');
    },async()=>({}));
    durableRuntime(db,{token:'00'.repeat(32)});
    if(snapshot)restore(db,snapshot);
    return {db,w};
  }
  let {db,w}=fresh();
  await w.link('chat',wallet);
  const old=dump(db);
  old.watch_cash.push({rowid:1,epoch:'old',sig:'old',sol:1,usdc:0});
  db.close();
  ({db,w}=fresh(old));
  assert.equal(db.prepare('select venue from watch_cash').get().venue,null);
  await w.tick();assert.deepEqual(history,[]);
  for(latest=1;latest<events.length;latest++){
    events[latest].blockTime+=latest;
    assert.equal(await w.tick(),true);
    const state=dump(db);db.close();
    ({db,w}=fresh(state));
    assert.equal(await w.tick(),true);
    if(latest===4)assert.deepEqual(history,['buy','closed','buy']);
  }
  assert.deepEqual(history,['buy','closed','buy','closed']);
  assert.equal(db.prepare('select count(*) n from watch_fills').get().n,5);
  assert.equal(db.prepare('select count(*) n from watch_closes where sent=1').get().n,2);
  db.close();
});
