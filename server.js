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
const server=http.createServer(async(req,res)=>{
  const send=(code,body,type='application/json')=>{res.writeHead(code,{'content-type':type+';charset=utf-8','x-content-type-options':'nosniff'});res.end(body)};
  const path=req.url.split('?')[0];
  if(path==='/demo-model.js'||path==='/demo-ui.js'||path==='/demo.css')return send(200,await readFile(new URL('.'+path,import.meta.url)),path.endsWith('.css')?'text/css':'text/javascript');
  if(path==='/public'||(path==='/'&&new URL(req.url,'http://localhost').searchParams.has('mint')))return send(200,await readFile(new URL('./index.html',import.meta.url)),'text/html');
  if(path==='/demo'||path==='/')return send(200,await readFile(new URL('./demo.html',import.meta.url)),'text/html');
  if(path==='/me'||path.startsWith('/api/pnl/')||path.startsWith('/api/room/'))return send(404,JSON.stringify({error:'غير متاح'}));
  if(path.startsWith('/api/')){
  const ip=req.headers['x-forwarded-for']?.split(',').pop().trim()||req.socket.remoteAddress;
  hits.set(ip,(hits.get(ip)||0)+1);
  if(hits.get(ip)>30)return send(429,'{"error":"طلبات كثيرة، انتظر دقيقة"}');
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
const handleDemo=demoBot(db,PUBLIC_URL);
async function poll(offset=0){
  try{
    const api=`https://api.telegram.org/bot${bot}/`;
    const j=await(await fetch(api+`getUpdates?timeout=30&offset=${offset}`)).json();
    if(!j.ok)throw Error(j.description);
    for(const u of j.result){
      offset=u.update_id+1;
      const call=async(method,body)=>{
        const r=await fetch(api+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
        if(!(await r.json()).ok)throw Error('Telegram request failed');
      };
      if(await handleDemo(u,call)!==false)continue;
      const msg=u.message;if(!msg?.text)continue;
      if(msg.text==='/id'){await fetch(api+'sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:msg.chat.id,text:'رقم محادثتك: '+msg.chat.id})});continue}
      const mint=isMint(msg.text.trim())?msg.text.trim():null;
      const text=mint?`لوحة المعلومات:\n${PUBLIC_URL}/?mint=${mint}`:'أرسل عنوان العملة (mint) على Solana. لا ترسل أبداً مفتاحك الخاص أو عبارة الاسترداد.';
      await fetch(api+'sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:msg.chat.id,text})});
    }
    setImmediate(poll,offset);
  }catch(e){console.error('bot:',e.message);setTimeout(poll,5000,offset)}
}
if(bot)poll();

