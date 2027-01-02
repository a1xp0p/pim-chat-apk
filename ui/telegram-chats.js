"use strict";

// У Telegram свой каталог. Его адресаты не попадают в PIM sync, звонки и группы.
function telegramBadge(name) {
  const icon = document.createElement("img");
  icon.src = "telegram.svg";
  icon.alt = "Telegram";
  icon.className = "telegramBadge";
  name.prepend(icon);
}

function telegramDirectory(cfg, dialogs) {
  if (!session) return;
  const selected = new Set(cfg.receive);
  const next = new Map();
  for (const d of dialogs) {
    if (!selected.has(d.peer)) continue;
    const old = session.telegram?.get(d.peer);
    const c = old?.owner === cfg.owner ? old : {telegram:true, owner:cfg.owner, peer:d.peer, items:[]};
    c.name = d.name;
    c.group = d.kind !== "Личные";
    c.unread = d.unread || 0;
    c.last = d.top ? {at:d.at, incoming:d.incoming, text:d.preview || "Вложение или событие Telegram"} : null;
    next.set(d.peer,c);
  }
  for (const c of session.telegram?.values() || []) {
    if (next.get(c.peer) !== c && c.file && !c.sending)
      request("discardChat",{id:c.file.id}).catch(()=>{});
  }
  session.telegram = next;
  if (current?.telegram && next.get(current.peer) !== current) openChat(null);
  else if (!current) render();
}

function telegramOpen(peer) {
  const c = session?.telegram?.get(peer);
  if (!c) return false;
  $("tgPanel").close();
  settings(false);
  openChat(c);
  return true;
}

function telegramRequest(c,op,data={}) {
  return request("telegram",{op,peer:c.peer,owner:c.owner,...data});
}

function telegramHistory(c,force=false) {
  const h = $("history");
  const bottom = force || h.scrollHeight-h.scrollTop-h.clientHeight < 60;
  const top = h.scrollTop;
  photoObserver.disconnect();
  h.replaceChildren();
  if (!c.items.length) element(h,"p",c.loaded ? "Пока нет сообщений" : "Загрузка Telegram…");
  for (const m of c.items) {
    const bubble = element(h,"article","");
    if (!m.incoming) bubble.className = "mine";
    else if (c.group && m.sender) element(bubble,"strong",m.sender);
    bubble.append(document.createTextNode(m.body));
    if (m.file) element(bubble,"button","↓ "+m.file.name).onclick = async()=>{
      try { await telegramRequest(c,"download",{remote:m.remote}); }
      catch(e) { if (current===c) error(e); }
    };
    element(bubble,"small",new Date(m.at*1000).toLocaleString("ru",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}));
  }
  h.scrollTop = bottom ? h.scrollHeight : top;
  telegramRead(c);
}

async function telegramRead(c) {
  const h = $("history");
  if (current!==c || c.reading || document.hidden || !$("settings").hidden ||
      document.querySelector("dialog[open]") || h.scrollHeight-h.scrollTop-h.clientHeight>30) return;
  const m = c.items.filter(row=>row.incoming && row.remote).at(-1);
  if (!m?.unread || m.remote===c.readRemote) return;
  c.reading = true;
  try {
    await telegramRequest(c,"read",{remote:m.remote});
    c.readRemote = m.remote;
    c.unread = 0;
    if (session && !current) render();
  } catch { /* Повтор при следующем опросе. */ }
  finally { c.reading=false; }
}

async function telegramPoll(c,force=false) {
  if (current!==c || document.hidden) return;
  if (c.polling) { c.again ||= force; return; }
  c.polling=true;
  try {
    const {rows}=await telegramRequest(c,"poll");
    if (current!==c) return;
    if (!rows) throw Error("Повторите вход в Telegram");
    $("tgStatus").textContent="Telegram";
    const last=rows.at(-1);
    if (last) c.last={at:last.at,incoming:last.incoming,text:last.body};
    if (!c.loaded || JSON.stringify(rows)!==JSON.stringify(c.items)) {
      c.items=rows;
      c.loaded=true;
      telegramHistory(c,force);
    } else telegramRead(c);
  } catch(e) {
    if (current===c) {
      if (!c.loaded) $("history").textContent=String(e);
      else $("tgStatus").textContent="Telegram · нет связи";
    }
  } finally {
    c.polling=false;
    if (c.again) { c.again=false; telegramPoll(c,true); }
  }
}

async function telegramSend(c,body,file) {
  c.sending=$("send").disabled=true;
  updateFile();
  error();
  try {
    const reply=await telegramRequest(c,"send",{body,file:file?.id});
    if (!reply.ids?.length) throw Error("Telegram не подтвердил отправку");
    if (file) request("discardChat",{id:file.id}).catch(()=>{});
    c.file=null;
    if (c.draft===body) c.draft="";
    c.last={at:Math.floor(Date.now()/1000),incoming:false,text:body || file?.name};
    if (current===c) {
      $("draft").value=c.draft || "";
      resizeDraft();
      telegramPoll(c,true);
    } else if (session && !current) render();
  } catch(e) { if (current===c) error(e); }
  finally {
    c.sending=false;
    if (current===c) { $("send").disabled=false; updateFile(); }
  }
}

function refreshTelegramChat() {
  if (current?.telegram && !document.hidden) telegramPoll(current);
}
setInterval(refreshTelegramChat,5000);
document.addEventListener("visibilitychange",refreshTelegramChat);
