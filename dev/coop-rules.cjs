// Loopback only. Start with the hosting repository's firestore.rules and
// the demo-yaei-z emulator. --browser exercises real local WebRTC as well.
'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs')
const root='projects/demo-yaei-z/databases/(default)/documents'
const test='http://127.0.0.1:'+(process.argv.includes('--alt-port')?'18535':'18533')+'/v1/'+root
const app='https://firestore.googleapis.com/v1/projects/yaei-wild-camp-922/databases/(default)/documents'
const random=()=>crypto.randomUUID().replaceAll('-','')
function token(uid){
 const jwt=part=>Buffer.from(JSON.stringify(part)).toString('base64url')
 return jwt({alg:'none',typ:'JWT'})+'.'+jwt({sub:uid,user_id:uid,aud:'demo-yaei-z',iat:1,exp:3000000000,iss:'https://securetoken.google.com/demo-yaei-z',firebase:{sign_in_provider:'anonymous'}})+'.'
}
const str=stringValue=>({stringValue})
const headers=uid=>({'Content-Type':'application/json',...(uid?{Authorization:'Bearer '+token(uid)}:{})})
const stamp={updateTransforms:[{fieldPath:'at',setToServerValue:'REQUEST_TIME'}]}
const write=(path,fields,serverTime=false)=>({update:{name:root+path,fields},...(serverTime?stamp:{})})
const del=path=>({delete:root+path})
const read=(uid,path)=>fetch(test+path,{headers:headers(uid)})
async function commit(uid,...writes){
 const r=await fetch(test+':commit',{method:'POST',headers:headers(uid),body:JSON.stringify({writes})})
 if(r.status===200)return true
 if(r.status!==403)throw Error(r.status+' '+await r.text())
 return false
}
async function rules(){
 const h=random(),a=random(),b=random(),id=random(),publicId=random(),replacement=random()
 const room='/zRooms/'+id,seat=room+'/seats/',offer=room+'/offers/',queue='/zMatch/queue'
 const status=async(uid,flag)=>{
  const key=root+room+'/status/'+flag
  const r=await fetch(test+':batchGet',{method:'POST',headers:headers(uid),body:JSON.stringify({documents:[key]})})
  if(r.status===403)return false
  const rows=await r.json()
  if(rows[0]?.error?.code===403)return false
  assert.equal(r.status,200,JSON.stringify(rows))
  assert.equal(rows[0]?.missing,key,JSON.stringify(rows))
  return true
 }
 const roomOp=(code,open)=>write('/zRooms/'+code,{uid:str(h),public:{booleanValue:open}},true)
 const publicOps=code=>[roomOp(code,true),write(queue,{id:str(code)})]
 const ticket=random(),sdp=str('v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n')
 const signal=(i,data=sdp)=>write(offer+i,{ticket:str(ticket),offer:data},true)
 const claim=(uid,i)=>write(seat+i,{uid:str(uid)})
 const join=(uid,i)=>commit(uid,claim(uid,i),signal(i))
 assert(!await commit('',roomOp(id,false)))
 assert(!await commit(a,roomOp(id,false)))
 assert(!await commit(h,roomOp(id,false),write(queue,{id:str(id)})))
 assert(await status(a,'expired'))
 assert(await commit(h,roomOp(id,false)))
 assert(await status(h,'duplicate'))
 for(const flag of ['expired','full','duplicate','busy','invalid'])assert(!await status(a,flag))
 assert(!await status('','duplicate'))
 assert(!await commit(h,write(room+'/status/full',{uid:str(h)})))
 assert.equal((await read(a,room+'/status?pageSize=1')).status,403)
 assert.equal((await read(a,room)).status,403)
 assert.equal((await read(a,'/zRooms?pageSize=1')).status,403)
 assert(!await commit(h,write(queue,{id:str(id)})))
 assert(!await commit(a,claim(a,1)))
 assert(!await commit(a,signal(1)))
 assert(!await commit(a,claim(a,1),signal(1,str('a'.repeat(12001)))))
 assert(!await join(h,1))
 assert(!await join(a,4))
 assert(await join(a,1))
 assert(await status(a,'duplicate'))
 assert(!await status(b,'duplicate'))
 assert(!await join(a,2),'one seat per identity')
 assert(!await join(b,1))
 assert(await join(b,2))
 const c=random(),visitor=random()
 assert(await join(c,3))
 assert(await status(visitor,'busy'))
 assert(!await status(visitor,'full'),'unanswered offers do not count as connected players')
 assert(await commit(c,del(offer+3),del(seat+3)))
 for(const uid of ['',h,a,b])assert.equal((await read(uid,seat+1)).status,403)
 for(const uid of ['',b])assert.equal((await read(uid,offer+1)).status,403)
 assert.equal((await read(a,offer+1)).status,200)
 assert.equal((await read(h,offer+1)).status,200)
 assert.equal((await read(h,room+'/offers?pageSize=3')).status,200)
 assert.equal((await read(h,room+'/offers?pageSize=4')).status,403)
 assert.equal((await read(a,room+'/offers?pageSize=3')).status,403)
 const fields=(await (await read(h,offer+1)).json()).fields
 assert(!JSON.stringify(fields).includes(a))
 const answer=write(offer+1,{...fields,answer:sdp})
 assert(!await commit(b,answer))
 assert(!await commit(a,answer))
 assert(await commit(h,answer))
 assert(!await commit(h,answer))
 assert(await commit(h,write(offer+1,{ticket:fields.ticket,at:fields.at})))
 assert(!await commit(a,del(offer+1)))
 assert(!await commit(a,del(seat+1)))
 assert(!await commit(b,del(offer+1),del(seat+1)))
 assert(await commit(a,del(offer+1),del(seat+1)))
 assert(await join(a,1))
 // TURN is only authorized on the same seat after a host answer. It
 // cannot be used as the initial offer or as a second, unbounded retry.
 const enabled={booleanValue:true}
 const data=(await (await read(a,offer+1)).json()).fields
 const via=write(offer+1,{ticket:data.ticket,relay:enabled,offer:sdp},true)
 assert(!await status(a,'relay1'));assert(!await status(h,'relay1'))
 assert(!await commit(a,via))
 assert(await commit(h,write(offer+1,{...data,answer:sdp,fallback:enabled})))
 assert(await status(a,'relay1'))
 for(const u of [h,b,visitor,''])assert(!await status(u,'relay1'))
 assert(!await status(a,'relay2'))
 assert(!await commit(b,via))
 assert(!await commit(a,write(offer+1,{ticket:str(random()),relay:enabled,offer:sdp},true)))
 assert(await commit(a,via))
 assert(!await commit(a,via))
 assert(await status(h,'relay1'))
 for(const u of [a,b,visitor,''])assert(!await status(u,'relay1'))
 const again=(await (await read(h,offer+1)).json()).fields
 assert(!await commit(h,write(offer+1,{...again,answer:sdp,fallback:enabled})))
 assert(await commit(h,write(offer+1,{...again,answer:sdp})))
 assert(!await status(h,'relay1'))
 assert(!await commit(a,via))
 assert(await commit(h,write(offer+1,{ticket:again.ticket,at:again.at})))
 assert(!await status(a,'relay1'));assert(!await status(h,'relay1'))
 assert(!await commit(a,roomOp(id,false)))
 assert(await commit(h,roomOp(id,false)))
 const lock=code=>[write('/zRooms/'+code,{closed:{booleanValue:true}}),...[1,2,3].flatMap(i=>[
  del('/zRooms/'+code+'/offers/'+i),del('/zRooms/'+code+'/seats/'+i)])]
 assert(!await commit(b,...lock(id)))
 assert(await commit(h,...lock(id)))
 assert(!await commit(h,roomOp(id,false)))
 assert(await status(a,'expired'))
 assert(!await status(a,'full'))
 assert(!await status(a,'duplicate'))
 assert(!await join(a,3))
 const publish=code=>write('/zDropins/'+code,{},true)
 const beacon='/zDropins/queue'
 const players=n=>({integerValue:String(n)})
 const counted=(path,n)=>write(path,{players:players(n)},true)
 const directory=async()=>((await (await read('','/zDropins?pageSize=8')).json()).documents||[])
 // Both kinds of public presence count a seat only after the host strips
 // signaling data. Reservations still occupy slots for vacancy checks.
 async function presence(code,path){
  const base='/zRooms/'+code
  const announce=n=>counted(path,n)
  for(const uid of ['',a])assert(!await commit(uid,announce(1)))
  for(const value of [players(0),players(2),players(4),str('1'),{doubleValue:1}]){
   assert(!await commit(h,write(path,{players:value},true)),'integer count must match connected players')
  }
  for(const field of ['id','uid'])assert(!await commit(h,write(path,{players:players(1),[field]:str(code)},true)))
  assert(!await commit(h,write(path,{players:players(1),at:{timestampValue:'2020-01-01T00:00:00Z'}})))
  assert(await commit(h,announce(1)))
  const listed=await directory()
  assert.equal(listed.length,1)
  assert.equal(listed[0].name,root+path)
  assert.deepEqual(Object.keys(listed[0].fields).sort(),['at','players'])
  assert.deepEqual(listed[0].fields.players,players(1))
  assert(!await commit(a,del(path)))
  for(const [i,uid] of [[1,a],[2,b],[3,c]]){
   const target=base+'/offers/'+i
   assert(await commit(uid,write(base+'/seats/'+i,{uid:str(uid)}),
    write(target,{ticket:str(random()),offer:sdp},true)))
   if(i===3)break
   assert(!await commit(h,announce(i+1)),'a pending reservation is not connected')
   assert(await commit(h,announce(i)))
   const pending=(await (await read(h,target)).json()).fields
   assert(await commit(h,write(target,{...pending,answer:sdp})))
   assert(!await commit(h,announce(i+1)),'an answer alone does not establish a connection')
   assert(await commit(h,write(target,{ticket:pending.ticket,at:pending.at})))
   assert(!await commit(h,announce(i)),'connected guests must be counted')
   assert(!await commit(uid,announce(i+1)),'a connected guest cannot update presence')
   assert(await commit(h,announce(i+1)))
  }
  assert(!await commit(h,announce(3)),'the last pending seat leaves no vacancy')
  if(path!==beacon)assert(!await commit(h,publish(code)),'a full room cannot advertise even without a count')
  assert(await commit(h,del(path)))
  assert.equal((await directory()).length,0)
  assert(await commit(h,del(base+'/offers/1'),del(base+'/seats/1')))
  assert(await commit(h,announce(2)),'one connected guest remains after seat 1 leaves')
 }
 assert(await commit(h,...publicOps(publicId)))
 assert(!await commit(h,publish(publicId)),'the public waiting lobby is not a live drop-in game')
 assert(!await commit(h,counted('/zDropins/'+publicId,1)),'public matchmaking must not reveal a room code')
 assert(!await commit(h,publish('queue')),'the public lobby requires a count')
 assert.equal((await read('',queue)).status,403)
 assert.equal((await (await read(b,queue)).json()).fields.id.stringValue,publicId)
 assert(!await commit(h,...publicOps(replacement)),'an open queue cannot be stolen')
 await presence(publicId,beacon)
 assert(await commit(h,...lock(publicId),del(beacon)))
 assert(!await commit(h,counted(beacon,1)),'a closed lobby cannot advertise')
 assert.equal((await directory()).length,0)
 assert(await commit(h,...publicOps(replacement)))
 assert(await commit(h,...lock(replacement)))
 const opt=random(),secret=random(),listing='/zDropins/'+opt
 const dropOp=write('/zRooms/'+opt,{uid:str(h),public:{booleanValue:false},dropin:{booleanValue:true}},true)
 assert(await commit(h,roomOp(secret,false)))
 assert(!await commit(h,publish(secret)),'never expose private invitations')
 assert(!await commit(h,counted('/zDropins/'+secret,1)))
 assert(!await commit(h,counted(beacon,1)),'a private host cannot advertise as a public lobby')
 assert(await commit(h,...lock(secret)))
 assert(!await commit(h,dropOp),'opt-in and listing must match')
 assert(!await commit(h,dropOp,write(listing,{uid:str(h)},true)))
 assert(await commit(h,dropOp,publish(opt)))
 assert(!await commit(a,publish(opt)))
 assert(!await commit(a,del(listing)))
 assert(!await commit(h,write(listing,{at:{timestampValue:'2020-01-01T00:00:00Z'}})))
 assert(!await commit(h,write(listing,{day:{integerValue:'4'}},true)))
 assert.equal((await read('','/zDropins?pageSize=9')).status,403)
 const found=await directory()
 assert.equal(found.length,1)
 assert.deepEqual(Object.keys(found[0].fields),['at'])
 assert.equal(found[0].name,root+listing)
 assert(!await commit(h,...lock(opt)),'closing must also hide the listing')
 assert(!await commit(h,counted(beacon,1)),'a live drop-in cannot impersonate matchmaking')
 await presence(opt,listing)
 assert(await commit(h,publish(opt)),'a legacy host may omit the player count')
 assert(await commit(h,...lock(opt),del(listing)))
 assert.equal((await directory()).length,0)
 assert(!await commit(h,publish(opt)))
 assert(!await commit(h,counted(listing,1)))
 console.log('OK: anonymous host, private reservations, single seat claims, SDP privacy, bounded polls, verified presence counts, public queue, closure')
}
async function browser(){
 const {chromium}=require('playwright')
 // This scenario explicitly tests behavior when no relay is configured.
 const source=fs.readFileSync(__dirname+'/../coop-net.js','utf8')
  .replace(/const relayEndpoint='[^']*'/,"const relayEndpoint=''")
 const engine=await chromium.launch({channel:'msedge'})
 try{
  const page=await engine.newPage()
  await page.route('**/*',r=>r.abort())
  let requests=0,stale=false,discoveries=0
  await page.exposeFunction('local',async(url,method,headers,body)=>{
   assert(url.startsWith(app))
   requests++
   const discovery=url.endsWith(':runQuery')
   if(discovery){
    assert(!headers.Authorization)
    discoveries++
   }
   const response=await fetch(test+url.slice(app.length),{method,headers,body:body?.replaceAll('yaei-wild-camp-922','demo-yaei-z')})
   const result=await response.text()
   if(stale&&discovery&&response.ok){
    const rows=JSON.parse(result)
    for(const row of rows)row.readTime=new Date(Date.parse(row.readTime)+65000).toISOString()
    return {status:response.status,body:JSON.stringify(rows)}
   }
   return {status:response.status,body:result}
  })
  await page.evaluate(({source,credentials})=>{
   const RTC=window.RTCPeerConnection
   window.RTCPeerConnection=class extends RTC{
    constructor(){super({iceServers:[]})}
    async setRemoteDescription(desc){
     if(window.failDirect&&desc.type==='answer'){
      window.failDirect=false
      Object.defineProperty(this,'connectionState',{value:'failed'})
      this.onconnectionstatechange()
     }else await super.setRemoteDescription(desc)
    }
   }
   window.fetch=async(url,{method,headers,body})=>{
    const reply=await local(url,method,headers,body)
    return new Response(reply.body,{status:reply.status})
   }
   // Reuse one identity to cover a link opened by the host and a
   // reservation that belongs to an existing participant.
   window.repeatIdentity=i=>credentials.unshift(originals[i])
   const originals=credentials.slice()
   window.createZScores=()=>({newId:()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join(''),session:async()=>credentials.shift()})
   window.remaining=()=>credentials.length
   window.net=Function(source+';return ZCoopNet')()
   window.resetRoom=()=>{window.members={};window.messages=[];window.links=[]}
   resetRoom()
   window.begin=async(mode,code)=>{
    let link
    link=await net.open({mode,code,onPeers:ids=>members[link.slot]=ids,
     onMessage:(from,body)=>messages.push([link.slot,from,body.value])})
    links[link.slot]=link
    return [link.slot,link.code]
   }
  },{source,credentials:Array.from({length:16},()=>{const uid=random();return {uid,token:token(uid)}})})
  const discover=()=>page.evaluate(()=>net.discover())
  assert.equal(await discover(),null)
  assert.equal(await page.evaluate(()=>remaining()),16)
  const [slot,id]=await page.evaluate(()=>begin('private'))
  assert.equal(slot,0)
  assert.equal(await discover(),null)
  await page.evaluate(()=>repeatIdentity(0))
  await assert.rejects(page.evaluate(id=>begin('join',id),id),/duplicate/)
  await page.evaluate(()=>repeatIdentity(0))
  await assert.rejects(page.evaluate(id=>begin('join',id),random()),/expired/)
  assert.equal(await page.evaluate(()=>net.relayEnabled),false)
  await page.evaluate(()=>{repeatIdentity(1);window.failDirect=true})
  await assert.rejects(page.evaluate(id=>begin('join',id),id),/p2p/)
  await page.waitForTimeout(550)
  const joined=await page.evaluate(id=>Promise.all([1,2,3].map(()=>begin('join',id))),id)
  assert.deepEqual(joined.map(x=>x[0]).sort(),[1,2,3])
  await page.waitForFunction(()=>[0,1,2,3].every(i=>members[i]?.length===4))
  await page.evaluate(()=>repeatIdentity(1))
  await assert.rejects(page.evaluate(id=>begin('join',id),id),/duplicate/)
  await assert.rejects(page.evaluate(id=>begin('join',id),id),/full/)
  await page.evaluate(()=>links[0].lock())
  await page.waitForTimeout(2000)
  await page.evaluate(()=>repeatIdentity(0))
  await assert.rejects(page.evaluate(id=>begin('join',id),id),/expired/)
  const before=requests
  await page.evaluate(()=>{
   for(const i of [1,2,3]){
    links[i].send(0,{value:i})
    links[0].send(i,{value:10+i})
   }
  })
  await page.waitForFunction(()=>messages.length===6)
  const out=await page.evaluate(()=>messages)
  for(const i of [1,2,3]){
   assert(out.some(([to,from,n])=>to===0&&from===i&&n===i))
   assert(out.some(([to,from,n])=>to===i&&from===0&&n===10+i))
  }
  await page.waitForTimeout(2200)
  assert.equal(requests,before,'no Firestore game loop')
  await page.evaluate(()=>{links.forEach(link=>link.close());resetRoom()})
  const found=await page.evaluate(()=>Promise.all([begin('public'),begin('public')]))
  assert.deepEqual(found.map(r=>r[0]).sort(),[0,1])
  assert.equal(found[0][1],found[1][1])
  assert.equal(await discover(),null)
  await page.evaluate(()=>{links.forEach(link=>link.close());resetRoom()})
  await page.waitForTimeout(250)
  console.log('OK: real WebRTC, duplicate, missing and closed invites distinct from full lobby, fourth accepted and fifth rejected, bidirectional packets, no Firestore game ticks, simultaneous public matching')
  const [host,code]=await page.evaluate(()=>begin('dropin'))
  assert.equal(host,0)
  assert.equal(await discover(),code)
  assert.equal(await page.evaluate(()=>remaining()),8,'discovery never signs in')
  stale=true
  assert.equal(await discover(),null,'a lost heartbeat cannot be suggested')
  stale=false
  assert(discoveries>=5)
  assert.equal(await page.evaluate(()=>{const c=new AbortController();c.abort();return net.discover({signal:c.signal})}),null)
  for(const i of [1,2,3]){
   assert.equal(await discover(),code)
   assert.deepEqual(await page.evaluate(id=>begin('join',id),code),[i,code])
  }
  await page.waitForFunction(()=>members[0]?.length===4)
  assert.equal(await discover(),null,'full live game is unlisted')
  await page.evaluate(()=>links[2].close())
  await page.waitForFunction(()=>members[0]?.length===3)
  await page.waitForFunction(async code=>await net.discover()===code,code,{polling:600,timeout:9500})
  assert.deepEqual(await page.evaluate(id=>begin('join',id),code),[2,code])
  await page.waitForFunction(()=>members[0]?.length===4)
  await page.evaluate(()=>links[3].close())
  await page.waitForFunction(async code=>await net.discover()===code,code,{polling:600,timeout:9500})
  await page.evaluate(()=>links[0].lock())
  await page.waitForFunction(async()=>await net.discover()===null,null,{polling:500,timeout:6000})
  await page.evaluate(()=>links[0].send(2,{value:33}))
  await page.waitForFunction(()=>messages.some(([to,from,n])=>to===2&&from===0&&n===33))
  await page.evaluate(()=>{links.forEach(link=>link.close());resetRoom()})
  const [,second]=await page.evaluate(()=>begin('dropin'))
  assert.equal(await discover(),second)
  await page.evaluate(()=>links[0].close())
  await page.waitForFunction(async()=>await net.discover()===null,null,{polling:500,timeout:6000})
  console.log('OK: anonymous drop-in discovery, stale/full/closed filtering, vacated seat reuse, lock keeps connected guests')
 }finally{await engine.close()}
}
rules().then(()=>process.argv.includes('--browser')&&browser()).catch(e=>{console.error(e);process.exitCode=1})
