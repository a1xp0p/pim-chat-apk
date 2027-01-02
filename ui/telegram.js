"use strict";
// Счётчик в шапке обновляется и при открытой переписке PIM. Если
// приложение свёрнуто, опросом занимается только служба Android.
let tgCounting=false;
async function telegramCount(){
 if(tgCounting||document.hidden||$("tgPanel"))return;
 tgCounting=true;
 try{
  const cfg=await request("telegram",{op:"settings"});
  if($("tgPanel"))return;
  if(!cfg.owner||!cfg.receive?.length){window.telegramDirectory?.(cfg,[]);$("telegram").textContent="Telegram";return}
  const {dialogs}=await request("telegram",{op:"dialogs"});
  if(!dialogs||$("tgPanel"))return;
  window.telegramDirectory?.(cfg,dialogs);
  const ids=new Set(cfg.receive);
  const n=dialogs.reduce((n,d)=>n+(ids.has(d.peer)?d.unread||0:0),0);
  $("telegram").textContent=n?"Telegram · "+n:"Telegram"
 }catch(_){/* При потере сети сохраняем последнее известное число. */}
 finally{tgCounting=false}
}
setTimeout(telegramCount,3500);
setInterval(telegramCount,30000);
document.addEventListener("visibilitychange",telegramCount);
// Переписка Telegram не передаётся серверу PIM и не зависит от входа в PIM Chat.
$("telegram").onclick=()=>{
 const box=element(document.body,"dialog","");box.id="tgPanel";
 const bar=element(box,"div","");bar.className="row";
 element(bar,"strong","Telegram");
 element(bar,"button","Закрыть").onclick=()=>box.close();
 const current=element(box,"div","");
 const note=element(box,"p",""),view=element(box,"div","");
 const call=(op,args={})=>request("telegram",{op,...args});
 let busy=false,tick,primary,file=null;
 const discard=()=>{if(file)request("discardChat",{id:file.id}).catch(()=>{});file=null};
 const counter=n=>{$("telegram").textContent=n?"Telegram · "+n:"Telegram"};
 const run=async action=>{
  if(busy||!box.open)return;
  busy=true;note.textContent="Подключение…";view.inert=true;
  try{await action();note.textContent=""}catch(e){note.textContent=String(e)}
  finally{busy=false;view.inert=false}
 };
 function clear(){discard();clearInterval(tick);view.replaceChildren();primary=null;box.scrollTop=0}
 function button(parent,title,action){const b=element(parent,"button",title);b.onclick=()=>run(action);return b}
 function input(parent,title,type="text"){
  const l=element(parent,"label",title),i=element(l,"input","");i.type=type;i.autocomplete="off";return i
 }
 // Многострочное поле сохраняет обычный Enter, в остальных полях переходим дальше.
 box.onkeydown=e=>{
  if(e.key!=="Enter"||e.isComposing)return;
  e.stopPropagation();
  if(e.ctrlKey){e.preventDefault();primary?.click()}
  else if(e.target.tagName==="INPUT"){
   e.preventDefault();const controls=[...view.querySelectorAll("input,button,textarea,select")];controls[controls.indexOf(e.target)+1]?.focus()
  }
 };
 box.onclose=()=>{discard();clearInterval(tick);box.remove();telegramCount()};
 async function settings(){
  const cfg=await call("settings");clear();
  element(view,"p","Личный аккаунт · my.telegram.org. "+(cfg.configured?"Оставьте поля пустыми для сохранённых ключей.":"Введите параметры приложения."));
  const api=input(view,"api_id"),hash=input(view,"api_hash","password"),proxy=input(view,"TG WS Proxy · Rust","checkbox");
  api.inputMode="numeric";proxy.checked=cfg.proxy;
  const advanced=element(view,"details","");element(advanced,"summary","Резервные маршруты");
  const workers=input(advanced,"Домены Cloudflare Workers через запятую"),gateways=input(advanced,"Домены шлюзов Flowseal без kwsN");
  workers.value=cfg.workers||"";gateways.value=cfg.gateways||"";
  element(advanced,"p","Для сторонних шлюзов из списка Flowseal введите @flowseal в поле шлюзов. Пустое поле отключает их.");
  const tcp=input(advanced,"Разрешить прямой TCP при отказе прокси","checkbox"),warm=input(advanced,"Держать запасное соединение","checkbox"),h2=input(advanced,"HTTP/2 для медиа","checkbox");
  tcp.checked=!!cfg.tcp;warm.checked=!!cfg.warm;h2.checked=cfg.h2!==false;
  telegramDiagnostics(view,call,{proxy,tcp,h2,workers,gateways});
  primary=button(view,"Продолжить",async()=>login(await call("check",{apiId:api.value,apiHash:hash.value,proxy:proxy.checked,workers:workers.value,gateways:gateways.value,tcp:tcp.checked,warm:warm.checked,h2:h2.checked})));
  if(cfg.owner){
   const enabled=input(view,"Фоновые уведомления Telegram","checkbox");
   enabled.checked=!!cfg.background;
   enabled.onchange=()=>run(async()=>{try{await call("background",{enabled:enabled.checked})}catch(e){enabled.checked=!enabled.checked;throw e}});
  }
  if(cfg.configured)button(view,"Отключить аккаунт",async()=>{
   clear();element(view,"p","Завершить сеанс Telegram на телефоне и удалить сохранённые ключи?");
   button(view,"Отмена",settings);button(view,"Завершить сеанс",async()=>{await call("forget");window.telegramDirectory?.({},[]);counter(0);await settings()})
  })
 }
 async function login(reply){
  if(reply.owner)return chats();
  const labels={authorizationStateWaitPhoneNumber:"Телефон с кодом страны (+…)",authorizationStateWaitCode:"Код из Telegram",authorizationStateWaitPassword:"Пароль двухэтапной проверки"};
  if(!labels[reply.stage])throw Error("Повторите вход");
  clear();const field=input(view,labels[reply.stage],reply.stage.endsWith("PhoneNumber")?"tel":"password");
  primary=button(view,"Продолжить",async()=>login(await call("auth",{value:field.value})));
  button(view,"Настройки",settings)
 }
 async function chats(){
  const cfg=await call("settings");clear();button(view,"Настройки",settings);
  let {dialogs}=await call("dialogs");
  if(!dialogs)return settings();
  const selected=new Set(cfg.receive||[]);
  const filter=input(view,"Поиск","search"),kind=element(view,"select","");
  for(const name of ["Получать в PIM","Все","Личные","Группы","Новости"])element(kind,"option",name);
  kind.selectedIndex=selected.size?0:1;
  element(view,"p","Отметьте нужные чаты. Список сохраняется на телефоне автоматически.");
  const list=element(view,"div","");
  function draw(){
   window.telegramDirectory?.({...cfg,receive:[...selected]},dialogs);
   counter(dialogs.reduce((n,d)=>n+(selected.has(d.peer)?d.unread||0:0),0));
   list.replaceChildren();
   for(const chat of dialogs){
    if(kind.selectedIndex===0&&!selected.has(chat.peer)||kind.selectedIndex>1&&kind.value!==chat.kind||!chat.name.toLowerCase().includes(filter.value.toLowerCase()))continue;
    const row=element(list,"div","");row.className="row";
    const check=element(row,"input","");check.type="checkbox";check.checked=selected.has(chat.peer);check.setAttribute("aria-label","Получать "+chat.name);
    check.onchange=()=>run(async()=>{
     const next=new Set(selected);check.checked?next.add(chat.peer):next.delete(chat.peer);
     try{await call("filter",{receive:[...next]});check.checked?selected.add(chat.peer):selected.delete(chat.peer)}finally{draw()}
    });
    const b=button(row,chat.name+" · "+chat.kind+(check.checked&&chat.unread?" · "+chat.unread:""),()=>{if(!window.telegramOpen?.(chat.peer))return historyView(chat)});b.disabled=!check.checked
   }
  }
  filter.oninput=kind.onchange=draw;draw();
  if(box.open)tick=setInterval(()=>{if(!document.hidden&&document.activeElement!==filter)run(async()=>{
   const page=await call("dialogs");if(page.dialogs){dialogs=page.dialogs;draw()}
  })},60000)
 }
 async function historyView(chat){
  clear();button(view,"← Чаты",chats);element(view,"h3",chat.name);
  const feed=element(view,"section",""),draft=element(view,"textarea","");draft.placeholder="Сообщение";
  const attach=button(view,"Прикрепить файл · до 8 МиБ",async()=>{
   if(file){discard();attach.textContent="Прикрепить файл · до 8 МиБ";return}
   const chosen=await request("pickChat",{image:false});
   if(!chosen?.id)return;
   file=chosen;if(!box.open){discard();return}attach.textContent="× "+file.name
  });
  const refresh=async()=>{
   const {rows}=await call("poll",{peer:chat.peer});
   if(!rows)throw Error("Войдите снова");
   const bottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<30;
   feed.replaceChildren();
   for(const m of rows){
    const item=element(feed,"article","");
    element(item,"small",(m.incoming?chat.name:"Я")+" · "+new Date(m.at*1000).toLocaleString());
    element(item,"div",m.body);
    if(m.file)button(item,"↓ "+m.file.name,()=>call("download",{peer:chat.peer,remote:m.remote}))
   }
   if(bottom)feed.scrollTop=feed.scrollHeight;
   const last=rows.filter(m=>m.incoming&&m.remote).at(-1);
   if(bottom&&last?.unread&&box.open&&!document.hidden)await call("read",{peer:chat.peer,remote:last.remote})
  };
  primary=button(view,"Отправить",async()=>{
   const reply=await call("send",{peer:chat.peer,body:draft.value,file:file?.id});
   if(!reply.ids)throw Error("Отправка не подтверждена");
   discard();attach.textContent="Прикрепить файл · до 8 МиБ";draft.value="";await refresh()
  });
  button(view,"Обновить",refresh);
  await refresh();
  if(box.open)tick=setInterval(()=>{if(!document.hidden&&!draft.value)run(refresh)},30000)
 }
 box.showModal();telegramIndicator(current,call);
 run(async()=>{const cfg=await call("settings");if(cfg.owner)await chats();else await settings()})
};
