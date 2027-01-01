// Local WebRTC integration fixture. Run directly with Node + Playwright.
// Implements only the IPv4/UDP subset of TURN used by Edge (RFC 8656).
// The only valid peers are allocations inside this instance. No forwarding
// to arbitrary endpoints, no wildcard binds, no external STUN or TURN.
'use strict'
const {createHmac,createHash,randomBytes,timingSafeEqual}=require('node:crypto')
const {createSocket}=require('node:dgram')
const assert=require('node:assert/strict')
const local='127.0.0.1',cookie=0x2112a442
const loopbackXor=0x7f000001^cookie
function u32(n){
 const x=Buffer.alloc(4);x.writeUInt32BE(n);return x
}
function address(port){
 const x=Buffer.alloc(8)
 x[1]=1;x.writeUInt16BE(port^(cookie>>>16),2);x.writeUInt32BE(loopbackXor,4)
 return x
}
function peerPort(x){
 if(x?.length===8&&x[1]===1&&x.readUInt32BE(4)===loopbackXor)return x.readUInt16BE(2)^(cookie>>>16)
}
function attr(type,value){
 const bytes=Buffer.from(value),x=Buffer.alloc(4+Math.ceil(bytes.length/4)*4)
 x.writeUInt16BE(type);x.writeUInt16BE(bytes.length,2);bytes.copy(x,4)
 return x
}
function sign(key,data){
 // STUN includes the integrity attribute's size in the signed header,
 // but excludes the attribute itself and the subsequent fingerprint.
 const head=Buffer.from(data.subarray(0,20))
 head.writeUInt16BE(data.length-20+24,2)
 return createHmac('sha1',key).update(head).update(data.subarray(20)).digest()
}
function message(type,id,attrs,key){
 const header=Buffer.alloc(20)
 header.writeUInt16BE(type);header.writeUInt32BE(cookie,4);id.copy(header,8)
 let data=Buffer.concat([header,...attrs])
 if(key)data=Buffer.concat([data,attr(8,sign(key,data))])
 data.writeUInt16BE(data.length-20,2)
 return data
}
async function socket(){
 const s=createSocket('udp4')
 await new Promise((resolve,reject)=>{
  s.once('error',reject)
  s.bind(0,local,()=>{s.removeListener('error',reject);resolve()})
 })
 return s
}
async function startRelay(){
 const server=await socket(),clients=new Map(),ports=new Map()
 const username=randomBytes(12).toString('hex'),credential=randomBytes(24).toString('hex')
 const realm='loopback.invalid',nonce=randomBytes(16).toString('hex')
 // Legacy WebRTC long-term credential format (RFC 5389).
 const key=createHash('md5').update([username,realm,credential].join(':')).digest()
 let stopped=false,relayed=0
 function release(c){
  clients.delete(c.client);ports.delete(c.port);c.socket.close()
 }
 function send(c,port,data){
  if(!c?.permitted||!data||!ports.has(port))return
  c.socket.send(data,port,local)
 }
 function relay(c,data,from){
  if(stopped||from.address!==local||!ports.has(from.port)||!c.permitted)return
  const channel=c.out.get(from.port)
  const packet=channel?Buffer.concat([u32(channel*65536+data.length),data]):
   message(0x0017,randomBytes(12),[attr(0x12,address(from.port)),attr(0x13,data)])
  relayed++;server.send(packet,c.client,local)
 }
 server.on('message',async(data,from)=>{
  if(stopped||from.address!==local||data.length<4)return
  let c=clients.get(from.port)
  const type=data.readUInt16BE(0),length=data.readUInt16BE(2)
  if(type>=0x4000&&type<=0x7fff){
   if(length<=data.length-4)send(c,c?.incoming.get(type),data.subarray(4,4+length))
   return
  }
  if(data.length!==20+length||data.readUInt32BE(4)!==cookie)return
  const id=data.subarray(8,20),fields=new Map()
  let signed=false
  for(let i=20;i<data.length;){
   if(i+4>data.length)return
   const t=data.readUInt16BE(i),n=data.readUInt16BE(i+2)
   if(i+4+n>data.length)return
   const value=data.subarray(i+4,i+4+n)
   if(t===8){signed=n===20&&timingSafeEqual(value,sign(key,data.subarray(0,i)));break}
   fields.set(t,value);i+=4+Math.ceil(n/4)*4
  }
  const port=peerPort(fields.get(0x12))
  const reply=(kind,attrs,secret)=>server.send(message(kind,id,attrs,secret),from.port,local)
  if(type===1)return reply(0x101,[attr(0x20,address(from.port))])
  if(type===0x16)return send(c,port,fields.get(0x13))
  if(![3,4,8,9].includes(type))return
  if(!signed||fields.get(6)?.toString()!==username||fields.get(0x14)?.toString()!==realm||fields.get(0x15)?.toString()!==nonce){
   const error=Buffer.concat([Buffer.from([0,0,4,1]),Buffer.from('Unauthorized')])
   return reply(type|0x110,[attr(9,error),attr(0x14,realm),attr(0x15,nonce)])
  }
  const ok=(...attrs)=>reply(type|0x100,attrs,key)
  if(type===3){
   if(fields.get(0x19)?.[0]!==17)return
   if(!c){
    if(clients.size>=16)return
    const relaySocket=await socket()
    if(stopped||clients.has(from.port))return relaySocket.close()
    c={socket:relaySocket,port:relaySocket.address().port,client:from.port,incoming:new Map(),out:new Map()}
    ports.set(c.port,c);clients.set(c.client,c)
    relaySocket.on('message',(bytes,peer)=>relay(c,bytes,peer))
   }
   return ok(attr(0x16,address(c.port)),attr(0x20,address(c.client)),attr(0x0d,u32(600)))
  }
  if(!c)return
  if(type===4){
   const end=fields.get(0x0d)?.equals(u32(0))
   if(end)release(c)
   return ok(attr(0x0d,u32(end?0:600)))
  }
  if(!ports.has(port))return
  if(type===9){
   const channel=fields.get(0x0c)
   if(channel?.length!==4)return
   const number=channel.readUInt16BE()
   if(number<0x4000||number>0x7fff)return
   c.incoming.set(number,port);c.out.set(port,number)
  }
  c.permitted=true;ok()
 })
 return {
  iceServers:[{urls:'turn:'+local+':'+server.address().port+'?transport=udp',username,credential}],
  get relayed(){return relayed},
  close(){
   if(stopped)return
   stopped=true
   for(const c of clients.values())release(c)
   server.close()
  }
 }
}
module.exports={startRelay}

async function test(){
 const {chromium}=require('playwright')
 const relay=await startRelay()
 let engine
 try{
  engine=await chromium.launch({channel:'msedge'})
  const page=await engine.newPage()
  await page.route('**/*',r=>r.abort())
  const result=await page.evaluate(async iceServers=>{
   const a=new RTCPeerConnection({iceServers,iceTransportPolicy:'relay'})
   const b=new RTCPeerConnection({iceServers,iceTransportPolicy:'relay'})
   const channel=a.createDataChannel('test')
   const echoed=new Promise(resolve=>{
    b.ondatachannel=({channel:c})=>c.onmessage=e=>c.send(e.data)
    channel.onopen=()=>channel.send('hello')
    channel.onmessage=e=>resolve(e.data)
   })
   const gathered=pc=>new Promise(resolve=>{
    if(pc.iceGatheringState==='complete')resolve()
    else pc.onicecandidate=e=>{if(!e.candidate)resolve()}
   })
   try{
    await a.setLocalDescription(await a.createOffer());await gathered(a)
    await b.setRemoteDescription(a.localDescription)
    await b.setLocalDescription(await b.createAnswer());await gathered(b)
    await a.setRemoteDescription(b.localDescription)
    return await Promise.race([echoed,new Promise(resolve=>setTimeout(()=>resolve('timeout'),12000))])
   }finally{a.close();b.close()}
  },relay.iceServers)
  assert.equal(result,'hello');assert(relay.relayed>0)
  console.log('OK: Edge relay-only RTCDataChannel round trip over loopback')
 }finally{
  await engine?.close();relay.close()
 }
}
if(require.main===module)test().catch(error=>{console.error(error);process.exitCode=1})
