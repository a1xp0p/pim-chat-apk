const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:360,height:740}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(3000);
  await p.addInitScript(()=>{
   window.sent=[];
   window.__TAURI__={core:{invoke:async(op,args)=>{
    if(op==='version')return 'PIM Chat 2.0.16';
    if(args?.action==='post'){
     const body=JSON.parse(args.data.body);
     if(body.op==='calllog'){sent.push(body);if(sent.length===1)throw Error('offline');return {received:true}}
    }
    return {}
   }}};
  });
  await p.goto(require('url').pathToFileURL(process.cwd()+'/ui/index.html').href);
  await p.evaluate(async()=>{
   navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('secret-address','NotAllowedError')};
   session={token:'dummy',user:'alice',endpoint:{direct:true}};
   const room={id:1,slot:null,from:'bob',to:'alice',people:[{name:'bob',slot:0}],limit:2};
   calls.update(session,[room]);
   await calls.begin(session,null,false,room);
   calls.back();settings(true)
  });
  await p.click('#callReport summary');
  const preview=await p.innerText('#callPreview');
  assert.match(preview,/Mic.*\n.*Denied/);assert.doesNotMatch(preview,/bob|secret|dummy/);
  assert.equal(await p.evaluate(()=>sent.length),0);
  await p.click('#sendCallReport');
  await p.waitForFunction(()=>document.querySelector('#callResult').textContent.includes('Не удалось'));
  await p.click('#sendCallReport');
  await p.waitForFunction(()=>document.querySelector('#callResult').textContent.includes('принят'));
  assert.equal(await p.evaluate(()=>JSON.stringify(sent[1].events)===JSON.stringify(calls.report())),true);
  assert.equal(await p.evaluate(()=>{leave();return calls.report().length}),0);
  assert.deepEqual(errors,[]);console.log('PASS call report')
 }finally{await browser.close()}
})();
