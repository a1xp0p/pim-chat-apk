// Included in the simulator bundle only.
const reportSmoke = result => window.webkit.messageHandlers.pim.postMessage({action:"smoke",data:{result}});
window.addEventListener("error", event=>reportSmoke(event.message));
window.addEventListener("load",async()=>{
  try {
    const wait = async predicate => {
      for(let i=0;i<100;i++){
        if(predicate())return;
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      throw Error(String(predicate)+" "+$("error").textContent);
    };
    await wait(()=>!$("enter").disabled && $("version").textContent.includes("iOS"));
    $("gear").click();
    $("ip").value="example.invalid";
    $("closeSettings").click();
    $("user").value="alice";
    $("password").value="demo";
    $("remember").checked=false;
    $("enter").click();
    await wait(()=>session?.ready && session.chats.size===2);
    $("pimAgent").click();
    await wait(()=>$("agentChat").open && !$("agentSend").disabled);
    $("agentBack").click();
    $("preferences").click();
    $("exit").click();
    await wait(()=>!session && !$("enter").disabled);
    await reportSmoke("PASS");
  } catch(e){await reportSmoke(String(e))}
});
