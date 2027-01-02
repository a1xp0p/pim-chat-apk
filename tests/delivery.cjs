const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
  const p=await browser.newPage({viewport:{width:360,height:740}});
  await p.addInitScript(()=>{
   window.modes=[];
   window.deliveryFixture={enabled:true,allowed:true,audible:true,battery:true,messageBanner:true,
    callBanner:false,fullScreen:false,restore:false,microphone:false};
   window.__TAURI__={core:{invoke:async(op,args)=>{
    if(args?.action==='notifications'){modes.push(args.data.mode);return deliveryFixture}
    return new Promise(()=>{});
   }}};
  });
  await p.goto(require('url').pathToFileURL(process.cwd()+'/ui/index.html').href);
  await p.evaluate(async()=>{
   session={loaded:true};
   await delivery(session,'start');
  });
  assert.equal(await p.locator('#deliveryScreen').evaluate(b=>b.hidden),false);
  assert.match(await p.locator('#deliveryHints').textContent(),/автозапуска/);
  assert.equal(await p.locator('#deliveryMic').evaluate(b=>b.hidden),false);
  for(const id of ['deliveryCalls','deliveryScreen','deliverySound','deliveryMic'])
   await p.locator('#'+id).evaluate(b=>b.click());
  assert.deepEqual(await p.evaluate(()=>modes),['start','calls','fullscreen','sound','microphone']);
  await p.evaluate(async()=>{
   Object.assign(deliveryFixture,{callBanner:true,fullScreen:true,restore:true,microphone:true});
   await delivery(session,'start');
  });
  assert.equal(await p.locator('#deliveryScreen').evaluate(b=>b.hidden),true);
  assert.equal(await p.locator('#deliveryMic').evaluate(b=>b.hidden),true);
  assert.equal(await p.locator('#deliveryHints').textContent(),'');
  console.log('PASS delivery');
 } finally {await browser.close()}
})();
