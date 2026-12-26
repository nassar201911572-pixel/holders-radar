// مراقبة محفظة بعنوانها العام فقط (قراءة)، وحساب الربح/الخسارة
const SOL='So11111111111111111111111111111111111111112', USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export function deltas(tx,wallet){
  const out={sol:0,usdc:0,tokens:{},accounts:{}};
  if(!tx?.meta||tx.meta.err)return out;
  const keys=tx.transaction.message.accountKeys;
  const i=keys.findIndex(k=>k.pubkey===wallet);
  if(i>=0)out.sol=(tx.meta.postBalances[i]-tx.meta.preBalances[i])/1e9;
  for(const[list,sign]of[[tx.meta.preTokenBalances,-1],[tx.meta.postTokenBalances,1]])for(const b of list||[]){
    if(b.owner!==wallet)continue;
    const v=sign*Number(b.uiTokenAmount.uiAmountString);
    if(b.mint===SOL)out.sol+=v;else if(b.mint===USDC)out.usdc+=v;
    else{out.tokens[b.mint]=(out.tokens[b.mint]||0)+v;out.accounts[b.mint]=keys[b.accountIndex].pubkey}
  }
  return out;
}

export function createWallet({key,wallet,f=fetch}){
  const rpc=async(method,params)=>{
    const r=await f(`https://mainnet.helius-rpc.com/?api-key=${key}`,{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(20000),body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    const j=await r.json();if(j.error)throw Error(j.error.message);return j.result};
  const known=new Map(),txs=new Map(),cache=new Map();
  const getTx=async sig=>{
    if(txs.has(sig))return txs.get(sig);
    const t=await rpc('getTransaction',[sig,{encoding:'jsonParsed',maxSupportedTransactionVersion:1,commitment:'confirmed'}]);
    if(!t)throw Error('tx not ready');
    if(txs.size>500)txs.clear();
    txs.set(sig,t);return t};
  const price=async mint=>{
    const r=await f(`https://api.dexscreener.com/tokens/v1/solana/${mint}`,{signal:AbortSignal.timeout(20000)});
    const best=(await r.json()).filter(p=>p.baseToken?.address===mint).sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0))[0];
    return best?{usd:Number(best.priceUsd),symbol:best.baseToken.symbol}:null};

  async function compute(mint){
    const held=(await rpc('getTokenAccountsByOwner',[wallet,{mint},{encoding:'jsonParsed'}])).value;
    const holding=held.reduce((s,a)=>s+Number(a.account.data.parsed.info.tokenAmount.uiAmountString),0);
    const accounts=new Set([...held.map(a=>a.pubkey),...(known.get(mint)||[])]);
    if(!accounts.size)return null;
    const sigs=new Set();
    for(const a of accounts){
      const list=await rpc('getSignaturesForAddress',[a,{limit:100}]);
      if(list.length===100)return null; // سجل طويل: لا نعرض رقمًا ناقصًا
      list.forEach(s=>s.err||sigs.add(s.signature));
    }
    let sol=0,usdc=0,free=false;const flows=[];
    for(const s of sigs){
      const d=deltas(await getTx(s),wallet),t=d.tokens[mint];
      if(!t)continue;
      if(t>0&&d.sol>-0.005&&d.usdc>=0)free=true;
      sol+=d.sol;usdc+=d.usdc;flows.push(d);
    }
    const net=flows.reduce((t,d)=>t+d.tokens[mint],0);
    if(Math.abs(net-holding)>Math.max(holding*0.001,1e-6))return null;
    const[p,s]=await Promise.all([price(mint),price(SOL)]);
    if(!s||(holding>0&&!p))return null;
    const value=holding*(p?.usd||0), flow=sol*s.usd+usdc;
    const put=flows.reduce((t,d)=>t+Math.max(0,-(d.sol*s.usd+d.usdc)),0);
    return{put,symbol:p?.symbol||'',value,spent:-flow,pnl:value+flow,free};
  }
  function pnl(mint){
    const c=cache.get(mint);
    if(c&&Date.now()-c.at<30000)return c.p;
    if(cache.size>100)cache.clear();
    const p=compute(mint);cache.set(mint,{at:Date.now(),p});p.catch(()=>cache.delete(mint));
    return p;
  }

  let last,pending=[];
  async function check(onBuy){
    const list=await rpc('getSignaturesForAddress',[wallet,{limit:25,...(last&&{until:last})}]);
    if(last===undefined){last=list[0]?.signature||null;return} // لا ننبّه على القديم
    if(list.length){last=list[0].signature;pending.push(...list.filter(s=>!s.err).map(s=>s.signature).reverse())}
    while(pending.length){
      const d=deltas(await getTx(pending[0]),wallet);
      for(const[mint,v]of Object.entries(d.tokens)){
        if(!known.has(mint))known.set(mint,new Set());
        known.get(mint).add(d.accounts[mint]);
        cache.delete(mint);
        if(v>0&&mint.endsWith('pump')&&(d.sol<-0.005||d.usdc<0))await onBuy(mint);
      }
      pending.shift();
    }
  }
  return{pnl,check};
}
export const money=r=>r?`${r.pnl>=0?'ربحان 🟢 +':'خسران 🔴 -'}$${Math.abs(r.pnl).toFixed(2)}${r.free?' (فيها توكنات وصلت بدون شراء)':''}`:'الربح/الخسارة غير متاح حاليًا';
