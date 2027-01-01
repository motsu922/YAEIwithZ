const {createRequire}=require("node:module"),assert=require("node:assert/strict"),fs=require("node:fs")
const {Miniflare,Response}=createRequire(require.resolve(process.env.WRANGLER_PACKAGE||'wrangler'))("miniflare")
const origin='https://yaei-wild-camp-922.web.app',room='1'.repeat(32)
// Miniflare 5 exercises a real SQLite-backed object and a wall-clock alarm.
// All outbound requests are intercepted. Never pass live secrets here.
const logs=[]
let amount=899_999_999_999
const binding=value=>({type:'text',value})
const mf=new Miniflare({workers:[{config:{name:"test",compatibilityDate:'2026-01-01',
  manifest:{mainModule:'worker.js',modules:{'worker.js':{type:'esm',contents:fs.readFileSync('.wrangler/dry-run/worker.js','utf8')}}},
  exports:{TurnQuota:{type:'durable-object',storage:'sqlite'}},
  env:{RELAY_QUOTA:{type:'durable-object',worker:'test',exportName:'TurnQuota'},
  TURN_KEY_ID:binding('test-key'),TURN_ENABLED:binding('true'),TURN_KEY_API_TOKEN:binding('fake'),CF_ACCOUNT_ID:binding(room),CF_ANALYTICS_TOKEN:binding('mock-analytics'),
  IP_LIMIT:{type:'rate-limit',namespace:'92201',simple:{limit:24,period:60}},SEAT_LIMIT:{type:'rate-limit',namespace:'92202',simple:{limit:6,period:60}}}
  },dev:{outboundService:{type:'fetcher',handler:async req=>{
    const {hostname,pathname}=new URL(req.url)
    logs.push(hostname)
    if(hostname==='firestore.googleapis.com')return Response.json([{missing:(await req.json()).documents[0]}])
    if(hostname==='api.cloudflare.com'){
      if(pathname==='/client/v4/accounts/'+room+'/moq/relays'){
       assert.equal(req.method,'GET')
       assert.equal(req.headers.get('Authorization'),'Bearer mock-analytics')
       logs.push('MOQ')
       return Response.json({success:true,errors:[],result:[],result_info:{total:0,count:0}})
      }
      assert.equal(pathname,'/client/v4/graphql')
      const sums=Object.fromEntries([0,7,14,21,28].flatMap(n=>[['turn'+n,[]],['sfu'+n,[]]]))
      sums.turn28=[{sum:{egressBytes:amount}}]
      return Response.json({data:{viewer:{accounts:[sums]}}})
    }
    if(hostname==='rtc.live.cloudflare.com'){
      if(pathname.endsWith('/revoke')){
       logs.push('REVOKE')
       return new Response(null,{status:204})
      }
      return Response.json({iceServers:[{username:'mock-'+logs.length,credential:'dummy',urls:['turn:turn.cloudflare.com:3478?transport=udp']}]},{status:201})
    }
    throw Error('unexpected service')
  }
}}}]})
const send=()=>mf.dispatchFetch('https://local.invalid/ice',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer test.firebase.id','Content-Type':'application/json'},body:JSON.stringify({room,slot:1})})
;(async()=>{
 try{
  const r=await Promise.all([send(),send()])
  console.log('Admission',r.map(x=>x.status),logs)
  assert.deepEqual(r.map(x=>x.status),[200,200])
  for(const x of r)assert.equal((await x.json()).iceServers.length,1)
  amount++
  for(let i=0;i<55&&logs.filter(x=>x==='REVOKE').length<2;i++)await new Promise(r=>setTimeout(r,1000))
  console.log('After real alarm',logs)
  assert.equal(logs.filter(x=>x==='MOQ').length,2)
  assert.equal(logs.filter(x=>x==='REVOKE').length,2)
  assert.equal((await send()).status,429)
  console.log('PASS: no new grants after 900GB')
 }finally{await mf.dispose()}
})().catch(err=>{console.error(err);process.exitCode=1})
