const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://locked.pim.invalid/',route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
  await page.goto('https://locked.pim.invalid/');
  await page.evaluate(()=>{
   const peer=new RTCPeerConnection(), audio=new AudioContext(), source=audio.createMediaStreamDestination();
   const tone=audio.createOscillator();tone.connect(source);tone.start();
   window.testCall={commands:[],live:false,done:false};
   navigator.mediaDevices.getUserMedia=async options=>{
    if(options.video||!options.audio)throw Error('voice only');
    testCall.track=source.stream.getAudioTracks()[0];
    return source.stream;
   };
   const room={id:'abc',from:'caller',to:'receiver',slot:1,limit:2,people:[],video:true,answered:Date.now()/1000};
   window.Locked={
    async signal(n,json){
     const cmd=JSON.parse(json);
     testCall.commands.push(cmd);
     if(cmd.action==='offer'){
      await peer.setRemoteDescription({type:'offer',sdp:cmd.offer});
      await peer.setLocalDescription(await peer.createAnswer());
      if(peer.iceGatheringState!=='complete')await new Promise(resolve=>{
       peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')resolve()};
      });
      complete(n,peer.localDescription);
     }else complete(n,testCall.end?{ended:true}:room);
    },
    connected(live){testCall.live=live},
    ended(){testCall.done=true;peer.close();audio.close()}
   };
  });
  for(const path of ['ui/calls.js','android/locked_call.js'])await page.addScriptTag({path});
  await page.waitForFunction(()=>testCall.live||testCall.done,null,{timeout:12000});
  assert.equal(await page.evaluate(()=>testCall.live),true);
  assert.equal(await page.evaluate(()=>{mute(true);return testCall.track.enabled}),false);
  await page.waitForFunction(()=>testCall.commands.some(c=>c.action==='poll'&&c.muted),null,{timeout:5000});
  assert.equal(await page.evaluate(()=>{mute(false);testCall.end=true;return testCall.track.enabled}),true);
  await page.waitForFunction(()=>testCall.done,null,{timeout:5000});
  assert.equal(await page.evaluate(()=>testCall.track.readyState),'ended');
  assert.equal(await page.evaluate(()=>testCall.commands.every(c=>!c.video&&!c.screen&&['join','offer','poll'].includes(c.action))),true);
  assert.deepEqual(errors,[]);
  console.log('PASS locked WebRTC voice, mute and remote hangup');
 } finally {await browser.close()}
})();
