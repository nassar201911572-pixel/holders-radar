import {address,fill} from './live-watch.js';

const same=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(1e-10,Math.abs(b)*1e-10);
const missing={reason:'history'};

// Walk back to the last zero balance. Never price a transfer as a free purchase.
export async function reconstruct(rpc,mint,h,readTx,used=new Set()){
 if(h.pool)return {reason:'pool'};
 if(h.parts){
  if(h.parts.length>4||new Set(h.parts.map(p=>p.account)).size!==h.parts.length)return missing;
  const total={sol:0,usdc:0,balance:0};
  for(const part of h.parts){
   const piece=await reconstruct(rpc,mint,{owner:h.owner,...part},readTx,used);
   if(piece.reason)return piece;
   for(const k of Object.keys(total))total[k]+=piece[k];
  }
  return same(total.balance,h.balance)?total:missing;
 }
 if(!address(h.account)||!(h.balance>0))return missing;
 let expected=h.balance,sol=0,usdc=0,before;
 for(let page=0;page<4;page++){
  const list=await rpc('getSignaturesForAddress',[h.account,{limit:16,commitment:'confirmed',...(before?{before}:{})}]);
  for(const row of list){
   if(row.err)continue;
   if(used.has(row.signature))return missing;
   used.add(row.signature);
   const tx=await readTx(row.signature);
   if(!tx?.meta||tx.meta.err||tx.transaction.signatures[0]!==row.signature)throw Error('unavailable');
   const keys=tx.transaction.message.accountKeys;
   const i=keys.findIndex(k=>k.pubkey===h.account);
   if(i<0)return missing;
   const pre=tx.meta.preTokenBalances?.find(b=>b.accountIndex===i);
   const post=tx.meta.postTokenBalances?.find(b=>b.accountIndex===i);
   if(!post||post.mint!==mint||post.owner!==h.owner||!same(Number(post.uiTokenAmount.uiAmountString),expected))return missing;
   if(pre&&(pre.owner!==h.owner||pre.mint!==mint))return missing;
   if(!pre&&tx.meta.preBalances?.[i]!==0)return missing;
   const old=pre?Number(pre.uiTokenAmount.uiAmountString):0;
   if(old===expected)continue;
   const x=fill(tx,h.owner);
   if(!x||x.mint!==mint||!same(x.qty,expected-old))return {reason:keys.some(k=>k.signer&&k.pubkey===h.owner)?'history':'transfer'};
   if(x.unit==='SOL')sol+=x.cash;else usdc+=x.cash;
   expected=old;
   if(old===0)return {sol,usdc,balance:h.balance};
  }
  if(list.length<16)break;
  before=list.at(-1).signature;
 }
 return missing;
}

export function basisQueue(rpc){
 const jobs=new Map(),txs=new Map();
 let running=0,next=0;
 async function call(...args){
  const now=Date.now(),start=Math.max(now,next);next=start+300;
  if(start>now)await new Promise(resolve=>setTimeout(resolve,start-now));
  return rpc(...args);
 }
 async function readTx(sig){
  if(!txs.has(sig)){
   if(txs.size>=128)txs.delete(txs.keys().next().value);
   txs.set(sig,call('getTransaction',[sig,{encoding:'jsonParsed',maxSupportedTransactionVersion:1,commitment:'confirmed'}]).catch(e=>{txs.delete(sig);throw e}));
  }
  return txs.get(sig);
 }
 function drain(){
  for(const [id,j] of jobs){
   if(running>=4)break;
   if(j.busy||j.result)continue;
   if(Date.now()-j.requested>25000){jobs.delete(id);continue;}
   running++;j.busy=true;
   reconstruct(call,j.mint,j.h,readTx).then(x=>{j.result=x;}).catch(()=>{j.result={reason:'retry'}})
   .finally(()=>{j.at=Date.now();running--;drain()});
  }
 }
 return (mint,holders,owners)=>{
  const now=Date.now(),out=[];
  for(const [id,j] of jobs)if(j.at&&now-j.at>(j.result.reason==='retry'?12000:60000))jobs.delete(id);
  const index=new Map(holders.map(h=>[h.owner,h]));
  for(const owner of new Set(owners.slice(0,18))){
   const h=index.get(owner);
   if(!h)continue;
   const id=[mint,owner,h.account||JSON.stringify(h.parts),h.balance].join(':');
   if(!jobs.has(id)&&jobs.size>=256){
    for(const [old,item] of jobs)if(item.result){jobs.delete(old);break}
   }
   if(!jobs.has(id)&&jobs.size<256)jobs.set(id,{mint,h});
   const j=jobs.get(id);
   if(j)j.requested=now;
   out.push({owner,...(j?.result||{reason:j?'loading':'retry'})});
  }
  drain();
  return out;
 };
}
