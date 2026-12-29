export function freshRate(quote,now=Date.now()){
  return Number.isFinite(quote?.rate)&&quote.rate>0&&Number.isFinite(quote.at)&&
    now-quote.at>=-5000&&now-quote.at<90000;
}
export function asUsdc(pnl,quote,now=Date.now()){
  if(!Number.isFinite(pnl?.value)||pnl.unit==='USDC')return pnl;
  if(pnl.unit!=='SOL'||(!freshRate(quote,now)&&pnl.value!==0))return null;
  return {unit:'USDC',value:pnl.value===0?0:pnl.value*quote.rate};
}
export function formatUsdc(n){
  const digits=Math.abs(n)<.01&&n!==0?6:2;
  const value=Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:digits});
  return (n<0?'−':n>0?'+':'')+(n!==0&&Math.abs(n)<.000001?'<0.000001':value);
}

// Mark the open position including partial sale proceeds, converted at current SOL/USDC.
export function markPosition(cost,quotes,fx,now=Date.now()){
 if(!cost||!(cost.balance>0)||![cost.sol,cost.usdc].every(Number.isFinite))return null;
 const rate=freshRate(fx,now)?fx.rate:null;
 for(const q of quotes){
  if(!q||!(now-q.at>=-5000&&now-q.at<90000))continue;
  if(q.usdc>0&&(!cost.sol||rate))return {unit:'USDC',value:cost.balance*q.usdc+cost.usdc+cost.sol*rate};
  if(q.sol>0&&rate)return {unit:'USDC',value:(cost.balance*q.sol+cost.sol)*rate+cost.usdc};
 }
 return null;
}
