// Отдельный диалог не участвует в списке адресатов и уведомлениях обычных чатов.
(() => {
  const panel=$("agentChat"), log=$("agentHistory"), draft=$("agentDraft"), send=$("agentSend");
  const status=text=>$("agentStatus").textContent=text;
  const api=(s,command)=>post(s,"assistant",{command});
  const active=s=>session===s && panel.open;
  let timer, revision=0, rendered="", known=null, cached=[];
  function bubble(mine,text,at,failed=false) {
    const row=document.createElement("article"), label=document.createElement("strong");
    if(mine) row.className="mine";
    label.textContent=mine?"Вы · "+chatTime(at):failed?"Ошибка":"PIM";
    row.append(label,document.createTextNode(text));
    log.append(row);
  }
  function draw(s,rows) {
    const key=JSON.stringify(rows);
    if(rendered!==key) {
      const follow=!rendered || log.scrollHeight-log.scrollTop-log.clientHeight<80;
      rendered=key;
      log.replaceChildren();
      for(const row of rows) {
        bubble(true,row.prompt,row.at);
        if(row.answer) bubble(false,row.answer,null,row.failed);
        if(row.id===s.agentRetry?.id) {
          if(draft.value.trim()===row.prompt) draft.value="";
          s.agentRetry=null;
        }
      }
      if(follow) log.scrollTop=log.scrollHeight;
    }
    const last=rows.at(-1), waiting=last && !last.answer;
    send.disabled=!!waiting || !!s.agentSending;
    status(waiting ? last.running?"Desktop готовит ответ…":"В очереди. Запустите Desktop и включите мобильный ИИ в настройках сервера."
      : s.agentRetry?"Отправка не подтверждена. Повторите отправку."
      : rows.length?"Диалог хранится на сервере · до 24 запросов":"Спросите о задачах, календаре или данных. Диалог сохраняется на сервере. В Desktop включите мобильный ИИ в настройках сервера.");
  }
  async function refresh(s) {
    clearTimeout(timer);
    const version=++revision;
    try {
      if(!document.hidden) {
        const result=await api(s,{action:"list",known});
        if(active(s) && version===revision) {
          if(result.rows) { cached=result.rows; known=result.version||null; }
          draw(s,cached);
        }
      }
    } catch {
      if(active(s) && version===revision) status("Диалог недоступен. Проверьте связь и версию PIM Server.");
    } finally {
      if(active(s) && version===revision) timer=setTimeout(()=>refresh(s),4000);
    }
  }
  $("pimAgent").onclick=()=>{
    if(!session) return;
    known=null; cached=[]; rendered=""; log.replaceChildren();
    panel.showModal();
    send.disabled=true;
    if(!session.endpoint.https) return status("Для диалога PIM подключитесь к серверу по HTTPS.");
    status("Получаем историю…");
    refresh(session);
  };
  $("agentBack").onclick=()=>panel.close();
  panel.addEventListener("close",()=>{
    if(panel.open)return;
    ++revision; clearTimeout(timer); known=null; cached=[]; rendered=""; log.replaceChildren();
  });
  send.onclick=async()=>{
    const s=session, prompt=draft.value.trim();
    if(!s || !prompt || send.disabled || !s.endpoint.https) return;
    // Повтор после обрыва связи сохраняет UUID до подтверждения сервера.
    if(s.agentRetry?.prompt!==prompt) s.agentRetry={action:"send",id:messageId(),prompt};
    ++revision; clearTimeout(timer);
    send.disabled=s.agentSending=true;
    status("Отправляем…");
    try {
      await api(s,s.agentRetry);
      if(session!==s)return;
      s.agentRetry=null;
      if(draft.value.trim()===prompt) draft.value="";
      rendered="";
    } catch {
      if(active(s)) status("Проверяем доставку…");
    } finally {
      s.agentSending=false;
      if(active(s)) refresh(s);
    }
  };
})();
