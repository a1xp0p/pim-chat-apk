"use strict";
const $ = id => document.getElementById(id);
const invoke = window.__TAURI__.core.invoke;
const request = (action, data = {}) => invoke("request", {action, data});
let internal = false, session = null, current = null, timer;
const fields = ["ip", "port", "user", "password", "enter"];
for (const id of fields.slice(0, 3)) $(id).value = localStorage.getItem(id) || $(id).value;
const appVersion = invoke("version").then(v => {
  document.title = $("version").textContent = v;
  return v.split(" ")[2];
});

// Сравниваем числа по порядку, чтобы 0.8.10 была новее 0.8.9.
function newerVersion(tag, installed) {
  const parse = v => {
    if (!/^v?\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v)) throw Error("version");
    return v.replace(/^v/,"").split(".").map(Number);
  };
  const next = parse(tag), now = parse(installed);
  for (let i=0; i<3; i++) if (next[i] !== now[i]) return next[i] > now[i];
  return false;
}

let offeredTag = "", installing = false;
function updateNotice(text, available=false) {
  $("updateMessage").textContent = text;
  $("installUpdate").hidden = !available;
  $("closeUpdate").hidden = installing;
  $("openReleases").hidden = !available;
  $("updateNotice").hidden = false;
}

// Автоматическая проверка не мешает входу. При сбое сети повтор возможен через час.
let updating = false, reportResult = false;
async function checkUpdates(manual=false) {
  if (installing) return;
  if (manual) {
    reportResult = true;
    updateNotice("Проверяем обновления…");
  }
  if (updating || (!manual && document.hidden)) return;
  updating = true;
  try {
    const installed = await appVersion;
    const key = "updateCheck." + installed;
    const remaining = Number(localStorage.getItem(key)) - Date.now();
    if (!reportResult && remaining > 0 && remaining <= 86400000) return;
    localStorage.setItem(key,String(Date.now()+3600000));
    const {tag,size} = await request("latestRelease");
    const newer = newerVersion(tag,installed);
    localStorage.setItem(key,String(Date.now()+86400000));
    if (newer) {
      offeredTag = tag;
      const volume = size ? " (" + Math.ceil(size/1048576) + " МБ)" : "";
      updateNotice("Доступна PIM Chat " + tag.replace(/^v/,"") + volume + ". Установлена " + installed + ".",true);
    }
    else if (reportResult) updateNotice("Установлена PIM Chat " + installed + ". Обновлений нет.");
  } catch {
    if (reportResult) updateNotice("Не удалось проверить обновления. Проверьте доступ к GitHub.");
  } finally { updating = reportResult = false; }
}
$("loginUpdate").onclick = () => checkUpdates(true);
$("installUpdate").onclick = async () => {
  if (installing || updating || !offeredTag) return;
  installing = true;
  updateNotice("Загружаем и проверяем APK… Если Android запросит разрешение на установку, включите его для PIM Chat и вернитесь.");
  let message = "Подтвердите обновление в окне Android. Если отменили установку, можно повторить.";
  try {
    await request("installUpdate",{tag:offeredTag});
  } catch (e) {
    const reason = String(e);
    message = reason.includes("permission") ? "Android не разрешил установку из PIM Chat."
      : reason.includes("installer") ? "Не удалось открыть установщик. Оставьте PIM Chat на экране и повторите."
      : "Не удалось загрузить или проверить APK. Проверьте сеть и свободное место.";
  } finally {
    installing = false;
    updateNotice(message,true);
  }
};
$("closeUpdate").onclick = () => { $("updateNotice").hidden = true; };
$("openReleases").onclick = () => request("openReleases").catch(() => updateNotice("Не удалось открыть браузер."));

function error(message = "") {
  $("error").hidden = !message;
  $("error").textContent = String(message);
}
function element(parent, tag, text) {
  const item = document.createElement(tag);
  item.textContent = text;
  parent.append(item);
  return item;
}

// Не оставляем на форме результат проверки другого узла или туннеля.
function clearReport() {
  $("report").replaceChildren();
  $("report").hidden = true;
}
$("ip").oninput = $("port").oninput = clearReport;
let ca = "", fingerprint = "";
function confirmServer(p) {
  return new Promise(resolve => {
    const dlg=element(document.body,"dialog","");
    dlg.id="serverTrust";
    element(dlg,"strong","Доверять серверу "+p.ip+":"+p.port+"?");
    element(dlg,"p",p.ca?"Сверьте SHA-256 с панелью сервера":"Проверка по системным сертификатам");
    if (p.ca) element(dlg,"code",p.fingerprint).style.overflowWrap="anywhere";
    element(dlg,"button","Отмена").onclick=()=>dlg.close();
    element(dlg,"button","Подключить").onclick=()=>dlg.close("accept");
    dlg.onclose=()=>{dlg.remove();resolve(dlg.returnValue==="accept")};
    dlg.showModal();
  });
}
$("serverQr").onclick = async () => {
  lockConnection(true);
  try {
    const p = await request("scanServer");
    if (p.cancelled) return;
    if (!validHost(p.ip) || !Number.isInteger(p.port) || p.port<1 || p.port>65535 || p.port===48884) throw "Неверный адрес PIM";
    if (!await confirmServer(p)) return;
    clearReport(); error();
    ca = p.ca; fingerprint = p.fingerprint;
    $("ip").value=p.ip; $("port").value=p.port;
    $("https").checked = true; $("direct").checked = !internal;
    $("password").value="";
  } catch(e) { error(e); }
  finally { lockConnection(false); }
};
$("resetTrust").onclick = () => {
  ca = fingerprint = ""; clearReport(); connectionView();
};
$("https").onchange = () => {
  if ($("port").value===($("https").checked?"8940":"8941")) $("port").value=$("https").checked?"8941":"8940";
  if (!$("https").checked) $("remember").checked=false;
  clearReport(); connectionView();
};
function connectionView() {
  const secure = $("https").checked;
  $("https").disabled = !!ca || !!session || $("vpn").disabled;
  $("trust").textContent = secure ? ca ? "Центр PIM · SHA-256 " + fingerprint : "Системные сертификаты" : "HTTP без шифрования";
  $("resetTrust").hidden = !ca || !!session;
  $("serverQr").hidden = !!session;
  const direct = $("direct").checked;
  const label = (secure ? "HTTPS" : "HTTP") + " · " + (direct ? "Напрямую" : internal ? "WireGuard" : "VPN телефона");
  $("direct").disabled = !!session || internal || $("vpn").disabled;
  $("directWarning").hidden = !direct || secure;
  $("rememberLabel").textContent = direct ? "Запомнить вход" : "Запомнить вход и WireGuard";
  $("vpn").hidden = !!session || direct;
  $("qr").hidden = !!session || internal || direct;
  $("vpn").textContent = internal ? "Отключить WireGuard" : "Выбрать WireGuard .conf";
  $("hint").textContent = session
    ? label + " · " + session.user + ". Для смены подключения выйдите из аккаунта."
    : direct && secure ? "Укажите имя или IP из сертификата." : direct ? "Укажите локальный IP-адрес сервера." : internal ? "Для входа без VPN сначала отключите WireGuard." : "Или включите VPN на телефоне.";
  $("connectionSummary").textContent = $("ip").value.trim()
    ? $("ip").value.trim() + ":" + $("port").value + " · " + label
    : "Настроить подключение";
}
$("direct").onchange = () => {
  clearReport();
  $("remember").checked = false;
  connectionView();
};
function settings(open) {
  document.querySelector("header").hidden = !open && !!session && !current;
  hidePassword();
  if (open) cancelVoice();
  $("heading").hidden = open;
  $("back").hidden = open || !current;
  $("settingsHeading").hidden = $("settings").hidden = $("closeSettings").hidden = !open;
  updateChatHeader();
  $("workspace").inert = open;
  $("callReport").hidden = !open || !session;
  if(!open)$("callReport").open=false;
  refreshCallReport();
  $("delivery").hidden = !open || !session;
  connectionView();
  if (open) {
    $("settings").scrollTop = 0;
    $("closeSettings").focus();
  } else {
    $(current ? "back" : session ? "preferences" : "gear").focus();
    markRead();
  }
}
$("preferences").firstElementChild.append($("gear").firstElementChild.cloneNode(true));
$("preferences").onclick = $("gear").onclick = $("connectionSummary").onclick = () => settings(true);
$("closeSettings").onclick = () => settings(false);
function lockConnection(busy) {
  for (const id of ["enter","serverQr","resetTrust","vpn","qr","test","forget","exit","retryLogin","user","password"]) $(id).disabled = busy;
  for (const id of ["ip","port","remember"]) $(id).disabled = busy || !!session;
  connectionView();
}
async function tunnel(action) {
  if (session || $("vpn").disabled) return;
  error();
  clearReport();
  lockConnection(true);
  try {
    const result = await request(action);
    if (!result?.cancelled) internal = action !== "disconnect";
  } catch (e) { error(e); }
  finally { lockConnection(false); }
}
$("vpn").onclick = () => tunnel(internal ? "disconnect" : "connect");
$("qr").onclick = () => tunnel("scanWireGuard");

// Пробелы могут быть частью пароля. Показываем предупреждение, но не меняем строку.
$("password").oninput = () => {
  const value = $("password").value;
  $("spaces").hidden = value === value.trim();
};
function hidePassword() {
  $("show").checked = false;
  $("password").type = "password";
}
$("show").onchange = () => { $("password").type = $("show").checked ? "text" : "password"; };

// Отказ при входе и отзыв действующего сеанса требуют разных действий.
// Не добавляем в ошибку тело запроса, пароль и ключ сеанса.
const calls=pimCalls((s,command)=>session===s?post(s,"call",{command}):Promise.reject("AUTH"),mode=>request("callService",{mode}),document.body,true);
// Отправляем только снимок, который пользователь видел в настройках.
let reportSnapshot=[];
function refreshCallReport(){
  reportSnapshot=session ? calls.report() : [];
  $("callPreview").textContent=reportSnapshot.map(([ms,code,n])=>ms+"  "+code+"  "+n).join("\n") || "Пока нет попыток звонка.";
  $("sendCallReport").disabled=!reportSnapshot.length;
  $("callResult").textContent="";
}
$("callReport").ontoggle=()=>{if($("callReport").open)refreshCallReport()};
$("sendCallReport").onclick=async()=>{
  const s=session,events=reportSnapshot;
  if(!s||!events.length)return;
  $("sendCallReport").disabled=true;
  $("callResult").textContent="Отправка…";
  try{
    const reply=await post(s,"calllog",{events});
    if(!reply.received)throw Error();
    if(session===s&&events===reportSnapshot)$("callResult").textContent="Отчёт принят сервером.";
  }catch{
    if(session===s&&events===reportSnapshot){
      $("callResult").textContent="Не удалось отправить. Проверьте соединение и поддержку диагностики на сервере.";
      $("sendCallReport").disabled=false;
    }
  }
};
async function post(s, op, payload = {}) {
  const body = JSON.stringify(op === "login" ? {op, ...payload} : {op, token:s.token, ...payload});
  try {
    const data = {...s.endpoint,body};
    if (op === "sync") data.openChat = current?.id || "";
    if (op === "login") data.remember = s.remember;
    if (op === "sendfile") data.pickedId = payload.pickedId;
    return await request("post", data);
  } catch (e) {
    if (!String(e).includes("PIM_HTTP_401")) throw e;
    if (op === "login") throw "401 · Вход отклонён. Сверьте заглавные и строчные буквы логина с панелью, затем пароль и блокировку учётной записи.";
    throw "401 · Сервер отклонил сеанс после входа. Войдите снова.";
  }
}
function validHost(ip) {
  return typeof ip==="string" && ip.length<=253 && ip.split(".").every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(x)) &&
    (!/^[0-9.]+$/.test(ip) || (ip.split(".").length===4 && ip.split(".").every(x=>+x<=255 && String(+x)===x)));
}
function endpoint() {
  const ip = $("ip").value.trim(), port = Number($("port").value);
  const https = $("https").checked;
  if (!validHost(ip) || !/^\d+$/.test($("port").value.trim()) || port<1 || port>65535 || port===48884)
    throw "Проверьте имя сервера и порт сообщений (кроме 48884)";
  if (!https && (ca || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) || !/^[0-9.]+$/.test(ip)))
    throw "Для HTTP укажите частный IPv4";
  return {ip,port,internal,direct:$("direct").checked,https,ca};
}

// Тест никогда не читает поля учётной записи и останавливается на первом сбое.
$("test").onclick = async () => {
  const report = $("report");
  clearReport();
  hidePassword();
  error();
  lockConnection(true);
  report.hidden = false;
  let step = 0, target, http;
  async function check(name, run) {
    const label = (++step) + ". " + name;
    const row = element(report,"div",label + " …");
    row.scrollIntoView({block:"nearest"});
    try {
      const detail = await run();
      row.textContent = label + " ✓ " + detail;
      row.className = "passed";
    } catch (e) {
      row.textContent = label + " ✕ " + String(e);
      row.className = "failed";
      throw e;
    }
  }
  const probe = stage => request("probe", {...target,stage});
  try {
    await check("Адрес и порт", () => {
      target = endpoint();
      return target.ip + ":" + target.port;
    });
    if (!target.direct) await check("VPN", async () => {
      await probe("vpn");
      return internal ? "Встроенный WireGuard активен" : "VPN доступен приложению";
    });
    await check("Маршрут", async () => {
      await probe("route");
      return target.direct && target.https ? "Сеть доступна" : target.direct ? "Есть маршрут по локальной сети" : "Адрес входит в маршруты VPN";
    });
    await check("TCP", async () => {
      await probe("tcp");
      return "Порт " + target.port + " принял соединение";
    });
    await check(target.https ? "HTTPS / TLS" : "HTTP", async () => {
      http = await probe("http");
      return "Получен ответ на POST /v1";
    });
    await check("API PIM", () => {
      if (!http.pim) throw "HTTP " + http.status + ". Ответ не распознан. Проверьте порт и версию pim-server.";
      return "Ответ соответствует pim-server";
    });
    element(report,"p","Соединение работает. Логин и пароль не проверялись.");
  } catch {
    element(report,"p","Тест остановлен на шаге " + step + ".");
  } finally {
    lockConnection(false);
    report.lastChild.scrollIntoView({block:"nearest"});
  }
};

$("enter").onclick = async () => {
  let target;
  try { target = endpoint(); } catch (e) { settings(true); return error(e); }
  const user = $("user").value.trim();
  if (!user || !$("password").value) return error("Введите логин и пароль");
  if (!/^[\p{L}\p{N}_.-]+$/u.test(user) || new TextEncoder().encode(user).length > 64)
    return error("Проверьте логин. Допустимы буквы, цифры, точка, дефис и подчёркивание, до 64 байт.");
  hidePassword();
  $("password").oninput();
  error();
  clearReport();
  const s = {endpoint:target, user, remember:$("remember").checked};
  lockConnection(true);
  try {
    const result = await post(s, "login", {user, password:$("password").value});
    begin(s,result);
  } catch (e) { error(e); }
  finally { lockConnection(false); }
};

function begin(s,result) {
  if (!result.token) throw "Неверный ответ сервера";
  Object.assign(s,{token:result.token,chats:new Map(),cursor:0});
  $("password").value = "";
  $("spaces").hidden = true;
  // Старый клиент оставлял логин и адрес в localStorage. Теперь хранит только Android.
  for (const id of ["ip","port","user"]) localStorage.removeItem(id);
  session = s;
  settings(false);
  $("delivery").open = false;
  $("deliveryStatus").textContent = "Фоновые уведомления · загрузка…";
  $("login").hidden = true;
  $("forget").hidden = true;
  $("retryLogin").hidden = !s.remember;
  $("exit").hidden = false;
  $("exit").textContent = s.remember ? "Выйти и забыть" : "Выйти";
  $("status").textContent = "Загружаем историю…";
  openChat(null);
  telegramCount();
  sync(s);
}

// После поднятия VPN Android может опубликовать маршрут с задержкой.
// Повторяем только сетевые ошибки, при отказе пароля сразу останавливаемся.
async function autoLogin() {
  error();
  clearReport();
  lockConnection(true);
  try {
    const saved = await request("restore");
    if (!saved?.user) return;
    $("retryLogin").hidden = $("forget").hidden = false;
    for (const id of ["ip","port","user"]) $(id).value = saved[id];
    internal = saved.internal;
    ca = saved.ca || ""; fingerprint=saved.fingerprint || "";
    $("https").checked=!!saved.https;
    $("direct").checked = !!saved.direct;
    $("remember").checked = true;
    $("status").textContent = "Автоматический вход…";
    for (let attempt=0;attempt<5;attempt++) {
      try {
        const reply = await request("resumeLogin");
        const {ip,port,user,internal,direct=false,https=false,ca=""} = reply.account;
        begin({endpoint:{ip,port,internal,direct,https,ca},user,remember:true},reply);
        return;
      } catch(e) {
        if (String(e).includes("PIM_HTTP_401")) throw "Сохранённый вход отклонён. Введите актуальный пароль.";
        if (saved.direct || attempt===4 || !/VPN|маршрут|активной сети/.test(String(e))) throw e;
        await new Promise(resolve=>setTimeout(resolve,750));
      }
    }
  } catch(e) {
    $("retryLogin").hidden = $("forget").hidden = false;
    $("status").textContent = "Автовход не выполнен";
    error(e);
  } finally { lockConnection(false); }
}
$("retryLogin").onclick = autoLogin;

function leave() {
  toggleAttachments(false);
  $("agentChat").close();
  $("agentHistory").replaceChildren();
  $("agentDraft").value = "";
  cancelVoice();
  request("discardChat",{id:""}).catch(()=>{});
  const s = session;
  calls.close();$("callActions").replaceChildren();session = null;
  $("delivery").hidden = true;
  if (s) request("notifications",{mode:"logout"}).catch(()=>{});
  clearTimeout(timer);
  current = null;
  $("status").hidden=false;
  $("tgStatus").hidden=true;
  settings(false);
  lockConnection(false);
  $("forget").hidden = $("retryLogin").hidden;
  $("draft").value = "";
  photoObserver.disconnect();
  $("history").replaceChildren();
  $("list").replaceChildren();
  for (const id of ["directory","back","history","compose","exit"]) $(id).hidden = true;
  $("network").hidden = true;
  selectList("all");
  $("login").hidden = false;
  $("title").textContent = "PIM Chat";
  $("status").textContent = "Вход на сервер";
  error();
  if (s) post(s,"logout").catch(() => {});
}
$("exit").onclick = $("forget").onclick = async () => {
  leave();
  lockConnection(true);
  try {
    await request("forget");
    internal = false;
    $("direct").checked = false;
    ca=fingerprint=""; $("https").checked=true;
    $("retryLogin").hidden = $("forget").hidden = true;
    for (const id of ["ip","port","user"]) localStorage.removeItem(id);
    $("user").value = $("password").value = "";
  } catch(e) { $("forget").hidden = false; error(e); }
  finally { lockConnection(false); }
};
$("back").onclick = () => openChat(null);
window.pimBack = () => {
  if (calls.back()) return true;
  if (!$("attachments").hidden) { toggleAttachments(false); return true; }
  if ($("agentChat").open) { $("agentChat").close(); return true; }
  if ($("serverTrust")) { $("serverTrust").close(); return true; }
  if ($("tgPanel")) { $("tgPanel").close(); return true; }
  if (!$("settings").hidden) { settings(false); return true; }
  if (session && !current && ($("search").value || mode !== "all")) {
    selectList($("search").value ? mode : "all");
    return true;
  }
  if (!current) return false;
  openChat(null);
  return true;
};
// Подтверждение передачи прошлых сообщений всегда отдельным действием.
function membershipDialog(s,c,v){
 const dialog=document.createElement("dialog");
 document.body.append(dialog);dialog.onclose=()=>dialog.remove();
 element(dialog,"p",v?v.from+" предлагает создать группу с "+v.guest+". Будут доступны прошлые сообщения и файлы до № "+v.until:"Новый участник увидит всю историю и файлы. "+(c.group?"":"Для создания группы нужно согласие собеседника."));
 const select=element(dialog,"select","");
 if(v)select.hidden=true;
 else for(const u of s.users)if(u!==s.user&&u!==c.id&&!c.groupInfo?.members.includes(u))element(select,"option",u);
 const error=element(dialog,"p","");
 const id=messageId(),revision=c?.groupInfo?.changes.length,until=c?.last?.seq||0;
 function action(label,accept){
  const b=element(dialog,"button",label);
  b.disabled=!v&&!select.value;
  b.onclick=async()=>{
   if(session!==s)return dialog.close();
   dialog.inert=true;
   try{
    if(v)await post(s,"decide",{id:v.id,accept});
    else if(c.group)await post(s,"member",{id:c.id.slice(1),guest:select.value,revision,change:id,remove:false});
    else await post(s,"invite",{id,guest:select.value,peer:c.id,until});
    dialog.close();sync(s)
   }catch(e){error.textContent=String(e)}finally{dialog.inert=false}
  };
 }
 action(v?"Согласиться":c.group?"Добавить":"Запросить согласие",true);
 if(v)action("Отклонить",false);
 element(dialog,"button","Отмена").onclick=()=>dialog.close();dialog.showModal();
}
$("members").onclick=()=>membershipDialog(session,current);
function openChat(chat) {
  toggleAttachments(false);
  cancelVoice();
  current = chat;
  $("callActions").replaceChildren();
  if(chat && !chat.telegram)calls.buttons($("callActions"),session,chat.id);
  $("title").textContent = chat ? chat.name : "Чаты";
  $("status").hidden=!!chat?.telegram;
  $("tgStatus").hidden=!chat?.telegram;
  $("tgStatus").textContent="Telegram";
  if(chat?.telegram)telegramBadge($("title"));
  $("directory").hidden = !!chat;
  document.querySelector("header").hidden = !chat && $("settings").hidden;
  if (chat) $("search").blur();
  $("back").hidden = $("history").hidden = $("compose").hidden = !chat;
  $("draft").value = chat?.draft || "";
  resizeDraft();
  $("send").disabled = !!chat?.sending;
  updateFile();
  render(true);
  if(chat?.telegram) telegramPoll(chat);
}

let mode = "all";
function selectList(next, keepQuery = false) {
  mode = next;
  const contacts = mode === "contacts";
  $("filters").hidden = $("newChat").hidden = contacts;
  $("search").placeholder = contacts ? "Поиск контактов" : "Поиск по чатам";
  if (!keepQuery) $("search").value = "";
  for (const button of $("filters").children) button.setAttribute("aria-pressed",button.id === mode);
  $(contacts ? "chats" : "contacts").removeAttribute("aria-current");
  $(contacts ? "contacts" : "chats").setAttribute("aria-current","page");
  $("list").scrollTop = 0;
  if (session) render();
}
for (const button of $("filters").children) button.onclick = () => selectList(button.id,true);
$("chats").onclick = () => selectList("all");
$("contacts").onclick = () => selectList("contacts");
$("newChat").onclick = () => { selectList("contacts"); $("search").focus(); };
$("search").oninput = () => { $("list").scrollTop = 0; render(); };
$("search").onkeydown = event => { if (event.key === "Enter") $("search").blur(); };

function chatTime(at) {
  const date = new Date(at*1000), today = new Date();
  if (date.toDateString() === today.toDateString())
    return date.toLocaleTimeString("ru",{hour:"2-digit",minute:"2-digit"});
  today.setDate(today.getDate()-1);
  return date.toDateString() === today.toDateString() ? "Вчера" : date.toLocaleDateString("ru");
}

function initials(name) {
  return name.trim().split(/\s+/).slice(0,2).map(word => [...word][0]).join("").toUpperCase() || "?";
}
function updateChatHeader() {
  const active = !!current && $("settings").hidden;
  document.querySelector("header").classList.toggle("inChat",active);
  $("gear").hidden = !!current || !$("settings").hidden;
  $("chatAvatar").hidden = !active;
  $("members").hidden = !active || !!current.telegram || !session.membership || (current.group && current.groupInfo?.owner !== session.user);
  if (active) $("chatAvatar").textContent = initials(current.name);
}
function render(force = false) {
  const s = session;
  updateChatHeader();
  if (!current) {
    const list = $("list");
    list.replaceChildren();
    const query = $("search").value.trim().toLowerCase();
    const contacts = mode === "contacts";
    if (!query && mode === "all") for(const [id,v] of Object.entries(s.invites||{})){
      const b=element(list,"button",v.from+" приглашает "+v.guest+" с историей · Рассмотреть");
      b.onclick=()=>membershipDialog(s,null,{id,...v});
    }
    const sorted = [...s.chats.values(), ...(s.telegram?.values() || [])].sort((a,b) => contacts ? a.name.localeCompare(b.name,"ru") :
      (b.last?.at || 0) - (a.last?.at || 0) || (b.last?.seq || 0) - (a.last?.seq || 0));
    let total = 0;
    for (const chat of sorted) {
      const n = chat.telegram ? chat.unread : chat.items.filter(m => m.seq > chat.read && m.from !== s.user).length;
      if (n) total++;
      if ((contacts && chat.group) || (mode === "groups" && !chat.group) ||
          (mode === "unread" && !n) || (!chat.name.toLowerCase().includes(query)&&(chat.group||chat.telegram||!chat.id.toLowerCase().includes(query)))) continue;
      const row = element(list,"button","");
      row.className = "contact";
      const avatar = element(row,"i",initials(chat.name));
      avatar.className = chat.group ? "group" : "tone"+(chat.name.length%4);
      avatar.setAttribute("aria-hidden","true");
      const box = element(row,"div","");
      const name=element(box,"strong",chat.name);
      if(chat.telegram)telegramBadge(name);
      const last = chat.last;
      if (!contacts) {
        const prefix = chat.telegram ? (last?.incoming===false ? "Вы: " : "") : last?.from === s.user ? "Вы: " : chat.group && last ? last.from + ": " : "";
        element(box,"small",last ? prefix + (last.text || last.file?.name || last.task?.title || "Файл") : chat.telegram ? "Telegram" : chat.group ? "Группа" : "Начать диалог");
        const meta = element(row,"span","");
        if (last?.at) element(meta,"time",chatTime(last.at));
        if (n) {
          meta.className = "unread";
          element(meta,"b",n);
        }
      }
      row.onclick = () => openChat(chat);
    }
    $("total").hidden = !total;
    $("total").textContent = total;
    if (!list.childElementCount) element(list,"p",!s.ready ? "Загрузка…" : query ? "Ничего не найдено" :
      mode === "unread" ? "Нет непрочитанных чатов" : mode === "groups" ? "Пока нет групп" : "Пока нет собеседников");
    return;
  }
  if(current.telegram){
    if(force)telegramHistory(current,true);
    return;
  }
  const h = $("history");
  const bottom = force || h.scrollHeight - h.scrollTop - h.clientHeight < 60;
  if (force) {
    photoObserver.disconnect();
    h.replaceChildren();
  }
  for (const m of current.items.slice(h.childElementCount)) {
    const bubble = element(h,"article","");
    if (m.from === s.user) bubble.className = "mine";
    else if (current.group) element(bubble,"strong",m.from);
    if (m.task) element(bubble,"strong","Задача · " + m.task.title);
    bubble.append(document.createTextNode(m.text));
    if (m.file) fileActions(s,m,bubble);
    element(bubble,"small",new Date(m.at*1000).toLocaleString("ru",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}));
  }
  if (bottom) h.scrollTop = h.scrollHeight;
  markRead();
}

// Не помечаем новые сообщения прочитанными, пока пользователь смотрит старые.
async function markRead() {
  const c = current, h = $("history"), s = session;
  if (c?.telegram) return telegramRead(c);
  if (!c?.last || c.read >= c.last.seq || c.reading || document.hidden || !$("settings").hidden ||
      h.scrollHeight - h.scrollTop - h.clientHeight > 30) return;
  const seq = c.last.seq;
  c.reading = true;
  try {
    await post(s,"read",{to:c.id,seq});
    c.read = Math.max(c.read,seq);
    if (session === s && !current) render();
  } catch { /* Повторим после следующей синхронизации. */ }
  finally { c.reading = false; }
}
$("history").onscroll = markRead;

// Первый запуск службы только после последней страницы истории.
// При возврате из системных настроек повторно проверяем разрешения.
async function delivery(s,mode) {
  if (!s?.loaded || s !== session || s.configuring) return;
  s.configuring = true;
  try {
    const r = await request("notifications",{mode,token:s.token,cursor:s.cursor});
    if (s !== session) return;
    s.enabled = r.enabled;
    $("deliveryStatus").textContent = !r.allowed ? "Уведомления о сообщениях запрещены" :
      !r.enabled ? "Фоновая доставка выключена" : !r.callBanner || !r.fullScreen ? "Настройте входящие звонки" :
      !r.messageBanner ? "Настройте показ сообщений" : !r.audible ? "Сообщения без звука" :
      !r.battery ? "Доставка включена · настроить батарею" : "Фоновая доставка · со звуком";
    $("toggleDelivery").textContent = r.enabled ? "Отключить" : "Включить";
    $("deliveryBattery").hidden = r.battery;
    $("deliveryScreen").hidden = !!r.fullScreen;
    $("deliveryMic").hidden = r.microphone !== false;
    $("deliveryHints").textContent = [
      r.microphone === false && "Для ответа без разблокировки заранее разрешите микрофон.",
      !r.messageBanner && "В разделе «Сообщения» включите всплывающие уведомления.",
      !r.callBanner && "В разделе «Звонки» включите всплывающие уведомления.",
      !r.fullScreen && "Для показа звонка поверх экрана блокировки разрешите полноэкранные уведомления.",
      r.enabled && !r.restore && "Для автозапуска после перезагрузки нужен сохранённый вход."
    ].filter(Boolean).join(" ");
    $("deliveryTest").disabled = !r.allowed;
  } catch (e) {
    if (s === session) $("deliveryStatus").textContent = String(e);
  } finally { s.configuring = false; }
}
$("toggleDelivery").onclick = () => delivery(session,session?.enabled ? "disable" : "enable");
$("deliverySound").onclick = () => delivery(session,"sound");
$("deliveryCalls").onclick = () => delivery(session,"calls");
$("deliveryMic").onclick = () => delivery(session,"microphone");
$("deliveryScreen").onclick = () => delivery(session,"fullscreen");
$("deliveryTest").onclick = () => delivery(session,"test");
$("deliveryBattery").onclick = () => delivery(session,"battery");

// Догружаем только пропущенный участок. Не сдвигаем основной курсор до
// получения всех страниц, иначе сбой сети оставит пробел в истории.
async function previousMessages(s,r,request){
 const extra=[];
 for(const [id,g] of Object.entries(r.groups)){
  const join=g.changes?.findLast(c=>c.guest===s.user);
  if(!join||join.remove||s.joins?.get(id)===join.id)continue;
  const until=Math.min(join.until,s.cursor);
  let after=0;
  while(after<until){
   const page=await request({op:'history',id,after,until});
   if(page.cursor<=after||page.cursor>until)throw Error('Ошибка страницы истории');
   extra.push(...page.messages);after=page.cursor
  }
 }
 s.joins=new Map(Object.entries(r.groups).map(([id,g])=>[id,g.changes?.findLast(c=>c.guest===s.user)?.id]));
 return extra
}
async function sync(s) {
  if (!s || session !== s || s.busy || document.hidden) return;
  clearTimeout(timer);
  s.busy = true;
  let delay = 3000;
  try {
    const r = await post(s,"sync",{after:s.cursor});
    if (session !== s) return;
    s.callNames = new Map(Object.entries(r.displayNames||{}));
    calls.update(s,r.calls);
    const extra=await previousMessages(s,r,req=>post(s,"history",req));
    if(session!==s)return;
    for(const [id,c] of s.chats)if(c.group&&!r.groups[id.slice(1)]){
      s.chats.delete(id);
      if(current===c)openChat(null);
    }
    s.membership=r.membership;s.users=r.users;s.invites=r.invitations;
    function add(id,name,group) {
      if (!s.chats.has(id)) s.chats.set(id,{id,name,group,items:[],read:0});
      const c = s.chats.get(id);
      // При переименовании сохраняем сообщения и позицию чтения у прежнего логина.
      c.name=name;
      if(current===c)$("title").textContent=name;
      c.read = Math.max(c.read,Number.isInteger(r.read[id]) ? r.read[id] : 0);
    }
    const names=s.callNames;
    for (const id of r.users) if (id !== s.user) add(id,names.get(id)||id,false);
    for (const [id,g] of Object.entries(r.groups)){
      add("@"+id,g.name,true);
      const c=s.chats.get("@"+id);c.groupInfo=g;
      if(extra.length){
        const rows=new Map(c.items.map(m=>[m.seq,m]));
        for(const m of extra)if(m.to===c.id)rows.set(m.seq,m);
        c.items=[...rows.values()].sort((a,b)=>a.seq-b.seq);c.last=c.items.at(-1);
      }
    }
    for (const m of r.messages) {
      const c = s.chats.get(m.to === s.user ? m.from : m.to);
      if (c && (!c.last || c.last.seq < m.seq)) {
        c.items.push(m);
        c.last = m;
      }
    }
    s.cursor = r.cursor;
    s.ready = true;
    if (!r.more && !s.loaded && !document.hidden) {
      s.loaded = true;
      delivery(s,"start");
    }
    // Успешная синхронизация завершает восстановление. Следующий перезапуск
    // сервера снова разрешит одну попытку входа вместо бесконечного цикла.
    s.renewing = false;
    if (r.more) delay = 0;
    $("status").textContent = s.user + (r.more ? " · Загрузка…" : " · В сети");
    $("network").hidden = true;
    render(extra.length>0);
  } catch (e) {
    if (session !== s) return;
    if (String(e).includes("PIM_REVOKED")) {
      await $("exit").onclick();
      error("Сеанс отозван администратором. Войдите заново.");
      return;
    }
    if (String(e).startsWith("401 ·")) {
      calls.close();
      // После перезапуска сервера меняем только собственный ключ, сохраняя черновики.
      if (s.remember && !s.renewing) {
        s.renewing = true;
        try {
          const r = await request("resumeLogin");
          if (session !== s) return;
          if (!r.token || r.account.user!==s.user || r.account.ip!==s.endpoint.ip ||
              r.account.port!==s.endpoint.port || !!r.account.direct!==s.endpoint.direct ||
              !!r.account.https!==s.endpoint.https || (r.account.ca||"")!==s.endpoint.ca || r.account.internal!==s.endpoint.internal) throw "Другой аккаунт";
          s.token = r.token;
          s.loaded = false;
          delay = 0;
          return;
        } catch { if (session!==s) return; }
      }
      leave(); error(e);
    }
    else {
      $("network").hidden = false;
      $("network").textContent = $("status").textContent = "Нет связи · повтор через 3 с";
    }
  } finally {
    s.busy = false;
    if (session === s) timer = setTimeout(() => sync(s),delay);
  }
}
document.onvisibilitychange = () => {
  if (document.hidden) { hidePassword(); cancelVoice(); }
  else { delivery(session,"start"); sync(session); checkUpdates(); }
};

// В памяти интерфейса только имя и одноразовый идентификатор Android.
function updateFile() {
  const file = current?.file;
  $("selectedFile").hidden = !file;
  $("selectedFile").textContent = file ? "× " + file.name : "";
  $("attach").disabled = !!current?.sending || !!speech;
  $("selectedFile").disabled = !!current?.sending;
  if ($("attach").disabled) toggleAttachments(false);
}
function toggleAttachments(open) {
  $("attachments").hidden = !open;
  $("attach").setAttribute("aria-expanded",String(open));
}
$("attach").onclick = () => toggleAttachments($("attachments").hidden);
document.addEventListener("pointerdown",e=>{
  if (!$("attachments").hidden && !e.target.closest("#attachments,#attach")) toggleAttachments(false);
});
async function pickFile(kind) {
  toggleAttachments(false);
  const c=current;
  if (!c || c.sending) return;
  error();
  try {
    const file = await request("pickChat",{image:kind==="photo",video:kind==="video"});
    if (!file.id) return;
    if (current!==c || c.sending) return await request("discardChat",{id:file.id});
    if (c.file) request("discardChat",{id:c.file.id}).catch(()=>{});
    c.file = file;
    c.retry = null;
    updateFile();
  } catch(e) { error(e); }
}
for (const kind of ["file","photo","video"]) $(kind).onclick=()=>pickFile(kind);
$("selectedFile").onclick = ()=>{
  if (!current?.file || current.sending) return;
  request("discardChat",{id:current.file.id}).catch(()=>{});
  current.file = current.retry = null;
  updateFile();
};

// Загружаем только фото рядом с видимой частью переписки.
const photoLoaders = new WeakMap();
const photoObserver = new IntersectionObserver(entries => {
  for (const {target,isIntersecting} of entries) {
    if (!isIntersecting) continue;
    photoObserver.unobserve(target);
    photoLoaders.get(target)?.();
    photoLoaders.delete(target);
  }
}, {root:$("history"),rootMargin:"200px 0px"});

function fileActions(s,m,bubble) {
  const {name,size}=m.file;
  const download=action=>request(action,{
    ...s.endpoint,name,size,
    body:JSON.stringify({op:"chatfile",seq:m.seq,token:s.token})
  });
  const button=element(bubble,"button","");
  function showFileName() {
    button.className="";
    button.textContent="↓ "+name+" · "+Math.ceil(size/1024)+" КБ";
    button.disabled=false;
  }
  button.onclick=async()=>{
    error();
    button.disabled=true;
    try { await download("saveChat"); }
    catch(e) { if (session===s) error(e); }
    finally { button.disabled=false; }
  };
  if (!/\.(jpe?g|png|gif|webp|heic|heif)$/i.test(name)) return showFileName();

  button.className="photo loading";
  button.disabled=true;
  button.textContent="Загрузка фото…";
  const chat=current;
  const active=()=>session===s && current===chat && button.isConnected;
  photoLoaders.set(button,async()=>{
    if (!active()) return;
    let img;
    try {
      const {jpeg}=await download("showChat");
      if (!active()) return;
      img=new Image();
      img.src="data:image/jpeg;base64,"+jpeg;
      img.alt=name;
      await img.decode();
    } catch { img=null; }
    if (!active()) return;
    const h=$("history");
    const bottom=h.scrollHeight-h.scrollTop-h.clientHeight<60;
    if (img) {
      button.className="photo";
      button.replaceChildren(img);
      button.setAttribute("aria-label","Сохранить оригинал "+name);
      button.disabled=false;
    } else showFileName();
    if (bottom) h.scrollTop=h.scrollHeight;
  });
  photoObserver.observe(button);
}

// Результат позднего распознавания не должен попасть в другую переписку.
let speech=null;
function voiceState(text,recording=false) {
  $("voiceStatus").hidden=!text;
  $("voiceStatus").textContent=text;
  $("voice").classList.toggle("recording",recording);
  $("voice").title=recording ? "Остановить диктовку" : text || "Диктовать";
  $("voice").setAttribute("aria-label",$("voice").title);
  $("voice").disabled=!!text && !recording;
  $("attach").disabled=!!text || !!current?.sending;
  toggleAttachments(false);
}
function cancelVoice() {
  if (!speech) return;
  clearInterval(speech.timer);
  if (speech.recording) request("cancelAudio").catch(()=>{});
  speech=null;
  voiceState("");
}
$("voice").onclick=async()=>{
  if (!current) return;
  error();
  if (!speech) {
    const job=speech={chat:current};
    voiceState("Микрофон…");
    try {
      await request("startAudio");
      if (speech!==job || current!==job.chat) return await request("cancelAudio");
      job.recording=true;
      voiceState("Диктовка · 60 с",true);
      const start=Date.now();
      job.timer=setInterval(()=>{
        const seconds=60-Math.floor((Date.now()-start)/1000);
        if (seconds<=0) $("voice").click();
        else $("voiceStatus").textContent="Диктовка · "+seconds+" с";
      },500);
    } catch(e) { if (speech===job) { cancelVoice(); error(e); } }
    return;
  }
  const job=speech;
  if (!job.recording) return;
  job.recording=false;
  clearInterval(job.timer);
  voiceState("Распознаю…");
  try {
    const text=(await request("transcribe")).trim();
    if (speech!==job || current!==job.chat) return;
    if (!text) return error("Речь не распознана. Попробуйте ещё раз.");
    const field=$("draft"),a=field.selectionStart,b=field.selectionEnd;
    const before=a && !/\s/.test(field.value[a-1]) ? " " : "";
    const after=b<field.value.length && !/^[\s.,!?]/.test(field.value[b]) ? " " : "";
    field.setRangeText(before+text+after,a,b,"end");
    field.oninput();
    field.focus();
  } catch(e) { if (speech===job) error(e); }
  finally { if (speech===job) cancelVoice(); }
};
function resizeDraft() {
  const field=$("draft"), h=$("history");
  const bottom=h.scrollHeight-h.scrollTop-h.clientHeight<30;
  field.style.height="auto";
  field.style.height=field.scrollHeight+"px";
  if (bottom) h.scrollTop=h.scrollHeight;
}
$("draft").oninput = () => { current.draft = $("draft").value; resizeDraft(); };
// В старых WebView randomUUID недоступен. Формируем UUID v4 из системных случайных байтов.
function messageId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (b,i) => ([4,6,8,10].includes(i) ? "-" : "") + b.toString(16).padStart(2,"0")).join("");
}
$("send").onclick = async () => {
  const c = current, s = session, text = c.draft || "", file = c.file;
  if (speech || (!text.trim() && !file) || c.sending) return;
  if (c.telegram) return telegramSend(c,text,file);
  if (new TextEncoder().encode(text).length > 32768) return error("Сообщение длиннее 32 КБ");
  // При потере ответа повторяем тот же UUID, сервер устранит дубль.
  if (c.retry?.text !== text) c.retry = {id:messageId(),to:c.id,text,pickedId:file?.id};
  c.sending = $("send").disabled = true;
  updateFile();
  error();
  try {
    await post(s,file?"sendfile":"send",c.retry);
    if (file) request("discardChat",{id:file.id}).catch(()=>{});
    c.file = null;
    c.retry = null;
    if (c.draft === text) c.draft = "";
    if (current === c) { $("draft").value = c.draft || ""; resizeDraft(); }
    sync(s);
  } catch (e) { if (session === s) error(e); }
  finally {
    c.sending = false;
    if (current === c) { $("send").disabled = false; updateFile(); }
  }
};
document.onkeydown = e => {
  if (e.key==="Escape" && !$("attachments").hidden) { toggleAttachments(false); $("attach").focus(); return; }
  if ($("agentChat").open) {
    if (e.key === "Enter" && e.ctrlKey && !e.isComposing) { e.preventDefault(); $("agentSend").click(); }
    return;
  }
  if (!$("settings").hidden) {
    if (e.key === "Escape") settings(false);
    if (e.key === "Enter" && e.target === $("ip")) $("port").focus();
    else if (e.key === "Enter" && e.target === $("port")) settings(false);
    return;
  }
  if (e.key !== "Enter" || e.isComposing) return;
  if (document.querySelector("dialog[open]")) { e.preventDefault();return; }
  if (e.ctrlKey) {
    e.preventDefault();
    if (current) $("send").click();
    else if (!session) $("enter").click();
  } else if (fields.includes(e.target.id) && e.target.tagName === "INPUT") {
    e.preventDefault();
    $(fields[fields.indexOf(e.target.id)+1]).focus();
  }
};
autoLogin();
checkUpdates();
setInterval(() => checkUpdates(),3600000);
