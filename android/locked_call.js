"use strict";
// Изолированная страница без Tauri, данных входа и доступа к чатам.
const pending = new Map();
let serial = 0;
function complete(n, result) {
  const request = pending.get(n);
  if (!request) return;
  pending.delete(n);
  if (result) request.resolve(result);
  else request.reject(Error("Нет связи"));
}
function signal(_, command) {
  // При закрытии окна Android сам отправляет leave после завершения join.
  if (command.action === "leave") return Promise.resolve({});
  return new Promise((resolve,reject) => {
    pending.set(++serial,{resolve,reject});
    Locked.signal(serial,JSON.stringify(command));
  });
}
const phone = pimCalls(signal, async mode => {
  if (mode === "stop") Locked.ended();
},document.body,false,true);
function mute(value) {
  const mic = phone.state()?.mic;
  if (mic) mic.enabled = !value;
}
const session = {};
phone.update(session,[]);
phone.begin(session,null,false,{from:"PIM",id:"current"});
let connected = false;
setInterval(() => {
  const live = phone.state()?.pc?.connectionState === "connected";
  if (connected !== live) Locked.connected(connected = live);
},500);
