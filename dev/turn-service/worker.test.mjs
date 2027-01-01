import test from 'node:test'
import assert from 'node:assert/strict'
import worker,{TurnQuota} from './worker.mjs'

const root='projects/yaei-wild-camp-922/databases/(default)/documents'
const room='a'.repeat(32),path=root+'/zRooms/'+room+'/status/relay2'
const auth='Bearer test.firebase.id'
const origins=[
 'https://yaei-wild-camp-922.web.app',
 'https://yaei-wild-camp-922.firebaseapp.com',
 'https://motsu922.github.io'
]
const udp='turn:turn.cloudflare.com:3478?transport=udp'
const tls='turns:turn.cloudflare.com:443?transport=tcp'
const issued={urls:[udp,tls],username:'short-lived-user',credential:'short-lived-test'}
function fixture(t){
 const calls=[],ips=[],seats=[]
 const upstream={
  membership:()=>Response.json([{missing:path,readTime:'example'}]),
  issue:()=>Response.json({iceServers:[
   {urls:['stun:stun.cloudflare.com:3478']},
   {...issued,private:'omit',urls:[udp,tls,tls,'turn:turn.cloudflare.com:53?transport=udp',
    'turn:turn.cloudflare.com.invalid:3478?transport=udp','turns:turn.cloudflare.com:443?transport=tcp#bad']}
  ]},{status:201})
 }
 const limiter=items=>({limit:async({key})=>{items.push(key);return {success:true}}})
 const env={TURN_ENABLED:'true',TURN_KEY_ID:'unit-test',TURN_KEY_API_TOKEN:'dummy-token',
  CF_ACCOUNT_ID:'f'.repeat(32),CF_ANALYTICS_TOKEN:'dummy-analytics',
  IP_LIMIT:limiter(ips),SEAT_LIMIT:limiter(seats)}
 const entries=new Map()
 const storage={
  async get(key){return structuredClone(entries.get(key))},
  async put(key,value){entries.set(key,structuredClone(value))},
  async setAlarm(ms){entries.set('alarm',ms)}
 }
 const quota=new TurnQuota({storage},env)
 env.RELAY_QUOTA={idFromName:name=>name,get:()=>({fetch:(url,init)=>quota.fetch(new Request(url,init))})}
 const account=Object.fromEntries([0,7,14,21,28].flatMap(n=>[['turn'+n,[]],['sfu'+n,[]]]))
 upstream.analytics=()=>Response.json({data:{viewer:{accounts:[account]}}})
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  if(url==='https://api.cloudflare.com/client/v4/graphql')return upstream.analytics(opts)
  if(String(url).split('?')[0]==='https://api.cloudflare.com/client/v4/accounts/'+env.CF_ACCOUNT_ID+'/moq/relays'){
   return Response.json({success:true,errors:[],result:[],result_info:{total:0,count:0}})
  }
  calls.push({url,...opts})
  return url.includes(':batchGet')?upstream.membership(opts):upstream.issue(opts)
 })
 async function send({route='/ice',method='POST',body=JSON.stringify({room,slot:2}),headers={}}={}){
  const request=new Request('https://worker.invalid'+route,{
   method,body:method==='POST'?body:undefined,headers:{
    'CF-Connecting-IP':'192.0.2.1',Origin:origins[0],Authorization:auth,'Content-Type':'application/json',...headers}
  })
  const r=await worker.fetch(request,env)
  assert.match(r.headers.get('Cache-Control'),/no-store/)
  if(!r.ok)assert.equal(await r.text(),'')
  return r
 }
 return {send,calls,env,upstream,ips,seats}
}

test('approved CORS preflight only, no credential generation',async t=>{
 const {send,calls}=fixture(t)
 for(const origin of origins){
  const r=await send({method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST'}})
  assert.equal(r.status,204)
  assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin)
  assert.equal(r.headers.get('Access-Control-Allow-Methods'),'POST')
  assert.equal(r.headers.get('Access-Control-Allow-Headers'),'Authorization, Content-Type')
 }
 for(const origin of ['null','',origins[0]+'.invalid','http://motsu922.github.io']){
  const r=await send({headers:{Origin:origin}})
  assert.equal(r.status,403)
  assert.equal(r.headers.get('Access-Control-Allow-Origin'),null)
 }
 assert.equal((await send({method:'GET'})).status,405)
 assert.equal((await send({route:'/ice?room=bad'})).status,404)
 assert.equal(calls.length,0)
})

test('issues 900-second credentials only after the exact authenticated seat check',async t=>{
 const {send,calls,ips,seats}=fixture(t)
 const r=await send()
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{iceServers:[issued]})
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),origins[0])
 assert.equal(calls.length,2)
 const [check,turn]=calls
 for(const c of calls){
  assert.equal(c.method,'POST')
  assert.equal(c.redirect,'manual')
  assert.equal(c.cache,'no-store')
  assert(c.signal instanceof AbortSignal)
 }
 assert.equal(check.url,'https://firestore.googleapis.com/v1/'+root+':batchGet')
 assert.deepEqual(JSON.parse(check.body),{documents:[path]})
 assert.equal(check.headers.Authorization,auth)
 assert.equal(turn.url,'https://rtc.live.cloudflare.com/v1/turn/keys/unit-test/credentials/generate-ice-servers')
 assert.deepEqual(JSON.parse(turn.body),{ttl:900})
 assert.equal(turn.headers.Authorization,'Bearer dummy-token')
 assert.equal(seats.length,1)
 assert.equal(ips.length,1)
 assert(!seats[0].includes(room)&&!ips[0].includes('192.0.2.1'))
})

test('inactive service, missing secrets and missing bindings are closed',async t=>{
 const {env,send,calls}=fixture(t)
 for(const key of Object.keys(env)){
  const saved=env[key]
  delete env[key]
  assert.equal((await send()).status,503)
  env[key]=saved
 }
 env.TURN_ENABLED='false'
 assert.equal((await send()).status,503)
 env.TURN_ENABLED='true'
 env.TURN_KEY_ID='../../do-not-use'
 assert.equal((await send()).status,503)
 assert.equal(calls.length,0)
})

test('no credentials or upstream details escape during a quota or analytics outage',async t=>{
 const {send,calls,env,upstream}=fixture(t)
 upstream.analytics=()=>Response.json({errors:[{message:'private'}]})
 assert.equal((await send()).status,503)
 env.RELAY_QUOTA.get=()=>({fetch:async()=>new Response('sensitive reason',{status:429})})
 assert.equal((await send()).status,429)
 assert.equal(calls.length,2)
 assert(calls.every(c=>c.url.includes(':batchGet')))
})

test('malformed, oversized or anonymous-without-token requests cannot reach Firestore',async t=>{
 const {send,calls}=fixture(t)
 for(const body of ['{','null',' '.repeat(260)+JSON.stringify({room,slot:2}),
  ...[{room,slot:0},{room,slot:4},{room,slot:'2'},{room:room.toUpperCase(),slot:2},
   {room:room.slice(1),slot:2},{room,slot:2,uid:'other'}].map(x=>JSON.stringify(x))])
  assert.equal((await send({body})).status,400)
 for(const Authorization of ['','Bearer','Basic test','Bearer a b'])assert.equal((await send({headers:{Authorization}})).status,401)
 assert.equal((await send({headers:{'CF-Connecting-IP':''}})).status,403)
 assert.equal((await send({headers:{'Content-Type':'text/plain'}})).status,415)
 assert.equal(calls.length,0)
})

test('missing must name exactly this path, with no found or error rows',async t=>{
 const {upstream,send,calls,seats}=fixture(t)
 for(const rows of [[],null,{},[{found:{}}],[{missing:path+'3'}],[{missing:path,found:{}}],
  [{missing:path,error:{}}],[{missing:path},{error:{}}],[{missing:path},{missing:path}]]){
  upstream.membership=()=>Response.json(rows)
  assert.equal((await send()).status,403)
 }
 for(const status of [302,403,404,503]){
  upstream.membership=()=>new Response(null,{status})
  assert.equal((await send()).status,403)
 }
 assert(calls.every(r=>r.url.includes(':batchGet')))
 assert.equal(seats.length,0)
})

test('both limiters must affirm, IP before database and seat before issuing',async t=>{
 const {env,send,calls}=fixture(t)
 for(const result of [{success:false},null,{}]){
  env.IP_LIMIT.limit=async()=>result
  assert.equal((await send()).status,429)
 }
 assert.equal(calls.length,0)
 env.IP_LIMIT.limit=async()=>({success:true})
 env.SEAT_LIMIT.limit=async()=>({success:false})
 assert.equal((await send()).status,429)
 assert.equal(calls.length,1)
 env.SEAT_LIMIT.limit=async()=>{throw Error('upstream')}
 assert.equal((await send()).status,503)
 assert(calls.every(r=>r.url.includes(':batchGet')))
})

test('invalid TURN data and upstream exceptions do not leak credentials',async t=>{
 const {upstream,send}=fixture(t)
 for(const iceServers of [[],[{}],[{...issued,credential:''}],[{...issued,urls:['turn:untrusted.invalid:3478']}] ]){
  upstream.issue=()=>Response.json({iceServers})
  assert.equal((await send()).status,502)
 }
 upstream.issue=()=>new Response('upstream secret',{status:401})
 assert.equal((await send()).status,502)
 upstream.issue=()=>{throw Error('upstream secret')}
 assert.equal((await send()).status,503)
})
