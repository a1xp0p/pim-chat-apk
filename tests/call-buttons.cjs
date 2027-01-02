const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
const p=await browser.newPage({viewport:{width:360,height:740}});
const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(2500);
await p.addInitScript(()=>window.__TAURI__={core:{invoke:()=>new Promise(()=>{})}});
await p.goto(require('url').pathToFileURL(process.cwd()+'/ui/index.html').href);
await p.evaluate(()=>{
 const s={user:'alice',chats:new Map()};window.attempts=0;
 navigator.mediaDevices.getUserMedia=async()=>{attempts++;throw new DOMException('test','NotAllowedError')};
 window.commands=[];
 const demo=pimCalls(async()=>commands.push('send'),async mode=>commands.push(mode),document.body,true);
 demo.update(s,[]);demo.buttons(document.querySelector('#callActions'),s,'bob');
});
assert.equal(await p.locator('#settings #telegram').count(),1);
for(const button of await p.locator('#callActions button').all()){
 await button.click();await p.waitForSelector('.pimCall .pcControls button:has-text("Закрыть")');
 await p.click('.pimCall .pcControls button:has-text("Закрыть")');
}
assert.equal(await p.locator('#callActions button').count(),2);
assert.equal(await p.evaluate(()=>attempts),2);
assert.deepEqual(await p.evaluate(()=>commands),['stop','stop']);
assert.deepEqual(errors,[]);console.log('PASS');
}finally{await browser.close()}
})();
