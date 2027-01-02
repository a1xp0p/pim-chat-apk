const {chromium}=require("playwright"),assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true});
 try {
  const p=await browser.newPage({viewport:{width:374,height:650}});
  p.setDefaultTimeout(3000);
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  await p.addInitScript(()=>{
   window.picks=[];
   window.__TAURI__={core:{invoke:async(op,{action,data}={})=>{
    if(action==="pickChat"){picks.push(data);return {id:"test",name:"Видео.mp4"}}
    if(action==="post"){window.sent=JSON.parse(data.body);return {}}
    if(action==="startAudio"||action==="discardChat"||action==="cancelAudio")return {};
    if(action==="transcribe")return "Привет";
    return new Promise(()=>{});
   }}};
  });
  await p.goto(require("url").pathToFileURL(process.cwd()+"/ui/index.html").href);
  await p.evaluate(()=>{
   $("login").hidden=true;
   session={user:"Анна",users:["Анна","Илья","Алексей"],membership:true,chats:new Map(),busy:true};
   calls.update(session,[]); $("status").textContent="Анна · В сети";
   openChat({id:"@demo",name:"Проект",group:true,groupInfo:{owner:"Анна",members:["Анна","Илья"],changes:[]},
    items:["Как прошла встреча?","Согласовали макет","Покажешь финальный вариант?","Да, сейчас пришлю"].map((text,j)=>({from:j%2?"Анна":"Илья",text,at:1798899000+j*60}))});
  });
  assert.equal(await p.isVisible("#gear"),false);
  assert.equal(await p.locator("#callActions button").count(),2);
  await p.click("#members");await p.click("dialog[open] button:has-text('Отмена')");
  await p.click("#attach");
  if(process.env.CHAT_PREVIEW)await p.screenshot({path:"build/compose.png"});
  assert.equal(await p.evaluate(()=>pimBack()),true);
  assert.equal(await p.isVisible("#attachments"),false);
  await p.setViewportSize({width:320,height:480});
  await p.click("#attach");await p.click("#history",{position:{x:4,y:10}});
  assert.equal(await p.isVisible("#attachments"),false);
  for(const kind of ["file","photo","video"]){
   await p.click("#attach");await p.click("#"+kind);
   assert.deepEqual(await p.evaluate(()=>picks.at(-1)),{image:kind==="photo",video:kind==="video"});
   if(kind!=="video")await p.click("#selectedFile");
  }
  await p.click("#voice");await p.waitForSelector("#voice.recording");await p.click("#voice");
  assert.equal(await p.inputValue("#draft"),"Привет");
  await p.click("#send");
  assert.equal(await p.evaluate(()=>sent.pickedId),"test");
  assert.equal(await p.evaluate(()=>sent.text),"Привет");
  assert.equal(await p.isVisible("#selectedFile"),false);
  await p.fill("#draft","1\n2\n3");
  assert.ok((await p.locator("#draft").boundingBox()).height>80);
  await p.evaluate(()=>{current.groupInfo.owner="Илья";render()});
  assert.equal(await p.isVisible("#members"),false);
  await p.click("#back");await p.click("#preferences");
  assert.equal(await p.isVisible("#settings"),true);
  assert.deepEqual(errors,[]);
  console.log("PASS composer");
 }finally{await browser.close()}
})()
