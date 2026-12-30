import {address,fill} from './live-watch.js';

export function swaps(tx,mint){
  if(!tx?.transaction||tx.meta?.err)return [];
  const events=[];
  if(!Number.isFinite(tx.blockTime)||!Number.isInteger(tx.slot))return events;
  for(const k of tx.transaction.message.accountKeys){
    if(!k.signer)continue;
    const x=fill(tx,k.pubkey);
    if(x?.mint===mint)events.push({...x,wallet:k.pubkey,sig:tx.transaction.signatures[0],slot:tx.slot,time:new Date(tx.blockTime*1000).toISOString()});
  }
  return events;
}

export function streamHub(rpc){
  const feeds=new Map();
  function start(mint){
    const balances=new Map(), waiting=new Map(), attempts=new Map();
    const clients=new Set(),seen=new Set(),pending=new Set(),history=[];
    let stopped=false,working=false,polling=false,socket,supply=0,lastPoll=0,online=false;
    function publish(kind,body){for(const res of clients)res.write('event: '+kind+'\ndata: '+JSON.stringify(body)+'\n\n');}
    async function drain(){
      if(working||stopped)return;
      working=true;
      try{
        // Fetch a small batch in parallel, commit in the original order.
        const batch=[...pending].slice(0,3);
        const results=await Promise.allSettled(batch.map(sig=>rpc('getTransaction',[sig,{encoding:'jsonParsed',maxSupportedTransactionVersion:1,commitment:'confirmed'}])));
        if(stopped)return;
        for(const [i,sig] of batch.entries()){
          try{
            const tx=results[i].value;
            if(!tx)throw Error('Pending');
            pending.delete(sig);attempts.delete(sig);seen.add(sig);
            if(seen.size>1000)seen.delete(seen.values().next().value);
            for(const trade of swaps(tx,mint)){
              history.unshift(trade);if(history.length>180)history.pop();publish('trade',trade);
              const prior=waiting.get(trade.wallet);
              if(!prior || trade.slot>=prior.slot)waiting.set(trade.wallet,trade);
            }
          }catch{
            const n=(attempts.get(sig)||0)+1;
            pending.delete(sig);
            if(n<4){attempts.set(sig,n);pending.add(sig)}else attempts.delete(sig);
          }
        }
        if(waiting.size&&!supply){
          try{supply=Number((await rpc('getTokenSupply',[mint,{commitment:'confirmed'}])).value.uiAmountString)}catch{return}
        }
        await Promise.all([...waiting].slice(0,3).map(async([wallet,trade])=>{
          if(stopped)return;
          waiting.delete(wallet);
          try{

            const accounts=await rpc('getTokenAccountsByOwner',[wallet,{mint},{encoding:'jsonParsed',commitment:'confirmed',minContextSlot:trade.slot}]);
            const balance=accounts.value.reduce((sum,a)=>sum+Number(a.account.data.parsed.info.tokenAmount.uiAmountString),0);
            if(!(supply>0 && Number.isFinite(balance)))throw Error('Balance unavailable');
            const holding={owner:wallet,balance,pct:100*balance/supply,slot:accounts.context.slot,tradeTime:trade.time,at:Date.now()};
            if(stopped||balances.get(wallet)?.slot>holding.slot)return;
            balances.delete(wallet);balances.set(wallet,holding);
            if(balances.size>300)balances.delete(balances.keys().next().value);
            publish('holding',holding);
          }catch{
            if(Date.now()-Date.parse(trade.time)<90000)waiting.set(wallet,trade);
          }
        }));
      }finally{working=false;}
    }
    function enqueue(sig){if(typeof sig==='string'&&!seen.has(sig)&&!pending.has(sig)){if(pending.size>=250){const first=pending.values().next().value;pending.delete(first);attempts.delete(first)}pending.add(sig);}}
    function connect(){
      try{
        socket=new WebSocket('wss://solana-rpc.publicnode.com');
        socket.onopen=()=>{if(stopped)return socket.close();socket.send(JSON.stringify({jsonrpc:'2.0',id:1,method:'logsSubscribe',params:[{mentions:[mint]},{commitment:'confirmed'}]}));};
        socket.onmessage=e=>{
          if(stopped)return;
          try{const j=JSON.parse(e.data);if(typeof j.result==='number')online=true;
          const v=j.params?.result?.value;if(v&&!v.err){enqueue(v.signature);void drain();}}catch{}
        };
        socket.onerror=()=>{online=false;};socket.onclose=()=>{online=false;};
      }catch{online=false;}
    }
    async function poll(){
      if(polling||stopped)return;
      polling=true;
      try{
        const batch=await rpc('getSignaturesForAddress',[mint,{limit:80,commitment:'confirmed'}]);
        for(const item of batch.reverse())if(!item.err&&item.blockTime>=Date.now()/1000-90)enqueue(item.signature);
      }catch{}finally{polling=false;}
      void drain();
    }
    lastPoll=Date.now();connect();void poll();
    const timer=setInterval(()=>{
      void drain();
      if(Date.now()-lastPoll>(online?18000:3000)){lastPoll=Date.now();void poll();}
    },1000);
    const heartbeat=setInterval(()=>{for(const res of clients)res.write(': ping\n\n');if(!socket||socket.readyState===3)connect();},20000);
    return {clients,history,balances,close(){stopped=true;clearInterval(timer);clearInterval(heartbeat);socket?.close();}};
  }
  const warm=new Map();
  function release(mint,f){
    if(!f.clients.size&&!warm.has(mint)&&feeds.get(mint)===f){f.close();feeds.delete(mint)}
  }
  function subscribe(req,res,mint){
    if(!address(mint)||(!feeds.has(mint)&&feeds.size>=16)){res.writeHead(503);res.end();return;}
    if(!feeds.has(mint))feeds.set(mint,start(mint));
    const f=feeds.get(mint);
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','x-accel-buffering':'no'});res.write(': connected\n\n');
    f.clients.add(res);
    for(const x of f.history.slice().reverse())res.write('event: trade\ndata: '+JSON.stringify(x)+'\n\n');
    for(const h of f.balances.values())if(Date.now()-h.at<90000)res.write('event: holding\ndata: '+JSON.stringify(h)+'\n\n');
    res.on('close',()=>{f.clients.delete(res);release(mint,f);});
  }
  // Collect the first fills while the creator is still opening the Telegram link.
  subscribe.warm=mint=>{
    if(!address(mint)||warm.has(mint)||warm.size>=3||feeds.size>=15)return;
    if(!feeds.has(mint))feeds.set(mint,start(mint));
    const feed=feeds.get(mint);
    warm.set(mint,setTimeout(()=>{warm.delete(mint);release(mint,feed)},180000));
  };
  return subscribe;
}
