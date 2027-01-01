"use strict";
// Один звонок в памяти текущего сеанса. В отчёт не копируем SDP, адреса и тексты ошибок.
function callTrace(video,endpoint){
 const start=performance.now(),events=[];
 function log(code,count=0){
  if(events.length===64)events.splice(12,1);
  events.push([Math.min(4294967295,Math.round(performance.now()-start)),code,
    Math.min(4294967295,Math.max(0,Math.floor(count)||0))]);
 }
 function error(e){
  const name={NotAllowedError:'Denied',NotFoundError:'NotFound',NotReadableError:'NotReadable',
   InvalidStateError:'InvalidState',OperationError:'OperationError',TypeError:'TypeError'}[e?.name];
  const msg=String(e);
  log(typeof name==='string'?name:/AUTH|401|REVOKED/.test(msg)?'Auth':/TLS/.test(msg)?'TLS':
   /медиасервер/.test(msg)?'ServerUnavailable':/получателя/.test(msg)?'BadRequest':
   /сеть|VPN|маршрут|время ожидания/i.test(msg)?'Network':'Error')
 }
 function watch(pc){
  pc.onicecandidate=e=>{if(e.candidate?.protocol==='udp')log('CandidateUDP')};
  pc.onicecandidateerror=e=>log('IceError',e.errorCode);
  pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')log('GatheringDone')};
  pc.oniceconnectionstatechange=()=>{
   const state=pc.iceConnectionState;
   if(['checking','connected','completed','disconnected','failed'].includes(state))
    log(state[0].toUpperCase()+state.slice(1))
  };
  pc.onconnectionstatechange=()=>{if(pc.connectionState==='connected')log('PeerConnected')}
 }
 function answer(sdp){
  log('Answer');
  for(const line of (sdp||'').split(/\r?\n/)){
   const match=/^a=candidate:\S+ \d+ udp \d+ (\S+) (\d+)/i.exec(line);
   if(match)log(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|f[cd]|fe80:|::1$)/i.test(match[1])?'PrivateUDP':'PublicUDP',+match[2])
  }
 }
 function stats(report){
  let sent=0,received=0;
  const packets={};
  for(const v of report.values()){
   if(v.type==='candidate-pair'){sent+=v.requestsSent||0;received+=v.responsesReceived||0}
   if(v.type==='inbound-rtp'||v.type==='outbound-rtp'){
    const key=(v.kind==='audio'?'Audio':'Video')+(v.type==='inbound-rtp'?'Received':'Sent');
    packets[key]=(packets[key]||0)+(v.packetsReceived||v.packetsSent||0)
   }
  }
  log('StunSent',sent);log('StunReceived',received);
  for(const [code,n] of Object.entries(packets))log(code,n)
 }
 log(video?'Video':'Audio');
 log(endpoint?.internal?'WireGuard':endpoint?.direct?'Direct':'VPN');
 return {events,log,error,watch,answer,stats}
}
