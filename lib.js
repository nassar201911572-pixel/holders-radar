export const isMint=s=>/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
export function summarize(accounts,supply,pools=[],complete=true){
  const m=new Map();
  for(const a of accounts){const v=BigInt(a.amount);if(v>0n)m.set(a.owner,(m.get(a.owner)||0n)+v)}
  const s=BigInt(supply);
  const all=[...m].sort((a,b)=>b[1]>a[1]?1:b[1]<a[1]?-1:0)
    .map(([owner,v])=>({owner,pct:s?Number(v)/Number(s)*100:0,pool:pools.includes(owner)}));
  const top=n=>complete?+all.filter(h=>!h.pool).slice(0,n).reduce((t,h)=>t+h.pct,0).toFixed(2):null;
  return{complete,holders:all.length,top1:top(1),top10:top(10),top50:top(50),bubbles:all};
}
async function json(f,url,body){
  const r=await f(url,{signal:AbortSignal.timeout(20000),...(body&&{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})});
  if(!r.ok)throw Error('upstream '+r.status);
  return r.json();
}
export async function loadToken(mint,{key,maxPages=50,f=fetch}){
  const rpc=async(method,params)=>{const j=await json(f,`https://mainnet.helius-rpc.com/?api-key=${key}`,{jsonrpc:'2.0',id:1,method,params});if(j.error)throw Error(j.error.message);return j.result};
  const {amount:supply,decimals}= (await rpc('getTokenSupply',[mint])).value;
  const accounts=[];let complete=false;
  for(let page=1;page<=maxPages;page++){
    const list=(await rpc('getTokenAccounts',{mint,page,limit:1000})).token_accounts||[];
    accounts.push(...list);
    if(list.length<1000){complete=true;break}
  }
  let pairs=null;
  try{pairs=await json(f,`https://api.dexscreener.com/tokens/v1/solana/${mint}`)}catch{}
  const best=pairs?.filter(p=>p.baseToken?.address===mint).sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0))||[];
  const sum=k=>best.length?Object.fromEntries(['buys','sells'].map(d=>[d,best.reduce((t,p)=>t+(p.txns?.[k]?.[d]||0),0)])):null;
  const p=best[0];
  const summary=summarize(accounts,supply,best.map(x=>x.pairAddress),complete);
  const index=new Map(summary.bubbles.map(h=>[h.owner,h]));
  for(const a of accounts)if(BigInt(a.amount)>0n){
    const h=index.get(a.owner);
    const amount=Number(a.amount)/10**decimals;
    if('account' in h){
      h.parts??=[{account:h.account,balance:h.balance}];
      h.parts.push({account:a.address,balance:amount});
      h.account=null;
    }else h.account=a.address;
    h.balance=(h.balance||0)+amount;
  }
  return{mint,supply:Number(supply)/10**decimals,name:p?.baseToken.name??null,symbol:p?.baseToken.symbol??null,price:p?.priceUsd??null,
    quoteUnit:({'So11111111111111111111111111111111111111112':'SOL','EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v':'USDC'})[p?.quoteToken?.address]??null,
    quotePrice:Number(p?.priceNative)||null,marketCap:p?.marketCap??null,
    trades:{m5:sum('m5'),h1:sum('h1'),h24:sum('h24')},updated:Date.now(),
    ...summary};
}

