import test from 'node:test'
import assert from 'node:assert/strict'
import {TurnQuota} from './worker.mjs'

const GB=1_000_000_000,day=86_400_000
const base='https://rtc.live.cloudflare.com/v1/turn/keys/test-key/credentials/'
function fixture(t){
 const env={TURN_ENABLED:'true',TURN_KEY_ID:'test-key',TURN_KEY_API_TOKEN:'mock-turn',
  CF_ACCOUNT_ID:'b'.repeat(32),CF_ANALYTICS_TOKEN:'mock-analytics'}
 const f={env,now:Date.UTC(2026,0,31,12),alarm:null,turn:880*GB,sfu:20*GB-1,
  reads:0,grants:0,revokes:[],revokeStatus:204,moqCalls:[],relays:[]}
 t.mock.method(Date,'now',()=>f.now)
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  if(String(url).split('?')[0]==='https://api.cloudflare.com/client/v4/accounts/'+env.CF_ACCOUNT_ID+'/moq/relays'){
   f.moqCalls.push({method:options.method??'GET',token:new Headers(options.headers).get('Authorization')})
   if(f.moqFailure)return Response.json({success:false,errors:[{message:'denied'}]},{status:403})
   const count=f.relays.length
   return Response.json({success:true,errors:[],result:f.relays,result_info:{total:count,count}})
  }
  if(url==='https://api.cloudflare.com/client/v4/graphql'){
   f.reads++
   if(f.analyticsFailure)return Response.json({errors:[{message:'denied'}]},{status:403})
   const account={}
   for(const offset of [0,7,14,21,28]){
    account['turn'+offset]=[]
    account['sfu'+offset]=[]
   }
   account.turn0=[{sum:{egressBytes:f.turn}}]
   account.sfu28=[{sum:{egressBytes:f.sfu}}]
   return Response.json({data:{viewer:{accounts:[account]}}})
  }
  if(url===base+'generate-ice-servers'){
   const username='user:/'+(++f.grants)
   return Response.json({iceServers:[{urls:['turn:turn.cloudflare.com:3478?transport=udp'],
    username,credential:'do-not-save'}]},{status:201})
  }
  f.revokes.push({url,method:options.method,token:options.headers.Authorization})
  return new Response(null,{status:f.revokeStatus})
 })
 // Replicate storage isolation and eviction without retaining mutable references.
 const data=new Map()
 const storage={
  async get(key){return structuredClone(data.get(key))},
  async setAlarm(when){f.alarm=when},
  async put(key,value){data.set(key,structuredClone(value))}
 }
 let quota
 f.storage=storage
 f.snapshot=()=>JSON.stringify([...data.values()])
 f.restart=()=>{quota=new TurnQuota({storage},env)}
 f.restart()
 f.issue=()=>quota.fetch(new Request('https://quota.internal/issue',{method:'POST'}))
 f.wake=async()=>{
  assert.ok(f.alarm>f.now)
  f.now=f.alarm
  f.alarm=null
  await quota.alarm()
 }
 return f
}

test('exactly 900 decimal GB across TURN and SFU blocks before issuing and survives a month change',async t=>{
 const f=fixture(t)
 f.sfu++
 assert.equal((await f.issue()).status,429)
 f.restart()
 f.now+=60_000
 assert.equal((await f.issue()).status,429)
 assert.equal(f.reads,1)
 f.now+=day
 f.sfu++
 assert.equal((await f.issue()).status,429)
 assert.equal(f.reads,2)
 assert.equal(f.grants,0)
 f.sfu-=2
 f.now+=day
 assert.equal((await f.issue()).status,200)
 assert.equal(f.reads,3)
 assert.equal(f.grants,1)
})

test('a grant one byte below the cutoff arms a watchdog that subsequent activity cannot postpone',async t=>{
 const f=fixture(t)
 assert.equal((await f.issue()).status,200)
 const due=f.alarm
 assert.ok(due>f.now&&due<=f.now+45_000)
 f.now+=10_000
 assert.equal((await f.issue()).status,200)
 assert.equal(f.alarm,due)
 assert.equal(f.reads,1)
 assert.doesNotMatch(f.snapshot(),/mock-turn|mock-analytics|do-not-save/)
 f.restart()
 f.sfu++
 await f.wake()
 assert.equal(f.reads,2)
 assert.deepEqual(f.revokes,[1,2].map(id=>({
  url:base+'user%3A%2F'+id+'/revoke',method:'POST',token:'Bearer mock-turn'
 })))
 assert.equal((await f.issue()).status,429)
 assert.equal(f.grants,2)
})

test('a failed cancellation stays pending across restarts and retries without new players',async t=>{
 const f=fixture(t)
 assert.equal((await f.issue()).status,200)
 f.turn+=GB
 f.revokeStatus=503
 await f.wake()
 assert.equal(f.revokes.length,1)
 assert.ok(f.alarm>f.now&&f.alarm<=f.now+10_000)
 f.restart()
 f.revokeStatus=204
 await f.wake()
 assert.deepEqual(f.revokes,[f.revokes[0],f.revokes[0]])
 assert.equal((await f.issue()).status,429)
 assert.equal(f.grants,1)
})

test('watchdog keeps checking an idle relay and stops when its grants expire',async t=>{
 const f=fixture(t)
 assert.equal((await f.issue()).status,200)
 const started=f.now
 for(let i=0;i<3;i++){
  assert.ok(f.alarm>f.now&&f.alarm<=f.now+45_000)
  await f.wake()
  assert.equal(f.reads,i+2)
  assert.equal(f.moqCalls.length,i+2)
 }
 assert.equal(f.revokes.length,0)
 f.restart()
 while(f.alarm&&f.now<started+960_000)await f.wake()
 assert.ok(f.now>=started+900_000)
 assert.equal(f.alarm,null)
 assert.equal(f.revokes.length,0)
})

test('MoQ detected by the watchdog cancels grants and persists a 32-day hold even after deletion',async t=>{
 const f=fixture(t)
 assert.equal((await f.issue()).status,200)
 assert.deepEqual(f.moqCalls,[{method:'GET',token:'Bearer mock-analytics'}])
 f.relays=[{uid:'mock-relay'}]
 await f.wake()
 const detected=f.now
 assert.equal(f.revokes.length,1)
 assert.equal((await f.issue()).status,429)
 f.restart()
 f.relays=[]
 f.now=detected+day
 assert.equal((await f.issue()).status,429)
 f.now=detected+32*day-1
 assert.equal((await f.issue()).status,429)
 assert.equal(f.grants,1)
 f.now++
 assert.equal((await f.issue()).status,200)
 assert.equal(f.grants,2)
})

test('MoQ metadata failure stops active grants and prevents issuance until a fresh check succeeds',async t=>{
 const f=fixture(t)
 assert.equal((await f.issue()).status,200)
 f.moqFailure=true
 await f.wake()
 assert.equal(f.revokes.length,1)
 f.restart()
 assert.equal((await f.issue()).status,503)
 f.now+=60_000
 assert.equal((await f.issue()).status,503)
 assert.equal(f.grants,1)
 f.moqFailure=false
 f.now+=60_000
 assert.equal((await f.issue()).status,200)
 assert.equal(f.grants,2)
})

test('analytics failure cancels active grants and admission requires a fresh report',async t=>{
 const f=fixture(t)
 assert.equal((await f.issue()).status,200)
 f.analyticsFailure=true
 await f.wake()
 assert.equal(f.revokes.length,1)
 f.restart()
 assert.equal((await f.issue()).status,503)
 f.now+=60_000
 assert.equal((await f.issue()).status,503)
 assert.equal(f.grants,1)
 f.analyticsFailure=false
 f.now+=60_000
 assert.equal((await f.issue()).status,200)
 assert.equal(f.grants,2)
})

test('disabling the service drains active credentials on the next alarm',async t=>{
 const f=fixture(t)
 assert.equal((await f.issue()).status,200)
 f.env.TURN_ENABLED='false'
 f.restart()
 await f.wake()
 assert.equal(f.revokes.length,1)
 assert.equal((await f.issue()).status,503)
 assert.equal(f.grants,1)
})

test('concurrent admission respects the shared 36-grant cap and expiry frees slots',async t=>{
 const f=fixture(t)
 const results=await Promise.all(Array.from({length:40},()=>f.issue()))
 assert.equal(results.filter(r=>r.status===200).length,36)
 assert.equal(results.filter(r=>r.status===429).length,4)
 assert.equal(f.grants,36)
 assert.equal(f.reads,1)
 f.restart()
 assert.equal((await f.issue()).status,429)
 f.now+=610_000
 assert.equal((await f.issue()).status,429)
 const reads=f.reads
 f.now+=300_000
 assert.equal((await f.issue()).status,200)
 assert.equal(f.reads,reads+1)
 assert.equal(f.grants,37)
 assert.equal(f.revokes.length,0)
})

for(const method of ['put','setAlarm']){
 test('no credentials escape if storage.'+method+' fails',async t=>{
  const f=fixture(t)
  f.storage[method]=async()=>{throw Error('storage unavailable')}
  const response=await f.issue()
  assert.equal(response.status,503)
  assert.equal(await response.text(),'')
 })
}
