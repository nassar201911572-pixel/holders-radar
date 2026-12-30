import {observedStats,signalFor} from './launch-stats.js?v=launch3';
import {asUsdc,formatUsdc,markPosition} from './usdc.js?v=cost2';
import {holderLabel} from './holder-label.js';
const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const publicView=location.pathname==='/'&&params.has('mint');
const preview=location.pathname==='/'&&!publicView, ticket=location.hash.slice(1);
const amounts=[29,21,15,10,7,5,4,3,2,1.5,1,.8,.7];
const colors=['#b85351','#8d76aa','#ad8176','#778698','#7864a4','#928683'];
let english=localStorage.getItem('orbit-language')==='en', paused=false, own=false, step=0;
let data=null, snapshot=null, selected='', stale=false, denied=false, loadingMap=false,lastMap=0;
const t=(ar,en)=>english?en:ar;
const num=(x,max=4)=>Number(x).toLocaleString('en',{maximumFractionDigits:max});
const short=s=>s.length>12?s.slice(0,4)+'…'+s.slice(-4):s;
const personal=owner=>Boolean(data?.wallet && owner===data.wallet);
const holderName=owner=>{
 const label=holderLabel(owner);
 if(label==='BIG money'||(preview&&owner==='Orbit 3'))return 'BIG money';
 return personal(owner)?data.displayName||label:label;
};
const translations=[...document.querySelectorAll('[data-en]')].map(el=>[el,el.textContent,el.dataset.en]);
const buyers=new Map();
const exitTimes=new Map();
let chosenBuyer='';
function buyerDetails(){
 const purchase=buyers.get(chosenBuyer)?.trade;
 const output=$('buyerDetail');
 output.replaceChildren();
 if(!purchase)return;
 const parts=[holderName(purchase.wallet),t('آخر شراء مرصود','Last observed buy')];
 if(purchase.cash!=null&&purchase.unit)parts.push(t('صافي المدفوع','Net spent')+' '+num(Math.abs(purchase.cash),8)+' '+purchase.unit);
 else if(purchase.usd!=null)parts.push('$'+num(purchase.usd,2));
 if(purchase.qty!=null)parts.push(num(Math.abs(purchase.qty),6)+' '+t('وحدة','tokens'));
 parts.push(new Date(purchase.time).toLocaleTimeString(english?'en-GB':'ar',{timeZone:'Asia/Jerusalem'}));
 output.append(document.createTextNode(parts.join(' · ')));
 if(/^[1-9A-HJ-NP-Za-km-z]{70,90}$/.test(purchase.sig||'')){
  const a=document.createElement('a');a.href='https://solscan.io/tx/'+purchase.sig;a.target='_blank';a.rel='noreferrer';a.textContent='Solscan ↗';output.append(a);
 }
}
function showBuyer(trade){
 if(trade.side!=='buy'||!trade.wallet)return;
 const id=trade.wallet, time=new Date(trade.time).getTime();
 if(!Number.isFinite(time)||time<=(exitTimes.get(id)??-1))return;
 let entry=buyers.get(id);
 if(entry&&time<=entry.time)return;
 if(!entry){
  if(buyers.size>=120){
   const oldest=[...buyers].reduce((a,b)=>a[1].time<b[1].time?a:b);
   if(time<=oldest[1].time)return;
   oldest[1].bubble.remove();buyers.delete(oldest[0]);
  }
  const bubble=document.createElement('button');bubble.type='button';bubble.onclick=()=>{chosenBuyer=id;nextCheck=0;buyerDetails();};
  bubble.className='buyerBubble';bubble.dir='ltr';bubble.textContent=holderName(id);
  entry={bubble};buyers.set(id,entry);
 }
 entry.time=time;entry.trade=trade;
 $('buyerList').prepend(entry.bubble);
 $('buyers').hidden=false;
}
function removeBuyer(owner,time){
 exitTimes.set(owner,Math.max(time,exitTimes.get(owner)??-1));
 const entry=buyers.get(owner);
 if(entry&&entry.time<=time){entry.bubble.remove();buyers.delete(owner);}
 $('buyers').hidden=!buyers.size;
}
function clearBuyers(){
 buyers.clear();exitTimes.clear();$('buyerList').replaceChildren();$('buyers').hidden=true;
}
const demoStart=Date.now();
function simulate(){
 const entries=[...amounts]; if(step%2){entries[0]-=3;entries.push(3);}
 if(step%2)showBuyer({side:'buy',wallet:'Orbit 14',usd:1446,time:Date.now()});else removeBuyer('Orbit 14',Date.now());
 showBuyer({side:'buy',wallet:'Orbit 3',cash:-690,qty:15000,unit:'USDC',time:demoStart});
 snapshot={complete:true,holders:entries.length,marketCap:48200,bubbles:entries.map((pct,i)=>({owner:'Orbit '+(i+1),pct}))};
 data={wallet:'Orbit 3',balance:15000,market:{symbol:'ORBIT',trades:[{wallet:'Orbit 14',side:step%2?'buy':'sell',usd:1446,time:Date.now()}]},pnl:{value:-20,unit:'USDC'},fills:[{side:'buy',qty:15000,cash:-690,unit:'USDC'}],at:Date.now()};
}
let source,streamMint='',recentTrades=[],freshHoldings=new Map();
let pulseTimer,notice=null;
const flowBook=new Map();
function creatorView(){
 const panel=$('creatorPanel');
 panel.hidden=denied||!data?.creator;
 if(panel.hidden)return;
 $('creatorName').textContent='♛ '+holderName(data.wallet);
 const stats=observedStats(flowBook.values(),fx);
 const inflow=$('inflow'),outflow=$('outflow');
 inflow.textContent=stats.priced?num(stats.buy,3):'—';
 outflow.textContent=stats.priced?num(stats.sell,3):'—';
 const profits=visible.filter(owner=>!personal(owner)).map(owner=>bubbleProfit(owner)?.value);
 const known=profits.filter(Number.isFinite);
 const total=known.reduce((a,b)=>a+b,0);
 const group=$('groupResult');
 group.textContent=known.length?formatUsdc(total):'—';
 group.className=known.length?(total<0?'negative':total>0?'positive':''):'';
 $('flowCoverage').textContent=t('آخر ٥ دقائق · ','Last 5 min · ')+stats.priced+'/'+stats.n+t(' صفقة مرصودة · USDC',' observed trades · USDC');
 $('pnlCoverage').textContent=known.length+'/'+profits.length+t(' من باقي محافظ الصفحة · USDC',' other wallets on this page · USDC');
 const banner=$('launchNotice');
 banner.hidden=!notice||Date.now()-notice.at>30000;
 if(!banner.hidden){
  banner.textContent=(notice.kind==='large'?t('شراء ١٪ أو أكثر من المعروض','Bought ≥1% of supply'):t('بيع من أحد أكبر ١٠ مالكين في آخر تحديث','Sale by a top 10 holder at last snapshot'))+' · '+holderName(notice.wallet)+' · '+num(notice.share,4)+'%';
  banner.className=notice.kind==='large'?'positive':'negative';
 }
}
function recordFlow(trade){
 const id=trade.sig+'/'+trade.wallet;
 if(flowBook.has(id))return false;
 flowBook.set(id,trade);
 if(flowBook.size>2400)flowBook.delete(flowBook.keys().next().value);
 if(data?.creator&&Date.now()-Date.parse(trade.time)<30000&&Date.now()-snapshot?.updated<90000){
  const signal=signalFor(trade,snapshot);
  if(signal)notice={...signal,wallet:trade.wallet,at:Date.parse(trade.time)};
 }
 return true;
}
let frame;
function repaint(){if(!frame)frame=requestAnimationFrame(()=>{frame=null;render()})}
function connectStream(mint){
 if(streamMint===mint)return;
 source?.close();clearBuyers();streamMint=mint;recentTrades=[];freshHoldings.clear();
 source=new EventSource('/api/stream/'+encodeURIComponent(mint));
 source.addEventListener('trade',e=>{
  if(denied)return;
  const trade=JSON.parse(e.data);
  if(!recordFlow(trade))return;
  showBuyer(trade);
  const book=observed.get(trade.wallet)||new Map();
  book.set(trade.sig,trade);
  if(book.size>120)book.delete(book.keys().next().value);
  observed.set(trade.wallet,book);
  if(observed.size>1500)observed.delete(observed.keys().next().value);
  if(Date.now()-Date.parse(trade.time)<30000){
   const pulse=$('pulse');pulse.textContent=(trade.side==='buy'?t('شراء','Buy'):t('بيع','Sell'))+' · '+holderName(trade.wallet)+' · '+num(Math.abs(trade.qty));
   pulse.className=trade.side==='buy'?'positive':'negative';pulse.hidden=false;
   clearTimeout(pulseTimer);pulseTimer=setTimeout(()=>{pulse.hidden=true;},5000);
  }
  recentTrades=[trade,...recentTrades].sort((a,b)=>b.slot-a.slot).slice(0,80);repaint();
 });
 source.addEventListener('holding',e=>{
  if(denied)return;
  const h=JSON.parse(e.data);
  if((freshHoldings.get(h.owner)?.slot||0)>h.slot)return;
  freshHoldings.set(h.owner,h);
  if(h.pct===0)observed.delete(h.owner);
  if(h.pct===0)removeBuyer(h.owner, h.tradeTime?Date.parse(h.tradeTime):h.at);
  if(freshHoldings.size>300)freshHoldings.delete(freshHoldings.keys().next().value);
  repaint();
 });
}
let fx=null;
async function refreshRate(){
 try{
  const response=await fetch('/api/sol-usdc',{cache:'no-store',signal:AbortSignal.timeout(9000)});
  if(response.ok)fx=await response.json();
 }catch{}
 if(!denied){setTimeout(refreshRate,20000);if(data)render();}
}
function bubbleProfit(owner){
 return asUsdc(nativeProfit(owner),fx)??{reason:t('بانتظار سعر USDC','Awaiting USDC rate')};
}
const costs=new Map();
let visible=[],inflight=false,nextCheck=0,lastCheck=0;
const observed=new Map();
async function checkCosts(){
 if(denied||preview||!snapshot||!visible.length||inflight||Date.now()-lastCheck<4200||Date.now()<nextCheck)return;
 const current=snapshot;
 const owners=visible.filter(owner=>!personal(owner)||!Number.isFinite(data?.pnl?.value));
 if(chosenBuyer&&!owners.includes(chosenBuyer)&&owners.length<18)owners.unshift(chosenBuyer);
 if(owners.includes(selected)){owners.splice(owners.indexOf(selected),1);owners.unshift(selected)}
 if(!owners.length)return;
 inflight=true;lastCheck=Date.now();
 try{
  const res=await fetch('/api/basis/'+current.mint+'?owners='+owners.join(','),{cache:'no-store',signal:AbortSignal.timeout(7000)});
  if(!res.ok)throw Error();
  const rows=await res.json();
  if(denied||current!==snapshot)return;
  for(const x of rows){
   const prior=costs.get(x.owner);
   if(x.reason==='loading'&&prior?.balance===byOwner.get(x.owner)?.balance&&prior?.balance>0&&Date.now()-prior.at<80000)continue;
   costs.set(x.owner,{...x,at:Date.now()});
  }
  nextCheck=Date.now()+(rows.some(x=>x.reason==='loading')?4500:16000);
  render();
 }catch{nextCheck=Date.now()+9000}
 finally{inflight=false}
}
if(!preview)setInterval(checkCosts,1000);
function nativeProfit(owner){
 if(preview){
  const examples=[2,-3.5,-20,1.75,0,-1,0.8,4,-2.6,0.12,-0.8,1.1,0.4,0];
  return {value:examples[Number(owner.split(' ')[1])-1],unit:'USDC'};
 }
 const balanceReason=t('بانتظار الرصيد','Awaiting balance');
 const priceReason=t('بانتظار السعر','Awaiting price');
 const basisReason=t('سجل شراء ناقص','Missing cost basis');
 if(denied||!data)return {reason:t('تعذّر التحديث','Update unavailable')};
 const now=Date.now(),mine=personal(owner);
 if(mine&&!stale&&now-data.at<90000&&Number.isFinite(data.pnl?.value)&&!(freshHoldings.get(owner)?.at>data.at))return data.pnl;
 const snap=now-snapshot?.updated<90000?snapshot:null;
 const row=snap?byOwner.get(owner):null;
 if(row?.pool)return {reason:t('مجمّع','Pool')};
 const live=freshHoldings.get(owner);
 const fresh=now-live?.at<90000&&live.at>=(snap?.updated||0)?live:null;
 const balance=mine&&!(fresh?.at>data.at)&&now-data.at<90000&&data.balance!=null?data.balance:fresh?.balance??row?.balance;
 const trades=Array.from(observed.get(owner)?.values()||[]);
 if(!Number.isFinite(balance))return {reason:stale?t('تعذّر التحديث','Update unavailable'):balanceReason};
 if(trades.some(x=>x.slot>(fresh?.slot||0)&&Date.parse(x.time)>(snap?.updated||0)))return {reason:t('تحديث','Updating')};
 const cached=costs.get(owner);
 let cost=now-cached?.at<90000?cached:null;
 const match=q=>Math.abs(q-balance)<=Math.max(1e-9,balance*1e-10);
 if(cost?.reason==='transfer'&&!fresh)return {reason:t('تحويل','Transfer')};
 if(!cost||!match(cost.balance)){
  const fills=mine&&data.fills?.length&&data.fills.length<50&&match(data.fills.reduce((v,x)=>v+x.qty,0))?data.fills:trades;
  if(fills.length&&match(fills.reduce((v,x)=>v+x.qty,0))){
   cost={balance,sol:0,usdc:0};
   for(const f of fills)cost[f.unit.toLowerCase()]+=f.cash;
  }else{
   const reasons={transfer:t('تحويل','Transfer'),retry:t('تعذّر الجلب','Retrying'),history:basisReason,loading:t('فحص الشراء','Checking')};
   return {reason:reasons[cost?.reason]||t('فحص الشراء','Checking')};
  }
 }
 const last=recentTrades.find(x=>x.qty&&x.cash&&now-Date.parse(x.time)<45000);
 const quotes=[data.market,snap?.quoteUnit?{at:snap.updated,[snap.quoteUnit.toLowerCase()]:snap.quotePrice}:null,
  last?{at:Date.parse(last.time),[last.unit.toLowerCase()]:Math.abs(last.cash/last.qty)}:null];
 const result=markPosition(cost,quotes,fx);
 if(result)return result;
 return {reason:quotes.some(q=>q?.sol>0||q?.usdc>0)?t('سعر USDC','USDC rate'):priceReason};
}
function paintProfit(el,owner){
 const pnl=bubbleProfit(owner);
 const known=Number.isFinite(pnl?.value);
 const value=known?pnl.value:0;
 const figure=known?formatUsdc(value):'—';
 const name=(personal(owner)&&data.creator?'♛ ':'')+holderName(owner);
 const label=document.createElement('span'),amount=document.createElement('b');
 label.textContent=name;label.dir='auto';
 label.style.cssText='font-size:.85em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%';
 amount.textContent=known?figure:pnl?.reason||t('بانتظار البيانات','Awaiting data');
 amount.dir=known?'ltr':'auto';
 el.style.placeContent='center';
 el.replaceChildren(label,amount);
 if(known){
  const unit=document.createElement('small');unit.textContent='USDC';el.append(unit);
 }
 el.dataset.result=value>0?'gain':value<0?'loss':'neutral';
 el.title=name+' · '+amount.textContent+(known?' USDC':'');
 el.setAttribute('aria-label',el.title);
 return Math.max(Math.min(name.length,14),amount.textContent.length);
}
let page=0, peakShare=0;
$('prevPage').onclick=()=>{page--;plot()};
$('nextPage').onclick=()=>{page++;plot()};
function plot(){
 const area=$('sky'), layer=$('orbs'), w=area.clientWidth,h=area.clientHeight;
 const ranked=new Map((snapshot?.bubbles||[]).map(h=>[h.owner,h]));
 for(const h of freshHoldings.values())if(Date.now()-h.at<90000&&h.at>=(snapshot?.updated||0))ranked.set(h.owner,h);
 const positive=[...ranked.values()].filter(x=>x.pct>0&&!x.pool);
 const pinned=positive.filter(x=>x.owner===data?.wallet||holderName(x.owner)==='BIG money');
 const others=positive.filter(x=>!pinned.includes(x));
 others.sort((a,b)=>(buyers.get(b.owner)?.time||0)-(buyers.get(a.owner)?.time||0)||b.pct-a.pct);
 const capacity=18-pinned.length;
 const pages=Math.max(1,Math.ceil(others.length/capacity));
 page=Math.max(0,Math.min(page,pages-1));
 $('mapPages').hidden=pages===1;
 $('mapCount').textContent=(page+1)+' / '+pages;
 $('prevPage').disabled=page===0;
 $('nextPage').disabled=page===pages-1;
 const list=[...pinned,...others.slice(page*capacity,(page+1)*capacity)].sort((a,b)=>b.pct-a.pct);
 const current=new Set(list.map(x=>x.owner));
 const ids=[...current];
 if(ids.join()!==visible.join()){visible=ids;nextCheck=0;}
 for(const el of [...layer.children])if(!current.has(el.dataset.owner)){el.classList.add('exiting');setTimeout(()=>{if(el.classList.contains('exiting'))el.remove()},520);}
 if(!current.has(selected))selected=current.has(data?.wallet)?data.wallet:list[0]?.owner||'';
 peakShare=Math.max(peakShare,list[0]?.pct||0);
 const placed=[];let scale=Math.min(w,h)*.29/Math.sqrt(peakShare||1);
 for(let attempt=0;attempt<14;attempt++){
  placed.length=0;
  for(const x of list){
   const r=Math.max(personal(x.owner)||holderName(x.owner)==='BIG money'?29:20,Math.sqrt(x.pct)*scale);
   let found=false;
   for(let k=0;k<1400;k++){
    const theta=k*2.4,rad=Math.sqrt(k)*.018;
    const px=w*(.5+rad*Math.cos(theta)),py=h*(.5+rad*Math.sin(theta));
    if(px-r<5||px+r>w-5||py-r<5||py+r>h-5||placed.some(p=>Math.hypot(p.x-px,p.y-py)<p.r+r+6))continue;
    placed.push({x:px,y:py,r,item:x});found=true;break;
   }
   if(!found)break;
  }
  if(placed.length===list.length)break;scale*=.89;
 }
 if(placed.length!==list.length && w>0 && h>0){
  const columns=Math.max(1,Math.min(list.length,Math.ceil(Math.sqrt(list.length*w/h))));
  const cellW=w/columns,cellH=h/Math.ceil(list.length/columns);
  placed.length=0;
  list.forEach((item,i)=>placed.push({item,x:(i%columns+.5)*cellW,y:(Math.floor(i/columns)+.5)*cellH,
   r:Math.min(cellW,cellH)*.45*Math.max(.35,Math.sqrt(item.pct/list[0].pct))}));
 }
 for(const [i,p] of placed.entries()){
  const a=p.item;let el=[...layer.children].find(e=>e.dataset.owner===a.owner);
  if(!el){el=document.createElement('button');el.dataset.owner=a.owner;el.onclick=()=>{selected=a.owner;chosenBuyer=a.owner;buyerDetails();plot()};layer.append(el);}
  const label=holderName(a.owner), pct=num(a.pct,4)+'%', d=p.r*2;
  el.className='orb'+(personal(a.owner)||label==='BIG money'?' featured':'')+(a.owner===selected?' selected':'');el.title=label+' · '+pct;el.setAttribute('aria-label',el.title);
  el.style.cssText='width:'+d+'px;height:'+d+'px;left:'+(p.x-p.r)+'px;top:'+(p.y-p.r)+'px;font-size:'+Math.min(24,Math.max(9,d*.17))+'px;--color:'+colors[i%colors.length]+';animation-delay:-'+(i*.53)+'s';
  el.dir='ltr';
  const length=paintProfit(el,a.owner);
  el.style.fontSize=Math.min(28,d*.185,d*1.38/length)+'px';
  el.style.fontWeight='700';

 }
 creatorView();
 const focus=list.find(x=>x.owner===selected);
 $('shareFill').style.width=Math.min(100,Math.max(0,focus?.pct||0))+'%';
 $('detail').textContent=focus?([...layer.children].find(el=>el.dataset.owner===focus.owner)?.title||holderName(focus.owner))+' · '+num(focus.pct,4)+'%':t('بيانات الملكية غير متاحة','Ownership data unavailable');
}
let indexed,byOwner=new Map();
function render(){
 if(indexed!==snapshot){
  indexed=snapshot;byOwner=new Map((snapshot?.bubbles||[]).map(h=>[h.owner,h]));
 }
 for(const [owner,entry] of buyers)paintProfit(entry.bubble,owner);
 buyerDetails();
 document.documentElement.lang=english?'en':'ar';document.documentElement.dir=english?'ltr':'rtl';
 translations.forEach(([el,ar,en])=>el.textContent=english?en:ar);
 $('expand').textContent=document.body.classList.contains('mapExpanded')?t('تصغير','Collapse'):t('توسيع','Expand');
 $('lang').textContent=t('English','عربي');$('mode').textContent=preview?t('محاكاة · بيانات افتراضية','Simulation · fictional data'):t('صفقة خاصة','Private position');
 $('pause').textContent=paused?t('تحريك','Animate'):t('تثبيت الحركة','Freeze motion');$('sky').classList.toggle('paused',paused);
 $('symbol').textContent=data?.market?.symbol||t('صفقتي','My position');
 const ownPnl=data?.wallet?bubbleProfit(data.wallet):null;
 $('pnl').textContent=Number.isFinite(ownPnl?.value)?formatUsdc(ownPnl.value)+' USDC':ownPnl?.reason||'—';
 $('pnl').className=ownPnl?.value>0?'positive':ownPnl?.value<0?'negative':'';
 $('qty').textContent=data?.balance==null?'—':num(data.balance);
 $('count').textContent=snapshot?.complete?num(snapshot.holders):'—';
 $('cap').textContent=snapshot?.marketCap!=null?'$'+num(snapshot.marketCap,0):'—';
 $('status').textContent=denied?t('افتح رابط الصفقة الخاص من تيليجرام','Open your private Telegram link'):stale?t('تعذّر التحديث','Update unavailable'):preview?t('نتيجة افتراضية','Simulated result'):data?t('تحديث ','Updated ')+new Date(data.at).toLocaleTimeString(english?'en-GB':'ar',{timeZone:'Asia/Jerusalem'}):t('جارٍ التحميل…','Loading…');
 if(publicView){
  $('mode').textContent=t('عملة عامة','Public token');
  document.querySelector('.result small').textContent=t('سعر العملة','Token price');
  $('pnl').textContent=snapshot?.price!=null?'$'+Number(snapshot.price).toPrecision(5):'—';
  $('qty').closest('.stat').hidden=true;
  document.querySelector('.activity').hidden=false;
  let link=document.getElementById('full');if(!link){link=document.createElement('a');link.id='full';link.className='telegram';document.querySelector('aside').append(link);}
  link.textContent=t('تفاصيل العملة ↗','Token details ↗');link.href='/public?'+params;
 }
 $('mine').setAttribute('aria-pressed',own);$('flow').setAttribute('aria-pressed',!own);
 const rows=$('rows');rows.replaceChildren();const events=own?data?.fills?.slice().reverse():[...recentTrades,...(data?.market?.trades||[]).filter(x=>!recentTrades.some(y=>x.sig===y.sig))];
 for(const x of (events||[]).slice(0,80)){const r=document.createElement('div');r.className='row';const s=document.createElement('b');s.className=x.side==='buy'?'positive':'negative';s.textContent=x.side==='buy'?t('شراء','Buy'):t('بيع','Sell');r.append(s);
 const label=document.createElement('span');label.textContent=own?num(Math.abs(x.qty))+' · '+num(Math.abs(x.cash),6)+' '+x.unit:holderName(x.wallet)+(x.usd!=null?' · $'+num(x.usd,2):'');r.append(label);
 if(!own&&x.qty!=null)label.textContent+=' · '+num(Math.abs(x.qty))+' '+(data?.market?.symbol||'');
 if(x.time){const time=document.createElement('time');time.textContent=new Date(own?x.time*1000:x.time).toLocaleTimeString(english?'en-GB':'ar',{timeZone:'Asia/Jerusalem'});r.append(time);}
 if(/^[1-9A-HJ-NP-Za-km-z]{70,90}$/.test(x.sig||'')){const a=document.createElement('a');a.href='https://solscan.io/tx/'+x.sig;a.target='_blank';a.rel='noreferrer';a.textContent='Solscan ↗';r.append(a);}rows.append(r);}
 if(!rows.children.length){const e=document.createElement('div');e.className='empty';e.textContent=t('لا توجد عمليات متاحة للعرض','No activity available');rows.append(e);}
 plot();
}
async function map(mint){
 if(loadingMap||Date.now()-lastMap<60000)return;
 loadingMap=true;lastMap=Date.now();
 try{const r=await fetch('/api/token/'+encodeURIComponent(mint));if(!r.ok)throw Error();const result=await r.json();if(!denied&&data?.mint===mint){snapshot=result;nextCheck=0;}}
 catch{snapshot=null;}finally{loadingMap=false;render();}
}
async function refresh(){
 if(publicView){
  const mint=params.get('mint');
  $('mine').hidden=true;
  if(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)){
   connectStream(mint);data={mint,market:{symbol:short(mint)}};
   try{const r=await fetch('/api/token/'+mint);if(!r.ok)throw Error();snapshot=await r.json();nextCheck=0;data.market.symbol=snapshot.symbol||short(mint);data.at=snapshot.updated;stale=false;}catch{snapshot=null;stale=true;}
   render();setTimeout(refresh,60000);
  }else{stale=true;render();}
  return;
 }
 if(preview){simulate();render();return;}
 if(!/^[a-f0-9]{64}$/.test(ticket)){denied=true;render();return;}
 try{const r=await fetch('/api/position',{headers:{authorization:'Bearer '+ticket},cache:'no-store'});
 if(r.status===403){denied=true;costs.clear();observed.clear();flowBook.clear();notice=null;source?.close();clearBuyers();recentTrades=[];freshHoldings.clear();data=snapshot=null;render();return;}
 if(!r.ok)throw Error();data=await r.json();connectStream(data.mint);for(const trade of [...(data.market?.trades||[])].reverse())showBuyer(trade);stale=false;void map(data.mint);
 }catch{stale=true;}render();setTimeout(refresh,15000);
}
function coinAddress(input){
 let value=input.trim();
 if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)){
  try{
   const url=new URL(value.includes('://')?value:'https://'+value);
   if(!['pump.fun','www.pump.fun'].includes(url.hostname)||url.protocol!=='https:'||url.username||url.password||url.port)return null;
   value=url.pathname.match(/^\/coin\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/)?.[1];
  }catch{return null;}
 }
 if(!value)return null;
 const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
 let n=0n;for(const c of value)n=n*58n+BigInt(alphabet.indexOf(c));
 const size=value.match(/^1*/)[0].length+(n?Math.ceil(n.toString(16).length/2):0);
 return size===32?value:null;
}
$('pickCoin').hidden=!(preview||publicView);
$('pickCoin').onclick=()=>{
 const form=$('openCoin');
 form.hidden=!form.hidden;
 $('pickCoin').setAttribute('aria-expanded',String(!form.hidden));
 if(!form.hidden)$('coin').focus();
};
function toggleMap(){
 const expanded=document.body.classList.toggle('mapExpanded');
 $('expand').setAttribute('aria-pressed',String(expanded));
 $('expand').textContent=expanded?t('تصغير','Collapse'):t('توسيع','Expand');
 $('expand').focus();
}
$('expand').onclick=toggleMap;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('mapExpanded'))toggleMap();});
$('openCoin').onsubmit=e=>{
 e.preventDefault();
 const mint=coinAddress($('coin').value);
 if(!mint){$('inputError').textContent=t('أدخل عنوان العملة أو رابطها من Pump.fun.','Enter a mint address or its Pump.fun coin link.');return;}
 location.assign('/?'+new URLSearchParams({mint}));
};
$('lang').onclick=()=>{english=!english;localStorage.setItem('orbit-language',english?'en':'ar');render()};
$('pause').onclick=()=>{paused=!paused;render()};$('mine').onclick=()=>{own=true;render()};$('flow').onclick=()=>{own=false;render()};
new ResizeObserver(plot).observe($('sky'));if(preview)setInterval(()=>{if(!paused){step++;simulate();render();}},9000);
render();refresh();


if(!preview&&!denied)void refreshRate();
