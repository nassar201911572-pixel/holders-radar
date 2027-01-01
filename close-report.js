import {sceneNumber} from './closing-scenes.js';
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
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';

export function artwork(x){
  const index=sceneNumber(x.sequence||x.rowid||1)-1;
  return fileURLToPath(new URL('./card-art/luxe-'+index+'.jpg',import.meta.url));
}
const fonts=['/usr/share/fonts/dejavu','/usr/share/fonts/truetype/dejavu','/usr/share/fonts/ttf-dejavu']
 .find(dir=>existsSync(dir+'/DejaVuSans-Bold.ttf'));
export async function card(x){
 const shade=x.usd==null?'#e3eafa':x.usd<0?'#ff8279':'#54f6bb';
 const number=x.usd==null?'Unavailable':dollars(x.usd);
 const symbol=String(x.symbol||x.mint?.slice(0,6)||'Token').replace(/[^\p{L}\p{N}._-]/gu,'').slice(0,16);
 const owner=x.wallet?holderLabel(x.wallet):'Trader';
 const secs=Math.max(0,x.ended-(x.started||x.ended));
 const scene=sceneNumber(x.sequence||x.rowid||1);
 // Keep the selection badges from the numbered sheet behind the text panel.
 const offset=scene>=10?76:0;
 const args=['-size','1120x560','xc:#08090e','(',artwork(x),'-resize','620x620^','-gravity',scene===12?'North':'center','-extent','620x560',')','-gravity','NorthWest','-geometry','+500+0','-composite',
 '(','-size','560x'+(220-offset),'gradient:#08090e-none','-rotate','-90',')','-geometry','+'+(500+offset)+'+0','-composite','-gravity','NorthWest'];
 if(offset)args.push('-fill','#08090e','-draw','rectangle 500,0 575,559');
 function line(t,y,size,color,bold=false){
   const font=fonts?fonts+'/DejaVuSans'+(bold?'-Bold':'')+'.ttf':(bold?'DejaVu-Sans-Bold':'DejaVu-Sans');
   args.push('-fill',color,'-font',font,'-pointsize',String(size),'-annotate','+46+'+y,t);
 }
 line('H O L D E R S   R A D A R',40,20,'#f5d598',true);
 line(owner,130,46,'white',true);
 line(number,191,Math.min(90,Math.floor(700/number.length)),shade,true);
 line('NET RESULT   /   EST. USD',310,18,'#cdcfd8',true);
 line('$'+symbol+'   ·   '+(secs<60?secs+' SEC':Math.floor(secs/60)+' MIN'),400,24,'white',true);
 line('POSITION CLOSED',458,17,'#f5d598',true);
 line(localTime(x.ended)+'   Jerusalem',491,18,'#bac3d3');
 const output=[...args,'-depth','8','-strip','png:-'];
 for(const bin of ['magick','convert']){
   try{return (await exec(bin,output,{encoding:'buffer',timeout:9500,maxBuffer:5*1024*1024})).stdout}
   catch(err){if(bin==='convert'||err.code!=='ENOENT')throw err}
 }
}
