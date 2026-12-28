import {address,fill} from './live-watch.js';

export function swaps(tx,mint){
  if(!tx?.transaction||tx.meta?.err)return [];
  const events=[];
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
    const balances=new Map(), waiting=new Map();
    const clients=new Set(),seen=new Set(),pending=new Set(),history=[];
    let stopped=false,working=false,polling=false,socket,supply=0,lastPoll=0,online=false;
    function publish(kind,body){for(const res of clients)res.write('event: '+kind+'\ndata: '+JSON.stringify(body)+'\n\n');}
    async function drain(){
      if(working||stopped)return;
      working=true;
      try{
        for(const sig of [...pending].slice(0,12)){
          if(stopped)break;
          try{
            const tx=await rpc('getTransaction',[sig,{encoding:'jsonParsed',maxSupportedTransactionVersion:1,commitment:'confirmed'}]);
            if(stopped)break;
            if(!tx)continue;
            pending.delete(sig);seen.add(sig);
            if(seen.size>1000)seen.delete(seen.values().next().value);
            for(const trade of swaps(tx,mint)){
              history.unshift(trade);if(history.length>30)history.pop();publish('trade',trade);
              const prior=waiting.get(trade.wallet);
              if(!prior || trade.slot>=prior.slot)waiting.set(trade.wallet,trade);
            }
          }catch{ /* Confirmed signatures can precede readable transactions. Retry next pass. */ }
        }
        for(const [wallet,trade] of [...waiting].slice(0,12)){
          if(stopped)break;
          waiting.delete(wallet);
          try{
            if(!supply)supply=Number((await rpc('getTokenSupply',[mint,{commitment:'confirmed'}])).value.uiAmountString);
            const accounts=await rpc('getTokenAccountsByOwner',[wallet,{mint},{encoding:'jsonParsed',commitment:'confirmed',minContextSlot:trade.slot}]);
            const balance=accounts.value.reduce((sum,a)=>sum+Number(a.account.data.parsed.info.tokenAmount.uiAmountString),0);
            if(!(supply>0 && Number.isFinite(balance)))throw Error('Balance unavailable');
            const holding={owner:wallet,balance,pct:100*balance/supply,slot:accounts.context.slot,tradeTime:trade.time,at:Date.now()};
            balances.delete(wallet);balances.set(wallet,holding);
            if(balances.size>300)balances.delete(balances.keys().next().value);
            publish('holding',holding);
          }catch{
            if(Date.now()-Date.parse(trade.time)<90000)waiting.set(wallet,trade);
          }
        }
      }finally{working=false;}
    }
    function enqueue(sig){if(typeof sig==='string'&&!seen.has(sig)&&!pending.has(sig)){if(pending.size>=250)pending.delete(pending.values().next().value);pending.add(sig);}}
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
        const batch=await rpc('getSignaturesForAddress',[mint,{limit:24,commitment:'confirmed'}]);
        for(const item of batch.reverse())if(!item.err&&item.blockTime>=Date.now()/1000-90)enqueue(item.signature);
      }catch{}finally{polling=false;}
      void drain();
    }
    connect();void poll();
    const timer=setInterval(()=>{
      void drain();
      if(Date.now()-lastPoll>(online?18000:3000)){lastPoll=Date.now();void poll();}
    },1000);
    const heartbeat=setInterval(()=>{for(const res of clients)res.write(': ping\n\n');if(!socket||socket.readyState===3)connect();},20000);
    return {clients,history,balances,close(){stopped=true;clearInterval(timer);clearInterval(heartbeat);socket?.close();}};
  }
  return (req,res,mint)=>{
    if(!address(mint)||(!feeds.has(mint)&&feeds.size>=16)){res.writeHead(503);res.end();return;}
    if(!feeds.has(mint))feeds.set(mint,start(mint));
    const f=feeds.get(mint);
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','x-accel-buffering':'no'});res.write(': connected\n\n');
    f.clients.add(res);
    for(const x of f.history.slice().reverse())res.write('event: trade\ndata: '+JSON.stringify(x)+'\n\n');
    for(const h of f.balances.values())if(Date.now()-h.at<90000)res.write('event: holding\ndata: '+JSON.stringify(h)+'\n\n');
    res.on('close',()=>{f.clients.delete(res);if(!f.clients.size){f.close();feeds.delete(mint);}});
  };
}
