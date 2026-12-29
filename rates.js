import {freshRate} from './usdc.js';
export function rateSource(request=fetch){
  let cached,pending,retryAt=0;
  async function get(url){
    const response=await request(url,{signal:AbortSignal.timeout(3200)});
    if(!response.ok)throw Error('Rate unavailable');
    return response.json();
  }
  async function update(){
    for(const source of [
      async()=>{
        const x=await get('https://api.binance.com/api/v3/ticker/24hr?symbol=SOLUSDC&type=MINI');
        if(x.symbol==='SOLUSDC')return {rate:Number(x.lastPrice),at:x.closeTime};
      },
      async()=>{
        const x=await get('https://api.kraken.com/0/public/Trades?pair=SOLUSDC&count=1');
        const trade=x.result?.SOLUSDC?.at(-1);
        if(trade)return {rate:Number(trade[0]),at:Math.floor(trade[2]*1000)};
      }
    ]){
      try{
        const next=await source();
        if(freshRate(next)){cached=next;break;}
      }catch{}
    }
    retryAt=Date.now()+15000;
    return freshRate(cached)?cached:null;
  }
  return function rate(){
    if(Date.now()<retryAt)return Promise.resolve(freshRate(cached)?cached:null);
    return pending??=update().finally(()=>{pending=null;});
  };
}
