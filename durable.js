import {randomUUID,createHash} from 'node:crypto';

const tables=['watch_users','watch_rooms','watch_fills','watch_cash','watch_launches','watch_closes','watch_meta'];

// Keep the SQLite row order: partial exits and daily totals use it.
export function dump(db){
  return Object.fromEntries(tables.map(t=>[t,db.prepare('SELECT rowid,* FROM '+t+' ORDER BY rowid').all()]));
}
export function restore(db,state){
  db.exec('BEGIN');
  try{
    for(const table of tables){
      if(!Array.isArray(state[table]))throw Error('Incomplete checkpoint');
      const cols=['rowid',...db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name)];
      db.exec('DELETE FROM '+table);
      const insert=db.prepare('INSERT INTO '+table+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')');
      for(const row of state[table]){
        // Pre-Jupiter checkpoints have no venue. SQLite cannot bind undefined.
        if(table==='watch_cash'&&!Object.hasOwn(row,'venue'))insert.run(...cols.map(k=>k==='venue'?null:row[k]));
        else insert.run(...cols.map(k=>row[k]));
      }
    }
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
}

export function durableRuntime(db,{token,api,url}){
  const worker=randomUUID();
  let version=-1, previous='',tail=Promise.resolve(),ready=false,acquiring=false;
  db.exec('CREATE TABLE IF NOT EXISTS watch_meta(name TEXT PRIMARY KEY,value TEXT NOT NULL)');
  async function call(op,doc){
    const r=await fetch(url+'/rest/v1/rpc/holders_runtime_v1',{method:'POST',headers:{apikey:api,'content-type':'application/json'},body:JSON.stringify({k:token,w:worker,op,ver:version,doc}),signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw Error('State service unavailable ('+r.status+')');
    return r.json();
  }
  function serial(fn){
    const result=tail.then(fn);
    tail=result.catch(()=>{});
    return result;
  }
  async function acquire(){
    if(acquiring)return false;
    acquiring=true;
    try{
      const r=await call('acquire');
      if(r.busy)return false;
      if(r.doc!==null)restore(db,r.doc);
      version=r.rev;previous=r.doc===null?'':JSON.stringify(dump(db));ready=true;
      return true;
    }finally{acquiring=false;}
  }
  // Never write after losing a lease or on an ambiguous database write.
  // Restart the process so that it reloads the authoritative revision.
  function checked(op,doc){return call(op,doc).catch(e=>{ready=false;console.error('Durable state unavailable; restarting');setTimeout(()=>process.exit(1),30);throw e;});}
  async function save(){
    if(!ready)throw Error('Not ready');
    return serial(async()=>{
      const state=dump(db),serialized=JSON.stringify(state);
      if(serialized!==previous){const saved=await checked('save',state);version=saved.rev;previous=serialized;}
    });
  }
  return {acquire,save,ready:()=>ready,renew:()=>serial(()=>checked('renew')),scan:()=>serial(()=>checked('scan')),
    wake:createHash('sha256').update(Buffer.from(token,'hex')).update('cron').digest('hex')};
}
