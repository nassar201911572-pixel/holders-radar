import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {isMint,loadToken} from './lib.js';
import {createWallet,money} from './wallet.js';
const {WALLET_ADDRESS,TELEGRAM_CHAT_ID}=process.env;
const me=process.env.HELIUS_API_KEY&&WALLET_ADDRESS?createWallet({key:process.env.HELIUS_API_KEY,wallet:WALLET_ADDRESS}):null;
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
http.createServer(async(req,res)=>{
  const send=(code,body,type='application/json')=>{res.writeHead(code,{'content-type':type+';charset=utf-8','x-content-type-options':'nosniff'});res.end(body)};
  const path=req.url.split('?')[0];
  if(path==='/')return send(200,await readFile(new URL('./index.html',import.meta.url)),'text/html');
  if(path==='/me')return send(200,await readFile(new URL('./me.html',import.meta.url)),'text/html');
  if(path.startsWith('/api/')){
  const ip=req.headers['x-forwarded-for']?.split(',').pop().trim()||req.socket.remoteAddress;
  hits.set(ip,(hits.get(ip)||0)+1);
  if(hits.get(ip)>30)return send(429,'{"error":"طلبات كثيرة، انتظر دقيقة"}');
  }
  const rm=path.match(/^\/api\/room\/(\w+)$/);
  if(rm){
    if(!me||!isMint(rm[1]))return send(404,'{}');
    try{return send(200,JSON.stringify(await room(rm[1])))}catch(e){console.error('room:',e.message);return send(502,'{}')}
  }
  const w=path.match(/^\/api\/pnl\/(\w+)$/);
  if(w){
    if(!me||!isMint(w[1]))return send(404,'{}');
    try{return send(200,JSON.stringify(await me.pnl(w[1])))}catch(e){console.error('pnl:',e.message);return send(502,'{}')}
  }
  const m=path.match(/^\/api\/token\/(\w+)$/);
  if(!m||!isMint(m[1]))return send(404,'{"error":"عنوان غير صالح"}');
  if(!key)return send(503,'{"error":"الخادم ينقصه HELIUS_API_KEY"}');
  try{
    const data=await get(m[1]);
    const history=db.prepare('SELECT at,holders,top10 FROM snapshots WHERE mint=? ORDER BY at DESC LIMIT 60').all(m[1]);
    send(200,JSON.stringify({...data,history}));
  }catch(e){console.error(e.message);send(502,'{"error":"تعذّر جلب البيانات من المصدر. تحقق من العنوان وأعد المحاولة"}')}
}).listen(PORT,()=>console.log('http://localhost:'+PORT));
async function poll(offset=0){
  try{
    const api=`https://api.telegram.org/bot${bot}/`;
    const j=await(await fetch(api+`getUpdates?timeout=30&offset=${offset}`)).json();
    if(!j.ok)throw Error(j.description);
    for(const u of j.result){
      offset=u.update_id+1;
      const msg=u.message;if(!msg?.text)continue;
      if(msg.text==='/id'){await fetch(api+'sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:msg.chat.id,text:'رقم محادثتك: '+msg.chat.id})});continue}
      const mint=msg.text.split(/\s+/).find(isMint);
      const text=mint?`لوحة المعلومات:\n${PUBLIC_URL}/?mint=${mint}`:'أرسل عنوان العملة (mint) على Solana. لا ترسل أبداً مفتاحك الخاص أو عبارة الاسترداد.';
      await fetch(api+'sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:msg.chat.id,text})});
    }
    setImmediate(poll,offset);
  }catch(e){console.error('bot:',e.message);setTimeout(poll,5000,offset)}
}
if(bot)poll();

async function watch(){
  try{
    await me.check(async mint=>{
      const r=await me.pnl(mint).catch(()=>null);
      const res=await fetch(`https://api.telegram.org/bot${bot}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:TELEGRAM_CHAT_ID,text:`اشتريت ${r?.symbol||'عملة جديدة'}\n${money(r)}\n${PUBLIC_URL}/me?mint=${mint}`})});
      if(!res.ok)throw Error('telegram '+res.status);
    });
  }catch(e){console.error('watch:',e.message)}
  setTimeout(watch,15000);
}
if(me&&bot&&TELEGRAM_CHAT_ID)watch();

const people=new Map(),rooms=new Map();
function room(mint){
  const c=rooms.get(mint);
  if(c&&Date.now()-c.at<60000)return c.p;
  if(rooms.size>20)rooms.clear();
  const p=(async()=>{
    const mine=await me.pnl(mint); // فقط عملات لمحفظتي علاقة بها
    if(!mine)return{me:null,others:[]};
    const t=await get(mint),others=[];
    for(const h of t.bubbles.filter(h=>!h.pool&&h.owner!==WALLET_ADDRESS).slice(0,15)){
      if(people.size>200)people.clear();
      if(!people.has(h.owner))people.set(h.owner,createWallet({key:process.env.HELIUS_API_KEY,wallet:h.owner}));
      const r=await people.get(h.owner).pnl(mint).catch(()=>null);
      others.push({owner:h.owner,pct:h.pct,put:r?.put??null,pnl:r?.pnl??null,free:!!r?.free});
    }
    return{symbol:mine.symbol,name:t.name,mc:t.marketCap,holders:t.holders,me:{pct:t.bubbles.find(h=>h.owner===WALLET_ADDRESS)?.pct??null,put:mine.put,pnl:mine.pnl},others};
  })();
  rooms.set(mint,{at:Date.now(),p});p.catch(()=>rooms.delete(mint));
  return p;
}
