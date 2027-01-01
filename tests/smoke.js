// Искусственные данные проверяют интерфейс без ключей VPN и рабочего сервера.
let attempts = [], reads = [], rejectLogin = true, rejectSync = false;
const sample = ' Пример#A+7"\\🦊 ';
let exact = false;
let enabled = false, tested = false;
let release = "v0.8.13", checks = 0, opened = 0;
let installs = [], installError = "";
let cancelScan = true;
localStorage.removeItem("updateCheck.1.1.2");
let failAt = "", probes = [], savedDirect = false, directOps = [];
let stored=false, attached=false, savedFile=false;
window.__TAURI__ = {core:{invoke:async (name,args) => {
  if (name === "version") return "PIM Chat 1.1.2 · test";
  const account={user:"alice",ip:"10.0.0.1",port:8940,internal:true};
  if (savedDirect) Object.assign(account,{internal:false,direct:true});
  switch(args.action){
    case "scanServer": return {ip:"pim.example.org",port:8941,ca:"demo",fingerprint:"demo"};
    case "scanWireGuard": return {cancelled:cancelScan};
    case "disconnect": return {};
    case "latestRelease": checks++; if (!release) throw Error("offline"); return {tag:release,size:58902716};
    case "installUpdate":
      installs.push(args.data.tag);
      if (installError) throw installError;
      return {};
    case "openReleases": opened++; return {};
    case "notifications": {
      const {mode,token,cursor} = args.data;
      if (mode === "start") enabled = token === "test" && cursor === 2;
      if (mode === "disable" || mode === "logout") enabled = false;
      if (mode === "enable") enabled = true;
      if (mode === "test") tested = true;
      return {enabled,allowed:true,audible:true,battery:false};
    }
    case "restore": return stored?account:{};
    case "resumeLogin": if (!stored) throw "Нет сохранённого входа"; return {account,token:"test"};
    case "forget": stored=false;return {};
    case "discardChat":case "startAudio":case "cancelAudio":return {};
    case "transcribe":return "Тест речи";
    case "pickChat":return {id:"local",name:"Пример.png"};
    case "showChat":return {jpeg:document.createElement("canvas").toDataURL("image/jpeg").split(",")[1]};
    case "saveChat":savedFile=JSON.parse(args.data.body).seq===1;return {};
  }
  if (args.action === "probe") {
    const stage = args.data.stage;
    if (Object.keys(args.data).sort().join() !== "ca,direct,https,internal,ip,port,stage")
      throw "Лишние данные в запросе";
    probes.push(stage);
    if (stage === failAt) throw "Тестовый сбой";
    return failAt === "api" ? {status:404,pim:false} : {status:422,pim:true};
  }
  const body = JSON.parse(args.data.body);
  if (args.data.direct && !args.data.internal) directOps.push(body.op);
  if (body.op === "login") {
    exact = body.password === sample && body.user === "alice" && !("token" in body);
    if (rejectLogin) throw "PIM_HTTP_401";
    return {token:"test"};
  }
  if (body.op === "sync" && (rejectSync || body.token !== "test")) throw "PIM_HTTP_401";
  if (body.op === "send") {
    attempts.push(body.id);
    if (attempts.length === 1) throw "Потерян ответ";
  }
  if (body.op === "read") reads.push(body.seq);
  if (body.op === "sendfile") {
    attached=args.data.pickedId==="local" && body.text==="" && body.to==="bob";
    return {};
  }
  if (body.op === "sync") return {
    users:["alice","bob"], displayNames:{bob:"Борис Орлов"}, groups:{team:{name:"Группа"}},read:{},cursor:2,
    messages:body.after ? [] : [
      {from:"bob",to:"alice",at:1,seq:1,text:"<i>Привет</i>",file:{name:"Пример.png",size:9}},
      {from:"bob",to:"@team",at:2,seq:2,text:"Всем привет"}
    ]
  };
  return {};
}}};
window.addEventListener("load",async () => {
  const check = (v,msg) => { if (!v) throw Error(msg); };
  try {
    // Входящий вызов проверяем без звука, микрофона и подключения к серверу.
    const audioContext=window.AudioContext, host=document.createElement("div");
    const commands=[], phone=pimCalls(async (_,cmd)=>commands.push(cmd),undefined,host,true);
    try {
      window.AudioContext=undefined;
      const account={user:"alice",callNames:new Map([["bob","Борис Орлов"]])};
      phone.update(account,[{id:7,from:"bob",to:"alice",slot:null,limit:2,people:[],video:true}]);
      check(host.querySelector(".pcIncoming strong").textContent==="Борис Орлов","имя звонящего");
      check(host.querySelectorAll(".pcYes").length===2,"ответ с видео или голосом");
      check(phone.back() && host.querySelector(".pcMini"),"сворачивание вызова");
      host.querySelector(".pcFold").click();
      check(!host.querySelector(".pcMini"),"возврат к вызову");
      host.querySelector(".pcEnd").click();
      check(commands[0]?.action==="decline" && host.firstChild.hidden,"отклонение вызова");
    } finally {
      window.AudioContext=audioContext;
      phone.close();
    }
    // Курсор устройства уже дальше тех сообщений, к которым только что открыли доступ.
    const demo={cursor:500,user:'alice'},groups={team:{changes:[{id:'one',guest:'alice',until:101}]}};
    const page=async ({after,until})=>({cursor:Math.min(after+100,until),messages:[after+1]});
    check((await previousMessages(demo,{groups},page)).join()==='1,101','история при вступлении');
    check(!(await previousMessages(demo,{groups},page)).length,'история не повторяется');
    await checkUpdates();
    check(checks===1 && $("updateNotice").hidden,"одна тихая проверка");
    check(newerVersion("v0.8.10","0.8.9") && newerVersion("v1.0.0","0.9.9"),"сравнение версий");
    release="v1.1.2";
    await $("loginUpdate").onclick();
    check($("updateMessage").textContent.includes("Обновлений нет"),"текущая версия");
    release="v1.1.3";
    localStorage.setItem("updateCheck.1.1.2",String(Date.now()-1));
    await checkUpdates();
    check(!$("openReleases").hidden && !opened && $("updateMessage").textContent.includes("1.1.3"),"только предложение");
    check(!$("installUpdate").hidden && !installs.length && $("updateMessage").textContent.includes("57 МБ"),"размер APK");
    for (installError of ["permission","download","installer",""]) {
      const before = installs.length;
      const pending = $("installUpdate").onclick();
      check($("installUpdate").hidden,"кнопка скрыта при загрузке");
      await Promise.all([pending,$("installUpdate").onclick(),checkUpdates(true)]);
      check(installs.length===before+1 && installs[before]===release,"один запрос выбранной версии");
      check(!$("installUpdate").hidden && $("updateMessage").textContent.includes(
        ({permission:"не разрешил",download:"проверить APK",installer:"открыть установщик"})[installError] || "Подтвердите"),"результат установки");
    }
    await $("openReleases").onclick();
    check(opened===1,"переход вручную");
    for (const value of ["v0.9.0-beta",""]) {
      release=value;
      await $("loginUpdate").onclick();
      check($("openReleases").hidden && $("updateMessage").textContent.includes("Не удалось"),"ошибка проверки");
    }
    const tries = checks;
    await checkUpdates();
    const retry = Number(localStorage.getItem("updateCheck.1.1.2")) - Date.now();
    check(checks===tries && retry>3500000 && retry<=3600000,"пауза после ошибки сети");
    $("closeUpdate").click();
    $("gear").click();
    check(!$("settings").hidden && $("ip").parentNode.textContent==="Сервер","адрес в настройках");
    await $("qr").onclick();
    check(!internal && !$("qr").hidden,"отмена QR");
    cancelScan=false;
    await $("qr").onclick();
    check(internal && $("qr").hidden && $("vpn").textContent.includes("Отключить"),"импорт QR");
    await $("vpn").onclick();
    check(!internal && !$("qr").hidden,"отключение WireGuard");
    const qrPromise=$("serverQr").onclick();
    await new Promise(resolve=>setTimeout(resolve,0));
    $("serverTrust").lastChild.click();await qrPromise;
    check(endpoint().https && endpoint().ca==="demo" && endpoint().ip==="pim.example.org" && $("https").disabled,"профиль HTTPS");
    $("resetTrust").click();
    $("direct").click();
    $("https").click();
    let rejected=false;try{endpoint()}catch{rejected=true}
    check(rejected,"домен без TLS запрещён");
    $("https").click();$("remember").checked=true;
    $("ip").value="10.0.0.1";
    $("port").value="8940";
    $("user").value="";
    $("password").value="";
    await $("test").onclick();
    check($("report").querySelectorAll(".passed").length === 6,"проверка без авторизации");
    check(probes.join() === "vpn,route,tcp,http","порядок проверок");
    $("user").value="alice";
    $("password").value=sample;
    for (const [index,stage] of ["vpn","route","tcp","http","api"].entries()) {
      probes = [];
      failAt = stage;
      await $("test").onclick();
      check(probes.length === Math.min(index+1,4),"остановка на " + stage);
      check($("report").querySelector(".failed")?.textContent.startsWith((index+2)+"."),stage);
      check(!$("enter").disabled && !$("test").disabled && !$("report").textContent.includes(sample),"разблокировка");
    }
    probes = [];
    $("port").value="48884";
    await $("test").onclick();
    check(!probes.length && $("report").querySelector(".failed"),"запрет порта панели");
    $("port").value="8940";
    $("port").oninput();
    check($("report").hidden,"сброс диагностики");
    $("closeSettings").click();
    $("show").click();
    check($("password").type === "text","показ пароля");
    await $("enter").onclick();
    check(exact && !$("spaces").hidden && $("password").type === "password","точность пароля");
    check($("error").textContent.includes("Вход отклонён") && !$("login").hidden,"ошибка входа");
    rejectLogin = false;
    await $("enter").onclick();
    await new Promise(resolve => setTimeout(resolve,0));
    check($("list").children.length === 2,"чаты");
    check(document.querySelector("header").hidden && !$("directory").hidden && $("total").textContent==="2","главный экран");
    $("search").value="БОБ";
    $("search").oninput();
    check(!$("list").querySelector("button"),"пустой поиск");
    $("search").value="ГРУ";
    $("search").oninput();
    $("groups").click();
    check($("list").children.length===1 && $("list").textContent.includes("Группа") && $("search").value==="ГРУ","поиск с фильтром");
    $("newChat").click();
    check($("list").children.length===1 && $("list").textContent.includes("Борис Орлов") && $("filters").hidden,"контакты");
    for(const text of ["ОРЛОВ","bob"]){
      $("search").value=text;
      $("search").oninput();
      check($("list").textContent.includes("Борис Орлов"),"поиск по имени и логину");
    }
    $("search").value="";
    $("search").oninput();
    check(pimBack() && !$("filters").hidden,"возврат к чатам");
    $("preferences").click();
    check($("ip").disabled && $("qr").hidden && $("workspace").inert,"активный туннель защищён");
    check(enabled && !$("delivery").hidden,"фоновый опрос после истории");
    await $("deliveryTest").onclick();
    await $("toggleDelivery").onclick();
    check(tested && !enabled,"звук и отключение опроса");
    await $("toggleDelivery").onclick();
    $("closeSettings").click();
    check($("settings").hidden && !$("list").hidden && session,"возврат в список");
    $("list").lastChild.click();
    check(enabled && $("delivery").hidden,"настройки скрыты в чате");
    check($("history").textContent.includes("<i>") && !$("history").querySelector("i"),"текст");
    $("draft").value="ответ";
    $("draft").oninput();
    const activeChat=current, activeSession=session;
    $("gear").click();
    check(window.pimBack() && $("settings").hidden && current===activeChat && session===activeSession &&
      $("draft").value==="ответ" && !$("back").hidden && !$("workspace").inert,"назад к черновику");
    await $("send").onclick();
    check($("draft").value === "ответ","черновик");
    await $("send").onclick();
    check(attempts.length === 2 && attempts[0] === attempts[1] && !$("draft").value,"повтор");
    for (let i=0;i<50 && !$("history").querySelector("img");i++)
      await new Promise(resolve=>setTimeout(resolve,20));
    const photo=$("history").querySelector("button.photo img");
    check(photo?.naturalWidth && !$("history").textContent.includes("Пример.png"),"фото сразу в переписке");
    await photo.parentElement.onclick();
    check(savedFile,"сохранение файла");
    await $("photo").onclick();
    await $("send").onclick();
    check(attached && $("selectedFile").hidden,"файл без подписи");
    await $("voice").onclick();
    await $("voice").onclick();
    check($("draft").value==="Тест речи" && attempts.length===2,"диктовка в черновик");
    $("back").click();
    $("unread").click();
    check($("list").children.length===1 && $("list").textContent.includes("Группа"),"непрочитанные");
    $("all").click();
    $("list").firstChild.click();
    check($("history").textContent.includes("Всем привет") && reads.includes(2),"группа");
    rejectSync = true;
    await new Promise(resolve => setTimeout(resolve,0));
    await sync(session);
    check($("error").textContent.includes("отклонил сеанс") && !$("login").hidden,"отзыв сеанса");
    check(!$("history").textContent && !$("password").value,"выход");
    rejectSync=false;
    $("https").click();
    $("direct").click();
    check(!$("remember").checked && !$("directWarning").hidden && $("vpn").hidden && $("qr").hidden,"выбор локальной сети");
    probes=[];failAt="";
    await $("test").onclick();
    check(probes.join()==="route,tcp,http" && $("report").querySelectorAll(".passed").length===5,"тест без VPN");
    $("password").value=sample;
    await $("enter").onclick();
    await new Promise(resolve=>setTimeout(resolve,0));
    check(session?.endpoint.direct && $("direct").disabled && directOps.join()==="login,sync","вход и обмен без VPN");
    await $("exit").onclick();
    stored=true;savedDirect=true;
    await autoLogin();
    await new Promise(resolve=>setTimeout(resolve,0));
    check(session?.endpoint.direct && $("direct").checked && !internal,"автовход без VPN");
    await $("exit").onclick();
    stored=true;savedDirect=false;
    await autoLogin();
    await new Promise(resolve=>setTimeout(resolve,0));
    check(session?.user==="alice" && internal && !$("password").value,"автовход");
    // Два перезапуска подряд должны обновлять ключ независимо друг от друга.
    for (let i=0;i<2;i++) {
      rejectSync=true;
      await sync(session);
      rejectSync=false;
      await sync(session);
      check(session?.ready && !session.renewing,"обновление ключа сеанса");
    }
    await $("exit").onclick();
    check(!stored && !session && !internal,"удаление данных");
    document.title = "PASS";
  } catch (e) { document.title = "FAIL " + e; }
});
