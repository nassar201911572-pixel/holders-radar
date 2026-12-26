// All values are fictional credits. No address or credential input is accepted.
export const initial = () => ({ lang:'ar', wallets:[], watching:false, step:0, events:[] });
export function transition(state, action) {
  if (action === 'lang') state.lang = state.lang === 'ar' ? 'en' : 'ar';
  if (action === 'add' && state.wallets.length < 3) state.wallets.push(state.wallets.length + 1);
  if (action === 'watch' && state.wallets.length) state.watching = true;
  if (action === 'stop') state.watching = false;
  if (action === 'event' && state.watching) {
    state.step++;
    state.events.unshift(state.step);
    state.events = state.events.slice(0,12);
  }
  return state;
}
export function totals(step) {
  const units = step % 2 ? 10 : 0;
  const profit = Math.floor(step/2)*5;
  return { units, cash:100+profit-units*2, profit };
}
export function menu(s, action='home') {
  const t=(ar,en)=>s.lang==='ar'?ar:en;
  const labels={home:t('الرئيسية','Home'),wallets:t('محافظي','My Wallets'),add:t('إضافة محفظة افتراضية','Add Wallet'),history:t('الأرصدة والسجل','Balances & History'),live:t('صفحة الرادار','Live Page'),stop:t('إيقاف المتابعة','Stop Watching'),watch:t('بدء المتابعة','Start Watching'),event:t('محاكاة حدث','Simulate event'),lang:t('English','العربية')};
  const bal=totals(s.step);
  const wallet=id=>t('محفظة ','Wallet ')+String(id).padStart(2,'0');
  const event=n=>n%2?t('شراء 10 وحدات مقابل 20 رصيدًا','Bought 10 units for 20 credits'):t('بيع 10 وحدات مقابل 25 رصيدًا · ربح +5','Sold 10 units for 25 credits · Gain +5');
  let lines=[], rows=[];
  if(['wallets','add'].includes(action)){
    lines=s.wallets.length?s.wallets.map((id,i)=>wallet(id)+' · '+(i===0?bal.cash:100)+' '+t('رصيد','credits')):[t('قائمة المحافظ فارغة. أضف محفظة افتراضية للبدء.','Add your first fictional wallet to start.')];
    rows=[...(s.wallets.length<3?[['add']]:[]),['history','home']];
  } else if (['history','event'].includes(action) && s.wallets.length){
    lines=[wallet(1),t('الرصيد المتاح','Cash')+' '+bal.cash,t('الوحدات','Units')+' '+bal.units,t('الربح المحقق','Realized gain')+' +'+bal.profit,...(s.events.length?s.events.map(n=>'#'+n+' · '+event(n)):[t('لم تحدث صفقات افتراضية بعد.','No simulated trades yet.')])];
    rows=[[s.watching?'event':'watch','live'],['wallets','home']];
  } else {
    lines=[t('مساحة محافظ افتراضية','Fictional wallet room'),t('عدد المحافظ','Wallets')+' · '+s.wallets.length,s.watching?t('المتابعة مفعّلة للمحفظة الأولى','Watching the first wallet'):t('المتابعة متوقفة','Watching is off')];
    rows=[['wallets','history'],['live',...(s.wallets.length?[s.watching?'stop':'watch']:[])],...(s.watching?[['event']]:[]),['lang']];
  }
  if(action==='history'&&!s.wallets.length)lines.push(t('أضف محفظة لعرض الرصيد والسجل.','Add a wallet to see balances and history.'));
  const summary=s.wallets.length && ['event','history'].includes(action) ? {
    label:t('نتيجة المحفظة الأولى','Wallet 01 result'),
    value:'+'+bal.profit+' '+t('رصيد','credits'),
    detail:t('ربح محقق · صفقات بيع مكتملة ','Realized gain · completed exits ')+Math.floor(s.step/2)
  }:null;
  return {title:t('محاكاة فقط','Simulation only'),lines,rows,labels,summary};
}
