// Общее ядро звонков PIM Desktop и Android. Сеанс остаётся в штатном транспорте чата.
function pimCalls(send, native = async()=>{}, host=document.body, mobile=false, audioOnly=false) {
 let lastTrace=null, active=null, incoming=null, enabled=false, owner=null;
 const box=document.createElement('section');
 box.className='pimCall';box.hidden=true;host.append(box);
 box.setAttribute('aria-label','Звонок PIM');
 box.innerHTML=`<div class="pcTop"><button type="button" class="pcFold"></button>
  <span class="pcType"></span><button type="button" class="pcMore"></button></div>
  <div class="pcStage"><div class="pcAvatar" aria-hidden="true"></div>
   <div class="pcIdentity"><strong></strong><div class="pcInfo" role="status"></div>
    <div class="pcTime"></div><div class="pcNotice" role="status"></div></div>
   <div class="pcGrid"></div></div>
  <div class="pcControls"></div>
  <div class="pcSheet" hidden><div class="pcPanel"><div class="pcHeading">О звонке<button type="button" class="pcClose"></button></div>
   <div class="pcUsers"></div><div class="pcQuality">Качество связи</div><div class="pcStats"></div>
  </div></div>`;
 const el=q=>box.querySelector(q), controls=el('.pcControls'),grid=el('.pcGrid'),users=el('.pcUsers');
 const fold=el('.pcFold'),more=el('.pcMore'),sheet=el('.pcSheet'),quality=el('.pcQuality');
 const icons={
  phone:'M5 3h3l2 5-2.5 2a15 15 0 0 0 6.5 6.5l2-2.5 5 2v3a2 2 0 0 1-2 2A18 18 0 0 1 3 5a2 2 0 0 1 2-2Z',
  end:'M2 13Q12 4 22 13v4l-5 1-1-4q-4-1.6-8 0l-1 4-5-1Z',
  video:'M5 5h9q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM16 10l5-3v10l-5-3',
  mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4',
  muted:'M3 3l18 18M10 3a3 3 0 0 1 5 2v5M9 9v2a3 3 0 0 0 4 3M5 10v1a7 7 0 0 0 11 6M19 10v1l-.5 2M12 18v4',
  speaker:'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6M19 5q6 7 0 14',
  screen:'M3 4h18v13H3ZM8 21h8M12 17v4M9 10l3-3 3 3M12 7v7',
  down:'M5 9l7 7 7-7',up:'M5 15l7-7 7 7',close:'M6 6l12 12M18 6 6 18',
  more:'M5 12h.1M12 12h.1M19 12h.1'
 };
 function icon(b,key,label,caption=''){
  b.setAttribute('aria-label',label);b.title=label;
  b.innerHTML=`<span><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${key==='more'?4:1.9}" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg></span>`;
  if(caption)b.append(caption);
  return b
 }
 function button(parent,title,action,style=''){
  const b=document.createElement('button');b.type='button';b.textContent=title;b.className=style;
  b.onclick=async()=>{b.disabled=true;try{await action()}catch(e){if(b.isConnected)notice(String(e))}finally{b.disabled=false}};
  parent.append(b);return b
 }
 function action(key,label,fn,style='',caption=label){
  return icon(button(controls,label,fn,style),key,label,caption)
 }
 const name=(s,id)=>s.callNames?.get(id)||s.chats?.get(id)?.name||id;
 function info(text){if(el('.pcInfo').textContent!==text)el('.pcInfo').textContent=text;el('.pcTime').hidden=!!text}
 function notice(text){el('.pcNotice').textContent=text}
 function title(text){
  el('strong').textContent=text;
  el('.pcAvatar').textContent=text.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase()
 }
 function mini(on){
  box.classList.toggle('pcMini',on);
  icon(fold,on?'up':'down',on?'Развернуть звонок':'Свернуть звонок')
 }
 fold.onclick=()=>mini(!box.classList.contains('pcMini'));
 el('.pcStage').onclick=()=>{if(box.classList.contains('pcMini'))mini(false)};
 icon(more,'more','О звонке').onclick=()=>{sheet.hidden=false;el('.pcClose').focus()};
 function hideSheet(){sheet.hidden=true;more.focus()}
 icon(el('.pcClose'),'close','Закрыть меню').onclick=hideSheet;
 sheet.onclick=e=>{if(e.target===sheet)hideSheet()};
 function back(){
  if(box.hidden||box.classList.contains('pcMini'))return false;
  if(!sheet.hidden)hideSheet();else if(!active&&!incoming)reset();else mini(true);
  return true
 }
 function reset(){
  mini(false);fold.hidden=false;sheet.hidden=more.hidden=true;
  box.classList.remove('pcIncoming','pcVideo','pcLive');
  grid.replaceChildren();users.replaceChildren();controls.replaceChildren();quality.querySelector('select')?.remove();
  box.hidden=true;info('');notice('');
  for(const q of ['.pcType','.pcStats','.pcTime'])el(q).textContent=''
 }
 reset();
 function stop(c){
  if(!c||active!==c)return;
  if(c.lastStats)c.trace?.stats(c.lastStats);
  c.trace?.log('Closed');
  active=null;clearTimeout(c.timer);clearInterval(c.clock);c.pc?.close();c.mic?.stop();c.picture?.stop();
  for(const v of grid.querySelectorAll('video,audio'))v.srcObject=null;
  native('stop').catch(()=>{});reset()
 }
 function dismiss(){
  if(incoming){clearTimeout(incoming.timeout);clearInterval(incoming.ring);incoming.audio?.close().catch(()=>{});incoming=null}
  if(!active)reset()
 }
 function close(){
  enabled=false;owner=null;dismiss();stop(active);lastTrace=null
 }
 async function leave(c){
  stop(c);
  if(c.room)await send(c.s,{action:'leave',id:c.room.id}).catch(()=>{})
 }
 function update(s,list){
  if(owner!==s){close();owner=s}
  enabled=Array.isArray(list);
  if(active)return;
  const r=list?.find(r=>r.slot===null&&r.people.length<r.limit);
  if(!r){if(incoming)dismiss();return}
  if(incoming?.id===r.id)return;
  dismiss();incoming={id:r.id};box.hidden=false;title(name(s,r.from));
  box.classList.add('pcIncoming');
  el('.pcType').textContent=r.to.startsWith('@')?'Конференция':r.video?'Видеозвонок':'Аудиозвонок';
  info(r.to.startsWith('@')?'Приглашает в '+name(s,r.to):'Входящий вызов');
  action('end','Отклонить',async()=>{dismiss();await send(s,{action:'decline',id:r.id})},'pcEnd');
  action('phone',r.video?'Без видео':'Ответить',()=>begin(s,null,false,r),'pcYes');
  if(r.video)action('video','С камерой',()=>begin(s,null,true,r),'pcYes');
  // Негромкий одиночный сигнал. В фоне Android уведомляет штатная служба.
  try{
   const a=incoming.audio=new AudioContext();
   const ring=()=>{const o=a.createOscillator(),g=a.createGain();o.frequency.value=480;g.gain.value=.035;
    o.connect(g).connect(a.destination);o.start();o.stop(a.currentTime+.32)};
   ring();incoming.ring=setInterval(ring,2600);incoming.timeout=setTimeout(()=>{if(incoming?.id===r.id)clearInterval(incoming.ring)},45000)
  }catch{}
 }
 function buttons(parent,s,to){
  if(!enabled||!s)return;
  // Личный звонок и конференция используют один сеанс PIM и выбранный адресат.
  icon(button(parent,'Позвонить',()=>begin(s,to,false)),'phone','Позвонить');
  icon(button(parent,'Видео',()=>begin(s,to,true)),'video','Видеозвонок')
 }
 function media(tag,stream,muted=false){
  const v=document.createElement(tag);v.autoplay=true;v.playsInline=true;v.muted=muted;v.srcObject=stream;
  v.play().catch(()=>{if(!v.isConnected||muted)return;
   const b=button(controls,'Включить звук',async()=>{await v.play();b.remove()})});
  return v
 }
 function draw(c){
  const r=c.room;
  const group=r.to.startsWith('@');
  title(name(c.s,group||r.from===c.s.user?r.to:r.from));
  el('.pcType').textContent=group?'Конференция · '+r.people.length:
   c.picture||r.people.some(p=>p.video||p.screen)||(!r.answered&&r.video)?'Видеозвонок':'Аудиозвонок';
  const key=JSON.stringify(r.people);
  if(c.peopleKey===key)return;c.peopleKey=key;
  users.replaceChildren();
  for(const p of r.people){
   const badge=document.createElement('span');badge.textContent=name(c.s,p.name)+(p.muted?' · без звука':'')+(p.screen?' · экран':'');
   users.append(badge);
   if(r.from===c.s.user&&p.slot!==r.slot)button(badge,'Исключить',()=>send(c.s,{action:'remove',id:r.id,target:p.name}))
  }
  // В личном разговоре оставляем собеседнику основное место. Показ экрана не перекрываем.
  const preview=!group&&r.people.some(p=>p.slot!==r.slot&&p.video&&c.tiles.has(p.slot))
   &&!r.people.some(p=>p.screen);
  for(const [slot,tile] of c.tiles){
   const p=r.people.find(p=>p.slot===slot);
   tile.classList.toggle('pcPreview',preview&&slot===r.slot);
   tile.hidden=!p||(!p.video&&!p.screen);
   tile.lastChild.textContent=slot===r.slot?'Вы':p?name(c.s,p.name):''
  }
  box.classList.toggle('pcVideo',[...c.tiles.values()].some(t=>!t.hidden))
 }
 function tile(c,slot,track){
  const t=document.createElement('div'),v=media('video',new MediaStream([track]),true);
  t.append(v,document.createElement('span'));t.hidden=true;grid.append(t);c.tiles.set(slot,t);
  v.ondblclick=()=>v.requestFullscreen?.().catch(()=>{});
  c.peopleKey=null;draw(c)
 }
 // Пользователь сам выбирает окно. После окончания показа камера автоматически не включается.
 async function picture(c,kind){
  if(active!==c)return;
  let next=null;
  if(kind&&kind!==c.kind){
   const stream=kind==='screen'?await navigator.mediaDevices.getDisplayMedia({video:{frameRate:10},audio:false}):
    await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:24}},audio:false});
   next=stream.getVideoTracks()[0];
   if(active!==c){next.stop();return}
   next.onended=()=>{if(c.picture===next)picture(c,null).catch(e=>info(String(e)))}
  }
  try{if(c.video)await c.video.replaceTrack(next)}catch(e){next?.stop();throw e}
  if(active!==c){next?.stop();return}
  c.picture?.stop();c.picture=next;c.kind=next?kind:null;
  c.camera.setAttribute('aria-pressed',c.kind==='camera');
  if(c.share)c.share.setAttribute('aria-pressed',c.kind==='screen');
  c.tiles.get(c.room.slot)?.remove();c.tiles.delete(c.room.slot);
  if(next)tile(c,c.room.slot,next);
  else{c.peopleKey=null;draw(c)}
  c.applied=null
 }
 async function connect(c){
  c.pc?.close();grid.replaceChildren();c.tiles.clear();box.classList.remove('pcVideo');c.applied=null;c.previous=new Map();
  // Сервер отдаёт временный пароль только при входе в комнату. При повторном
  // offer сохраняем его в объекте звонка. ICE проверяет UDP и резервные пути.
  c.iceServers??=c.room.iceServers||[];
  c.route='';
  const options={bundlePolicy:'max-bundle',iceServers:c.iceServers};
  try{c.pc=new RTCPeerConnection(options)}
  catch(e){
   // Ошибка разбора резервного адреса в старом WebView не должна отключать прямые звонки.
   if(!c.iceServers.length)throw e;
   c.pc=new RTCPeerConnection({...options,iceServers:[]})
  }
  const pc=c.pc;
  c.relayReady=false;
  pc.addEventListener('icecandidate',e=>{
   if(pc===c.pc&&e.candidate?.type==='relay')c.relayReady=true
  });
  c.lastStats=null;
  c.trace?.watch(pc);
  c.connectAt=Date.now();
  const room=c.room;
  pc.ontrack=e=>{
   if(active!==c||pc!==c.pc)return;
   const slot=Math.floor(Number(e.transceiver.mid)/2);
   if(e.track.kind==='audio')grid.append(media('audio',new MediaStream([e.track])));
   else if(!audioOnly)tile(c,slot,e.track)
  };
  // Одинаковая нумерация дорожек у всех участников исключает пересогласование при входе.
  for(let i=0;i<room.limit;i++){
   const mine=i===room.slot,opt={direction:mine?'sendonly':'recvonly'};
   const a=pc.addTransceiver(mine?c.mic:'audio',opt);
   const v=pc.addTransceiver(mine&&c.picture?c.picture:'video',opt);
   if(mine){c.audio=a.sender;c.video=v.sender}
  }
  c.trace?.log('Offer');
  const offer=await pc.createOffer();
  // Запрашиваем FEC и DTX только для Opus. ICE Lite узнаёт адрес клиента из его проверок.
  offer.sdp=offer.sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1[^\r\n]*)/g,'$1;usedtx=1');
  c.trace?.log('LocalSDP');
  await pc.setLocalDescription(offer);
  if(active!==c)return;
  c.trace?.log('SendOffer');
  const answer=await send(c.s,{action:'offer',id:room.id,offer:offer.sdp});
  if(active!==c)return;
  if(answer.ended){c.trace?.log('Ended');stop(c);return}
  c.trace?.answer(answer.sdp);
  c.trace?.log('RemoteSDP');
  await pc.setRemoteDescription(answer);
  if(active!==c)return;
  if(c.picture&&active===c)tile(c,room.slot,c.picture);
  await adapt(c)
 }
 // Резкое снижение и медленное повышение качества защищают речь при колебаниях полосы.
 async function adapt(c){
  const stats=await c.pc.getStats();if(active!==c)return;
  c.lastStats=stats;
  // При смене сети в статистике могут оставаться несколько номинированных пар.
  const selected=[...stats.values()].find(v=>v.type==='transport'&&v.selectedCandidatePairId)?.selectedCandidatePairId;
  let loss=0,rtt=0,jitter=0,kbps=0;
  for(const v of stats.values()){
   if(v.type==='candidate-pair'&&v.state==='succeeded'&&(selected?v.id===selected:v.nominated)){
    const local=stats.get(v.localCandidateId);
    if(local)c.route=local.candidateType==='relay'?(local.relayProtocol==='tls'||local.url?.startsWith('turns:')?'TURN TLS':'TURN TCP'):'UDP';
    rtt=Math.round((v.currentRoundTripTime||0)*1000);kbps=(v.availableOutgoingBitrate||0)/1000
   }
   if(v.type==='remote-inbound-rtp')loss=Math.max(loss,v.fractionLost||0);
   if(v.type==='inbound-rtp'){
    jitter=Math.max(jitter,Math.round((v.jitter||0)*1000));
    const old=c.previous.get(v.id);c.previous.set(v.id,v);
    if(old){const lost=v.packetsLost-old.packetsLost,total=lost+v.packetsReceived-old.packetsReceived;
     if(total>0)loss=Math.max(loss,lost/total)}
   }
  }
  const desired=loss>.09||jitter>120||rtt>650||kbps&&kbps<80?0:
   loss>.04||rtt>400||jitter>70||kbps&&kbps<200?1:
   loss>.015||rtt>230||kbps&&kbps<400?2:3;
  if(desired<=c.auto){c.auto=desired;c.good=0}else if(++c.good>=5){c.auto++;c.good=0}
  const q=c.quality=Math.min(c.auto,+c.mode.value);
  const state=c.pc.connectionState;
  const live=state==='connected'&&!!c.room.answered;
  c.showTime();box.classList.toggle('pcLive',live);
  info(state!=='connected'?'Соединение…':live?'':'Вызов…');
  el('.pcStats').textContent=(q>=2&&!c.picture&&!c.room.people.some(p=>p.video)?'Голос':['Экономия','Голос','Видео 240p','Видео HD'][q])+(c.route?' · '+c.route:'')+(c.route==='UDP'&&c.iceServers.length?(c.relayReady?' · резерв TURN доступен':c.pc.iceGatheringState==='complete'?' · нет резерва TURN':''):'')+' · RTT '+rtt+' мс · потери '+Math.round(loss*100)+'% · джиттер '+jitter+' мс'+(kbps?' · '+Math.round(kbps)+' Кбит/с':'');
  if(c.applied===q)return;
  for(const sender of [c.audio,c.video]){
   const p=sender.getParameters(),e=p.encodings?.[0];if(!e)continue;
   if(sender===c.audio)e.maxBitrate=[10000,16000,22000,32000][q];
   else{
    e.active=q>=2;e.maxBitrate=q===3?1100000:180000;
    e.maxFramerate=c.kind==='screen'?6:q===3?24:12;
    e.scaleResolutionDownBy=Math.max(1,(c.picture?.getSettings().height||720)/(c.kind==='screen'?900:q===3?720:240))
   }
   await sender.setParameters(p)
  }
  c.applied=q
 }
 async function tick(c){
  if(active!==c)return;
  try{
   const r=await send(c.s,{action:'poll',id:c.room.id,quality:c.quality,muted:!c.mic.enabled,video:!!c.picture&&c.quality>=2,screen:c.kind==='screen'&&c.quality>=2});
   if(active!==c)return;
   if(r.ended){c.trace?.log('Ended');stop(c);return}
   c.last=Date.now();c.room=r;draw(c);
   if(c.pc.connectionState==='connected'){c.connectAt=Date.now();c.retry=0;await adapt(c)}
   else if(Date.now()-c.connectAt>8500){
    if(c.trace){
     try{c.trace.stats(await c.pc.getStats());c.lastStats=null}catch{c.trace.log('NoStats')}
     if(active!==c)return;
    }
    if(++c.retry>3){c.trace?.log('Timeout');await leave(c);failed('Не удалось установить медиасвязь. Проверьте доступность UDP или TURN на сервере.');return}
    c.trace?.log('Retry',c.retry);
    info('Восстанавливаем соединение…');await connect(c)
   }else{
    // Даже при ручном завершении раньше первого повтора нужны счётчики проверок ICE.
    if(c.trace)try{c.lastStats=await c.pc.getStats()}catch{}
    if(active===c&&c.room.answered)info('Соединение…')
   }
  }catch(e){
   if(active!==c)return;
   c.trace?.log('PollError');c.trace?.error(e);
   if(/AUTH|REVOKED|401|403/.test(String(e))||Date.now()-c.last>20000){stop(c);failed('Соединение завершено');return}
   info('Повтор подключения · '+String(e))
  }
  if(active===c)c.timer=setTimeout(()=>tick(c),1500)
 }
 function failed(e){reset();box.hidden=false;fold.hidden=true;title('Звонок PIM');info(String(e));button(controls,'Закрыть',reset)}
 async function begin(s,to,video,r=null){
  if(active||owner!==s)return;
  dismiss();reset();box.hidden=false;title(name(s,r?r.from:to));el('.pcType').textContent=video?'Видеозвонок':'Аудиозвонок';info('Проверяем микрофон…');
  const c=active={s,tiles:new Map(),quality:2,auto:2,good:0,retry:0,last:Date.now()};
  if(mobile)c.trace=lastTrace=callTrace(video,s.endpoint);
  c.trace?.log('Mic');
  action('end','Завершить',()=>leave(c),'pcEnd');
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
   if(active!==c){stream.getTracks().forEach(t=>t.stop());return}
   c.mic=stream.getAudioTracks()[0];
   c.trace?.log('Service');
   await native('start');
   c.trace?.log('Join');
   if(active!==c){if(!active)await native('stop');return}
   c.room=await send(s,r?{action:'join',id:r.id}:{action:'start',to,video});
   if(active!==c){if(c.room.id)await leave(c);return}
   if(c.room.ended){c.trace?.log('Ended');stop(c);return}
   draw(c);
   function clock(){
    if(!c.room.answered)return;
    const t=Math.max(0,Math.floor(Date.now()/1000)-c.room.answered);
    const value=[Math.floor(t/60),t%60].map(n=>String(n).padStart(2,'0')).join(':');
    if(el('.pcTime').textContent!==value)el('.pcTime').textContent=value
   }
   c.showTime=clock;c.clock=setInterval(clock,1000);
   const mute=action('mic','Отключить микрофон',()=>{
    c.mic.enabled=!c.mic.enabled;
    icon(mute,c.mic.enabled?'mic':'muted','Отключить микрофон',c.mic.enabled?'Микрофон':'Без звука');
    mute.setAttribute('aria-pressed',!c.mic.enabled)
   },'','Микрофон');
   mute.setAttribute('aria-pressed','false');
   if(mobile){
    const route=action('speaker','Громкая связь',async()=>{
     await native(c.loud?'normal':'speaker');c.loud=!c.loud;
     route.setAttribute('aria-pressed',c.loud)
    },'','Динамик');
    route.setAttribute('aria-pressed','false')
   }
   c.camera=action('video','Камера',()=>picture(c,'camera'));
   c.camera.setAttribute('aria-pressed','false');
   if(navigator.mediaDevices.getDisplayMedia){
    c.share=action('screen','Экран',()=>picture(c,'screen'));
    c.share.setAttribute('aria-pressed','false')
   }
   c.mode=document.createElement('select');c.mode.setAttribute('aria-label','Качество связи');
   for(const [k,v] of [['Авто',3],['Только голос',1],['Экономия',0]])c.mode.add(new Option(k,v));
   if(audioOnly)c.mode.value='1';
   quality.append(c.mode);more.hidden=false;info('Соединение…');
   if(video)await picture(c,'camera').catch(()=>{c.trace?.log('CameraError');if(active===c)notice('Камера недоступна, продолжим голосом')});
   if(active!==c)return;
   await connect(c);tick(c)
  }catch(e){if(active===c){c.trace?.error(e);void leave(c);failed(e)}}
 }
 // В фоне Android сохраняем только голос. Возврат в приложение не включает камеру сам.
 if(mobile)document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&active?.picture)picture(active,null).catch(()=>stop(active))
 });
 window.addEventListener('pagehide',close);
 return {report:()=>lastTrace?.events.slice()||[],back,update,buttons,close,begin,leave:()=>active&&leave(active),state:()=>active}
}
