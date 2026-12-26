import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {demoBot} from './demo-bot.js';
import {totals} from './demo-model.js';
test('private Telegram demo actions, ownership, history and stop',async()=>{
  const db=new DatabaseSync(':memory:');
  const bot=demoBot(db,'https://example.org');
  const action=async (id,key,type='private',sender=id)=>{
    const out=[];
    const msg={chat:{type,id},from:{id:sender},text:'/start'};
    await bot(key?{callback_query:{id:'test',data:'demo:'+key,from:{id:sender},message:msg}}:{message:msg},
      async(method,body)=>{if(method==='sendMessage')out.push(body);});
    return out[0];
  };
  assert.match((await action(1)).text,/محاكاة/);
  assert.equal(await action(1,'add','group'),undefined);
  assert.equal(await action(1,'add','private',2),undefined);
  assert.match((await action(1,'add')).text,/01.*100/);
  assert.match((await action(2,'wallets')).text,/فارغة/);
  await action(1,'lang');await action(1,'watch');
  assert.match((await action(1,'event')).text,/Cash 80/);
  assert.match((await action(1,'event')).text,/Cash 105/);
  await action(1,'stop');
  const history=await action(1,'event');
  assert.match(history.text,/completed exits 1/);assert.match(history.text,/Cash 105/);
  assert.equal(history.reply_markup.inline_keyboard.flat().find(b=>b.url).url,'https://example.org/demo');
  for(let i=0;i<5;i++)await action(1,'add');
  assert.doesNotMatch((await action(1,'wallets')).text,/04/);
  assert.deepEqual(totals(0),{units:0,cash:100,profit:0});
  db.close();
});
