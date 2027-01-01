import {walletAlias} from './holder-label.js';
import {closeMarket,localTime,message} from './close-report.js';
import {randomBytes} from 'node:crypto';
import {deltas} from './wallet.js';
const SOL='So11111111111111111111111111111111111111112';
const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const programs=new Set(['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P','pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA']);
export function address(s){
  if(typeof s!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s))return false;
  let n=0n;
  for(const c of s)n=n*58n+BigInt('123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(c));
  return s.match(/^1*/)[0].length+(n?Math.ceil(n.toString(16).length/2):0)===32;
}
const JUPITER='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
// Jupiter v6 account indices: authority, source and destination accounts, then both mints.
const layouts=new Map();
for(const [names,fields] of [
  [['RouteV2','ExactOutRouteV2','RouteWithAttestation'],[0,1,2,3,4]],
  [['SharedAccountsRouteV2','SharedAccountsExactOutRouteV2','SharedAccountsRouteWithAttestation'],[1,2,5,6,7]],
  [['SharedAccountsRoute','SharedAccountsExactOutRoute','SharedAccountsRouteWithTokenLedger'],[2,3,6,7,8]],
  [['ExactOutRoute'],[1,2,3,5,6]],
  [['Route','RouteWithTokenLedger'],[1,2,3,null,5]]
])for(const name of names)layouts.set(name,fields);

function jupiterSide(tx,wallet,name,mint,qty,unit){
  const message=tx.transaction.message;
  const routes=(message.instructions||[]).filter(i=>i.programId===JUPITER);
  if(routes.length!==1||!Array.isArray(routes[0].accounts))return null;
  const accounts=routes[0].accounts;
  const [authority,source,target,from,to]=layouts.get(name);
  if(accounts[authority]!==wallet)return null;
  const buy=qty>0, quote=unit==='SOL'?SOL:USDC;
  const owned=(list,acct,token)=>list?.some(b=>b.mint===token&&b.owner===wallet&&
    message.accountKeys[b.accountIndex]?.pubkey===acct);
  if(!owned(buy?tx.meta.postTokenBalances:tx.meta.preTokenBalances,
           accounts[buy?target:source],mint))return null;
  if(accounts[to] !== (buy?mint:quote))return null;
  // Older Route instructions omit the input mint. Do not guess it from fees.
  if(from===null){
    if(!owned(tx.meta.preTokenBalances,accounts[source],buy?quote:mint))return null;
  }else if(accounts[from] !== (buy?quote:mint))return null;
  return buy?'buy':'sell';
}

// Only trust instructions logged in their own program frame.
export function fill(tx,wallet){
  if(!tx?.meta||tx.meta.err||!tx.transaction.message.accountKeys.some(k=>k.pubkey===wallet&&k.signer))return null;
  const stack=[],sides=new Set(),routes=[];
  for(const line of tx.meta.logMessages||[]){
    const enter=line.match(/^Program (\w+) invoke \[(\d+)\]/);
    if(enter){stack.length=Number(enter[2])-1;stack.push(enter[1]);continue;}
    if(/^Program \w+ (success|failed)/.test(line)){stack.pop();continue;}
    if(stack.length===1&&stack[0]===JUPITER){
      const name=line.match(/^Program log: Instruction: (\w+)$/)?.[1];
      if(layouts.has(name))routes.push(name);
    }
    const ix=line.match(/^Program log: Instruction: (Buy(?:V2|Exact\w+)?|Sell(?:V2)?)$/);
    if(ix&&programs.has(stack.at(-1)))sides.add(ix[1].startsWith('Sell')?'sell':'buy');
  }
  if(sides.size>1||routes.length>1||(!sides.size&&!routes.length))return null;
  const d=deltas(tx,wallet), tokens=Object.entries(d.tokens).filter(([,v])=>v!==0);
  if(tokens.length!==1)return null;
  const [mint,qty]=tokens[0],cash=d.usdc||d.sol,unit=d.usdc?'USDC':'SOL';
  const routed=routes.length&&jupiterSide(tx,wallet,routes[0],mint,qty,unit);
  // Preserve an independently verified Pump fill on older routed transactions.
  const side=routed||[...sides][0];
  if(!side||(sides.size&&!sides.has(side)))return null;
  if(!address(mint)||!Number.isFinite(cash)||!Number.isFinite(qty)||!(side==='buy'?qty>0&&cash<0:qty<0&&cash>0))return null;
  return {mint,qty,cash,unit,side,time:tx.blockTime,venue:routed?'Jupiter':'Pump.fun / PumpSwap'};
}
// Pump public IDL: the mint is account 0; the launching user is 7 or 5.
function launchedMint(tx,wallet){
  if(!tx?.meta||tx.meta.err)return null;
  const message=tx.transaction.message;
  if(!message.accountKeys.some(k=>k.signer&&k.pubkey===wallet))return null;
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const instructions=[...(message.instructions||[]),...(tx.meta.innerInstructions||[]).flatMap(g=>g.instructions)];
  for(const ix of instructions){
    if(ix.programId!=='6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'||!Array.isArray(ix.accounts)||!ix.data||ix.data.length>1800)continue;
    let value=0n;
    for(const c of ix.data){const digit=alphabet.indexOf(c);if(digit<0){value=0n;break;}value=value*58n+BigInt(digit);}
    if(ix.data.startsWith('1'))continue;
    const hex=value.toString(16);
    const prefix=(hex.length%2?'0'+hex:hex).slice(0,16);
    const userIndex=prefix==='181ec828051c0777'?7:prefix==='d6904cec5f8b31b4'?5:-1;
    if(ix.accounts[userIndex]===wallet&&address(ix.accounts[0]))return ix.accounts[0];
  }
  return null;
}
async function json(url,options){
  const r=await fetch(url,{...options,signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error('Source unavailable');
  return r.json();
}
export function rpcClient(key,request=json){
  const sources=['https://api.mainnet-beta.solana.com','https://solana-rpc.publicnode.com'];
  if(key)sources.unshift('https://mainnet.helius-rpc.com/?api-key='+encodeURIComponent(key));
  return async(method,params)=>{
    const body=JSON.stringify({jsonrpc:'2.0',id:1,method,params});
    for(const url of sources){
      try{
        const data=await request(url,{method:'POST',headers:{'content-type':'application/json'},body});
        if(!data.error && data.result!=null)return data.result;
      }catch{}
    }
    throw Error('RPC unavailable: '+method);
  };
}
export function watcher(db,rpc,base,notify,quoteClose=closeMarket,checkpoint=async()=>{}){
  db.exec(`CREATE TABLE IF NOT EXISTS watch_users(chat TEXT PRIMARY KEY,wallet TEXT NOT NULL,cursor TEXT,epoch TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS watch_launches(epoch TEXT,sig TEXT,mint TEXT,sent INTEGER DEFAULT 0,PRIMARY KEY(epoch,sig,mint));
  CREATE TABLE IF NOT EXISTS watch_cash(epoch TEXT,sig TEXT,sol REAL,usdc REAL,venue TEXT,PRIMARY KEY(epoch,sig));
  CREATE TABLE IF NOT EXISTS watch_closes(epoch TEXT,sig TEXT,mint TEXT,started INTEGER,ended INTEGER,sol REAL,usdc REAL,usd REAL,symbol TEXT,day TEXT,sent INTEGER DEFAULT 0,PRIMARY KEY(epoch,sig));
  CREATE TABLE IF NOT EXISTS watch_rooms(ticket TEXT PRIMARY KEY,epoch TEXT NOT NULL,mint TEXT NOT NULL,UNIQUE(epoch,mint));
  CREATE TABLE IF NOT EXISTS watch_fills(epoch TEXT,sig TEXT,mint TEXT,qty REAL,cash REAL,unit TEXT,side TEXT,time INTEGER,sent INTEGER DEFAULT 0,PRIMARY KEY(epoch,sig));`);
  const sql=s=>db.prepare(s);
  if(!sql('PRAGMA table_info(watch_cash)').all().some(c=>c.name==='venue'))
    db.exec('ALTER TABLE watch_cash ADD COLUMN venue TEXT');
  const progress=new Map(),locks=new Map();
  function clear(chat){
    const old=sql('SELECT epoch FROM watch_users WHERE chat=?').get(chat);
    if(old){
      progress.delete(old.epoch);
      sql('DELETE FROM watch_cash WHERE epoch=?').run(old.epoch);
      sql('DELETE FROM watch_closes WHERE epoch=?').run(old.epoch);
      sql('DELETE FROM watch_launches WHERE epoch=?').run(old.epoch);
      sql('DELETE FROM watch_rooms WHERE epoch=?').run(old.epoch);
      sql('DELETE FROM watch_fills WHERE epoch=?').run(old.epoch);
      sql('DELETE FROM watch_users WHERE chat=?').run(chat);
    }
  }
  function atomic(fn){db.exec('BEGIN');try{fn();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}
  async function link(chat,wallet){
    if(!address(wallet))throw Error('invalid address');
    const current=sql('SELECT wallet FROM watch_users WHERE chat=?').get(chat);
    if(current?.wallet===wallet)return;
    const list=await rpc('getSignaturesForAddress',[wallet,{limit:1,commitment:'confirmed'}]);
    atomic(()=>{clear(chat);sql('INSERT INTO watch_users VALUES(?,?,?,?)').run(chat,wallet,list[0]?.signature??null,randomBytes(16).toString('hex'));});
  }
  async function closing(u,item,x,tx){
    if(x?.side!=='sell'||!Number.isFinite(tx.blockTime)||!Number.isInteger(tx.slot))return;
    if(sql('SELECT 1 FROM watch_closes WHERE epoch=? AND sig=?').get(u.epoch,item.signature))return;
    if((tx.meta.postTokenBalances||[]).some(b=>b.owner===u.wallet&&b.mint===x.mint&&b.uiTokenAmount.amount!=='0'))return;
    const prev=sql('SELECT MAX(f.rowid) AS last FROM watch_closes c JOIN watch_fills f USING(epoch,sig) WHERE c.epoch=? AND c.mint=?').get(u.epoch,x.mint);
    const rows=sql('SELECT f.*,c.sol,c.usdc FROM watch_fills f LEFT JOIN watch_cash c USING(epoch,sig) WHERE f.epoch=? AND f.mint=? AND f.rowid>? ORDER BY f.rowid').all(u.epoch,x.mint,prev.last||0);
    if(rows[0]?.side!=='buy'||rows[0].time>x.time)return;
    let qty=x.qty;
    for(const row of rows)qty+=row.qty;
    if(Math.abs(qty)>Math.max(1e-12,Math.abs(x.qty)*1e-12))return;
    const held=await rpc('getTokenAccountsByOwner',[u.wallet,{mint:x.mint},{encoding:'jsonParsed',minContextSlot:tx.slot,commitment:'confirmed'}]);
    if(!Array.isArray(held.value)||held.value.some(a=>a.account.data.parsed.info.tokenAmount.amount!=='0'))return;
    const cash=deltas(tx,u.wallet);
    for(const row of rows){
      const old=row.sol==null?deltas(await rpc('getTransaction',[row.sig,{encoding:'jsonParsed',maxSupportedTransactionVersion:1,commitment:'confirmed'}]),u.wallet):row;
      cash.sol+=old.sol;cash.usdc+=old.usdc;
    }
    const q=await quoteClose(x.mint,x.time).catch(()=>({}));
    const usd=cash.sol===0?cash.usdc:q.rate>0?cash.sol*q.rate+cash.usdc:null;
    return [u.epoch,item.signature,x.mint,rows[0].time,x.time,cash.sol,cash.usdc,usd,q.symbol||null,localTime(x.time).slice(0,10)];
  }
  async function processItem(u,item,advanceCursor){
      if(!sql('SELECT 1 FROM watch_users WHERE epoch=?').get(u.epoch))return;
      const tx=item.err?null:await rpc('getTransaction',[item.signature,{encoding:'jsonParsed',maxSupportedTransactionVersion:1,commitment:'confirmed'}]);
      if(!item.err&&(!tx?.transaction||!tx.meta))throw Error('Transaction pending');
      const mint=launchedMint(tx,u.wallet),x=fill(tx,u.wallet);
      const seen=sql('SELECT 1 FROM watch_fills WHERE epoch=? AND sig=?').get(u.epoch,item.signature);
      const close=seen?null:await closing(u,item,x,tx);
      atomic(()=>{
        if(!sql('SELECT 1 FROM watch_users WHERE epoch=?').get(u.epoch))return;
        if(mint){
          sql('INSERT OR IGNORE INTO watch_rooms VALUES(?,?,?)').run(randomBytes(32).toString('hex'),u.epoch,mint);
          sql('INSERT OR IGNORE INTO watch_launches(epoch,sig,mint) VALUES(?,?,?)').run(u.epoch,item.signature,mint);
        }
        if(close)sql('INSERT OR IGNORE INTO watch_closes(epoch,sig,mint,started,ended,sol,usdc,usd,symbol,day) VALUES(?,?,?,?,?,?,?,?,?,?)').run(...close);
        if(x){
          const cash=deltas(tx,u.wallet);
          sql('INSERT OR IGNORE INTO watch_cash(epoch,sig,sol,usdc,venue) VALUES(?,?,?,?,?)').run(u.epoch,item.signature,cash.sol,cash.usdc,x.venue);
          if(x.side==='buy')sql('INSERT OR IGNORE INTO watch_rooms VALUES(?,?,?)').run(randomBytes(32).toString('hex'),u.epoch,x.mint);
          sql('INSERT OR IGNORE INTO watch_fills(epoch,sig,mint,qty,cash,unit,side,time) VALUES(?,?,?,?,?,?,?,?)').run(u.epoch,item.signature,x.mint,x.qty,x.cash,x.unit,x.side,x.time);
        }
        if(advanceCursor)sql('UPDATE watch_users SET cursor=? WHERE epoch=?').run(item.signature,u.epoch);
      });
  }
  async function scan(u){
    let before;
    const fresh=[];
    do{
      const batch=await rpc('getSignaturesForAddress',[u.wallet,{limit:100,commitment:'confirmed',...(u.cursor&&{until:u.cursor}),...(before&&{before})}]);
      if(!Array.isArray(batch)||before&&batch.at(-1)?.signature===before)throw Error('Invalid signature page');
      fresh.push(...batch);
      if(batch.length<100)break;
      before=batch.at(-1).signature;
    }while(true);
    for(const item of fresh.reverse())await processItem(u,item,true);
  }
  async function recover(chat,wallet){
    await link(chat,wallet);
    const u=sql('SELECT * FROM watch_users WHERE chat=? AND wallet=?').get(chat,wallet);
    if(!u)throw Error('Subscription changed');
    return exclusive(u.epoch,async()=>{
    const recent=await rpc('getSignaturesForAddress',[wallet,{limit:50,commitment:'confirmed'}]);
    const cutoff=Math.floor(Date.now()/1000)-86400;
    for(const item of recent.reverse()){
      if(item.blockTime>=cutoff)await processItem(u,item,false);
    }
    });
  }
  async function deliver(u){
    const alias=walletAlias(u.wallet);
    const account=alias?' · '+alias:'';
    const launches=sql('SELECT l.sig,l.mint,r.ticket FROM watch_launches l JOIN watch_rooms r USING(epoch,mint) WHERE l.epoch=? AND l.sent=0').all(u.epoch);
    for(const x of launches){
      if(!sql('SELECT 1 FROM watch_users WHERE epoch=?').get(u.epoch))return;
      await notify(u.chat,'🆕 رُصد إطلاق عملتك على Pump.fun'+account+'\n'+x.mint+'\nرابط الرادار الخاص:\n'+new URL('/position',base).href+'#'+x.ticket);
      sql('UPDATE watch_launches SET sent=1 WHERE epoch=? AND sig=? AND mint=?').run(u.epoch,x.sig,x.mint);
      await checkpoint();
    }
    const rows=sql("SELECT f.*,r.ticket,c.venue FROM watch_fills f JOIN watch_rooms r USING(epoch,mint) LEFT JOIN watch_cash c USING(epoch,sig) WHERE f.epoch=? AND f.sent=0 AND f.side='buy' AND NOT EXISTS(SELECT 1 FROM watch_launches l WHERE l.epoch=f.epoch AND l.sig=f.sig AND l.mint=f.mint) ORDER BY f.rowid").all(u.epoch);
    for(const x of rows){
      if(!sql('SELECT 1 FROM watch_users WHERE epoch=?').get(u.epoch))return;
      await notify(u.chat,'🟢 رُصد شراء عبر '+(x.venue||'Pump.fun / PumpSwap')+account+'\n'+x.mint+'\nصافي المدفوع '+Math.abs(x.cash).toPrecision(5)+' '+x.unit+'\nرابط صفقتك الخاص (احتفظ به لنفسك):\n'+new URL('/position',base).href+'#'+x.ticket);
      sql('UPDATE watch_fills SET sent=1 WHERE epoch=? AND sig=?').run(u.epoch,x.sig);
      await checkpoint();
    }
    for(const x of sql('SELECT a.rowid,a.*,c.venue FROM watch_closes a LEFT JOIN watch_cash c USING(epoch,sig) WHERE a.epoch=? AND a.sent=0 ORDER BY a.rowid').all(u.epoch)){
      const day=sql('SELECT COUNT(*) AS n,COUNT(usd) AS priced,SUM(usd) AS total FROM watch_closes WHERE epoch=? AND day=? AND rowid<=?').get(u.epoch,x.day,x.rowid);
      if(!sql('SELECT 1 FROM watch_users WHERE epoch=?').get(u.epoch))return;
      await notify(u.chat,message(u,x,day.priced===day.n?day.total:null,day.n),{...x,wallet:u.wallet,sequence:sql('SELECT COUNT(*) AS n FROM watch_closes WHERE epoch=? AND rowid<=?').get(u.epoch,x.rowid).n});
      sql('UPDATE watch_closes SET sent=1 WHERE epoch=? AND sig=?').run(u.epoch,x.sig);
      await checkpoint();
    }
  }
  function exclusive(epoch,fn){
    const prior=locks.get(epoch)||Promise.resolve();
    const next=prior.catch(()=>{}).then(fn).finally(()=>{if(locks.get(epoch)===next)locks.delete(epoch)});
    locks.set(epoch,next);
    return next;
  }
  const runs=new Map();
  function schedule(epoch){
    if(runs.has(epoch))return runs.get(epoch);
    const task=exclusive(epoch,async()=>{
      const current=sql('SELECT * FROM watch_users WHERE epoch=?').get(epoch);
      if(!current)return true;
      let scanned=false,delivered=false;
      const state=progress.get(epoch)||{};
      try{await scan(current);scanned=true;state.lastScan=Date.now()}
      catch{console.warn('Wallet scan delayed')}
      try{await deliver(current);delivered=true}
      catch{console.warn('Wallet alert pending')}
      if(sql('SELECT 1 FROM watch_users WHERE epoch=?').get(epoch))progress.set(epoch,{...state,scanned,delivered});
      await checkpoint();
      return scanned&&delivered;
    }).finally(()=>runs.delete(epoch));
    runs.set(epoch,task);
    return task;
  }
  async function tick(wallet){
    const users=wallet?sql('SELECT epoch FROM watch_users WHERE wallet=?').all(wallet):sql('SELECT epoch FROM watch_users').all();
    let ok=true;
    const worker=async()=>{while(users.length){if(!await schedule(users.shift().epoch))ok=false}};
    await Promise.all(Array.from({length:Math.min(users.length,4)},worker));
    return ok;
  }
  function status(chat){
    const u=sql('SELECT epoch,wallet FROM watch_users WHERE chat=?').get(chat);
    if(u)return {wallet:u.wallet,...progress.get(u.epoch)};
  }
  function room(ticket){
    if(!/^[a-f0-9]{64}$/.test(ticket))return null;
    const r=sql('SELECT wallet,mint,epoch FROM watch_rooms JOIN watch_users USING(epoch) WHERE ticket=?').get(ticket);
    if(!r)return null;
    const creator=!!sql('SELECT 1 FROM watch_launches WHERE epoch=? AND mint=?').get(r.epoch,r.mint);
    return {wallet:r.wallet,mint:r.mint,creator,fills:sql('SELECT sig,side,qty,cash,unit,time FROM watch_fills WHERE epoch=? AND mint=? ORDER BY rowid').all(r.epoch,r.mint)};
  }
  return {link,recover,status,unlink:chat=>atomic(()=>clear(chat)),tick,room};
}
export async function priceFallback(mint,unit,request=json){
  if(!['SOL','USDC'].includes(unit))return null;
  const denom=unit==='SOL'?SOL:USDC;
  const root='https://api.geckoterminal.com/api/v2/networks/solana';
  const pools=await request(root+'/tokens/'+mint+'/pools');
  const pair=pools.data?.find(p=>{
    const rel=p.relationships;
    const ids=[rel?.base_token?.data?.id,rel?.quote_token?.data?.id];
    return ids.includes('solana_'+mint)&&ids.includes('solana_'+denom)&&address(p.attributes?.address);
  });
  if(!pair)return null;
  const feed=await request(root+'/pools/'+pair.attributes.address+'/trades');
  for(const {attributes:t} of feed.data||[]){
    const age=Date.now()-Date.parse(t.block_timestamp);
    if(!Number.isFinite(age)||age<0||age>120000)continue;
    const sells=t.from_token_address===mint&&t.to_token_address===denom;
    const buys=t.to_token_address===mint&&t.from_token_address===denom;
    if(!sells&&!buys)continue;
    const rate=sells?Number(t.to_token_amount)/Number(t.from_token_amount):Number(t.from_token_amount)/Number(t.to_token_amount);
    if(Number.isFinite(rate)&&rate>0)return rate;
  }
  return null;
}
export async function market(mint){
  const pairs=await json('https://api.dexscreener.com/token-pairs/v1/solana/'+mint);
  const pair=pairs.filter(p=>p.baseToken?.address===mint&&address(p.pairAddress)).sort((a,b)=>(b.volume?.h1||0)-(a.volume?.h1||0))[0];
  if(!pair)return null;
  let trades=null;
  try{
    const feed=await json('https://api.geckoterminal.com/api/v2/networks/solana/pools/'+pair.pairAddress+'/trades');
    trades=feed.data.map(({attributes:a})=>({side:a.to_token_address===mint?'buy':a.from_token_address===mint?'sell':null,wallet:a.tx_from_address,usd:a.volume_in_usd,time:a.block_timestamp,sig:a.tx_hash})).filter(t=>t.side&&address(t.wallet));
  }catch{}
  return {symbol:pair.baseToken.symbol,pair:pair.pairAddress,usd:Number(pair.priceUsd)||null,sol:pair.quoteToken.address===SOL?Number(pair.priceNative)||null:null,usdc:pair.quoteToken.address===USDC?Number(pair.priceNative)||null:null,trades,at:Date.now()};
}
export function profit(fills,balance,quote){
  const qty=fills.reduce((sum,x)=>sum+x.qty,0);
  const unit=fills[0]?.unit;
  if(balance==null||!unit||fills.some(x=>x.unit!==unit)||Math.abs(qty-balance)>Math.max(1e-9,Math.abs(balance)*1e-10))return null;
  const price=unit==='SOL'?quote?.sol:quote?.usdc;
  if(balance>0&&!(price>0))return null;
  return {unit,value:fills.reduce((sum,x)=>sum+x.cash,0)+balance*(price||0)};
}
