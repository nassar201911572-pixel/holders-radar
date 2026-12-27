import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {holderLabel} from './holder-label.js';
const exec=promisify(execFile);
const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem',dateStyle:'short',timeStyle:'short'});
export const localTime=seconds=>clock.format(new Date(seconds*1000));
const signed=(n,digits)=> (n<0?'−':n>0?'+':'')+Math.abs(n).toLocaleString('en-US',{maximumFractionDigits:digits});
const dollars=n=>n==null?'غير متاح':(n<0?'−':n>0?'+':'')+'$'+Math.abs(n).toFixed(2);
export async function closeMarket(mint,time){
  const read=async url=>{
    const r=await fetch(url,{signal:AbortSignal.timeout(4500)});
    if(!r.ok)throw Error('quote unavailable');
    return r.json();
  };
  const minute=Math.floor(time/60)*60000;
  const [pairs,bars]=await Promise.all([
    read('https://api.dexscreener.com/token-pairs/v1/solana/'+mint).catch(()=>[]),
    read('https://api.binance.com/api/v3/klines?symbol=SOLUSDT&interval=1m&startTime='+minute+'&limit=1').catch(()=>[])
  ]);
  const pair=pairs.filter(p=>p.baseToken?.address===mint).sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0))[0];
  const rate=bars[0]?.[0]===minute?Number(bars[0][1]):null;
  return {symbol:pair?.baseToken?.symbol,rate:Number.isFinite(rate)&&rate>0?rate:null};
}
export function message(u,x,total,count){
  const name=holderLabel(u.wallet),symbol=(x.symbol||x.mint.slice(0,6)+'…').replace(/[^\p{L}\p{N}._-]/gu,'').slice(0,24);
  const seconds=x.ended-x.started;
  return ['🏁 إغلاق كامل · '+name+' · $'+symbol,
    '💰 صافي النتيجة ≈ '+dollars(x.usd)+(x.usd==null?'':x.usd>0?' 🟢':x.usd<0?' 🔴':''),
    '⏱ '+(seconds<60?seconds+' ثانية':Math.floor(seconds/60)+' دقيقة'),x.mint,
    '📈 '+signed(x.sol,9)+' SOL · '+signed(x.usdc,6)+' USDC',
    '📅 حصيلة '+localTime(x.ended).slice(0,10)+' ≈ '+dollars(total)+' · 🔁 '+count,
    '🕒 الإغلاق '+localTime(x.ended)+' بتوقيت القدس'].join('\n');
}
export async function card(x){
  const shade=x.usd==null?'#bfccd9':x.usd<0?'#ff958c':'#77e8c0';
  const number=x.usd==null?'USD unavailable':dollars(x.usd).replace('−','-');
  const {stdout}=await exec('magick',['-size','760x350','xc:#101a28','-font','DejaVu-Sans','-fill','#d2dfec','-pointsize','23','-annotate','+36+53','HOLDERS RADAR  /  POSITION CLOSED','-fill',shade,'-pointsize','70','-annotate','+36+175',number,'-fill','#d2dfec','-pointsize','25','-annotate','+36+247',signed(x.sol,8)+' SOL    '+signed(x.usdc,6)+' USDC','-pointsize','19','-annotate','+36+310',localTime(x.ended)+'   Jerusalem','png:-'],{encoding:'buffer',timeout:6000,maxBuffer:1024*1024});
  return stdout;
}
