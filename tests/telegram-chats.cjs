const {chromium}=require("playwright"),assert=require("node:assert/strict");
const url=file=>require("url").pathToFileURL(process.cwd()+"/"+file).href;
(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true});
 try {
  const p=await browser.newPage({viewport:{width:360,height:720}});
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(4000);
  await p.goto(url("tests/telegram.html"));
  await p.waitForFunction(()=>document.querySelector("#result").textContent!=="WAIT");
  assert.equal(await p.textContent("#result"),"OK");
  await p.addInitScript(()=>{
    window.requests=[];
    let turns=[{id:"old",prompt:"Вопрос",answer:"Ответ",at:1}];
    const rows=[{body:"Привет",remote:"1",incoming:true,unread:true,at:40}];
    window.__TAURI__={core:{invoke:async(op,{action,data}={})=>{
      if(action==="telegram"){
        requests.push(data);
        switch(data.op){
          case "settings":return {owner:"42",receive:["77"]};
          case "dialogs":return {dialogs:[{name:"Анна",peer:"77",top:1,kind:"Личные",at:40,preview:"Привет",incoming:true,unread:1},{name:"Скрытый",peer:"78"}]};
          case "poll":return {rows:structuredClone(rows)};
          case "read":return {};
          case "send":rows.push({body:data.body,remote:"2",at:42,incoming:false});return {ids:["2"]};
        }
      }
      if(action==="post"){
        const body=JSON.parse(data.body);
        requests.push(body);
        if(body.op!=="assistant")throw Error("unexpected post");
        if(body.command.action==="new" && body.command.last==="old"){
          if(!window.allowNew) throw Error("offline");
          turns=[];return {started:true};
        }
        return {rows:turns};
      }
      return new Promise(()=>{});
    }}};
  });
  await p.goto(url("ui/index.html"));
  await p.evaluate(async()=>{
    $("login").hidden=true;
    const chat={id:"77",name:"Анна",items:[],last:{at:5,text:"PIM"}};
    session={user:"Иван",endpoint:{https:true},membership:true,chats:new Map([[chat.id,chat]])};
    openChat(null);await telegramCount();
  });
  assert.equal(await p.locator(".contact").count(),2);
  assert.match(await p.locator(".contact").first().innerText(),/Привет/);
  await p.click("#unread");
  assert.equal(await p.locator(".contact").count(),1);
  await p.click(".contact");
  await p.waitForSelector("#history article");
  assert.equal(await p.locator("#title img").evaluate(i=>i.naturalWidth>0),true);
  assert.equal(await p.locator("#callActions button").count(),0);
  assert.equal(await p.isVisible("#members"),false);
  await p.fill("#draft","Ответ в Telegram");
  await p.click("#send");
  await p.waitForSelector("#history .mine");
  assert.equal(await p.evaluate(()=>requests.find(r=>r.op==="send").peer),"77");
  assert.equal(await p.evaluate(()=>requests.some(r=>r.op==="read"&&r.remote==="1")),true);
  assert.equal(await p.evaluate(()=>requests.some(r=>r.token||r.to)),false);
  await p.click("#back");await p.click("#all");
  await p.click("#pimAgent");await p.waitForSelector("#agentNew:enabled");
  await p.fill("#agentDraft","Следующий вопрос");
  await p.click("#agentNew");
  await p.waitForSelector("#agentStatus:has-text('Не удалось')");
  assert.equal(await p.locator("#agentHistory article").count(),2);
  await p.evaluate(()=>window.allowNew=true);
  await p.click("#agentNew");
  await p.waitForSelector("#agentHistory:empty");
  assert.equal(await p.inputValue("#agentDraft"),"Следующий вопрос");
  await p.click("#agentBack");
  await p.evaluate(()=>telegramDirectory({},[]));
  assert.equal(await p.locator(".contact").count(),1);
  assert.deepEqual(errors,[]);
  console.log("PASS Telegram + PIM");
 }finally{await browser.close()}
})();
