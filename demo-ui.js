import {initial, transition, menu} from './demo-model.js';
const $=id=>document.getElementById(id);
const room=initial(), nodes=new Map();
const t=(ar,en)=>room.lang==='ar'?ar:en;
const positions=[[30,30],[67,50],[29,73],[77,17],[77,83],[49,84]];
const colors=['#55bb94','#9589df','#d09956','#4f95bc','#bd7689','#62acb0'];
const frames=[[35,30,14,12,9,0],[30,30,14,12,9,5],[30,30,14,17,9,0]];
const log=[0];
let frame=0,playing=true,selected=null,screen='home',timer;
function eventText(i){return [t('توزيع البداية · 100 وحدة','Opening distribution · 100 units'),t('دخل حامل جديد بشراء 5 وحدات','New holder bought 5 units'),t('باع الحامل السادس وحداته الخمس وخرج','Holder 06 sold all 5 units and exited'),t('اشترى الحامل الأول 5 وحدات من الرابع','Holder 01 bought 5 units from holder 04')][i];}
function map(){
  const data=frames[frame];
  data.forEach((n,i)=>{
    let el=nodes.get(i);
    if(!n){if(el){nodes.delete(i);el.disabled=true;el.classList.add('out');setTimeout(()=>el.remove(),580);}return;}
    if(!el){el=document.createElement('button');el.className='orb enter';el.style.setProperty('--tint',colors[i]);el.style.animationDelay=(-i*.63)+'s';$('stage').append(el);nodes.set(i,el);requestAnimationFrame(()=>requestAnimationFrame(()=>el.classList.remove('enter')));}
    el.style.width=Math.sqrt(n/35)*33+'cqmin';
    el.style.left=positions[i][0]+'%';el.style.top=positions[i][1]+'%';
    el.replaceChildren(document.createTextNode(n+'%'));
    const label=document.createElement('small');label.textContent='HR·0'+(i+1);el.append(label);
    el.setAttribute('aria-label',t('الحامل','Holder')+' '+(i+1)+' · '+n+'%');
    el.onclick=()=>{selected=i;map();};
  });
  if(!data[selected]) selected=null;
  $('detail').textContent=selected===null?t('مساحة الفقاعة تمثّل حصّة الحامل. المسها للتفاصيل.','Bubble area shows ownership. Tap a holder for details.'):t('الحامل','Holder')+' 0'+(selected+1)+' · '+data[selected]+t(' وحدة من أصل 100',' of 100 units');
  $('count').textContent=data.filter(Boolean).length+' '+t('حَمَلة','holders');
  $('feed').replaceChildren(...log.map(i=>Object.assign(document.createElement('li'),{textContent:eventText(i)})));
}
function advance(){frame=(frame+1)%frames.length;log.unshift(frame||3);log.splice(4);map();}
function run(){clearInterval(timer);if(playing)timer=setInterval(advance,4200);}
function show(action){
  if(action==='live'){$('stage').scrollIntoView({block:'center'});nodes.get(0)?.focus({preventScroll:true});return;}
  transition(room,action);
  if(action==='lang')screen='home';else screen=action;
  paint();
}
function paint(){
  const view=menu(room,screen);
  document.documentElement.lang=room.lang;document.documentElement.dir=t('rtl','ltr');
  $('language').textContent=view.labels.lang;
  $('badge').textContent=$('roomBadge').textContent=view.title;
  $('title').textContent=t('خريطة الملكية','Ownership radar');
  $('toggle').textContent=playing?t('إيقاف الحركة','Pause motion'):t('تشغيل الحركة','Resume motion');
  $('stage').classList.toggle('paused',!playing);
  $('reset').textContent=t('إعادة الضبط','Reset');
  $('roomTitle').textContent=t('محاكي البوت','Bot simulator');
  $('feedTitle').textContent=t('حركة الحَمَلة','Holder activity');
  $('notice').textContent=t('كل الأرصدة والأحداث هنا افتراضية.','All balances and events here are simulated.');
  $('connect').textContent=t('متابعة محفظتي على تيليجرام','Watch my wallet on Telegram');
  $('public').textContent=t('الرادار العام','Public radar');
  $('roomText').replaceChildren(...view.lines.map(line=>Object.assign(document.createElement('p'),{textContent:line})));
  if(view.summary){
    const card=document.createElement('div');card.className='result';
    for(const [tag,value] of [['small',view.summary.label],['strong',view.summary.value],['small',view.summary.detail]]){
      card.append(Object.assign(document.createElement(tag),{textContent:value}));
    }
    $('roomText').prepend(card);
  }
  $('buttons').replaceChildren(...view.rows.flat().map(key=>{const b=document.createElement('button');b.textContent=view.labels[key];b.dataset.action=key;b.onclick=()=>show(key);return b;}));
  map();
}
$('language').onclick=()=>show('lang');
$('toggle').onclick=()=>{playing=!playing;paint();run();};
$('reset').onclick=()=>{frame=0;selected=null;log.splice(0,log.length,0);map();run();};
paint();run();
