// Искусственные данные проверяют интерфейс без ключей VPN и рабочего сервера.
let attempts = [], reads = [], rejectLogin = true, rejectSync = false;
const sample = ' Пример#A+7"\\🦊 ';
let exact = false;
let enabled = false, tested = false;
let release = "v0.8.13", checks = 0, opened = 0;
localStorage.removeItem("updateCheck.1.1.1");
let failAt = "", probes = [];
let stored=false, attached=false, savedFile=false;
window.__TAURI__ = {core:{invoke:async (name,args) => {
  if (name === "version") return "PIM Chat 1.1.1 · test";
  const account={user:"alice",ip:"10.0.0.1",port:8940,internal:true};
  switch(args.action){
    case "latestRelease": checks++; if (!release) throw Error("offline"); return {tag:release};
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
    case "saveChat":savedFile=JSON.parse(args.data.body).seq===1;return {};
  }
  if (args.action === "probe") {
    const stage = args.data.stage;
    if (Object.keys(args.data).sort().join() !== "internal,ip,port,stage")
      throw "Лишние данные в запросе";
    probes.push(stage);
    if (stage === failAt) throw "Тестовый сбой";
    return failAt === "api" ? {status:404,pim:false} : {status:422,pim:true};
  }
  const body = JSON.parse(args.data.body);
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
    users:["alice","bob"], groups:{team:{name:"Группа"}},read:{},cursor:2,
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
    // Курсор устройства уже дальше тех сообщений, к которым только что открыли доступ.
    const demo={cursor:500,user:'alice'},groups={team:{changes:[{id:'one',guest:'alice',until:101}]}};
    const page=async ({after,until})=>({cursor:Math.min(after+100,until),messages:[after+1]});
    check((await previousMessages(demo,{groups},page)).join()==='1,101','история при вступлении');
    check(!(await previousMessages(demo,{groups},page)).length,'история не повторяется');
    await checkUpdates();
    check(checks===1 && $("updateNotice").hidden,"одна тихая проверка");
    check(newerVersion("v0.8.10","0.8.9") && newerVersion("v1.0.0","0.9.9"),"сравнение версий");
    release="v1.1.1";
    await $("loginUpdate").onclick();
    check($("updateMessage").textContent.includes("Обновлений нет"),"текущая версия");
    release="v1.1.2";
    await $("loginUpdate").onclick();
    check(!$("openReleases").hidden && !opened && $("updateMessage").textContent.includes("1.1.2"),"только предложение");
    await $("openReleases").onclick();
    check(opened===1,"переход вручную");
    for (const value of ["v0.9.0-beta",""]) {
      release=value;
      await $("chatUpdate").onclick();
      check($("openReleases").hidden && $("updateMessage").textContent.includes("Не удалось"),"ошибка проверки");
    }
    $("closeUpdate").click();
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
    $("show").click();
    check($("password").type === "text","показ пароля");
    await $("enter").onclick();
    check(exact && !$("spaces").hidden && $("password").type === "password","точность пароля");
    check($("error").textContent.includes("Вход отклонён") && !$("login").hidden,"ошибка входа");
    rejectLogin = false;
    await $("enter").onclick();
    await new Promise(resolve => setTimeout(resolve,0));
    check($("list").children.length === 2,"чаты");
    check(enabled && !$("delivery").hidden,"фоновый опрос после истории");
    await $("deliveryTest").onclick();
    await $("toggleDelivery").onclick();
    check(tested && !enabled,"звук и отключение опроса");
    await $("toggleDelivery").onclick();
    $("list").lastChild.click();
    check(enabled && $("delivery").hidden,"настройки скрыты в чате");
    check($("history").textContent.includes("<i>") && !$("history").querySelector("i"),"текст");
    $("draft").value="ответ";
    $("draft").oninput();
    await $("send").onclick();
    check($("draft").value === "ответ","черновик");
    await $("send").onclick();
    check(attempts.length === 2 && attempts[0] === attempts[1] && !$("draft").value,"повтор");
    await $("history").querySelector("button").onclick();
    check(savedFile,"сохранение файла");
    await $("photo").onclick();
    await $("send").onclick();
    check(attached && $("selectedFile").hidden,"файл без подписи");
    await $("voice").onclick();
    await $("voice").onclick();
    check($("draft").value==="Тест речи" && attempts.length===2,"диктовка в черновик");
    $("back").click();
    $("list").firstChild.click();
    check($("history").textContent.includes("Всем привет") && reads.includes(2),"группа");
    rejectSync = true;
    await new Promise(resolve => setTimeout(resolve,0));
    await sync(session);
    check($("error").textContent.includes("отклонил сеанс") && !$("login").hidden,"отзыв сеанса");
    check(!$("history").textContent && !$("password").value,"выход");
    stored=true;rejectSync=false;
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
