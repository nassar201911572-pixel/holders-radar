import {walletAlias} from './holder-label.js';
import {watchSignal} from './watch-signal.js';
import {basisQueue} from './basis.js';
import {deliverCard} from './closing-video.js';
import {rateSource} from './rates.js';
const solUsdc=rateSource();
import {durableRuntime} from './durable.js';
import {card,artwork} from './close-report.js';
import {streamHub} from './trade-stream.js';
import {watcher, rpcClient, market, priceFallback, profit, address} from './live-watch.js';
import {demoBot} from './demo-bot.js';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {isMint,loadToken} from './lib.js';
const {HELIUS_API_KEY:key,TELEGRAM_BOT_TOKEN:bot,PUBLIC_URL='http://localhost:3000',PORT=3000,DB_PATH='radar.db'}=process.env;
const db=new DatabaseSync(DB_PATH);
db.exec('CREATE TABLE IF NOT EXISTS snapshots(mint TEXT,at INTEGER,holders INTEGER,top10 REAL);CREATE INDEX IF NOT EXISTS i ON snapshots(mint,at)');
const cache=new Map(),hits=new Map();
setInterval(()=>{hits.clear();for(const[k,v]of cache)if(Date.now()-v.at>6e5)cache.delete(k)},60000);
function get(mint){
  const c=cache.get(mint);
  if(c&&Date.now()-c.at<60000)return c.p;
  const p=loadToken(mint,{key}).then(d=>{
    if(d.complete)db.prepare('INSERT INTO snapshots VALUES(?,?,?,?)').run(mint,d.updated,d.holders,d.top10);
    return d});
  cache.set(mint,{at:Date.now(),p});p.catch(()=>cache.delete(mint));
  return p;
}
const base=process.env.RENDER_EXTERNAL_URL||PUBLIC_URL;
const rpc=rpcClient(key);
const basis=basisQueue(rpc);
const streamTrades=streamHub(rpc);
const telegram=async(method,body={})=>{
  const res=await fetch('https://api.telegram.org/bot'+bot+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(40000)});
  const j=await res.json();if(!j.ok)throw Error('Telegram unavailable');return j.result;
};
const durable=process.env.HOLDERS_STORE_TOKEN?durableRuntime(db,{token:process.env.HOLDERS_STORE_TOKEN,api:process.env.HOLDERS_DB_PUBLIC_KEY,url:process.env.HOLDERS_DB_URL}):null;
async function checkpoint(){if(durable)await durable.save();}
const live=watcher(db,rpc,base,async(chat,text,closed)=>{
  await checkpoint();
  if(closed){
    const link=closed.venue==='Jupiter'
      ?{text:'تفاصيل الإغلاق',url:'https://explorer.solana.com/tx/'+closed.sig}
      :{text:'Pump.fun',url:'https://pump.fun/coin/'+closed.mint};
    const markup={inline_keyboard:[[link]]};
    let photo;
    try{
      photo=await card(closed);
    }catch(err){
      console.warn('Closing card render unavailable; using scene',err.code||'render');
    }
    const sendMedia=async(bytes,type,filename)=>{
      const form=new FormData();
      form.set('chat_id',chat);
      form.set('caption',text);
      const video=type==='video/mp4';
      if(video)form.set('supports_streaming','true');
      form.set(video?'video':'photo',new Blob([bytes],{type}),filename);
      form.set('reply_markup',JSON.stringify(markup));
      const response=await fetch('https://api.telegram.org/bot'+bot+(video?'/sendVideo':'/sendPhoto'),{method:'POST',body:form,signal:AbortSignal.timeout(40000)});
      const result=await response.json();
      if(!result.ok)console.warn(video?'Closing video rejected':'Closing photo rejected',Number(result.error_code)||response.status);
      return result;
    };
    if(photo){
      const result=await deliverCard(photo,closed.sequence,sendMedia);
      if(result.ok)return result.result;
      if(result.error_code!==400)throw Error('Closing photo pending');
    }
    const image=await readFile(artwork(closed));
    const fallback=await sendMedia(image,'image/jpeg','result.jpg');
    if(fallback.ok)return fallback.result;
    if(fallback.error_code!==400)throw Error('Closing photo pending');
    return telegram('sendMessage',{chat_id:chat,text,reply_markup:markup});
  }
  const launched=text.startsWith('🆕')&&text.split('\n')[1];
  if(launched)streamTrades.warm(launched);
  return telegram('sendMessage',{chat_id:chat,text,disable_web_page_preview:true});
},undefined,checkpoint);
let botName, botLookup;
const walletSignal=watchSignal(
 ()=>db.prepare('SELECT DISTINCT wallet FROM watch_users').all().map(x=>x.wallet),
 wallet=>{void live.tick(wallet).catch(()=>console.warn('Wallet scan delayed'))}
);
let lastScan=0,lastHealthy=0;
async function botLink(){
  if(!bot)return null;
  if(!botName){
    botLookup??=telegram('getMe').then(x=>{if(/^[a-zA-Z0-9_]+$/.test(x.username))botName=x.username;}).finally(()=>{botLookup=null;});
    await botLookup;
  }
  return botName?'https://t.me/'+botName+'?start=watch':null;
}
const privateNames=new Map();
async function positionName(ticket){
  const user=db.prepare('SELECT chat FROM watch_rooms JOIN watch_users USING(epoch) WHERE ticket=?').get(ticket);
  if(!bot||!user)return null;
  const cached=privateNames.get(user.chat);
  if(cached && cached.until>Date.now())return cached.name;
  const profile=await telegram('getChat',{chat_id:user.chat}).catch(()=>null);
  const name=profile?.type==='private'?profile.first_name?.trim().slice(0,40):null;
  privateNames.set(user.chat,{name,until:Date.now()+(name?3600000:60000)});
  return name;
}
const launchQuotes=new Map();
async function launchPrice(mint,unit){
 const id=mint+unit;
 const item=launchQuotes.get(id);
 if(item&&Date.now()-item.at<12000)return item.promise;
 if(launchQuotes.size>64)launchQuotes.delete(launchQuotes.keys().next().value);
 const promise=Promise.race([priceFallback(mint,unit).catch(()=>null),new Promise(r=>setTimeout(()=>r(null),5500))]);
 launchQuotes.set(id,{at:Date.now(),promise});
 return promise;
}
const recentRooms=new Map();
setInterval(()=>{for(const [ticket,entry] of recentRooms)if(Date.now()-entry.at>30000)recentRooms.delete(ticket);},60000);
async function position(ticket){
  const room=live.room(ticket);if(!room)return null;
  const cached=recentRooms.get(ticket);if(cached&&Date.now()-cached.at<12000)return cached.data;
  const data=(async()=>{
    const [quote,held,profile]=await Promise.allSettled([market(room.mint),rpc('getTokenAccountsByOwner',[room.wallet,{mint:room.mint},{encoding:'jsonParsed',commitment:'confirmed'}]),walletAlias(room.wallet)||positionName(ticket)]);
    const balance=held.status==='fulfilled'?held.value.value.reduce((sum,a)=>sum+Number(a.account.data.parsed.info.tokenAmount.uiAmountString),0):null;
    let q=quote.status==='fulfilled'?quote.value:null;
    const unit=room.fills[0]?.unit;
    if(!q?.sol&&!q?.usdc||balance>0&&unit&&!q?.[unit.toLowerCase()]){
      // A creator can open the map before making a first buy.
      const units=unit?[unit]:['SOL','USDC'];
      const quotes=await Promise.all(units.map(u=>launchPrice(room.mint,u)));
      units.forEach((u,i)=>{if(quotes[i]>0)q={...q,[u.toLowerCase()]:quotes[i],at:Date.now()}});
    }
    const pnl=profit(room.fills,balance,q);
    const pnlStatus=!pnl && profit(room.fills,balance,{sol:1,usdc:1})?'price':null;
    return {...room,displayName:profile.value||null,pnlStatus,fills:room.fills.slice(-50),balance,market:q,pnl,at:Date.now()};
  })();
  recentRooms.set(ticket,{at:Date.now(),data});return data;
}
const server=http.createServer(async(req,res)=>{
  const send=(code,body,type='application/json')=>{res.writeHead(code,{'content-type':type+';charset=utf-8','x-content-type-options':'nosniff'});res.end(body)};
  const path=req.url.split('?')[0];
  if(path==='/healthz'){
    res.setHeader('cache-control','no-store');
    const age=lastHealthy?Math.round((Date.now()-lastHealthy)/1000):null;
    const ready=!!bot&&(!durable||durable.ready())&&age!=null&&age<90;
    return send(ready?200:503,JSON.stringify({ready,scanAgeSeconds:age,mode:walletSignal.online()?'stream+poll':'poll'}));
  }
  if(path==='/internal/scan'){
    if(!durable||req.method!=='POST'||req.headers['x-watch-wake']!==durable.wake)return send(403,'{}');
    if(!durable.ready())return send(503,'{}');
    try{const ok=await live.tick();if(ok){lastHealthy=Date.now();await durable.scan();}return send(ok?200:503,JSON.stringify({ok}));}catch{return send(503,'{}');}
  }
  if(path==='/telegram'){
    try{const url=await botLink();if(url){res.writeHead(302,{location:url,'cache-control':'no-store'});return res.end();}}catch{}
    return send(503,'ربط تيليجرام غير متاح حاليًا.','text/plain');
  }
  if(path==='/position'||path==='/'){
    res.setHeader('referrer-policy','no-referrer');res.setHeader('cache-control','no-store');
    return send(200,await readFile(new URL('./position.html',import.meta.url)),'text/html');
  }
  if(path==='/launch-stats.js'||path==='/usdc.js'||path==='/holder-label.js'||path==='/orbit.js'||path==='/orbit.css'||path==='/demo-model.js'||path==='/demo-ui.js'||path==='/demo.css')return send(200,await readFile(new URL('.'+path,import.meta.url)),path.endsWith('.css')?'text/css':'text/javascript');
  if(path==='/public')return send(200,await readFile(new URL('./index.html',import.meta.url)),'text/html');
  if(path==='/demo')return send(200,await readFile(new URL('./demo.html',import.meta.url)),'text/html');
  if(path==='/me'||path.startsWith('/api/pnl/')||path.startsWith('/api/room/'))return send(404,JSON.stringify({error:'غير متاح'}));
  if(path.startsWith('/api/')){
  const ip=req.headers['x-forwarded-for']?.split(',').pop().trim()||req.socket.remoteAddress;
  hits.set(ip,(hits.get(ip)||0)+1);
  if(hits.get(ip)>30)return send(429,'{"error":"طلبات كثيرة، انتظر دقيقة"}');
  }
  if(path.startsWith('/api/basis/')){
    res.setHeader('cache-control','no-store');
    const mint=path.slice('/api/basis/'.length);
    const c=cache.get(mint);
    if(!c||Date.now()-c.at>90000)return send(404,'[]');
    const owners=new URL(req.url,'http://localhost').searchParams.get('owners')?.split(',')||[];
    try{
      const token=await c.p;
      return send(200,JSON.stringify(basis(mint,token.bubbles,owners.filter(address))));
    }catch{return send(503,'[]')}
  }
  if(path==='/api/sol-usdc'){
    res.setHeader('cache-control','no-store');
    const rate=await solUsdc();
    return send(rate?200:503,JSON.stringify(rate||{}));
  }
  if(path.startsWith('/api/stream/'))return streamTrades(req,res,path.slice('/api/stream/'.length));
  if(path==='/api/position'){
    if(durable&&!durable.ready())return send(503,'{}');
    res.setHeader('cache-control','no-store');res.setHeader('referrer-policy','no-referrer');
    const ticket=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'')?.[1];
    try{const result=ticket&&await position(ticket);return result?send(200,JSON.stringify(result)):send(403,'{}');}
    catch{return send(503,'{}');}
  }
  const m=path.match(/^\/api\/token\/(\w+)$/);
  if(!m||!isMint(m[1]))return send(404,'{"error":"عنوان غير صالح"}');
  if(!key)return send(503,'{"error":"الخادم ينقصه HELIUS_API_KEY"}');
  try{
    const data=await get(m[1]);
    const history=db.prepare('SELECT at,holders,top10 FROM snapshots WHERE mint=? ORDER BY at DESC LIMIT 60').all(m[1]);
    send(200,JSON.stringify({...data,history}));
  }catch(e){console.error(e.message);send(502,'{"error":"تعذّر جلب البيانات من المصدر. تحقق من العنوان وأعد المحاولة"}')}
});
server.listen(Number(PORT),()=>console.log('http://localhost:'+server.address().port));
const handleDemo=demoBot(db,base);
async function poll(offset=0){
  try{
    const api=`https://api.telegram.org/bot${bot}/`;
    const j=await(await fetch(api+`getUpdates?timeout=30&offset=${offset}`,{signal:AbortSignal.timeout(42000)})).json();
    if(!j.ok)throw Error(j.description);
    for(const u of j.result){
      offset=u.update_id+1;
      const call=async(method,body)=>{
        const r=await fetch(api+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
        if(!(await r.json()).ok)throw Error('Telegram request failed');
      };
      const message=u.message;
      if(message?.chat.type==='private'&&message.chat.id===message.from?.id){
        const text=(message.text||'').trim();
        const chat=String(message.chat.id);
        if(text==='/start watch'||text==='/watch'||text==='/start'){
          await telegram('sendMessage',{chat_id:chat,text:'لمتابعة صفقاتك أرسل /watch ثم مسافة وعنوان محفظتك العام على سولانا. للأوامر التجريبية /demo. لإيقاف المتابعة وإبطال الروابط /unwatch. لا ترسل مفتاحًا أو عبارة استرداد.'});
          continue;
        }
        if(text==='/status'){
          const linked=live.status(chat);
          const alias=walletAlias(linked?.wallet);
          const scanTime=linked?.lastScan?new Date(linked.lastScan).toLocaleTimeString('en-GB',{timeZone:'Asia/Jerusalem'}):'بانتظار أول فحص';
          const details='\nآخر فحص ناجح بتوقيت القدس · '+scanTime+(linked?.scanned===false?'\nتأخّر فحص المحفظة. المحاولة تتكرر تلقائيًا.':'')+(linked?.delivered===false?'\nفي تنبيه قيد إعادة الإرسال.':'');
          await telegram('sendMessage',{chat_id:chat,text:linked?'المتابعة مفعّلة للمحفظة '+(alias?alias+'\n':'')+linked.wallet+details:'لا توجد محفظة مرتبطة بهذه المحادثة. أرسل /recover ثم عنوان المحفظة العام.'});
          continue;
        }
        if(text==='/unwatch'){
          live.unlink(chat);walletSignal.sync();await checkpoint();await telegram('sendMessage',{chat_id:chat,text:'تم إيقاف المتابعة وإبطال روابط صفقاتك.'});continue;
        }
        if(text.startsWith('/recover ')){
          const wallet=text.slice(9).trim();
          if(!address(wallet)){await telegram('sendMessage',{chat_id:chat,text:'أرسل العنوان العام للمحفظة بعد /recover.'});continue;}
          try{
            await live.recover(chat,wallet);walletSignal.sync();
            await live.tick();
            await telegram('sendMessage',{chat_id:chat,text:'اكتمل فحص أحدث 50 معاملة ضمن آخر 24 ساعة. المتابعة مفعّلة والتنبيهات السابقة لا تتكرر.'});
          }catch{await telegram('sendMessage',{chat_id:chat,text:'تعذّر إكمال الاسترجاع الآن. أعد نفس الأمر لاحقاً.'});}
          continue;
        }
        if(text.startsWith('/watch ')){
          const wallet=text.slice(7).trim();
          if(!address(wallet)){await telegram('sendMessage',{chat_id:chat,text:'أرسل عنوان سولانا العام فقط مع /watch.'});continue;}
          try{await live.link(chat,wallet);walletSignal.sync();await checkpoint();}catch{await telegram('sendMessage',{chat_id:chat,text:'تعذّر تفعيل المتابعة من مصدر سولانا الآن. أعد أمر الربط لاحقًا.'});continue;}
          await telegram('sendMessage',{chat_id:chat,text:'المتابعة مفعّلة. عند رصد شراء جديد عبر Pump.fun أو PumpSwap أو مسارات Jupiter المدعومة مقابل SOL أو USDC سأرسل رابط صفقتك.'});continue;
        }
      }
      if(await handleDemo(u,call)!==false)continue;
      const msg=u.message;if(!msg?.text)continue;
      if(msg.text==='/id'){await fetch(api+'sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:msg.chat.id,text:'رقم محادثتك: '+msg.chat.id})});continue}
      const mint=isMint(msg.text.trim())?msg.text.trim():null;
      const text=mint?`لوحة المعلومات:\n${PUBLIC_URL}/?mint=${mint}`:'أرسل عنوان العملة (mint) على Solana. لا ترسل أبداً مفتاحك الخاص أو عبارة الاسترداد.';
      await fetch(api+'sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:msg.chat.id,text})});
    }
    if(durable&&j.result.length){
      db.prepare("INSERT OR REPLACE INTO watch_meta VALUES('telegram_offset',?)").run(String(offset));await checkpoint();
    }
    setImmediate(poll,offset);
  }catch(e){console.error('Telegram poll delayed');setTimeout(poll,5000,offset)}
}
async function startWatcher(){
  if(durable){
    while(!await durable.acquire().catch(()=>false))await new Promise(r=>setTimeout(r,5000));
    await checkpoint();
    setInterval(()=>durable.renew().catch(()=>{}),20000);
  }
  const offset=durable?Number(db.prepare("SELECT value FROM watch_meta WHERE name='telegram_offset'").get()?.value||0):0;
  poll(offset);
  let heartbeat=0;
  let busy=false;
  const scan=async()=>{
    walletSignal.sync();
    const now=Date.now();
    if(busy||now-lastScan<(walletSignal.online()?15000:5000))return;
    lastScan=now;busy=true;
    try{if(await live.tick()){
      lastHealthy=Date.now();
      if(durable&&lastHealthy-heartbeat>=15000){heartbeat=lastHealthy;await durable.scan()}
    }}finally{busy=false}
  };
  const pulse=()=>void scan().catch(()=>console.warn('Wallet scan delayed'));
  pulse();setInterval(pulse,1000);
}
if(bot)void startWatcher();

