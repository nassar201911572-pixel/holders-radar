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
  const shade=x.usd==null?'#e3eafa':x.usd<0?'#ff897f':'#77f0c6';
  const number=x.usd==null?'USD unavailable':dollars(x.usd);
  const symbol=String(x.symbol||x.mint?.slice(0,6)||'Token').replace(/[^\p{L}\p{N}._-]/gu,'').slice(0,18);
  const owner=x.wallet?holderLabel(x.wallet):'Trader';
  const secs=Math.max(0,x.ended-(x.started||x.ended));
  const scene=(x.rowid||0)%3;
  const args=['-size','960x560','xc:#101523','(','card-art/scene-'+scene+'.jpg',')','-geometry','+440+0','-composite',
    '(','-size','560x200','gradient:#101523-none','-rotate','-90',')','-geometry','+440+0','-composite',
    '-gravity','NorthWest','-font','DejaVu-Sans'];
  function line(text,y,size,color,bold=false){
    args.push('-fill',color,'-font',bold?'DejaVu-Sans-Bold':'DejaVu-Sans','-pointsize',String(size),'-annotate','+40+'+y,String(text));
  }
  line('H O L D E R S   R A D A R',32,20,'#b5c3d8',true);
  line('$'+symbol,109,Math.min(43,Math.floor(620/(symbol.length+1))),'white',true);
  line('NET RESULT   /   EST. USD',180,16,'#adbbce');
  line(number,204,Math.min(78,Math.floor(590/number.length)),shade,true);
  line(signed(x.sol,8)+' SOL   ·   '+signed(x.usdc,6)+' USDC',330,22,'#eef2f9');
  line('POSITION CLOSED   /   '+(secs<60?secs+' SEC':Math.floor(secs/60)+' MIN'),385,17,'#b1bed0');
  line(owner,457,28,'white',true);
  line(localTime(x.ended)+'   Jerusalem',504,17,'#bdc7d9');
  args.push('-strip','png:-');
  const {stdout}=await exec('magick',args,{encoding:'buffer',timeout:12000,maxBuffer:4*1024*1024});
  return stdout;
}
