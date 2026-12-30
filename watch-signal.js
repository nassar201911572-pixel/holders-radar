// Notifications are wake-ups only. The normal cursor scan is authoritative.
export function watchSignal(wallets,kick,open=()=>new WebSocket('wss://solana-rpc.publicnode.com')){
 let socket,subscribed=new Map(),requested=new Map(),key='',seq=0,started=0,retry=0;
 const pending=new Map();
 function wake(wallet){
  if(pending.has(wallet))return;
  const timer=setTimeout(()=>{pending.delete(wallet);kick(wallet)},500);
  pending.set(wallet,timer);
 }
 function reset(){
  const old=socket;socket=null;subscribed.clear();requested.clear();
  try{old?.close()}catch{}
 }
 function sync(now=Date.now()){
  const list=[...new Set(wallets())].sort(),current=list.join(',');
  if(current!==key){key=current;reset();retry=0}
  if(socket&&(requested.size||!subscribed.size)&&now-started>12000){reset();retry=now+15000}
  if(socket||!list.length||now<retry)return;
  started=now;
  try{
   const ws=socket=open();
   ws.onopen=()=>{
    if(socket!==ws)return;
    try{
     for(const wallet of list){
      requested.set(++seq,wallet);
      ws.send(JSON.stringify({jsonrpc:'2.0',id:seq,method:'logsSubscribe',params:[{mentions:[wallet]},{commitment:'confirmed'}]}));
     }
    }catch{reset();retry=Date.now()+15000}
   };
   ws.onmessage=e=>{
    if(socket!==ws)return;
    try{
     const m=JSON.parse(e.data);
     if(requested.has(m.id)&&Number.isInteger(m.result)){
      subscribed.set(m.result,requested.get(m.id));requested.delete(m.id);return;
     }
     const wallet=subscribed.get(m.params?.subscription),v=m.params?.result?.value;
     if(wallet&&m.method==='logsNotification'&&v?.signature&&!v.err)wake(wallet);
    }catch{}
   };
   ws.onerror=ws.onclose=()=>{if(ws===socket){reset();retry=Date.now()+12000}};
  }catch{reset();retry=now+12000}
 }
 return {sync,online:()=>!!socket&&subscribed.size>0&&!requested.size,
  close(){reset();for(const timer of pending.values())clearTimeout(timer);pending.clear()}};
}
