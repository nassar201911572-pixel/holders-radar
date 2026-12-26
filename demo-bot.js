import { initial, transition, menu } from './demo-model.js';
export function demoBot(db, base) {
  db.exec('CREATE TABLE IF NOT EXISTS demo_rooms (owner TEXT PRIMARY KEY, state TEXT NOT NULL)');
  const read=db.prepare('SELECT state FROM demo_rooms WHERE owner=?');
  const save=db.prepare('INSERT INTO demo_rooms VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET state=excluded.state');
  return async function handle(update, call) {
    const cb=update.callback_query, msg=cb?.message ?? update.message;
    if(cb) await call('answerCallbackQuery',{callback_query_id:cb.id});
    if(!msg || msg.chat.type!=='private' || msg.chat.id!==(cb?.from.id ?? msg.from?.id)) return;
    const owner=String(msg.chat.id);
    if(!cb && !['/demo','/start','/home'].includes(msg.text)) return false;
    const action=cb?.data?.startsWith('demo:')?cb.data.slice(5):'home';
    const row=read.get(owner);
    const state=row?JSON.parse(row.state):initial();
    transition(state,action);
    save.run(owner,JSON.stringify(state));
    const view=menu(state,action);
    const keyboard=view.rows.map(keys=>keys.map(key=>key==='live'?{text:view.labels.live,url:new URL('/demo',base).href}:{text:view.labels[key],callback_data:'demo:'+key}));
    await call('sendMessage',{chat_id:msg.chat.id,text:[view.title,...(view.summary?['▰ '+view.summary.label,view.summary.value,view.summary.detail,'']:[]),...view.lines].join('\n'),reply_markup:{inline_keyboard:keyboard}});
    return true;
  };
}
