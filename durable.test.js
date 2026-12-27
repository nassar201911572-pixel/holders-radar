import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {dump,restore,durableRuntime} from './durable.js';
import {watcher} from './live-watch.js';

test('new disk restores subscriptions, private room, cursor, sent flags and poll offset',()=>{
  const create=()=>{const db=new DatabaseSync(':memory:');watcher(db,()=>{},'',()=>{});durableRuntime(db,{token:'00'.repeat(32)});return db;};
  const db=create();
  db.exec("INSERT INTO watch_users VALUES('chat','public-wallet','cursor','epoch');INSERT INTO watch_rooms VALUES('ticket','epoch','mint');INSERT INTO watch_fills VALUES('epoch','sig','mint',1,-1,'SOL','buy',1,1);INSERT INTO watch_meta VALUES('telegram_offset','100')");
  const snapshot=JSON.parse(JSON.stringify(dump(db)));db.close();
  const replacement=create();restore(replacement,snapshot);assert.deepEqual(JSON.parse(JSON.stringify(dump(replacement))),snapshot);
  const bad={...snapshot,watch_cash:null};assert.throws(()=>restore(replacement,bad));assert.equal(replacement.prepare('SELECT sent FROM watch_fills').get().sent,1);replacement.close();
});
