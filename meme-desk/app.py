import base64, hashlib, hmac, html, json, os, secrets, threading, time, urllib.parse, urllib.request
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from zoneinfo import ZoneInfo
from radar import snapshot, ADDRESS
from memes import poster

TOKEN=os.getenv('TREND_BOT_TOKEN','')
BASE=os.getenv('RENDER_EXTERNAL_URL','').rstrip('/')
SECRET=hmac.new(TOKEN.encode(),b'meme-desk-webhook',hashlib.sha256).hexdigest()
def telegram(method,body):
    req=urllib.request.Request('https://api.telegram.org/bot'+TOKEN+'/'+method,json.dumps(body).encode(),{'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=18) as res:return json.load(res)['result']

def stamp(s):return datetime.fromtimestamp(s,ZoneInfo('Asia/Jerusalem')).strftime('%H:%M')
def detail(c):return f"{c['symbol']} · حجم ٥ دقايق ${c['volume']:,.0f} · {c['buys']} شراء / {c['sells']} بيع"
def telegram_event(event):
    cb=event.get('callback_query',{});msg=cb.get('message') or event.get('message',{})
    chat=msg.get('chat',{});owner=(cb or msg).get('from',{}).get('id')
    if chat.get('type')!='private' or chat.get('id')!=owner:return
    if cb:telegram('answerCallbackQuery',{'callback_query_id':cb['id']})
    if msg.get('text','').split(' ')[0] not in ('/start','/trend','/meme') and not cb:return
    data=snapshot()
    buttons=[];choice=cb.get('data','')
    coins=data['coins']
    if choice.startswith('m:'):
        mint=choice[2:]
        coin=next((c for c in coins if c['mint']==mint),None)
        if coin:
            variant=secrets.randbelow(3)
            url=f"{BASE}/poster/{mint}/{variant}.png?s="+urllib.parse.quote(coin['symbol'],safe='')
            telegram('sendPhoto',{'chat_id':owner,'photo':url,'caption':coin['symbol']+' · ميم للترفيه','reply_markup':{'inline_keyboard':[[{'text':'ميم ثاني','callback_data':choice},{'text':'الترند','callback_data':'trend'}]]}})
            return
    for coin in coins[:5]:buttons.append([{'text':'🎨 '+coin['symbol'],'callback_data':'m:'+coin['mint']}])
    buttons.append([{'text':'تحديث','callback_data':'trend'}])
    text='ترند Pump.fun · '+stamp(data['ts'])+' بتوقيت القدس\nحسب حجم التداول في آخر ٥ دقائق ضمن العينة المرصودة.\n\n'+'\n'.join(detail(c) for c in coins[:5])
    if not coins:text+='ما ظهر نشاط مؤهّل في العينة.'
    telegram('sendMessage',{'chat_id':owner,'text':text,'reply_markup':{'inline_keyboard':buttons}})

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def send(self,status,body,kind):
        self.send_response(status);self.send_header('Content-Type',kind);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
    def do_GET(self):
        u=urllib.parse.urlsplit(self.path)
        if u.path=='/healthz':return self.send(200,b'ok','text/plain')
        parts=u.path.strip('/').split('/')
        if len(parts)==3 and parts[0]=='poster' and ADDRESS.fullmatch(parts[1]) and parts[2] in ('0.png','1.png','2.png'):
            symbol=urllib.parse.parse_qs(u.query).get('s',[parts[1][:6]])[0][:20]
            symbol=''.join(c for c in symbol if c.isprintable())
            return self.send(200,poster(dict(mint=parts[1],symbol=symbol),int(parts[2][0])),'image/png')
        if u.path!='/':return self.send(404,b'','text/plain')
        try:
            s=snapshot()
            rows=''.join('<article><b>'+html.escape(detail(c))+'</b><p>'+ ' · '.join('<a href="/poster/'+c['mint']+'/'+str(i)+'.png?s='+html.escape(urllib.parse.quote(c['symbol'],safe=''))+'">ميم '+str(i+1)+'</a>' for i in range(3))+'</p></article>' for c in s['coins'])
            body='<p>رُصدت الساعة '+stamp(s['ts'])+' بتوقيت القدس · المصادر المستجيبة '+str(s['sources'])+'/3</p>'+(rows or '<p>لا يوجد نشاط مؤهّل في العينة الحالية.</p>')
        except Exception:body='<p>تعذّر تحديث بيانات السوق الآن.</p>'
        page='<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pump Meme Desk</title><style>body{font:17px system-ui;background:#171c27;color:#f4edd9;max-width:760px;margin:40px auto;padding:0 20px}article{border-top:1px solid #47515d;padding:16px 0}a{color:#a1e9c7}h1{color:#ffde92}</style><h1>Pump Meme Desk</h1><p>أعلى حجم تداول خلال ٥ دقائق بين مجمّعات Pump.fun التي رصدناها.</p>'+body+'</html>'
        self.send(200,page.encode(),'text/html;charset=utf-8')
    def do_POST(self):
        if self.path!='/telegram' or not TOKEN or not hmac.compare_digest(self.headers.get('X-Telegram-Bot-Api-Secret-Token',''),SECRET):return self.send(403,b'','text/plain')
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=65536:return self.send(400,b'','text/plain')
            event=json.loads(self.rfile.read(size))
            telegram_event(event)
        except RuntimeError:
            msg=event.get('message') or event.get('callback_query',{}).get('message',{})
            if msg.get('chat',{}).get('type')=='private':telegram('sendMessage',{'chat_id':msg['chat']['id'],'text':'مصدر السوق غير متاح حاليًا. جرّب /trend لاحقًا.'})
        except Exception:return self.send(503,b'','text/plain')
        self.send(200,b'ok','text/plain')
def register():
    if TOKEN and BASE:
        while True:
            try:
                telegram('setWebhook',{'url':BASE+'/telegram','secret_token':SECRET,'allowed_updates':['message','callback_query']});return
            except Exception:time.sleep(30)
if __name__=='__main__':
    server=ThreadingHTTPServer(('0.0.0.0',int(os.getenv('PORT','8080'))),Handler)
    threading.Thread(target=register,daemon=True).start()
    server.serve_forever()
