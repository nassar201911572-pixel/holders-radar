import {asUsdc} from './usdc.js?v=cost2';

// Only signed, observed fills count. A market feed and a replay can contain the same signature.
export function observedStats(events,fx,now=Date.now()){
 const seen=new Set();
 const out={buy:0,sell:0,n:0,priced:0};
 for(const x of events){
  const id=x.sig+'/'+x.wallet,age=now-Date.parse(x.time);
  if(!x.sig||!x.wallet||seen.has(id)||!(age>=-5000&&age<300000)||!['buy','sell'].includes(x.side)||!Number.isFinite(x.cash))continue;
  seen.add(id);out.n++;
  const q=asUsdc({unit:x.unit,value:Math.abs(x.cash)},fx,now);
  if(!q)continue;
  out[x.side]+=q.value;out.priced++;
 }
 return out;
}
export function signalFor(x,snapshot){
 if(!x.wallet||!snapshot||!Number.isFinite(x.qty)||!Number.isFinite(snapshot.supply)||snapshot.supply<=0)return;
 const share=100*Math.abs(x.qty)/snapshot.supply;
 if(share>100)return;
 if(x.side==='buy'&&share>=1)return {kind:'large',share};
 if(x.side==='sell'&&snapshot.complete&&snapshot.bubbles.filter(h=>!h.pool).slice(0,10).some(h=>h.owner===x.wallet))return {kind:'topSale',share};
}
