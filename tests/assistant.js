// Запуск в копии ui/index.html перед app.js, без подключения к сети.
const turns=[];
window.__TAURI__={core:{invoke:async(name,args)=>{
 if(name==="version")return "PIM Chat test";
 if(name==="ai_load")return {models:[{id:"local",name:"Тест",model:"ИИ"}]};
 if(name==="ai_mobile"){
  if(args.job.prompt!=="Вопрос"||args.model!=="local")throw Error("model");
  return "<b>Ответ</b>"
 }
 if(args.action!=="post")return {};
 const {command,token}=JSON.parse(args.data.body);
 if(token!=="token")throw Error("auth");
 if(command.action==="list")return {rows:structuredClone(turns)};
 if(command.action==="send"){
  turns.push({...command,at:1});
  throw Error("Потерян ответ")
 }
}}};
const ready=true,profileBusy=false,cats=[{id:"category"}],testingMode=false,assistant={mobileBusy:()=>false};
function date(){return "2027-01-01"}
window.addEventListener("load",async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)};
 const pause=()=>new Promise(r=>setTimeout(r,20));
 try{
  session={endpoint:{https:true},token:"token"};
  check($("pimAgent").nextElementSibling===$("chats"),"position");
  $("pimAgent").click();await pause();
  $("agentDraft").value="Вопрос";$("agentSend").click();await pause();
  check(turns.length===1 && !$("agentDraft").value && $("agentSend").disabled,"send");
  if(typeof mobileAssistant==="function"){
   const s={online:true,address:"https://example.invalid",user:"alice",accounts:{alice:"owner"}};
   let attempts=0,calls=0,firstTicket;
   const worker=mobileAssistant(async({command:c})=>{
    if(c.action==="take"){
     calls++;
     if(!firstTicket){firstTicket=c.ticket;throw Error("lost claim")}
     check(c.ticket===firstTicket,"ticket");
     return turns[0]
    }
    if(++attempts===1)throw Error("offline");
    turns[0].answer=c.answer
   },()=>s);
   const host=document.createElement("div");document.body.append(host);
   await worker.settings(s,host);
   host.querySelector("button").click();await pause();
   await worker.poll(s);
   await worker.poll(s);
   check(calls===2&&attempts===2,"retry");
  }else turns[0].answer="<b>Ответ</b>";
  window.pimBack();await pause();$("pimAgent").click();await pause();
  check($("agentHistory").textContent.includes("<b>Ответ</b>")&&!$("agentHistory").querySelector("b"),"text");
  check(!$("agentSend").disabled,"ready");
  leave();check(!$("agentHistory").textContent&&!$("agentChat").open,"logout");
  document.title="PASS"
 }catch(e){document.title="FAIL "+e}
});
