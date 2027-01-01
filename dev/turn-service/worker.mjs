import {readUsage,hasMoQ} from './usage.mjs'

// Deploy separately from the game. The client receives expiring TURN
// credentials only. Firebase handles authentication and room membership.
const origins=new Set([
 'https://yaei-wild-camp-922.web.app',
 'https://yaei-wild-camp-922.firebaseapp.com',
 'https://motsu922.github.io'
])
const root='projects/yaei-wild-camp-922/databases/(default)/documents'
const turnURLs=new Set([
 'turn:turn.cloudflare.com:3478?transport=udp',
 'turn:turn.cloudflare.com:3478?transport=tcp',
 'turns:turn.cloudflare.com:5349?transport=tcp',
 'turn:turn.cloudflare.com:443?transport=udp',
 'turn:turn.cloudflare.com:80?transport=tcp',
 'turns:turn.cloudflare.com:443?transport=tcp'
])
const maxBytes=256
const quotaName='yaei-realtime-v1'
// The first pair can already be relaying while the other seats fill.
const ttl=900 // 10 minutes of play plus 5 for lobby and reconnect pauses.

async function requestBody(request){
 if(!request.body||Number(request.headers.get('content-length'))>maxBytes)return null
 const reader=request.body.getReader()
 const bytes=new Uint8Array(maxBytes)
 let size=0
 try{
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   if(size+value.length>maxBytes){await reader.cancel();return null}
   bytes.set(value,size)
   size+=value.length
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)))
 }catch{return null}
 finally{reader.releaseLock()}
}

async function post(url,authorization,payload){
 const response=await fetch(url,{
  method:'POST',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(4000),
  headers:{Authorization:authorization,'Content-Type':'application/json'},
  body:JSON.stringify(payload)
 })
 if(!response.ok)return null
 return response.json()
}

async function authorized(room,slot,authorization){
 // The status path is never writable. Only the live host and the given
 // guest can get it. A 404 or a permission error proves no membership.
 const path=root+'/zRooms/'+room+'/status/relay'+slot
 const rows=await post('https://firestore.googleapis.com/v1/'+root+':batchGet',
  authorization,{documents:[path]})
 return Array.isArray(rows)&&rows.length===1&&rows[0]?.missing===path&&
  !('found' in rows[0])&&!('error' in rows[0])
}

async function issue(env){
 const data=await post('https://rtc.live.cloudflare.com/v1/turn/keys/'+env.TURN_KEY_ID+
  '/credentials/generate-ice-servers','Bearer '+env.TURN_KEY_API_TOKEN,{ttl})
 if(!Array.isArray(data?.iceServers))return []
 const servers=[]
 for(const item of data.iceServers){
  if(!Array.isArray(item?.urls))continue
  const {username,credential}=item
  if(![username,credential].every(v=>typeof v==='string'&&v.trim()))continue
  const urls=[...new Set(item.urls.filter(url=>turnURLs.has(url)))]
  if(urls.length)servers.push({urls,username,credential})
 }
 return servers
}

async function limited(binding,value){
 // Keep IP addresses and invite codes out of counter keys.
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
 const key=btoa(String.fromCharCode(...new Uint8Array(digest)))
 return (await binding.limit({key}))?.success!==true
}

const limit=900_000_000_000 // decimal GB. Reserve 100 GB for reporting and enforcement lag.
const maxUsers=36 // cap live grants account-wide, including idle lobbies
const interval=45_000
const day=86_400_000

async function revoke(env,user){
 try{
  const url='https://rtc.live.cloudflare.com/v1/turn/keys/'+env.TURN_KEY_ID+
   '/credentials/'+encodeURIComponent(user)+'/revoke'
  const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+env.TURN_KEY_API_TOKEN},
   redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(3000)})
  return r.status===204
 }catch{return false}
}

// One SQLite-backed Durable Object for all rooms and PoPs. The serialized
// queue includes upstream calls. Never return a grant before persisting
// the revocation handle and arming the independent watchdog alarm.
export class TurnQuota {
 constructor(ctx,env){
  this.store=ctx.storage
  this.env=env
  this.tail=Promise.resolve()
 }
 enqueue(fn){
  const work=this.tail.then(fn)
  this.tail=work.catch(()=>{})
  return work
 }
 fetch(request){
  if(request.method!=='POST'||new URL(request.url).pathname!=='/issue')return new Response(null,{status:404})
  return this.enqueue(()=>this.run(true)).catch(()=>{
   console.warn('relay-guard coordinator')
   return new Response(null,{status:503})
  })
 }
 alarm(){
  return this.enqueue(()=>this.run(false)).then(()=>{})
 }
 async persist(state,delay){
  // Arm first: an unexpected restart can only leave an extra wakeup.
  if(state.live.length)await this.store.setAlarm(Date.now()+delay)
  await this.store.put('guard',state)
 }
 async stop(state,now){
  // Latch the stop before attempting any network calls. A dropped or
  // timed-out revoke must never re-open admission while grants remain.
  state.draining=true
  state.checked=0
  await this.persist(state,10_000)
  const revoked=new Set()
  for(let i=0;i<state.live.length;i+=6){
   await Promise.all(state.live.slice(i,i+6).map(async entry=>{
    if(await revoke(this.env,entry.user))revoked.add(entry.user)
   }))
  }
  state.live=state.live.filter(e=>!revoked.has(e.user)&&e.expires>now)
  state.draining=state.live.length>0
  await this.persist(state,10_000)
  return new Response(null,{status:state.blockedUntil>now?429:503})
 }
 async run(wantsGrant){
  const now=Date.now()
  const state=await this.store.get('guard')??{live:[],checked:0,blockedUntil:0}
  state.live=state.live.filter(e=>e.expires>now)
  if(!state.live.length)state.draining=false
  // While cancellation is pending only the alarm drives retries.
  if(wantsGrant&&state.draining)return new Response(null,{status:state.blockedUntil>now?429:503})
  if(state.draining||this.env.TURN_ENABLED!=='true')return this.stop(state,now)
  if(now<state.blockedUntil)return state.live.length?this.stop(state,now):new Response(null,{status:429})
  if(!wantsGrant&&!state.live.length){
   await this.store.put('guard',state)
   return
  }
  if(wantsGrant&&state.retryAfter>now)return new Response(null,{status:503})
  // Refresh a little early for requests so a normal 4 s issuer call
  // cannot outlast the cached observation and tear down healthy seats.
  if(!wantsGrant||!state.checked||now<state.checked||now-state.checked>=interval-5000){
   const [bytes,moq]=await Promise.allSettled([readUsage(this.env,now),hasMoQ(this.env)])
   if(moq.value===true){
    // Deleting a relay does not erase traffic it may have generated.
    state.blockedUntil=now+32*day
    return this.stop(state,now)
   }
   const usage=bytes.value
   if(moq.value!==false||!Number.isSafeInteger(usage)||usage<0){
    if(moq.status==='rejected')console.warn('relay-guard moq-unavailable')
    if(bytes.status==='rejected')console.warn('relay-guard analytics-unavailable')
    state.checked=0
    state.retryAfter=now+interval
    return this.stop(state,now)
   }
   state.checked=now
   state.retryAfter=0
   if(usage>=limit){
    // Do not clear a stop on a smaller sample within the same UTC day.
    state.blockedUntil=(Math.floor(now/day)+1)*day
    state.checked=0
    return this.stop(state,now)
   }
  }
  const delay=()=>Math.max(1000,state.checked+interval-Date.now())
  if(!wantsGrant||state.live.length>=maxUsers){
   await this.persist(state,delay())
   return wantsGrant?new Response(null,{status:429}):undefined
  }
  const iceServers=await issue(this.env).catch(()=>{
   console.warn('relay-guard issuer-unavailable')
   return null
  })
  if(!iceServers)return new Response(null,{status:503})
  if(!iceServers.length)return new Response(null,{status:502})
  const users=[...new Set(iceServers.map(s=>s.username))]
  if(users.length!==1||users[0].length>1024||state.live.some(e=>e.user===users[0]))return new Response(null,{status:502})
  state.live.push({user:users[0],expires:Date.now()+ttl*1000+5000})
  if(Date.now()-state.checked>=interval)return this.stop(state,Date.now())
  await this.persist(state,delay())
  return Response.json({iceServers},{headers:{'Cache-Control':'private, no-store'}})
 }
}

export default {
 async fetch(request,env){
  const headers=new Headers({'Cache-Control':'private, no-store','Vary':'Origin'})
  const reply=(status,body=null)=>new Response(body,{status,headers})
  try{
   const url=new URL(request.url)
   if(url.pathname!=='/ice'||url.search)return reply(404)
   const origin=request.headers.get('Origin')
   if(!origins.has(origin))return reply(403)
   headers.set('Access-Control-Allow-Origin',origin)
   if(request.method==='OPTIONS'){
    if(request.headers.get('Access-Control-Request-Method')!=='POST')return reply(405)
    headers.set('Access-Control-Allow-Methods','POST')
    headers.set('Access-Control-Allow-Headers','Authorization, Content-Type')
    return reply(204)
   }
   if(request.method!=='POST')return reply(405)
   if(env.TURN_ENABLED!=='true'||typeof env.TURN_KEY_ID!=='string'||
    !/^[A-Za-z0-9_-]{1,128}$/.test(env.TURN_KEY_ID)||
    typeof env.TURN_KEY_API_TOKEN!=='string'||!env.TURN_KEY_API_TOKEN.trim()||
    !env.RELAY_QUOTA||!env.CF_ACCOUNT_ID||!env.CF_ANALYTICS_TOKEN||
    typeof env.IP_LIMIT?.limit!=='function'||typeof env.SEAT_LIMIT?.limit!=='function')return reply(503)
   const ip=request.headers.get('CF-Connecting-IP')
   if(!ip)return reply(403)
   if(await limited(env.IP_LIMIT,ip))return reply(429)
   if(request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415)
   const auth=request.headers.get('Authorization')
   if(!auth||!/^Bearer [A-Za-z0-9._-]{1,4096}$/.test(auth))return reply(401)
   const body=await requestBody(request)
   if(!body||Object.keys(body).length!==2||typeof body.room!=='string'||
    !/^[a-f0-9]{32}$/.test(body.room)||![1,2,3].includes(body.slot))return reply(400)
   const {room,slot}=body
   if(!await authorized(room,slot,auth))return reply(403)
   if(await limited(env.SEAT_LIMIT,room+'/'+slot))return reply(429)
   // Only this internal binding can reach the issuer. Do not send the
   // player's identity token, IP or invitation code to the coordinator.
   const quota=env.RELAY_QUOTA.get(env.RELAY_QUOTA.idFromName(quotaName))
   const grant=await quota.fetch('https://quota.internal/issue',{method:'POST'})
   if(!grant.ok)return reply(grant.status)
   headers.set('Content-Type','application/json')
   return reply(200,grant.body)
  }catch{
   // Do not echo or log credentials, invite links or upstream errors.
   console.warn('relay-guard request-unavailable')
   return reply(503)
  }
 }
}
